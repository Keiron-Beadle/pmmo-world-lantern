local ink = "10142bd8"
local white = "f1f3f5"

hook.Add("Draw", "Pass.hud", function()
    local game = view.data
    if not game.top then return end
    local cx = view.width / 2
    local top = 14 -- narrow screens have the game's own panels along the top
    if view.width < 760 then top = 84 end
    draw.rect(cx - 250, top, 500, 66, ink)
    draw.text(cx - 232, top + 28, game.top, 22, "ffd27a")
    draw.text(cx + 20, top + 28, game.lives, 18, "ff8a80")
    draw.text(cx + 130, top + 28, game.embers, 18, "ffb45e")
    draw.text(cx - 232, top + 52, game.info, 15, white)

    local target = view.target
    if not game.playing or not target or not target.Slot or target.distance > shared.REACH then return end
    local slot = target.Slot
    local y = view.height / 2 + 34
    draw.rect(cx - 230, y, 460, 58, ink)
    if slot.name == "" then
        draw.text(cx - 212, y + 22, slot.high and "High ground" or "Lane tile", 14, "a9b2bd")
        draw.text(cx - 212, y + 46, slot.high and shared.HIGH or shared.GROUND, 16, white)
    else
        draw.text(cx - 212, y + 22, slot.name .. "   " .. slot.hp, 14, "a9b2bd")
        draw.text(cx - 212, y + 46, slot.up .. "        [X]  Retreat", 16, white)
    end
end)

hook.Add("DrawWorld", "Pass.world", function(entity)
    if entity.Sign then
        draw.billboard(6.2, 7)
        draw.rect(0, 0, 320, 96, ink)
        draw.text(16, 44, entity.Sign.line1, 30, "ffd27a")
        draw.text(16, 78, entity.Sign.line2, 17, white)
    elseif entity.Life and entity.Life.share < 1 then
        draw.billboard(entity.Life.tall, 1.6)
        draw.rect(60, 36, 200, 24, "000000c0")
        draw.rect(64, 40, 192 * entity.Life.share, 16, entity.Foe and "ff5a4f" or "8df06a")
    end
end)

-- The server sends one Fx message at a time: a sound and up to three bursts.
local bursts = {}

hook.Add("Message", "Pass.fx", function(name, data)
    if name ~= "Fx" then return end
    audio.play(data.sound)
    if data.k1 then table.insert(bursts, {kind = data.k1, x = data.x1, z = data.z1}) end
    if data.k2 then table.insert(bursts, {kind = data.k2, x = data.x2, z = data.z2}) end
    if data.k3 then table.insert(bursts, {kind = data.k3, x = data.x3, z = data.z3}) end
end)

hook.Add("Render", "Pass.bursts", function(dt)
    for _, b in ipairs(bursts) do
        if b.kind == "splash" then
            scene.burst(b.x - 1.3, 0.8, b.z, "c77dff")
            scene.burst(b.x + 1.3, 0.8, b.z, "c77dff")
            scene.burst(b.x, 0.8, b.z - 1.3, "ff9a3c")
            scene.burst(b.x, 0.8, b.z + 1.3, "ff9a3c")
        elseif b.kind == "kill" then
            scene.burst(b.x, 0.8, b.z, "ff5a4f")
            scene.burst(b.x, 1.8, b.z, "a8e6ff")
        elseif b.kind == "life" then
            scene.burst(b.x, 1.2, b.z, "ff5a4f")
            scene.burst(b.x, 3.2, b.z, "ff5a4f")
        else
            scene.burst(b.x, 1.2, b.z, "ffd27a")
        end
    end
    table.clear(bursts)
end)
