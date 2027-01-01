// 駅と街のつなぎ目（歩道・デッキ・外階段）と、そこを通る乗客、車いすの割合。
import test from "node:test";
import assert from "node:assert/strict";
import { CONFIG, assertOutside, seeded, setup } from "./helpers.mjs";

const exitOf = (map, floor = 1) => [...map.placements.values()].find((p) => p.part === "station_exit" && p.floor === floor);
const approach = ({ map, sim }, floor) => sim.outside.approaches.get(exitOf(map, floor)?.id);
/** 新しいお客さんと接客イベントを止める。 */
const quiet = (sim) => { sim.service.plan = []; sim.passengers.updateSpawn = () => {}; };
const runUntil = (sim, done, limit = 60) => {
  for (let t = 0; t < limit; t += 0.05) { if (done()) return t; sim.update(0.05); }
  return assert.fail("時間内に終わらない");
};

test("車いすの人の出る割合が、前（13%）の半分になっている", () => {
  const { types } = CONFIG.passenger;
  assert.ok(Math.abs(types.wheel.weight - 0.065) < 1e-9);
  assert.ok(Math.abs(Object.values(types).reduce((s, t) => s + t.weight, 0) - 1) < 1e-9);
  const { sim } = setup({ seed: 11 });
  let wheel = 0;
  const n = 20000;
  for (let i = 0; i < n; i++) {
    const p = sim.passengers.create("board", { f: 1, x: 18, z: 14 }, false, { x: 0, y: 5, z: 0 });
    if (p.type === "wheel") wheel++;
    sim.passengers.list.pop();
  }
  assert.ok(wheel / n > 0.055 && wheel / n < 0.075, `${wheel / n}`);
});

test("車いすの人が少なくても、バリアフリーの「❗」はかならず出る", () => {
  const { sim } = setup({ seed: 4 });
  const p = sim.service.start("access");
  assert.equal(p.type, "wheel");
  assert.equal(p.state, "ask");
  const quest = sim.service.open(p);
  const r = sim.service.answer(p, quest.answer);
  assert.ok(r.ok && r.needsElevator);
  assert.equal(sim.progress.goal, "elevator");
  assert.equal(p.stuckKind, "stairs", "エレベーターがなければ、階段の前まで行って困る（師匠のヒントが出る）");
});

test("初期駅：2F の出入口から、デッキ・外階段・エレベーターが歩道へつながる", () => {
  const s = setup(), a = approach(s);
  assertOutside(s.map, s.sim);
  assert.equal(a.kind, "deck");
  assert.ok(a.stairs && a.lift);
  assert.deepEqual(a.start, { x: 18, z: 15 }); // 正面（+Z）に接する 2×2
  assert.equal(a.stairs.rect.w * a.stairs.rect.d, 12);
  assert.ok(a.stairs.rect.z >= s.map.grid.depth, "外階段は、歩道の上にある");
});

test("線路がのびるところでは、歩道が切れる。外階段はそこへ着地しない", () => {
  const { map, sim } = setup(), o = sim.outside;
  for (const z of [2, 3, 4]) assert.ok(o.isRing(-1, z) && !o.isSidewalk(-1, z) && !o.isSidewalk(map.grid.width, z));
  assert.ok(o.isSidewalk(-1, 5) && o.isSidewalk(-3, -3) && !o.isRing(-4, 0) && !o.isRing(0, 0));
});

test("昇進でマップが広がると、歩道も外階段も新しい外周へつなぎ直される", () => {
  const s = setup(), { map, sim, progress } = s;
  for (const smiles of [20, 50, 100, 200]) {
    progress.addSmiles(smiles - progress.smiles);
    sim.syncArea();
    const { width, depth } = map.grid, a = approach(s);
    assertOutside(map, sim);
    assert.ok(a?.stairs && a.lift, `${width}x${depth}`);
    assert.ok(!map.grid.inBounds(a.stairs.landing.x, a.stairs.landing.z), "着地は新しい外周の歩道");
    assert.ok(sim.outside.isSidewalk(width + 2, depth + 2) && !sim.outside.isRing(23, 16 - 1));
  }
});

test("外階段の場所に線路や床を置くと、さけてつなぎ直す", () => {
  const s = setup(), { map, sim, progress, place } = s;
  progress.addSmiles(50);
  sim.syncArea();
  const before = sim.outside.signature(exitOf(map).id), { rect } = approach(s).stairs;
  assert.ok(map.grid.inBounds(rect.x, rect.z));
  for (let x = 0; x < map.grid.width; x += 4) place("rail_straight", 0, x, rect.z + 1);
  assert.notEqual(sim.outside.signature(exitOf(map).id), before);
  assert.ok(approach(s).stairs);
  assertOutside(map, sim);
});

test("出入口の正面がふさがっていたら、うら側へつなぐ。どちらもだめなら道はなく、出入口で現れる", () => {
  const s = setup(), { map, sim, place } = s;
  map.remove(exitOf(map).id);
  const pl = place("station_exit", 1, 18, 14, 2); // 正面が駅の中を向いている
  place("fence_rail", 1, 18, 14, 2);
  assert.equal(approach(s).dir, 0);
  place("fence_rail", 1, 18, 14, 0);
  assert.equal(sim.outside.approaches.get(pl.id), undefined);
  const p = sim.passengers.spawnBoarder();
  assert.notEqual(p.state, "enter");
  assert.equal(p.pos.y, 5);
});

test("となり合う出入口は、外階段を一緒に使う", () => {
  const s = setup(), { map, sim, place } = s;
  for (const x of [20, 21]) map.remove([...map.edges.values()].find((e) => e.floor === 1 && e.x === x && e.z === 14 && e.rot === 0).id), map.rebuild();
  const pl = place("station_exit", 1, 20, 14);
  assertOutside(map, sim);
  assert.ok(sim.outside.approaches.get(pl.id).stairs);
  for (const a of sim.outside.approaches.values()) assert.ok(sim.outside.way(a.pid, false, { x: 0, z: 0 }, Math.random).at(-1).y === 0);
});

test("1F の出入口は、地面の高さのまま歩道へつながる", () => {
  const s = setup(), { map, sim, place } = s;
  for (let x = 4; x < 6; x++) for (let z = 10; z < 13; z++) place("floor_normal", 0, x, z);
  const pl = place("station_exit", 0, 4, 12), a = sim.outside.approaches.get(pl.id);
  assert.equal(a.kind, "ground");
  assert.deepEqual(a.path.at(-1), { x: 4, z: 16 });
  assertOutside(map, sim);
  for (const noStairs of [false, true]) {
    const way = sim.outside.way(pl.id, noStairs, { x: 0, z: 0 }, seeded(1));
    assert.ok(way.length >= 2 && way.every((p) => p.y === 0));
  }
});

/** その人がいまどこにいるか。 */
const placeOf = ({ map, sim }, p) => {
  const c = map.grid.cellAt(p.pos.x, p.pos.z), a = approach({ map, sim });
  const inside = (r) => c.x >= r.x && c.x < r.x + r.w && c.z >= r.z && c.z < r.z + r.d;
  if (inside(a.stairs.rect)) return "stairs";
  if (a.lift && inside(a.lift.rect)) return "lift";
  if (p.pos.y > 4.99) return inside({ ...exitOf(map), w: 2, d: 1 }) ? "exit" : sim.outside.deck.has(`${c.x},${c.z}`) ? "deck" : `宙 ${c.x},${c.z}`;
  return p.pos.y < 0.01 && sim.outside.isSidewalk(c.x, c.z) ? "street" : `宙 ${c.x},${c.z},${p.pos.y.toFixed(2)}`;
};
const trail = (s, p, state) => {
  const seen = [];
  runUntil(s.sim, () => {
    if (p.state !== state) return true;
    const at = placeOf(s, p);
    if (seen.at(-1) !== at) seen.push(at);
    return false;
  });
  return seen;
};
const boarder = (s, type) => {
  for (let i = 0; i < 500; i++) {
    const p = s.sim.passengers.spawnBoarder();
    if (p.type === type) return p;
    s.sim.passengers.remove(p);
  }
  return assert.fail(type);
};

test("乗る人は 歩道 → 外階段 → デッキ → 出入口 と歩いてくる", () => {
  for (let seed = 1; seed <= 8; seed++) {
    const s = setup({ seed });
    quiet(s.sim);
    const p = boarder(s, seed % 2 ? "normal" : "elder");
    assert.equal(p.state, "enter");
    assert.deepEqual(trail(s, p, "enter"), ["street", "stairs", "deck", "exit"]);
    assert.ok(p.state === "walk" && p.goal, `着いたら、駅の中へ進む: seed ${seed} ${p.state} ${p.type} ${p.stuckKind}`);
  }
});

test("車いすの人は外階段を通らず、街側のエレベーターで上がる", () => {
  const s = setup({ seed: 5 });
  quiet(s.sim);
  assert.deepEqual(trail(s, boarder(s, "wheel"), "enter"), ["street", "lift", "deck", "exit"]);
});

test("おりた人は 出入口 → デッキ → 外階段 → 歩道 と帰って、歩道で見えなくなる", () => {
  const s = setup({ seed: 6 });
  quiet(s.sim);
  let p = null;
  runUntil(s.sim, () => (p = s.sim.passengers.list.find((q) => q.state === "depart" && q.type !== "wheel")), 120);
  assert.deepEqual(trail(s, p, "depart"), ["exit", "deck", "stairs", "street"]);
  assert.equal(p.state, "leave");
  runUntil(s.sim, () => p.gone, 3);
});

test("歩いている途中で道が変わっても、宙に浮いたまま残らない", () => {
  const s = setup({ seed: 7 }), { map, sim, progress } = s;
  quiet(sim);
  const p = boarder(s, "normal");
  runUntil(sim, () => placeOf(s, p) === "stairs");
  progress.addSmiles(50); // 昇進で外周が動く
  sim.syncArea();
  assert.ok(["street", "stairs", "deck"].includes(placeOf(s, p)), placeOf(s, p));
  assert.deepEqual(trail(s, p, "enter").slice(-2), ["deck", "exit"]);
  assert.ok(p.pos.y === 5 && p.state === "walk");
  const q = boarder(s, "normal");
  map.remove(exitOf(map).id);
  sim.mapChanged();
  assert.equal(q.state, "leave");
});
