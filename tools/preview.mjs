// Run with: node tools/preview.mjs > preview.svg
// A top-down sketch of the map from the generated file. Tree positions are only
// illustrative: the game scatters its own.
import { readFileSync } from 'node:fs';
import { PATHS, GROUND, HIGH, LIMIT } from './build.mjs';

const map = JSON.parse(readFileSync(new URL('../maps/pass.json', import.meta.url), 'utf8'));
const S = 16, px = v => (v + LIMIT) * S, N = map.terrain.length, cell = 2 * LIMIT / (N - 1);
const mix = (a, b, t) => [0, 2, 4].map(i => Math.round(parseInt(a.slice(i, i + 2), 16) * (1 - t) + parseInt(b.slice(i, i + 2), 16) * t).toString(16).padStart(2, '0')).join('');
let svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${48 * S}" height="${48 * S + 60}" font-family="Segoe UI, sans-serif"><rect width="100%" height="100%" fill="#10142b"/>`;
for (let r = 0; r < N - 1; r++) for (let c = 0; c < N - 1; c++) {
  const h = (map.terrain[r][c] + map.terrain[r][c + 1] + map.terrain[r + 1][c] + map.terrain[r + 1][c + 1]) / 4;
  const slope = map.terrain[r][c] - map.terrain[r + 1][c + 1]; // light from the north-west
  const base = h < 0.3 ? '8a7a5c' : mix('4f6f4a', '9fb07a', Math.min(1, h / 6));
  svg += `<rect x="${c * cell * S}" y="${r * cell * S}" width="${cell * S + 0.5}" height="${cell * S + 0.5}" fill="#${mix(base, slope > 0 ? 'ffffff' : '000000', Math.min(0.35, Math.abs(slope) * 0.16))}"/>`;
}
let seed = 11; const rnd = () => (seed = seed * 48271 % 2147483647) / 2147483647;
const blocked = (x, z) => map.scenery[0].exclude.some(([a, b, c, d]) => x >= a && x <= c && z >= b && z <= d);
for (let i = 0; i < 260; i++) { const x = rnd() * 46 - 23, z = rnd() * 46 - 23; if (!blocked(x, z)) svg += `<circle cx="${px(x)}" cy="${px(z)}" r="${7 + rnd() * 6}" fill="#2f5a3c" stroke="#1d3a26"/>`; }
for (const m of map.terrain_meshes) { const xs = m.vertices.map(v => v[0]), zs = m.vertices.map(v => v[2]); svg += `<rect x="${px(Math.min(...xs))}" y="${px(Math.min(...zs))}" width="${(Math.max(...xs) - Math.min(...xs)) * S}" height="${(Math.max(...zs) - Math.min(...zs)) * S}" fill="#${m.color}" stroke="#2a2433"/>`; }
PATHS.forEach((p, i) => { svg += `<polyline points="${p.map(([x, z]) => `${px(x)},${px(z)}`).join(' ')}" fill="none" stroke="#ff5a4f" stroke-width="2" stroke-dasharray="8 6" opacity="0.8"/><text x="${px(p[0][0]) + 40}" y="20" fill="#fff" font-size="15">Gate ${i + 1}</text>`; });
const tile = ([x, z], color, label) => `<circle cx="${px(x)}" cy="${px(z)}" r="18" fill="${color}" stroke="#10142b" stroke-width="3"/><text x="${px(x)}" y="${px(z) + 5}" text-anchor="middle" font-size="14" font-weight="700" fill="#10142b">${label}</text>`;
GROUND.forEach((s, i) => { svg += tile(s, '#ffb45e', `G${i + 1}`); });
HIGH.forEach((s, i) => { svg += tile(s, '#7fd0ff', `H${i + 1}`); });
svg += `<circle cx="${px(-6)}" cy="${px(18)}" r="30" fill="#ffc65e" opacity="0.35"/><circle cx="${px(-6)}" cy="${px(18)}" r="12" fill="#ffc65e" stroke="#2a2433" stroke-width="3"/><text x="${px(-6) + 20}" y="${px(18) + 30}" fill="#fff" font-size="15">Lantern</text>`;
for (const [x, z] of map.player_spawns) svg += `<circle cx="${px(x)}" cy="${px(z)}" r="3" fill="#fff"/>`;
svg += `<text x="${px(3)}" y="${px(23.4)}" fill="#fff" font-size="15">Players start here</text><text x="${px(-0.5)}" y="${px(9) + 5}" fill="#fff" font-size="13">bridge</text>`;
svg += `<text x="14" y="${48 * S + 26}" fill="#ffb45e" font-size="16">G  lane tiles: Guard, Bulwark (block foes)</text><text x="14" y="${48 * S + 48}" fill="#7fd0ff" font-size="16">H  high ground: Archer, Ember Mage (ranged)</text><text x="430" y="${48 * S + 26}" fill="#ff8a80" font-size="16">- - -  foe routes, merging at G4</text></svg>`;
console.log(svg);
