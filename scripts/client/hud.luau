local ink = "10142bd8"
local white = "f1f3f5"

hook.Add("Draw", "Pass.hud", function()
    local game = view.data
    if not game.top then return end
    local cx = view.width / 2
    draw.rect(cx - 250, 14, 500, 66, ink)
    draw.text(cx - 232, 42, game.top, 22, "ffd27a")
    draw.text(cx + 20, 42, game.lives, 18, "ff8a80")
    draw.text(cx + 130, 42, game.embers, 18, "ffb45e")
    draw.text(cx - 232, 66, game.info, 15, white)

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
