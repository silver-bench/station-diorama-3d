// ドラッグの一括削除と、昇進でのマップ拡張・古いセーブの読み込み。
import test from "node:test";
import assert from "node:assert/strict";
import { Builder } from "../src/core/build.js";
import { restoreMap } from "../src/core/save.js";
import { decodeSave, encodeSave } from "../src/core/transfer.js";
import { Grid } from "../src/core/world/grid.js";
import { placementCenter } from "../src/core/world/grid.js";
import { CONFIG, EventBus, Progress, StationMap, catalog, preset, seeded, setup } from "./helpers.mjs";

function game(opts) {
  const g = setup(opts);
  g.builder = new Builder(g);
  g.plan = (a, b, f = 0) => g.builder.eraseStroke(f, { x: a[0], z: a[1] }, { x: b[0], z: b[1] }, { isProtected: (pl) => g.sim.isRouteRail(pl) });
  g.state = () => ({ rows: g.map.serialize().map(String).sort(), coins: g.progress.coins });
  return g;
}
const freshMap = () => new StationMap(new Grid(CONFIG.map, CONFIG.floors, CONFIG.floorHeight), catalog);
const positions = (map) => new Map([...map.placements.values()].map((pl) => [`${pl.part},${pl.floor},${pl.x},${pl.z},${pl.rot}`, placementCenter(map.grid, map.part(pl), pl)]));

// ---- 一括削除 ----

test("四角の中の床・物・てすりがまとめて消え、1回のもどすで全部戻る", () => {
  const { builder, plan, map, state, progress } = game();
  builder.place(builder.single("bench_std", 0, 6, 7, 0));
  const before = state();
  const p = plan([7, 9], [3, 6]); // 逆向きになぞっても同じ
  assert.deepEqual(state(), before, "計画だけでは変わらない");
  assert.equal(p.cells.length, 20);
  assert.deepEqual(p.targets.map((t) => t.part).sort().filter((v, i, a) => a.indexOf(v) === i), ["bench_std", "fence_rail", "floor_normal", "station_sign"]);
  assert.equal(p.refund, 120);
  builder.eraseAll(p);
  assert.equal(progress.coins, before.coins + 120);
  for (let z = 6; z <= 9; z++) for (let x = 3; x <= 7; x++) assert.equal(map.floorAt(0, x, z) ?? map.objectAt(0, x, z), null);
  builder.undo();
  assert.deepEqual(state(), before);
  const copy = new StationMap(map.grid, catalog);
  copy.loadPlacements(map.serialize());
  assert.equal(copy.placements.size, map.placements.size);
});

test("電車の通り道の線路は、電車がいない間もとばす。つながっていない線路は消える", () => {
  const { builder, plan, map, sim } = game();
  builder.place(builder.single("rail_straight", 0, 21, 5, 1));
  sim.mapChanged();
  const p = plan([0, 0], [23, 5]);
  assert.equal(p.kept.length, 6);
  assert.ok(p.kept.every((pl) => pl.z === 2));
  assert.ok(p.targets.some((pl) => pl.part === "rail_jr" && pl.rot === 1));
  builder.eraseAll(p);
  sim.mapChanged();
  assert.equal(sim.trains.trains.length, 1, "電車はそのまま走れる");
  assert.equal(map.floorAt(0, 22, 7), null);
  assert.equal(map.floorAt(0, 5, 5), null);
  assert.equal(plan([0, 4], [23, 4]).reason, "routeRail");
  assert.equal(plan([0, 12], [3, 14]).reason, "nothing");
  builder.eraseAll(plan([0, 4], [23, 4]));
  assert.equal(builder.history.length, 2, "何も消さなかった操作は、もどすに入れない");
});

test("マップの外までなぞってもこわれない。2F からは階段も消える", () => {
  const { builder, plan, map, state } = game();
  const before = state();
  const p = plan([-9, -9], [60, 60], 1);
  builder.eraseAll(p);
  assert.ok(![...map.placements.values()].some((pl) => pl.floor === 1 || pl.part === "stairs_std"));
  builder.undo();
  assert.deepEqual(state(), before);
});

test("営業中にでたらめに一括削除・もどすをくり返しても、ずれない", () => {
  for (let seed = 1; seed <= 3; seed++) {
    const { builder, plan, map, sim, run, state } = game({ seed });
    const rnd = seeded(seed * 13), pick = (n) => Math.floor(rnd() * n);
    for (let i = 0; i < 40; i++) {
      const before = state().rows;
      const x = pick(24), z = pick(16);
      const p = plan([x, z], [x + pick(8), z + pick(6)], pick(2));
      builder.eraseAll(p);
      sim.mapChanged();
      run(1);
      const copy = new StationMap(map.grid, catalog);
      copy.loadPlacements(map.serialize());
      assert.equal(copy.placements.size, map.placements.size, "床のない物が残っていない");
      if (p.ok && rnd() < 0.8) { builder.undo(); assert.deepEqual(state().rows, before); }
      sim.mapChanged();
      run(1);
    }
  }
});

// ---- マップ拡張 ----

test("階級ごとの広さ", () => {
  const progress = new Progress(CONFIG, new EventBus());
  const sizes = [0, 20, 50, 100, 200].map((smiles) => { progress.load({ smiles }); return [progress.area.width, progress.area.depth]; });
  assert.deepEqual(sizes, [[24, 16], [32, 16], [32, 24], [36, 24], [40, 28]]);
  assert.equal(progress.nextArea, null);
});

test("昇進すると右と手前に広がり、いまある駅は 1mm も動かない", () => {
  const { map, sim, progress, bus, run } = setup();
  let opened = 0;
  bus.on("area:open", () => opened++);
  const before = positions(map);
  assert.equal(map.check("floor_normal", 0, 30, 3, 0).reason, "outside");
  for (const [smiles, w, d] of [[20, 32, 16], [30, 32, 24], [50, 36, 24], [100, 40, 28]]) {
    progress.addSmiles(smiles);
    run(0.1);
    assert.deepEqual([map.grid.width, map.grid.depth], [w, d]);
    const after = positions(map);
    for (const [k, c] of before) assert.deepEqual(after.get(k), c, k);
  }
  assert.equal(opened, 4);
  assert.ok(map.check("floor_normal", 0, 39, 27, 0).ok);
  assert.equal(map.check("floor_normal", 0, 40, 27, 0).reason, "outside");
  assert.equal(sim.trains.trains.length, 1);
});

test("広がっても電車は来つづける。走っている途中に広がってもよい", () => {
  const { map, sim, progress, run, log } = setup({ autoDay: false });
  const train = sim.trains.trains[0];
  for (let i = 0; i < 600 && train.phase !== "stopped"; i++) run(0.1);
  progress.addSmiles(20);
  run(0.1);
  assert.equal(sim.trains.trains[0], train);
  for (let x = 0; x < 32; x++) assert.equal(map.floorAt(0, x, 4)?.part, "rail_jr");
  for (let i = 0; i < 300 && !log.dayEnd; i++) run(1);
  assert.equal(log.dayEnd, 1);
});

test("はなれたホームを足しても、電車はホームのあるところに止まる", () => {
  const { map, sim, progress, run } = setup();
  progress.addSmiles(200);
  run(0.1);
  for (let x = 32; x < 40; x++) map.add("platform_edge", 0, x, 5, 2, 0);
  sim.mapChanged();
  assert.equal(sim.trains.trains[0].doors.length, 4);
});

test("古いセーブ（24×16、area なし）は、昇進していればその場で広がり、線路ものびる", () => {
  const old = freshMap();
  old.loadPreset(preset);
  const before = positions(old);
  for (const [smiles, w, d] of [[5, 24, 16], [60, 32, 24], [250, 40, 28]]) {
    const saved = JSON.parse(JSON.stringify({ placements: old.serialize(), progress: { coins: 10, smiles, day: 9, trains: 2 }, muted: false }));
    const progress = new Progress(CONFIG, new EventBus()), map = freshMap();
    progress.load(saved.progress);
    restoreMap(map, progress, saved);
    assert.deepEqual([map.grid.width, map.grid.depth], [w, d]);
    assert.deepEqual(map.railRows(), [{ f: 0, z: 3, line: "rail_jr" }]);
    const after = positions(map);
    for (const [k, c] of before) assert.deepEqual(after.get(k), c, k);
  }
});

test("新しいセーブは、広さごと同じ駅に戻る。わざと消した線路を勝手に足さない", () => {
  const { map, sim, progress, run } = setup();
  progress.addSmiles(20);
  run(0.1);
  map.add("floor_normal", 0, 31, 15, 0, 0);
  map.remove(map.floorAt(0, 30, 4).id);
  sim.mapChanged();
  const data = decodeSave(encodeSave({ placements: map.serialize(), progress: progress.serialize(), area: [32, 16], daily: { date: "2027-01-01" }, muted: false }));
  assert.deepEqual(data.area, [32, 16]);
  assert.equal(data.daily.date, "2027-01-01");
  const copy = freshMap();
  restoreMap(copy, progress, data);
  assert.deepEqual(copy.serialize(), map.serialize());
});

test("広さの記録がこわれていても、駅は欠けない", () => {
  const { map, progress, run } = setup();
  progress.addSmiles(20);
  run(0.1);
  map.add("floor_normal", 0, 31, 15, 0, 0);
  for (const area of [null, "x", [9999, 9999], [32], {}]) {
    const copy = freshMap();
    restoreMap(copy, progress, { placements: map.serialize(), area });
    assert.deepEqual(copy.serialize(), map.serialize());
  }
});
