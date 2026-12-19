# Lantern Pass

A co-op lane defence for [Project MMO](https://brickwall.dev/mmo/), up to 16 players. Foes come through two gates, their lanes merge, and they march on the lantern. Stand units on tiles to stop them. Hold out for 12 waves.

![Top-down sketch of the map](preview.png)

## Playing

- **F** lights the lantern and starts a game. Everyone shares the embers and the 10 lives.
- Look at a tile within 8 metres and press a number to place a unit. **X** retreats a unit for half its cost.
- Orange lane tiles take fighters that block foes: **1** Guard (8 embers, blocks 2) and **2** Bulwark (12, blocks 3).
- Blue high-ground tiles take ranged units that foes cannot reach: **3** Archer (9) and **4** Ember Mage (14, area damage).
- Embers arrive one a second, plus a little for each foe beaten and each wave cleared.
- A foe that reaches the lantern costs lives. The boss on wave 12 costs all ten.
- From wave 7 the foes come as a crowd, up to 80 at once. Press a unit's number again to upgrade it.

## Changing it

- Units, foes, waves and prices are tables at the top of `scripts/server/pass.luau`.
- The ground, scenery, every model and every sound come from `node tools/build.mjs`. The sounds are short synthesized tones, listed at the bottom of that file. Edit the numbers there and run it again. The lane and tile positions are repeated in the server script, and a test fails if the two drift apart.
- `node tools/preview.mjs > preview.svg` redraws the sketch above.
- `node --test tests/pass.test.mjs` plays whole games against the real scripts in a mock engine.

Foes are script entities, not the game's mobs, because mobs cannot follow a path or be hurt by a script. A world has 128 script entities. The tiles and the lantern take 19, and at most 80 foes are out at once, which leaves room to spare.

The server tells clients about hits, defeats and lost lives with one `Fx` message every quarter second at most, because a snapshot keeps only the last 16 messages. Each carries one sound and up to three bursts, the most important first, so in a busy wave some hits show no burst.
