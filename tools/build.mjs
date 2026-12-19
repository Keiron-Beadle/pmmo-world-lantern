// Run with: node tools/build.mjs
// Writes maps/pass.json and every file in models/ and audio/. Edit the numbers here, not the output.
import { writeFileSync, mkdirSync } from 'node:fs';

const root = new URL('../', import.meta.url);
const out = (path, value) => writeFileSync(new URL(path, root), JSON.stringify(value) + '\n');
mkdirSync(new URL('maps', root), { recursive: true });
mkdirSync(new URL('models', root), { recursive: true });
mkdirSync(new URL('audio', root), { recursive: true });

// ---- Layout. The server script repeats PATHS and SLOTS, and a test compares them.
export const LIMIT = 24;
export const PATHS = [
  [[-12, -24], [-12, -6], [9, -6], [9, 9], [-6, 9], [-6, 18]],
  [[18, -24], [18, -6], [9, -6], [9, 9], [-6, 9], [-6, 18]],
];
export const GROUND = [[-12, -12], [-6, -6], [0, -6], [9, -6], [9, 3], [3, 9], [-6, 9], [-6, 15], [18, -12]];
export const HIGH = [[-9.75, -8.25], [-3, -3.75], [3, -8.25], [6.75, -3.75], [11.25, 3], [6.75, 6.75], [3, 11.25], [-8.25, 11.25], [15.75, -8.25]]; // on top of the walls
const YARD = [-15, 16.5, 15, 24]; // flat ground around the lantern and the spawn points
const TOP = 2.2; // height of the ground above the lane
export const WALL = 2.7; // top of the stone walls that line the lane

const segments = [...new Set(PATHS.flatMap(p => p.slice(1).map((b, i) => JSON.stringify([p[i], b]))))].map(s => JSON.parse(s));
const clamp = (v, a, b) => Math.min(Math.max(v, a), b);
function laneDistance(x, z) {
  return Math.min(...segments.map(([[ax, az], [bx, bz]]) => {
    const t = clamp(((x - ax) * (bx - ax) + (z - az) * (bz - az)) / ((bx - ax) ** 2 + (bz - az) ** 2), 0, 1);
    return Math.hypot(x - ax - t * (bx - ax), z - az - t * (bz - az));
  }));
}
export function height(x, z) {
  const lane = clamp((laneDistance(x, z) - 1.6) / 1.3, 0, 1); // a cliff beside the lane
  const yard = clamp(Math.hypot(Math.max(YARD[0] - x, 0, x - YARD[2]), Math.max(YARD[1] - z, 0)) / 6, 0, 1); // a ramp out of the yard
  const rolling = 0.25 * Math.sin(x * 0.7 + 1.3) * Math.cos(z * 0.9 - 0.4) + 0.15 * Math.sin((x + z) * 0.35);
  const rim = Math.max(0, Math.max(Math.abs(x), Math.abs(z)) - 19) * 1.1;
  return Math.round(Math.min(lane, yard) * (TOP + rolling + rim) * 100) / 100;
}

const N = 33, at = i => -LIMIT + i * 2 * LIMIT / (N - 1);
const terrain = Array.from({ length: N }, (_, r) => Array.from({ length: N }, (_, c) => height(at(c), at(r))));

// A solid box as a terrain mesh.
function box(color, x0, y0, z0, x1, y1, z1) {
  const vertices = [[x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], [x0, y1, z0], [x1, y1, z0], [x1, y1, z1], [x0, y1, z1]];
  const triangles = [[0, 1, 2], [0, 2, 3], [4, 5, 6], [4, 6, 7], [0, 1, 5], [0, 5, 4], [1, 2, 6], [1, 6, 5], [2, 3, 7], [2, 7, 6], [3, 0, 4], [3, 4, 7]];
  return { color, vertices, triangles };
}
// The height grid can only slope, so every sloping cell beside the lane gets a
// stone block on top. Runs of cells along a row share one block.
const walls = [];
for (let r = 0; r < N - 1; r++) {
  let from = null;
  for (let c = 0; c <= N - 1; c++) {
    const corners = c < N - 1 ? [[c, r], [c + 1, r], [c, r + 1], [c + 1, r + 1]] : [];
    const steep = corners.some(([i, j]) => laneDistance(at(i), at(j)) <= 1.6) && corners.some(([i, j]) => terrain[j][i] >= 1.5);
    if (steep && from === null) from = c;
    if (!steep && from !== null) { walls.push(box('77737f', at(from), 0, at(r), at(c), WALL, at(r + 1))); from = null; }
  }
}

const gate = x => [
  box('6b6672', x - 2.3, 0, -23.2, x - 1.5, 4.2, -22.2), box('6b6672', x + 1.5, 0, -23.2, x + 2.3, 4.2, -22.2),
  box('7d7786', x - 2.5, 4.2, -23.3, x + 2.5, 5, -22.1),
];

const rect = ([[ax, az], [bx, bz]], pad) => [Math.min(ax, bx) - pad, Math.min(az, bz) - pad, Math.max(ax, bx) + pad, Math.max(az, bz) + pad];
const inside = r => r.map((v, i) => clamp(v, -LIMIT, LIMIT));
const clear = pad => [...segments.map(s => inside(rect(s, pad))), YARD];
const patch = (s, color) => { const [x0, z0, x1, z1] = rect(s, 1.7); return { center: [(x0 + x1) / 2, (z0 + z1) / 2], size: [x1 - x0, z1 - z0], color, feather: 0.6 }; };

out('maps/pass.json', {
  field_limit: LIMIT,
  player_spawns: [-10.5, -7.5, -4.5, -1.5, 1.5, 4.5, 7.5, 10.5].flatMap(x => [[x, 20.5], [x, 22.5]]),
  portals: [{ url: 'https://github.com/Keiron-Beadle/pmmo-world-stairs', name: 'Infinite Stairs', x: 14, z: 21.5 }],
  ground_color: '4f6f4a', sky_color: '2b3358', horizon_color: 'f0a070',
  terrain,
  terrain_meshes: [...walls, ...gate(-12), ...gate(18), box('8a7f6d', -3, WALL - 0.3, 5.4, -1, WALL + 0.05, 12.6)],
  environment: {
    variation: '6f8a4f', noise_scale: 30, margin: 80,
    fog_color: 'c9a58c', fog_density: 0.008, clouds: 0.5,
    sun_color: 'ffc890', sun_rotation: [-0.6, 1.2],
    patches: [
      ...segments.map(s => patch(s, '8a7a5c')),
      { center: [0, 20.5], size: [34, 9], color: '857c6c', ellipse: true, feather: 2 },
      { center: [-6, 18], size: [6, 6], color: 'd9b46a', ellipse: true, feather: 2.5 },
    ],
  },
  scenery: [
    { visual: 'pine', origin: [0, 0, 0], spread: [23, 0, 23], count: 260, seed: 11, scale: [0.7, 1.6], yaw: [0, 6.283], shade: 0.3, shadows: true, exclude: clear(4.6) },
    { visual: 'rock', origin: [0, 0, 0], spread: [23, 0, 23], count: 140, seed: 23, scale: [0.4, 1.4], yaw: [0, 6.283], shade: 0.3, exclude: clear(4.6) },
    { visual: 'tuft', origin: [0, 0, 0], spread: [23, 0, 23], count: 2500, seed: 37, scale: [0.6, 1.4], yaw: [0, 6.283], shade: 0.25, exclude: clear(3.1) },
    { visual: 'post', origin: [-10.6, 0, -21], step: [0, 0, 5], count: 3 },
    { visual: 'post', origin: [19.4, 0, -21], step: [0, 0, 5], count: 3 },
    { visual: 'post', origin: [-7, 0, -7.4], step: [5, 0, 0], count: 3 },
    { visual: 'post', origin: [10.4, 0, -2], step: [0, 0, 5], count: 2 },
    { visual: 'post', origin: [-4.6, 0, 11.5], step: [0, 0, 4], count: 2 },
  ],
});

// ---- Models. Parts are [shape, position, size, color, extra].
const model = (id, parts) => out(`models/${id}.json`, parts.map(([shape, position, size, color, extra]) => ({ shape, position, size, color, ...extra })));
const glow = { glow: true, ink: false };

model('slot_ground', [['pole', [0, 0.04, 0], [2.4, 0.08, 2.4], '5b4f3c'], ['pole', [0, 0.09, 0], [1.9, 0.04, 1.9], 'ffb45e', glow], ['pole', [0, 0.11, 0], [1.5, 0.04, 1.5], '5b4f3c']]);
model('slot_high', [['pole', [0, 0.04, 0], [2.4, 0.08, 2.4], '3c4a5b'], ['pole', [0, 0.09, 0], [1.9, 0.04, 1.9], '7fd0ff', glow], ['pole', [0, 0.11, 0], [1.5, 0.04, 1.5], '3c4a5b']]);

const person = (tunic, skin = 'e8b48a') => [
  ['cube', [-0.17, 0.35, 0], [0.24, 0.7, 0.26], '3b3442'], ['cube', [0.17, 0.35, 0], [0.24, 0.7, 0.26], '3b3442'],
  ['taper', [0, 1.05, 0], [0.74, 0.8, 0.44], tunic], ['round', [0, 1.68, 0], [0.46, 0.46, 0.46], skin],
];
model('guard', [...person('b5413a'), ['cone', [0, 1.98, 0], [0.5, 0.3, 0.5], '8d939c'], ['cube', [0.52, 1.25, 0.1], [0.08, 1.1, 0.12], 'd8dde4'], ['plate', [-0.5, 1.05, 0.12], [0.12, 0.7, 0.6], '8a5a32']]);
model('bulwark', [...person('3f5f8c'), ['round', [0, 1.72, 0], [0.56, 0.52, 0.56], '9aa3b0'], ['cube', [0, 0.95, 0.42], [1.3, 1.6, 0.14], '6f7f96'], ['cube', [0, 0.95, 0.5], [0.3, 0.9, 0.06], 'ffd27a', glow]]);
model('archer', [...person('4f8a4a'), ['cone', [0, 1.95, 0], [0.56, 0.42, 0.56], '3a6a3a'], ['pole', [0.5, 1.15, 0.1], [0.06, 1.5, 0.06], '8a5a32'], ['cube', [-0.3, 1.2, -0.28], [0.2, 0.7, 0.16], '6b4a2a']]);
model('mage', [['taper', [0, 0.7, 0], [0.9, 1.4, 0.7], '6a3f9a'], ['round', [0, 1.68, 0], [0.46, 0.46, 0.46], 'e8b48a'], ['cone', [0, 2.1, 0], [0.7, 0.6, 0.7], '4b2a75'], ['pole', [0.55, 1.1, 0.1], [0.07, 2.2, 0.07], '6b4a2a'], ['gem', [0.55, 2.35, 0.1], [0.3, 0.4, 0.3], 'ff9a3c', glow]]);

model('wisp', [['gem', [0, 0.9, 0], [0.5, 0.7, 0.5], 'a8e6ff', glow], ['round', [0, 0.9, 0], [0.8, 0.8, 0.8], '31406b'], ['cone', [0, 0.3, 0], [0.4, 0.5, 0.4], '31406b']]);
model('husk', [['cube', [-0.16, 0.3, 0], [0.22, 0.6, 0.24], '2a2433'], ['cube', [0.16, 0.3, 0], [0.22, 0.6, 0.24], '2a2433'], ['taper', [0, 0.95, 0], [0.8, 0.8, 0.5], '4a3d5c'], ['round', [0, 1.5, 0.05], [0.5, 0.46, 0.5], '3a304a'], ['cube', [-0.1, 1.52, 0.27], [0.08, 0.06, 0.06], 'ff5a4f', glow], ['cube', [0.1, 1.52, 0.27], [0.08, 0.06, 0.06], 'ff5a4f', glow]]);
model('brute', [['cube', [-0.35, 0.45, 0], [0.45, 0.9, 0.5], '241f2c'], ['cube', [0.35, 0.45, 0], [0.45, 0.9, 0.5], '241f2c'], ['round', [0, 1.6, 0], [1.7, 1.5, 1.2], '3b2f3f'], ['round', [0, 2.45, 0.15], [0.7, 0.6, 0.7], '2e2533'], ['cone', [-0.35, 2.9, 0.1], [0.2, 0.5, 0.2], 'd8cfc0'], ['cone', [0.35, 2.9, 0.1], [0.2, 0.5, 0.2], 'd8cfc0'], ['cube', [0, 2.45, 0.5], [0.4, 0.08, 0.06], 'ff5a4f', glow]]);
model('king', [['taper', [0, 1.5, 0], [2.2, 3, 1.6], '1c1626'], ['round', [0, 3.4, 0], [1, 0.95, 1], '2a2136'], ['cube', [0, 3.45, 0.5], [0.6, 0.1, 0.06], 'c77dff', glow], ['pole', [0, 3.95, 0], [0.9, 0.18, 0.9], 'e0b040'], ['gem', [0, 4.3, 0], [0.3, 0.5, 0.3], 'c77dff', glow], ['gem', [-0.4, 4.2, 0], [0.2, 0.35, 0.2], 'e0b040'], ['gem', [0.4, 4.2, 0], [0.2, 0.35, 0.2], 'e0b040'], ['pole', [1.3, 1.8, 0.2], [0.12, 3.6, 0.12], '3a304a'], ['gem', [1.3, 3.8, 0.2], [0.4, 0.6, 0.4], 'c77dff', glow]]);

model('lantern', [['pole', [0, 0.25, 0], [2.2, 0.5, 2.2], '6b6672'], ['pole', [0, 1.6, 0], [0.3, 2.2, 0.3], '3b3442'], ['cube', [0, 3.2, 0], [1, 1.2, 1], '2a2433'], ['gem', [0, 3.2, 0], [0.8, 1, 0.8], 'ffc65e', glow], ['cone', [0, 4.1, 0], [1.4, 0.6, 1.4], '3b3442']]);
model('pine', [['pole', [0, 0.6, 0], [0.3, 1.2, 0.3], '5a3f2a'], ['cone', [0, 2, 0], [1.9, 2.2, 1.9], '2f5a3c'], ['cone', [0, 3.2, 0], [1.3, 1.8, 1.3], '3a6e47']]);
model('rock', [['round', [0, 0.3, 0], [1.2, 0.8, 1], '77737f'], ['round', [0.4, 0.2, 0.3], [0.7, 0.5, 0.6], '66626e']]);
model('tuft', [['cone', [0, 0.15, 0], [0.12, 0.3, 0.12], '7fa05a', { ink: false }], ['cone', [0.1, 0.11, 0.05], [0.1, 0.22, 0.1], '6f8a4f', { ink: false }]]);
model('post', [['pole', [0, 0.7, 0], [0.14, 1.4, 0.14], '3b3442'], ['gem', [0, 1.55, 0], [0.3, 0.4, 0.3], 'ffc65e', glow]]);

// ---- Sounds: 16-bit mono WAV. A note is [start, length, from Hz, to Hz, loudness],
// a sine with a little octave that fades to nothing.
const RATE = 11025;
function clip(id, notes) {
  const samples = Math.round(RATE * Math.max(...notes.map(([start, length]) => start + length)));
  const wav = Buffer.alloc(44 + 2 * samples);
  wav.write('RIFF'); wav.writeUInt32LE(wav.length - 8, 4); wav.write('WAVEfmt ', 8); wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20); wav.writeUInt16LE(1, 22); wav.writeUInt32LE(RATE, 24); wav.writeUInt32LE(RATE * 2, 28); wav.writeUInt16LE(2, 32); wav.writeUInt16LE(16, 34);
  wav.write('data', 36); wav.writeUInt32LE(2 * samples, 40);
  for (let i = 0; i < samples; i++) {
    let v = 0;
    for (const [start, length, from, to, loud] of notes) {
      const u = (i / RATE - start) / length;
      if (u < 0 || u >= 1) continue;
      const phase = 2 * Math.PI * length * (from * u + (to - from) * u * u / 2);
      v += loud * Math.min(1, u * length / 0.005) * (1 - u) ** 2 * (Math.sin(phase) + 0.3 * Math.sin(2 * phase));
    }
    wav.writeInt16LE(Math.round(clamp(v, -1, 1) * 32767), 44 + 2 * i);
  }
  writeFileSync(new URL(`audio/${id}.wav`, root), wav);
}
const tune = (notes, gap, length, loud) => notes.map((hz, i) => [i * gap, length, hz, hz, loud]);
const [A3, D4, F4, G4, A4, C5, D5, E5, G5, C6] = [220, 294, 349, 392, 440, 523, 587, 659, 784, 1047];
clip('place', tune([C5, G5], 0.07, 0.18, 0.35));
clip('upgrade', tune([C5, E5, G5, C6], 0.06, 0.25, 0.25));
clip('retreat', tune([G5, C5], 0.07, 0.18, 0.3));
clip('hit', [[0, 0.08, 240, 120, 0.25]]);
clip('splash', [[0, 0.25, 180, 80, 0.3], [0, 0.22, 330, 880, 0.12]]);
clip('kill', [[0, 0.16, 700, 260, 0.25]]);
clip('wave', [[0, 0.4, G4 / 2, G4 / 2, 0.4], [0.28, 0.6, D5 / 2, D5 / 2, 0.4]]);
clip('life', [[0, 0.45, 233, 110, 0.4], [0, 0.45, 277, 131, 0.25]]);
clip('won', [...tune([C5, E5, G5], 0.12, 0.3, 0.3), [0.36, 0.9, C6, C6, 0.25], [0.36, 0.9, G5, G5, 0.15], [0.36, 0.9, E5, E5, 0.15]]);
clip('lost', [...tune([A4, F4, D4], 0.25, 0.4, 0.3), [0.75, 0.7, A3, A3, 0.35]]);
