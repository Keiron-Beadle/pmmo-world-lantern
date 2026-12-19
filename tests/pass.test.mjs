// Run with: node --test tests/pass.test.mjs
// Runs the real server and client scripts in a mock engine. It checks the rules,
// the balance and the documented limits, but cannot prove the real engine agrees.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { run, toTable, fromTable, Table, pairs, ipairs, math, work } from './luau.mjs';
import { PATHS, GROUND, HIGH, LIMIT, WALL, height } from '../tools/build.mjs';

const root = new URL('../', import.meta.url);
const read = path => readFileSync(new URL(path, root), 'utf8');
const json = path => JSON.parse(read(path));
const world = json('world.json');
const size = f => readFileSync(new URL(f, root)).length;
const bytes = s => Buffer.byteLength(s), ID = /^[A-Za-z0-9_-]{1,64}$/, DT = 1 / 60;
const CLIENT = ['scripts/shared/rules.luau', 'scripts/client/hud.luau'];
const MAX_FOES = +read('scripts/server/pass.luau').match(/MAX_FOES = (\d+)/)[1];

function checkFields(fields, where, most = 12) {
  assert.ok(Object.keys(fields).length <= most, `${where} has ${Object.keys(fields).length} fields`);
  for (const [k, v] of Object.entries(fields)) {
    assert.match(k, ID);
    assert.ok(['boolean', 'number', 'string'].includes(typeof v), `${where}.${k} is ${typeof v}`);
    if (typeof v === 'string') assert.ok(bytes(v) <= 128);
    if (typeof v === 'number') assert.ok(Number.isFinite(v) && Math.abs(v) <= 1e12, `${where}.${k} = ${v}`);
  }
}
function makeHooks() {
  const events = {};
  return {
    table: toTable({ Add(event, id, fn) { (events[event] ??= new Map()).set(id, fn); } }),
    fire(event, ...args) { for (const fn of events[event]?.values() ?? []) { const r = fn(...args); if (r !== undefined) return r; } },
  };
}

class Client {
  constructor() {
    this.hooks = makeHooks(); this.view = toTable({ data: {}, width: 1280, height: 720 }); this.drawn = []; this.bursts = []; this.played = []; this.now = 0;
    const num = (...v) => v.forEach(x => assert.ok(Number.isFinite(x), `bad number ${x}`));
    const color = c => assert.match(c, /^([0-9a-f]{6}|[0-9a-f]{8})$/);
    const draw = toTable({
      rect: (x, y, w, h, c) => { num(x, y, w, h); color(c); this.drawn.push(''); },
      text: (x, y, t, s, c) => { num(x, y, s); assert.equal(typeof t, 'string'); color(c); this.drawn.push(t); },
      billboard: num,
    });
    const audio = toTable({ play: clip => { assert.ok(world.files.includes(`audio/${clip}.wav`), `no clip ${clip}`); assert.ok(this.played.length === 0 || this.now - this.played.at(-1)[0] >= 80, 'two sounds within 80 ms'); this.played.push([this.now, clip]); } });
    const scene = toTable({ burst: (x, y, z, c) => { assert.ok(this.rendering, 'burst outside Render'); num(x, y, z); color(c); this.bursts.push([x, y, z, c]); } });
    const table = toTable({ insert: (list, v) => { if (list.length < 96) { checkFields(fromTable(v), 'record', 48); list.set(list.length + 1, v); } }, clear: list => list.map.clear() });
    const globals = { shared: new Table(), view: this.view, draw, audio, scene, table, ipairs, hook: this.hooks.table, math: toTable(math) };
    this.tokens = CLIENT.reduce((n, f) => n + run(read(f), globals, { client: true }), 0);
  }
  frame(event = 'Draw', arg) { this.drawn = []; this.rendering = event === 'Render'; this.hooks.fire(event, arg); this.rendering = false; return this.drawn.filter(Boolean); }
  // A server message arrives, then a frame is rendered.
  message(ms, name, data) { this.now = ms; this.hooks.fire('Message', name, toTable(data)); this.frame('Render', DT); }
}

class Game {
  constructor(saved = {}) {
    this.tick = 0; this.players = []; this.entities = new Map(); this.hooks = makeHooks(); this.saved = saved; this.most = 0; this.binds = {}; this.sent = []; this.busiest = 0;
    const ecs = toTable({
      now: () => 1797000000, find: id => this.entities.get(id), spawn: id => this.spawn(id),
      query: names => toTable([...this.entities.values()].filter(e => ipairs(names).every(([, n]) => e.data.has(n)))),
      read: k => this.saved[k], save: (k, v) => { assert.ok(Number.isInteger(v)); this.saved[k] = v; },
    });
    // The last 16 messages stay in snapshots for two seconds, so no two-second window may hold more.
    const world = toTable({ send: (name, data) => {
      assert.match(name, ID); const f = fromTable(data); checkFields(f, name);
      this.sent.push(this.tick); assert.ok(this.sent.filter(t => t > this.tick - 120).length <= 16, 'more than 16 messages in two seconds');
      for (const p of this.players) p.client.message(this.tick * 1000 / 60, name, f);
    } });
    const shared = new Table(), input = toTable({ bind: (k, r) => { assert.match(k, /^[1-90BCEFGHIJKLNOPRTUXYZ]$/); assert.ok(!(k in this.binds)); assert.ok(r === undefined || r <= 8); this.binds[k] = r; } });
    run(read(CLIENT[0]), { shared }, { client: true });
    run(read('scripts/server/pass.luau'), { shared, ecs, input, world, hook: this.hooks.table, pairs, ipairs, math: toTable(math) });
    this.hooks.fire('Start');
  }
  spawn(id) {
    assert.match(id, ID); assert.ok(!this.entities.has(id), `${id} spawned twice`);
    const e = toTable({ id }); e.data = new Map();
    const set = (_, name, v) => { const f = fromTable(v ?? new Table()); checkFields(f, name); e.data.set(name, f); assert.ok(e.data.size <= 12); };
    e.set('set', set); e.set('add', set);
    e.set('get', (_, name) => toTable(e.data.get(name)));
    e.set('has', (_, name) => e.data.has(name));
    e.set('remove', (_, name) => { e.data.delete(name); });
    e.set('despawn', () => { assert.ok(this.entities.delete(id), `${id} despawned twice`); });
    this.entities.set(id, e);
    this.most = Math.max(this.most, this.entities.size);
    assert.ok(this.entities.size <= 128, 'more than 128 script entities');
    return e;
  }
  join(name) { const p = { id: this.players.length + 1, name, view: {}, notices: [], client: new Client() }; this.players.push(p); return p; }
  press(p, key, target) {
    if (!(key in this.binds)) return;
    const api = toTable({ id: p.id, name: p.name, notice: (_, text) => { assert.ok(bytes(text) <= 140); p.notices.push(text); } });
    this.hooks.fire('Input', api, key, this.binds[key] ? this.entities.get(target) : undefined);
  }
  step(n = 1) {
    while (n--) {
      this.tick++;
      const snaps = this.players.map(p => toTable({ id: p.id, x: 0, y: 0.9, z: 20, hp: 100 }));
      this.blocked = this.hooks.fire('Step', this.tick, toTable(snaps), new Table());
      this.players.forEach((p, i) => { const s = fromTable(snaps[i]); checkFields(s.view, 'view', 16); p.view = s.view; if (s.notice) { assert.ok(bytes(s.notice) <= 140); p.notices.push(s.notice); } });
      const before = work.n; this.hooks.fire('Update', DT); this.busiest = Math.max(this.busiest, work.n - before);
    }
  }
  seconds(s) { this.step(Math.round(s * 60)); }
  data(id, name) { return this.entities.get(id)?.data.get(name); }
  foes() { return [...this.entities.values()].filter(e => e.data.has('Foe')); }
  get state() { const v = this.players[0].view; return v.playing ? +v.top.match(/Wave (\d+)/)[1] : v.info; }
  get lives() { return +this.players[0].view.lives.match(/\d+/)[0]; }
  get embers() { return +this.players[0].view.embers.match(/\d+/)[0]; }
}

// Plays a whole game. `order` lists [tile, key] in the order to buy them, and lost
// lane units are bought again. Returns the last wave seen and the lives left.
function play(order, until = 12) {
  const g = new Game(), p = g.join('Ana'); g.step(); g.press(p, 'F'); g.step();
  let wave = 0, lives = 10, guard = 0;
  while (p.view.playing && guard++ < 60 * 60 * 30) {
    if (process.env.PASS_LOG && g.state !== wave) console.log(`wave ${g.state}: ${g.lives} lives, ${g.embers} embers`);
    wave = g.state; lives = g.lives;
    if (wave > until) break;
    if (g.tick % 30 === 0) {
      const want = order.find(([id]) => g.data(id, 'Slot').name === '');
      if (want) g.press(p, want[1], want[0]);
    }
    g.step();
    for (const e of g.foes()) { const at = e.data.get('Position'); assert.equal(height(at.x, at.z), 0, `foe off the lane at ${at.x},${at.z}`); }
  }
  return { g, p, wave, lives: p.view.playing ? g.lives : lives, result: p.view.info, most: g.most };
}
const GOOD = [['g4', '2'], ['h4', '3'], ['h3', '3'], ['g5', '1'], ['h5', '4'], ['h6', '3'], ['g3', '1'], ['h2', '3'], ['h9', '3'], ['g6', '2'], ['h7', '4'], ['h1', '3'], ['g7', '1'], ['h8', '4'], ['g2', '1'], ['g9', '1'], ['g8', '2'], ['g1', '1']];

test('the scripted layout matches the generated ground', () => {
  const g = new Game(); assert.equal(g.entities.size, 19);
  const walls = json('maps/pass.json').terrain_meshes.map(m => [0, 1, 2].map(k => [Math.min(...m.vertices.map(v => v[k])), Math.max(...m.vertices.map(v => v[k]))])).filter(([, [y0, y1]]) => y0 === 0 && y1 === WALL);
  const onWall = (x, z) => walls.some(([[x0, x1], [, y1], [z0, z1]]) => x >= x0 && x <= x1 && z >= z0 && z <= z1 && y1 === WALL);
  for (const path of PATHS) for (let i = 0; i < path.length - 1; i++) for (let t = 0; t <= 1; t += 0.05) { const x = path[i][0] + (path[i + 1][0] - path[i][0]) * t, z = path[i][1] + (path[i + 1][1] - path[i][1]) * t; assert.ok(!walls.some(([[x0, x1], , [z0, z1]]) => x > x0 - 1.4 && x < x1 + 1.4 && z > z0 - 1.4 && z < z1 + 1.4), `wall on the lane at ${x},${z}`); }
  GROUND.forEach(([x, z], i) => { assert.deepEqual(g.data(`g${i + 1}`, 'Position'), { x, z, yaw: 0 }); assert.equal(height(x, z), 0); assert.equal(g.data(`g${i + 1}`, 'Model').id, 'slot_ground'); });
  HIGH.forEach(([x, z], i) => { assert.deepEqual(g.data(`h${i + 1}`, 'Position'), { x, z, y: WALL, yaw: 0 }); assert.ok(onWall(x, z), `h${i + 1} is not on a wall`); assert.equal(g.data(`h${i + 1}`, 'Slot').high, true); });
  for (const path of PATHS) for (const [x, z] of path) assert.equal(height(x, z), 0);
  assert.equal(height(-6, 18), 0); assert.deepEqual(g.data('lantern', 'Position'), { x: -6, z: 18 });
});

test('placing, refusing and retreating units', () => {
  const g = new Game(), p = g.join('Ana'); g.step();
  g.press(p, '1', 'g1'); g.step(); assert.equal(g.data('g1', 'Slot').name, '', 'nothing before the game starts');
  g.press(p, 'F'); g.step(); assert.equal(p.view.playing, true); assert.equal(g.embers, 22); assert.equal(g.blocked, true);
  g.press(p, '3', 'g1'); assert.match(p.notices.at(-1), /high ground/);
  g.press(p, '1', 'h1'); assert.match(p.notices.at(-1), /lane/);
  g.press(p, '1', 'g1'); g.press(p, '4', 'h1'); g.step();
  assert.equal(g.embers, 0); assert.deepEqual(g.data('g1', 'Slot'), { high: false, name: 'Guard', hp: '150 / 150', up: '[1]  Upgrade to II for 8' });
  assert.ok(Math.abs(g.data('g1', 'Position').yaw - Math.PI) < 0.01, 'a lane unit faces the gate');
  assert.equal(g.data('g1', 'Model').id, 'guard'); assert.equal(g.data('h1', 'Model').id, 'mage');
  g.press(p, '2', 'g2'); assert.match(p.notices.at(-1), /Not enough embers/);
  g.press(p, 'X', 'g1'); g.step(); assert.equal(g.embers, 4); assert.equal(g.data('g1', 'Model').id, 'slot_ground'); assert.equal(g.data('g1', 'Life'), undefined);
  g.press(p, 'X', 'lantern'); g.press(p, '1', undefined); g.press(p, 'F'); g.step(); assert.equal(g.embers, 4, 'F does nothing mid-game');
  g.seconds(12); const had = g.embers; g.press(p, '2', 'h1'); g.press(p, '3', 'h1'); g.press(p, '4', 'h1'); g.step(); assert.equal(g.embers, had - 14); assert.equal(g.data('h1', 'Slot').name, 'Ember Mage II');
  for (const [text, costs] of [[read(CLIENT[0]).match(/GROUND = "(.*)"/)[1], [8, 12]], [read(CLIENT[0]).match(/HIGH = "(.*)"/)[1], [9, 14]]]) assert.deepEqual(text.match(/\d+/g).filter((_, i) => i % 2).map(Number), costs);
});

test('a bulwark blocks three foes and the fourth walks past', () => {
  const g = new Game(), p = g.join('Ana'); g.step(); g.press(p, 'F'); g.press(p, '2', 'g1'); g.seconds(12);
  let held = 0, before = new Map();
  for (let i = 0; i < 60 * 22; i++) { g.step(); const now = new Map(g.foes().map(e => [e.get('id'), JSON.stringify(e.data.get('Position'))])); held = Math.max(held, [...now].filter(([id, z]) => before.get(id) === z).length); before = now; }
  assert.equal(held, 3, 'a bulwark holds three'); assert.ok(g.foes().some(e => e.data.get('Position').z > -12 || e.data.get('Position').x > -12), 'the rest pass');
  assert.match(g.data('g1', 'Slot').hp, /^\d+ \/ 380$/); assert.ok(g.data('g1', 'Life').share < 1);
});

test('doing nothing loses early, and the record is kept', () => {
  const { g, p, wave, result, most } = play([]);
  assert.ok(wave <= 3, `lost on wave ${wave}`); assert.match(result, /went out/); assert.equal(g.entities.size, 19, 'foes cleaned up'); assert.equal(g.blocked, false);
  assert.match(p.notices.at(-1), /went out on wave/); assert.equal(g.saved.best ?? 0, wave - 1);
  g.seconds(1); assert.deepEqual([...new Set(p.client.played.map(([, clip]) => clip))], ['upgrade', 'wave', 'life', 'lost']);
  assert.ok(p.client.bursts.some(([x, y, z]) => Math.hypot(x + 6, z - 18) < 0.1 && y > 3), 'a burst at the lantern');
  g.press(p, 'F'); g.step(); assert.equal(g.lives, 10); assert.equal(g.state, 1);
  const again = new Game({ best: 7 }); again.join('Bo'); again.step(); assert.match(again.players[0].view.info, /Best: wave 7/); assert.match(again.data('lantern', 'Sign').line2, /wave 7/);
});

test('a sensible defence wins all twelve waves, a thin one does not', () => {
  const good = play(GOOD);
  console.log(`full defence: ${good.result} with ${good.lives} lives, most entities ${good.most}, busiest update ${good.g.busiest} calls and loop turns`);
  assert.match(good.result, /Victory/); assert.equal(good.g.saved.best, 12); assert.ok(good.most > 64 && good.most <= 19 + MAX_FOES, `${good.most} entities`);
  // The guide allows 10,000 interrupt checks per call without saying what one is. Stay far below.
  assert.ok(good.g.busiest < 5000, `${good.g.busiest} calls and loop turns in one update`);
  // Sounds and bursts: every send is checked against the 16-message window as it happens.
  good.g.seconds(1); const c = good.p.client, heard = new Set(c.played.map(([, clip]) => clip)), sent = good.g.sent;
  for (const clip of ['upgrade', 'place', 'wave', 'hit', 'splash', 'kill', 'won']) assert.ok(heard.has(clip), `never heard ${clip}`);
  const window = Math.max(...sent.map(t => sent.filter(u => u > t - 120 && u <= t).length));
  console.log(`effects: ${sent.length} messages, at most ${window} in two seconds, ${c.bursts.length} bursts`);
  assert.ok(window <= 16 && c.bursts.length > sent.length); assert.equal(c.played.at(-1)[1], 'won');
  const thin = play(GOOD.slice(0, 4));
  console.log(`four units only: reached wave ${thin.wave}`);
  assert.match(thin.result, /went out/); assert.ok(thin.wave >= 4 && thin.wave <= 9, `wave ${thin.wave}`);
  const ranged = play(GOOD.filter(([id]) => id[0] === 'h'));
  console.log(`ranged units only: reached wave ${ranged.wave}`);
  assert.match(ranged.result, /went out/);
});

test('the HUD and panels draw what the server sends', () => {
  const g = new Game(), p = g.join('Ana'), c = p.client; g.step();
  const show = () => { c.view.set('data', toTable(p.view)); return c.frame(); };
  assert.ok(show().some(t => /Press F/.test(t)));
  g.press(p, 'F'); g.press(p, '1', 'g1'); g.step();
  const look = id => c.view.set('target', toTable({ id, distance: 4, ...Object.fromEntries(g.entities.get(id).data) }));
  look('g1'); assert.ok(show().some(t => /^\[1\]  Upgrade to II for 8 +\[X\]  Retreat$/.test(t))); assert.ok(show().some(t => /^Guard   150 \/ 150$/.test(t)));
  look('g2'); assert.ok(show().some(t => /Bulwark  12/.test(t)));
  look('h1'); assert.ok(show().some(t => /Ember Mage  14/.test(t))); assert.ok(c.drawn.length <= 64);
  const panel = id => c.frame('DrawWorld', toTable({ id, distance: 4, ...Object.fromEntries(g.entities.get(id).data) }));
  assert.deepEqual(panel('lantern'), ['Wave 1 of 12', 'Lives 10']); assert.equal(panel('g1').length, 0, 'no bar at full health');
  g.seconds(40); c.frame('DrawWorld', toTable({ id: 'x', distance: 4, Foe: { kind: 'husk' }, Life: { share: 0.5, tall: 2 } })); assert.equal(c.drawn.length, 2);
  assert.deepEqual(panel('lantern')[0], 'Wave 1 of 12');
});

test('sixteen players mashing keys never cause an error', () => {
  let seed = 9; const rnd = n => (seed = seed * 48271 % 2147483647) % n;
  const g = new Game(); for (let i = 0; i < 16; i++) g.join(`P${i}`);
  const ids = [...g.entities.keys()];
  for (let i = 0; i < 30000; i++) { g.press(g.players[rnd(16)], '1234XFFE'[rnd(8)], [...ids, 'foe1', 'foe2'][rnd(ids.length + 2)]); g.step(); }
  assert.ok(g.most <= 19 + MAX_FOES);
});

test('package and client stay inside the documented limits', () => {
  const c = new Client();
  assert.ok(c.tokens <= 4096, `${c.tokens} tokens`); assert.ok(bytes(CLIENT.map(read).join('')) <= 16384);
  const disk = ['audio', 'models', 'scripts/server', 'scripts/client', 'scripts/shared'].flatMap(d => readdirSync(new URL(d, root)).map(f => `${d}/${f}`)).concat('hud.json');
  assert.deepEqual([...world.files].sort(), disk.sort());
  const map = json(`maps/${world.entry_map}.json`);
  assert.ok(bytes(read('maps/pass.json')) + world.files.reduce((n, f) => n + size(f), 0) <= 524288);
  assert.ok(world.files.length <= 96 && world.files.every(f => size(f) <= (f.startsWith('models/') ? 131072 : 65536)));
  assert.ok(19 + MAX_FOES <= 128 - 16, 'keep headroom under 128 script entities');
  // Clips: nonempty 16-bit PCM WAV, mono or stereo, 8,000-96,000 Hz.
  for (const f of world.files.filter(f => f.startsWith('audio/'))) {
    const wav = readFileSync(new URL(f, root));
    assert.equal(wav.toString('latin1', 0, 4) + wav.toString('latin1', 8, 16) + wav.toString('latin1', 36, 40), 'RIFFWAVEfmt data', f);
    assert.equal(wav.readUInt32LE(4), wav.length - 8); assert.equal(wav.readUInt32LE(16), 16); assert.equal(wav.readUInt16LE(20), 1, 'PCM');
    const channels = wav.readUInt16LE(22), rate = wav.readUInt32LE(24);
    assert.ok([1, 2].includes(channels) && rate >= 8000 && rate <= 96000); assert.equal(wav.readUInt16LE(34), 16);
    assert.equal(wav.readUInt32LE(28), rate * channels * 2); assert.equal(wav.readUInt16LE(32), channels * 2);
    assert.ok(wav.readUInt32LE(40) > 0 && wav.readUInt32LE(40) === wav.length - 44); assert.equal(wav.readInt16LE(wav.length - 2), 0, 'ends silent');
    let peak = 0; for (let i = 44; i < wav.length; i += 2) peak = Math.max(peak, Math.abs(wav.readInt16LE(i)));
    assert.ok(peak > 3000 && peak < 30000, `${f} peaks at ${peak}`);
  }
  const models = world.files.filter(f => f.startsWith('models/')).map(f => f.slice(7, -5));
  for (const id of models) for (const part of json(`models/${id}.json`)) {
    assert.ok(['cube', 'round', 'plate', 'taper', 'pole', 'cone', 'gem'].includes(part.shape)); assert.match(part.color, /^[0-9a-f]{6}$/);
    part.size.forEach(s => assert.ok(s >= 0.0001 && s <= 30));
    assert.deepEqual(Object.keys(part).filter(k => !['shape', 'position', 'size', 'color', 'glow', 'ink'].includes(k)), []);
  }
  for (const id of read('scripts/server/pass.luau').match(/model = "(\w+)"/g).map(m => m.slice(9, -1)).concat('wisp', 'husk', 'brute', 'king', 'lantern', 'slot_ground', 'slot_high', ...map.scenery.map(s => s.visual))) assert.ok(models.includes(id), id);
  assert.deepEqual(Object.keys(map).sort(), ['environment', 'field_limit', 'ground_color', 'horizon_color', 'player_spawns', 'portals', 'scenery', 'sky_color', 'terrain', 'terrain_meshes']);
  assert.equal(map.field_limit, LIMIT); assert.equal(map.player_spawns.length, world.max_players);
  for (const [x, z] of map.player_spawns) assert.equal(height(x, z), 0);
  assert.ok(map.environment.patches.length <= 16 && map.scenery.length <= 64 && map.scenery.every(s => (s.exclude ?? []).length <= 32));
  for (const mesh of map.terrain_meshes) for (const t of mesh.triangles) assert.ok(t.every(i => mesh.vertices[i]));
  console.log(`client: ${c.tokens} tokens, map ${bytes(read('maps/pass.json'))} bytes`);
});
