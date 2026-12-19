-- Lantern Pass: a co-op lane defence. Foes walk two lanes that merge on the way to
-- the lantern. Players stand units on tiles. Lane tiles hold fighters that block
-- foes, and high tiles hold ranged units that foes cannot reach.
--
-- Foes are script entities moved here every update. The game's own mobs cannot
-- follow a path or be hurt by a script. A world has 128 script entities: 18 tiles,
-- the lantern and up to MAX_FOES foes.
local UNITS = {
    {key = "1", name = "Guard", model = "guard", high = false, cost = 8, hp = 150, damage = 16, every = 1, block = 2, range = 1.8},
    {key = "2", name = "Bulwark", model = "bulwark", high = false, cost = 12, hp = 380, damage = 8, every = 1.2, block = 3, range = 1.8},
    {key = "3", name = "Archer", model = "archer", high = true, cost = 9, damage = 13, every = 0.8, range = 7},
    {key = "4", name = "Ember Mage", model = "mage", high = true, cost = 14, damage = 26, every = 2, range = 6, splash = 2.4},
}
-- damage is per second to the unit blocking them. leak is lives lost at the lantern.
local FOES = {
    wisp = {hp = 28, speed = 2.4, damage = 3, bounty = 1, leak = 1, tall = 1.7},
    husk = {hp = 70, speed = 1.5, damage = 6, bounty = 1, leak = 1, tall = 2.1},
    brute = {hp = 300, speed = 1, damage = 16, bounty = 4, leak = 2, tall = 3.4},
    king = {hp = 3800, speed = 0.7, damage = 40, bounty = 0, leak = 10, tall = 5, boss = true},
}
-- Each group: foe, how many, seconds apart, gate, seconds before the first.
local WAVES = {
    {{"husk", 6, 2.5, 1, 0}},
    {{"husk", 8, 2, 1, 0}, {"wisp", 6, 1, 1, 10}},
    {{"husk", 8, 1.8, 1, 0}, {"brute", 1, 1, 1, 12}},
    {{"husk", 6, 2, 2, 0}, {"husk", 6, 2, 1, 1}},
    {{"wisp", 12, 0.8, 2, 0}, {"husk", 8, 1.6, 1, 0}, {"brute", 1, 1, 1, 14}},
    {{"brute", 2, 6, 1, 0}, {"husk", 10, 1.5, 2, 0}},
    {{"wisp", 24, 0.45, 1, 0}, {"wisp", 24, 0.45, 2, 4}, {"husk", 10, 1.2, 1, 6}, {"brute", 2, 5, 2, 12}},
    {{"husk", 20, 0.8, 1, 0}, {"husk", 20, 0.8, 2, 0}, {"brute", 2, 4, 1, 10}},
    {{"brute", 4, 4, 1, 0}, {"brute", 4, 4, 2, 2}, {"wisp", 30, 0.35, 1, 10}, {"wisp", 20, 0.35, 2, 14}},
    {{"husk", 26, 0.7, 1, 0}, {"husk", 26, 0.7, 2, 0}, {"brute", 3, 3, 2, 12}, {"wisp", 16, 0.4, 1, 16}},
    {{"brute", 4, 3, 1, 0}, {"brute", 4, 3, 2, 0}, {"wisp", 36, 0.3, 1, 10}, {"husk", 24, 0.6, 2, 10}},
    {{"king", 1, 1, 1, 6}, {"husk", 20, 1, 2, 0}, {"wisp", 30, 0.5, 1, 20}, {"brute", 3, 6, 2, 25}, {"husk", 16, 0.8, 1, 30}},
}
local LIVES = 10
local START_EMBERS, MAX_EMBERS, INCOME = 22, 99, 1 -- income is embers a second
local PREPARE, BREAK = 12, 8 -- seconds before the first wave and between waves
local MAX_FOES = 80
local REGEN = 2 -- health a second for lane units
local GROWTH = 0.22 -- foes other than the boss gain this share of their health every wave
local RANKS = {"", " II", " III"} -- an upgrade costs the unit's price times its rank
local BOOST = 0.6 -- extra damage and health for each rank
local WALL = 2.7 -- height of the wall tops, where ranged units stand
local STOP = 0.9 -- how far short of a tile a blocked foe stops

-- The layout repeats tools/build.mjs, which shapes the ground to match.
local PATHS = {
    {points = {{-12, -24}, {-12, -6}, {9, -6}, {9, 9}, {-6, 9}, {-6, 18}}},
    {points = {{18, -24}, {18, -6}, {9, -6}, {9, 9}, {-6, 9}, {-6, 18}}},
}
local GROUND = {{-12, -12}, {-6, -6}, {0, -6}, {9, -6}, {9, 3}, {3, 9}, {-6, 9}, {-6, 15}, {18, -12}}
local HIGH = {{-9.75, -8.25}, {-3, -3.75}, {3, -8.25}, {6.75, -3.75}, {11.25, 3}, {6.75, 6.75}, {3, 11.25}, {-8.25, 11.25}, {15.75, -8.25}}

local state = "idle" -- idle, break, wave, won or lost
local wave, lives, embers, pause, clock = 0, LIVES, 0, 0, 0
local best = 0
local slots, slotOf = {}, {} -- every tile, and tile by entity ID
local foes, spare = {}, {} -- living foes, and foe numbers free to reuse
local groups = {} -- what is left to spawn this wave
local news = {text = "", serial = 0}
local seen = {} -- player ID -> last news shown

-- Sounds and bursts for the clients. A snapshot keeps only the last 16 messages
-- for two seconds, so one message goes out every FX_GAP seconds at most. It
-- carries the highest ranked sound and the three highest ranked bursts.
local FX_GAP = 0.25
local RANK = {hit = 1, splash = 2, kill = 3, place = 4, retreat = 4, upgrade = 4, life = 5, wave = 6, won = 7, lost = 7}
local fx, sound, quiet = {}, nil, 0

local function cue(name)
    if not sound or RANK[name] > RANK[sound] then sound = name end
end

local function burst(kind, x, z)
    cue(kind)
    local spot, low = #fx + 1, RANK[kind]
    if spot > 3 then
        spot = nil
        for i, old in ipairs(fx) do
            if RANK[old.kind] < low then spot, low = i, RANK[old.kind] end
        end
    end
    if spot then fx[spot] = {kind = kind, x = x, z = z} end
end

local function announce(text)
    news = {text = text, serial = news.serial + 1}
end

-- Between waves the labels name the wave that is coming.
local function shown()
    return state == "break" and wave + 1 or wave
end

local function sign()
    local lantern = ecs.find("lantern")
    if not lantern then return end
    local playing = state == "wave" or state == "break"
    lantern:set("Sign", {
        line1 = playing and "Wave " .. shown() .. " of " .. #WAVES or "LANTERN PASS",
        line2 = playing and "Lives " .. lives or "Press F to begin.  Best: wave " .. best,
    })
end

-- The yaw that turns a model's front toward dx, dz. The guide does not promise
-- math.atan2, so this is a short approximation, good to a third of a degree.
local function arc(t)
    return t * (0.9724 - 0.1919 * t * t)
end
local function heading(dx, dz)
    if dx == 0 and dz == 0 then return 0 end
    if math.abs(dz) >= math.abs(dx) then
        return arc(dx / dz) + (dz > 0 and 0 or dx >= 0 and 3.1416 or -3.1416)
    end
    return (dx > 0 and 1.5708 or -1.5708) - arc(dz / dx)
end

local function face(slot, yaw)
    slot.entity:set("Position", {x = slot.x, z = slot.z, y = slot.y, yaw = yaw})
end

for _, path in ipairs(PATHS) do
    path.marks, path.yaws = {0}, {}
    for i = 1, #path.points - 1 do
        local a, b = path.points[i], path.points[i + 1]
        path.marks[i + 1] = path.marks[i] + math.abs(b[1] - a[1]) + math.abs(b[2] - a[2])
        path.yaws[i] = b[1] > a[1] and 1.5708 or b[1] < a[1] and -1.5708 or b[2] < a[2] and 3.1416 or 0
    end
    path.total = path.marks[#path.marks]
end

local function locate(path, dist)
    local i = 1
    for n = 2, #path.points - 1 do
        if dist >= path.marks[n] then i = n end
    end
    local a, b = path.points[i], path.points[i + 1]
    local share = math.min(1, (dist - path.marks[i]) / (path.marks[i + 1] - path.marks[i]))
    return {x = a[1] + (b[1] - a[1]) * share, z = a[2] + (b[2] - a[2]) * share, yaw = path.yaws[i]}
end

-- How far along a path a lane tile sits, or nil when the path misses it.
local function along(path, x, z)
    local found
    for i = 1, #path.points - 1 do
        local a, b = path.points[i], path.points[i + 1]
        local onX = a[1] == b[1] and x == a[1] and z >= math.min(a[2], b[2]) and z <= math.max(a[2], b[2])
        local onZ = a[2] == b[2] and z == a[2] and x >= math.min(a[1], b[1]) and x <= math.max(a[1], b[1])
        if not found and (onX or onZ) then found = path.marks[i] + math.abs(x - a[1]) + math.abs(z - a[2]) end
    end
    return found
end

local function refresh(slot)
    local unit = slot.unit
    local entity = slot.entity
    entity:set("Model", {id = unit and unit.model or slot.high and "slot_high" or "slot_ground"})
    local up = ""
    if unit and slot.level < #RANKS then
        up = "[" .. unit.key .. "]  Upgrade to" .. RANKS[slot.level + 1] .. " for " .. unit.cost * slot.level
    end
    entity:set("Slot", {
        high = slot.high, name = unit and unit.name .. RANKS[slot.level] or "", up = up,
        hp = unit and unit.hp and math.ceil(slot.hp) .. " / " .. slot.full or "",
    })
    if unit and unit.hp then
        entity:set("Life", {share = slot.hp / slot.full, tall = 2.6})
    elseif entity:has("Life") then
        entity:remove("Life")
    end
end

local function clear(slot)
    slot.unit, slot.held = nil, 0
    for _, foe in ipairs(foes) do
        if foe.blocker == slot then foe.blocker = nil end
    end
    refresh(slot)
end

local function tile(id, high, spot)
    local entity = ecs.find(id) or ecs.spawn(id)
    entity:set("Bounds", {width = 2.4, depth = 2.4, height = 1.6})
    local slot = {entity = entity, high = high, x = spot[1], z = spot[2], at = {}, held = 0, wait = 0, hp = 0, rest = 0}
    if high then
        -- Ranged units stand on the wall and rest facing the nearest lane tile.
        slot.y = WALL
        local near = 1000
        for _, other in ipairs(GROUND) do
            local dx, dz = other[1] - spot[1], other[2] - spot[2]
            if dx * dx + dz * dz < near then near, slot.rest = dx * dx + dz * dz, heading(dx, dz) end
        end
    else
        -- Lane units rest facing the way foes arrive.
        for p, path in ipairs(PATHS) do
            local at = along(path, spot[1], spot[2])
            slot.at[p] = at
            if at then
                local back = locate(path, at - 1)
                slot.rest = heading(back.x - spot[1], back.z - spot[2])
            end
        end
    end
    face(slot, 0)
    slots[#slots + 1], slotOf[id] = slot, slot
    refresh(slot)
end

hook.Add("Start", "Pass.setup", function()
    best = ecs.read("best") or 0
    -- Entities persist with the world, so clear out a game that was cut short.
    for _, foe in ipairs(ecs.query({"Foe"})) do foe:despawn() end
    for i, spot in ipairs(GROUND) do tile("g" .. i, false, spot) end
    for i, spot in ipairs(HIGH) do tile("h" .. i, true, spot) end
    local lantern = ecs.find("lantern") or ecs.spawn("lantern")
    lantern:set("Position", {x = -6, z = 18})
    lantern:set("Model", {id = "lantern"})
    sign()
end)

local function finish(result)
    local cleared = result == "won" and #WAVES or wave - 1
    announce(result == "won" and "The lantern holds! All " .. #WAVES .. " waves beaten." or "The lantern went out on wave " .. wave .. ".")
    if cleared > best then
        best = cleared
        ecs.save("best", best)
    end
    for _, foe in ipairs(foes) do foe.entity:despawn() end
    foes, spare, groups = {}, {}, {}
    for _, slot in ipairs(slots) do clear(slot) end
    state, wave = result, 0
    cue(result)
    sign()
end

local function begin(number)
    wave, state, clock, groups = number, "wave", 0, {}
    for _, group in ipairs(WAVES[number]) do
        groups[#groups + 1] = {kind = group[1], left = group[2], gap = group[3], path = group[4], due = group[5]}
    end
    announce("Wave " .. number .. " of " .. #WAVES)
    cue("wave")
    sign()
end

local function spawn(kind, pathIndex)
    local number = spare[#spare] or #foes + 1
    spare[#spare] = nil
    local entity = ecs.spawn("foe" .. number)
    local def = FOES[kind]
    local spot = locate(PATHS[pathIndex], 0)
    entity:set("Position", spot)
    entity:set("Model", {id = kind})
    entity:set("Foe", {kind = kind})
    entity:set("Life", {share = 1, tall = def.tall})
    local hp = def.boss and def.hp or math.floor(def.hp * (1 + GROWTH * (wave - 1)))
    foes[#foes + 1] = {number = number, entity = entity, def = def, hp = hp, full = hp, dist = 0, path = pathIndex, bite = 1, x = spot.x, z = spot.z}
end

local function hurt(foe, amount)
    if foe.hp <= 0 then return end
    foe.hp = foe.hp - amount
    if foe.hp <= 0 then
        embers = math.min(MAX_EMBERS, embers + foe.def.bounty)
        burst("kill", foe.x, foe.z)
    else
        foe.entity:set("Life", {share = foe.hp / foe.full, tall = foe.def.tall})
    end
end

local function march(foe, dt)
    local path = PATHS[foe.path]
    local blocker = foe.blocker
    if blocker then
        foe.bite = foe.bite - dt
        if foe.bite <= 0 then
            foe.bite = 1
            blocker.hp = blocker.hp - foe.def.damage
            if blocker.hp <= 0 then clear(blocker) else refresh(blocker) end
        end
        return
    end
    local target = foe.dist + foe.def.speed * dt
    for _, slot in ipairs(slots) do
        local at = slot.at[foe.path]
        if not foe.blocker and at and slot.unit and slot.held < slot.unit.block and foe.dist <= at and target >= at - STOP then
            foe.blocker, slot.held = slot, slot.held + 1
            target = math.max(foe.dist, at - STOP)
        end
    end
    foe.dist = target
    if target >= path.total then
        lives = lives - foe.def.leak
        burst("life", foe.x, foe.z)
        foe.hp = 0
        sign()
        return
    end
    local spot = locate(path, target)
    foe.x, foe.z = spot.x, spot.z
    foe.entity:set("Position", spot)
end

-- A unit hits the foe in range that is closest to the lantern.
local function strike(slot, dt)
    local unit = slot.unit
    if unit.hp then slot.hp = math.min(slot.full, slot.hp + REGEN * dt) end
    slot.wait = slot.wait - dt
    if slot.wait > 0 then return end
    local target, lead = nil, -1
    for _, foe in ipairs(foes) do
        local dx, dz = foe.x - slot.x, foe.z - slot.z
        local progress = foe.dist / PATHS[foe.path].total
        if foe.hp > 0 and dx * dx + dz * dz <= unit.range * unit.range and progress > lead then
            target, lead = foe, progress
        end
    end
    if not target then return end
    slot.wait = unit.every
    face(slot, heading(target.x - slot.x, target.z - slot.z))
    local damage = unit.damage * slot.power
    burst(unit.splash and "splash" or "hit", target.x, target.z)
    if unit.splash then
        for _, foe in ipairs(foes) do
            local dx, dz = foe.x - target.x, foe.z - target.z
            if dx * dx + dz * dz <= unit.splash * unit.splash then hurt(foe, damage) end
        end
    else
        hurt(target, damage)
    end
end

hook.Add("Update", "Pass.run", function(dt)
    quiet = quiet + dt
    if sound and quiet >= FX_GAP then
        local data = {sound = sound}
        for i, b in ipairs(fx) do
            data["k" .. i], data["x" .. i], data["z" .. i] = b.kind, b.x, b.z
        end
        world.send("Fx", data)
        fx, sound, quiet = {}, nil, 0
    end
    if state ~= "wave" and state ~= "break" then return end
    embers = math.min(MAX_EMBERS, embers + INCOME * dt)
    if state == "break" then
        pause = pause - dt
        if pause <= 0 then begin(wave + 1) end
        return
    end

    clock = clock + dt
    local waiting = false
    for _, group in ipairs(groups) do
        if group.left > 0 then
            waiting = true
            if clock >= group.due and #foes < MAX_FOES then
                spawn(group.kind, group.path)
                group.left, group.due = group.left - 1, clock + group.gap
            end
        end
    end

    for _, foe in ipairs(foes) do march(foe, dt) end
    for _, slot in ipairs(slots) do
        if slot.unit then strike(slot, dt) end
    end

    local alive = {}
    for _, foe in ipairs(foes) do
        if foe.hp > 0 then
            alive[#alive + 1] = foe
        else
            if foe.blocker then foe.blocker.held = foe.blocker.held - 1 end
            foe.entity:despawn()
            spare[#spare + 1] = foe.number
        end
    end
    foes = alive

    if lives <= 0 then
        finish("lost")
    elseif not waiting and #foes == 0 then
        if wave == #WAVES then
            finish("won")
        else
            state, pause = "break", BREAK
            embers = math.min(MAX_EMBERS, embers + 5 + wave)
            sign()
        end
    end
end)

input.bind("F")
input.bind("X", shared.REACH)
for _, unit in ipairs(UNITS) do input.bind(unit.key, shared.REACH) end

hook.Add("Input", "Pass.keys", function(player, key, entity)
    local playing = state == "wave" or state == "break"
    if key == "F" then
        if playing then return end
        state, wave, lives, embers, pause = "break", 0, LIVES, START_EMBERS, PREPARE
        announce(player.name .. " lit the lantern. Place your units!")
        cue("upgrade")
        sign()
        return
    end
    local slot = entity and slotOf[entity.id]
    if not playing or not slot then return end
    if key == "X" then
        if not slot.unit then return end
        embers = math.min(MAX_EMBERS, embers + math.floor(slot.spent / 2))
        cue("retreat")
        clear(slot)
        return
    end
    for _, unit in ipairs(UNITS) do
        if unit.key == key then
            local cost = slot.unit and unit.cost * slot.level or unit.cost
            if slot.unit and (slot.unit ~= unit or slot.level >= #RANKS) then
                -- another unit stands here, or this one is fully upgraded
            elseif unit.high ~= slot.high then
                player:notice(unit.name .. (unit.high and " needs high ground." or " fights on the lane."))
            elseif embers < cost then
                player:notice("Not enough embers for " .. unit.name .. ".")
            else
                embers = embers - cost
                cue(slot.unit and "upgrade" or "place")
                if slot.unit then
                    slot.level, slot.spent = slot.level + 1, slot.spent + cost
                else
                    slot.unit, slot.level, slot.spent, slot.wait, slot.held = unit, 1, cost, 0, 0
                    face(slot, slot.rest)
                end
                slot.power = 1 + BOOST * (slot.level - 1)
                slot.full = unit.hp and math.floor(unit.hp * slot.power) or 0
                slot.hp = slot.full
                refresh(slot)
            end
        end
    end
end)

-- Clients print every number with a decimal point, so text is built here.
hook.Add("Step", "Pass.view", function(tick, players)
    local playing = state == "wave" or state == "break"
    local info = "Press F to light the lantern.   Best: wave " .. best
    if state == "break" then
        info = "Starts in " .. math.ceil(pause) .. ".   Look at a tile to place or upgrade a unit."
    elseif state == "wave" then
        info = #foes .. " foes on the lanes"
    elseif state == "won" then
        info = "Victory!  Press F to play again."
    elseif state == "lost" then
        info = "The lantern went out.  Press F to try again."
    end
    for _, player in ipairs(players) do
        player.view = {
            playing = playing, info = info,
            top = playing and "Wave " .. shown() .. " / " .. #WAVES or "Lantern Pass",
            lives = playing and "Lives  " .. lives or "",
            embers = playing and "Embers  " .. math.floor(embers) or "",
        }
        if seen[player.id] ~= news.serial then
            seen[player.id] = news.serial
            if news.text ~= "" then player.notice = news.text end
        end
    end
    return playing -- a live update would cut the game short
end)
