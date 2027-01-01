// 仮置き → 調整 → 確定、線路のはみ出し・重なり、走行中の配置、検証モード。
import test from "node:test";
import assert from "node:assert/strict";
import { Builder } from "../src/core/build.js";
import { CONFIG, EventBus, Progress, StationMap, catalog, setup } from "./helpers.mjs";

function game() {
  const g = setup();
  g.builder = new Builder({ map: g.map, progress: g.progress });
  /** (x, z) を左上にして仮置きする。 */
  g.draft = (id, x, z, { f = 0, rot = 0 } = {}) => {
    const [w, d] = rot % 2 ? [...catalog.get(id).size].reverse() : catalog.get(id).size;
    g.builder.start(id, { cx: x + w / 2, cz: z + d / 2, level: f, floor: f }, rot);
    return g.builder.status();
  };
  return g;
}
const rails = (map, z) => Array.from({ length: map.grid.width }, (_, x) => (map.floorAt(0, x, z) ? 1 : 0)).join("");

test("仮置き中はコインも駅も変わらず、確定して初めて置かれる", () => {
  const { builder, draft, map, progress } = game();
  const before = { n: map.placements.size, coins: progress.coins };
  assert.equal(draft("bench_std", 3, 7).ok, true);
  assert.deepEqual({ n: map.placements.size, coins: progress.coins }, before);
  const res = builder.confirm();
  assert.equal(res.ok, true);
  assert.equal(builder.draft, null);
  assert.equal(map.placements.size, before.n + 1);
  assert.equal(progress.coins, before.coins - 30);
});

test("仮置きを1マスずつ動かし、回して、確定する", () => {
  const { builder, draft, map } = game();
  draft("bench_std", 3, 7);
  builder.move(1, 0);
  builder.move(0, -1);
  assert.deepEqual(builder.origin(), { x: 4, z: 6 });
  for (let i = 0; i < 4; i++) assert.equal(builder.rotate(), true);
  assert.deepEqual(builder.origin(), { x: 4, z: 6 }, "ひと回りしても場所はずれない");
  builder.rotate();
  assert.equal(builder.status().rot, 1);
  const [pl] = builder.confirm().placed;
  assert.equal(pl.rot, 1);
  assert.equal(map.objectAt(0, pl.x, pl.z), pl);
});

test("やめると何も置かれない。回せないパーツは回らない", () => {
  const { builder, draft, map } = game();
  const n = map.placements.size;
  draft("rail_straight", 0, 12);
  assert.equal(builder.rotate(), false);
  builder.cancel();
  assert.equal(builder.status(), null);
  assert.equal(builder.confirm(), null);
  assert.equal(map.placements.size, n);
});

test("置けないときは理由が出て、仮置きのまま残る", () => {
  const { builder, draft, progress } = game();
  assert.equal(draft("bench_std", 4, 8).reason, "occupied");
  assert.equal(builder.confirm().ok, false);
  assert.ok(builder.draft);
  assert.equal(draft("bench_std", 23, 7).reason, "outside");
  progress.adjustCoins(-progress.coins);
  assert.equal(draft("bench_std", 3, 7).reason, "noCoins");
});

test("仮置きは、1マスもマップにかからない場所へは動かせない", () => {
  const { builder, draft } = game();
  draft("rail_straight", 0, 12);
  for (let i = 0; i < 40; i++) builder.move(-1, -1);
  assert.deepEqual(builder.origin(), { x: -3, z: 0 });
  for (let i = 0; i < 40; i++) builder.move(1, 1);
  assert.deepEqual(builder.origin(), { x: 23, z: 15 });
});

test("はみ出した線路は、マップの中のマスにだけ置かれる", () => {
  const { builder, draft, map, progress } = game();
  const s = draft("rail_straight", -2, 12);
  assert.equal(s.ok, true);
  assert.deepEqual(s.cells.map((c) => c.x), [0, 1]);
  assert.equal(s.cost, 5);
  const coins = progress.coins;
  const res = builder.confirm();
  assert.deepEqual(res.placed.map((p) => [p.x, p.len, p.paid]), [[0, 2, 5]]);
  assert.equal(progress.coins, coins - 5);
  assert.ok(rails(map, 12).startsWith("1100"));
  assert.equal(draft("rail_straight", 22, 12).cells.length, 2);
});

test("ある線路と重なる分はとばす。あいたマスが分かれていれば、分けて置く", () => {
  const { builder, draft, map } = game();
  draft("rail_straight", -3, 12); // x=0 だけ
  builder.confirm();
  draft("rail_straight", -1, 12); // x=1,2
  assert.deepEqual(builder.status().cells.map((c) => c.x), [1, 2]);
  builder.confirm();
  draft("rail_straight", 4, 12); // x=4..7
  builder.confirm();
  const s = draft("rail_straight", 2, 12); // 2 は線路、3 はあき、4,5 は線路
  assert.deepEqual(s.cells.map((c) => c.x), [3]);
  builder.confirm();
  assert.ok(rails(map, 12).startsWith("111111110"));

  const m = new StationMap(map.grid, catalog);
  m.add("rail_straight", 0, 1, 0, 0, 0, 1);
  assert.deepEqual(m.plan("rail_straight", 0, 0, 0, 0).segments, [{ x: 0, z: 0, len: 1 }, { x: 2, z: 0, len: 2 }]);
});

test("新しく置けるマスがなければ「もう せんろが あるよ」。床の上には置けない", () => {
  const { draft } = game();
  assert.equal(draft("rail_straight", 4, 4).reason, "railFull");
  assert.equal(draft("rail_straight", -2, 4).reason, "railFull");
  assert.equal(draft("rail_straight", 2, 6).reason, "floorInWay");
});

test("短い線路もセーブして読み直せる。こわれた長さは捨てる", () => {
  const { builder, draft, map } = game();
  draft("rail_straight", -2, 12);
  builder.confirm();
  const copy = new StationMap(map.grid, catalog);
  copy.loadPlacements(JSON.parse(JSON.stringify(map.serialize())));
  assert.deepEqual(copy.serialize(), map.serialize());
  for (const len of [0, 4, 9, 1.5, "2", null]) {
    copy.loadPlacements([["rail_straight", 0, 0, 12, 0, 0, len]]);
    assert.equal(copy.placements.size, 0, `len ${len}`);
  }
  copy.loadPlacements([["bench_std", 0, 0, 12, 0, 0, 1]]);
  assert.equal(copy.placements.size, 0);
});

test("短い線路をつないで端から端までそろえると、電車が走る", () => {
  const { builder, draft, sim } = game();
  for (const x of [-2, 2, 6, 10, 14, 18, 22]) {
    draft("rail_straight", x, 12);
    assert.equal(builder.confirm().ok, true, `x=${x}`);
  }
  sim.mapChanged();
  assert.ok(sim.trains.trains.some((t) => t.z === 12));
});

test("電車が入線・停車・発車している間も、パーツを置ける", () => {
  const { builder, draft, sim, run } = game();
  const seen = new Set();
  const spots = { arriving: 2, stopped: 3, departing: 5 };
  for (let i = 0; i < 600 && seen.size < 3; i++) {
    run(0.2);
    const { phase } = sim.trains.trains[0];
    if (!(phase in spots) || seen.has(phase)) continue;
    assert.equal(draft("station_sign", spots[phase], 7).ok, true, phase);
    assert.equal(builder.confirm().ok, true, phase);
    draft("rail_straight", 4 * seen.size, 12);
    assert.equal(builder.confirm().ok, true, `${phase} の線路`);
    sim.mapChanged();
    seen.add(phase);
  }
  assert.equal(seen.size, 3);
  run(30);
});

test("停車中にドアの前の床を置きかえても、電車は発車できる", () => {
  const { builder, draft, sim, run } = game();
  const train = sim.trains.trains[0];
  for (let i = 0; i < 600 && train.phase !== "stopped"; i++) run(0.1);
  for (const door of train.doors) {
    draft("floor_normal", door.x, door.z);
    assert.equal(builder.confirm().ok, true);
  }
  sim.mapChanged();
  run(30);
  assert.notEqual(train.phase, "stopped");
});

test("電車が走っている線路だけは消せない", () => {
  const { builder, draft, sim, map, run } = game();
  draft("rail_straight", 0, 12);
  const [other] = builder.confirm().placed;
  sim.mapChanged();
  const onRoute = map.floorAt(0, 0, 4);
  assert.equal(sim.eraseBlocker(onRoute), null);
  const train = sim.trains.trains[0];
  for (let i = 0; i < 600 && train.phase === "away"; i++) run(0.1);
  assert.equal(sim.eraseBlocker(onRoute), "trainHere");
  assert.equal(sim.eraseBlocker(other), null);
});

test("検証モードはコイン 99999 のまま減らず、OFF で元に戻る", () => {
  const { builder, draft, progress } = game();
  progress.setTestMode(true);
  assert.equal(progress.coins, 99999);
  for (const x of [2, 5]) {
    draft("bench_std", x, 7);
    const res = builder.confirm();
    assert.equal(res.ok, true);
    assert.equal(res.placed[0].paid, 0, "ただで置いたものは返金しない");
  }
  assert.equal(progress.coins, 99999);
  assert.equal(progress.serialize().coins, 300, "99999 はセーブしない");
  progress.earn(20);
  progress.adjustCoins(10);
  assert.equal(progress.coins, 99999);
  progress.setTestMode(false);
  assert.equal(progress.coins, 330);
});

test("検証モードは、読み込みとさいしょからで解除される", () => {
  const progress = new Progress(CONFIG, new EventBus());
  for (const off of [() => progress.reset(), () => progress.load({ coins: 12 })]) {
    progress.setTestMode(true);
    off();
    assert.equal(progress.testMode, false);
    assert.ok(progress.coins < 99999);
  }
});
