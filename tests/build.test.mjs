// 1アクション配置、ドラッグの一括配置（四角・1列）、もどす、線路のはみ出し・重なり、走行中の配置、検証モード。
import test from "node:test";
import assert from "node:assert/strict";
import { Builder } from "../src/core/build.js";
import { BUBBLE_MAX, pickBubbles } from "../src/render/bubblePick.js";
import { CONFIG, EventBus, Progress, StationMap, catalog, seeded, setup } from "./helpers.mjs";

function game(opts) {
  const g = setup(opts);
  const b = (g.builder = new Builder({ map: g.map, progress: g.progress }));
  /** (x, z) を左上にした 1 個分の計画。 */
  g.plan = (id, x, z, { f = 0, rot = 0 } = {}) => b.single(id, f, x, z, rot);
  /** 計画して、そのまま置く。 */
  g.put = (...args) => {
    const plan = g.plan(...args);
    assert.equal(plan.ok, true, `${args[0]}: ${plan.reason}`);
    return b.place(plan);
  };
  g.drag = (id, [x0, z0], [x1, z1], { f = 0, rot = 0 } = {}) => b.stroke(id, f, { x: x0, z: z0 }, { x: x1, z: z1 }, rot);
  g.state = () => ({ rows: g.map.serialize().map(String).sort(), coins: g.progress.coins });
  return g;
}
const rails = (map, z) => Array.from({ length: map.grid.width }, (_, x) => (map.floorAt(0, x, z) ? 1 : 0)).join("");
const okCells = (plan) => plan.cells.filter((c) => c.ok).map((c) => [c.x, c.z]);
/** 線路の計画で使う列（x）。幅3マスが必ずそろっていることも確かめる。 */
const columns = (plan) => {
  const xs = okCells(plan).map(([x]) => x);
  assert.equal(xs.length, plan.count * 3);
  return xs.filter((x, i) => xs.indexOf(x) === i);
};

// ---- 1アクション配置 ----

test("1回の操作で置かれ、コインが減る。計画だけでは何も変わらない", () => {
  const { builder, plan, map, progress, state } = game();
  const before = state();
  const p = plan("bench_std", 3, 7, { rot: 1 });
  assert.deepEqual(state(), before);
  const [pl] = builder.place(p);
  assert.equal(map.objectAt(0, 3, 7), pl);
  assert.equal(pl.rot, 1);
  assert.equal(progress.coins, before.coins - 120);
});

test("置けないときは理由が出て、何も変わらない", () => {
  const { builder, plan, progress, state } = game();
  const before = state();
  assert.equal(plan("bench_std", 4, 8).reason, "occupied");
  assert.equal(plan("bench_std", 23, 7).reason, "outside");
  assert.deepEqual(builder.place(plan("bench_std", 4, 8)), []);
  assert.deepEqual(state(), before);
  assert.equal(builder.canUndo, false, "置けなかった操作は、もどすの対象にしない");
  progress.adjustCoins(-progress.coins);
  assert.equal(plan("bench_std", 3, 7).reason, "noCoins");
});

test("はみ出した線路は、マップの中のマスにだけ置かれる", () => {
  const { builder, plan, map, progress } = game();
  const s = plan("rail_straight", -2, 12);
  assert.deepEqual(columns(s), [0, 1]);
  assert.deepEqual([...new Set(s.cells.map((c) => c.z))], [12, 13, 14], "幅は3マス");
  assert.equal(s.cost, 5);
  const coins = progress.coins;
  assert.deepEqual(builder.place(s).map((p) => [p.x, p.len, p.paid]), [[0, 2, 5]]);
  assert.equal(progress.coins, coins - 5);
  for (const z of [12, 13, 14]) assert.ok(rails(map, z).startsWith("1100"));
  assert.ok(rails(map, 11).startsWith("00") && rails(map, 15).startsWith("00"));
  assert.equal(plan("rail_straight", 22, 12).count, 2);
});

test("ある線路と重なる分はとばす。あいたマスが分かれていれば、分けて置く", () => {
  const { plan, put, map } = game();
  put("rail_straight", -3, 12); // x=0 だけ
  assert.deepEqual(columns(plan("rail_straight", -1, 12)), [1, 2]);
  put("rail_straight", -1, 12);
  put("rail_straight", 4, 12);
  assert.deepEqual(columns(plan("rail_straight", 2, 12)), [3]);
  put("rail_straight", 2, 12);
  assert.ok(rails(map, 12).startsWith("111111110"));

  const m = new StationMap(map.grid, catalog);
  m.add("rail_straight", 0, 1, 0, 0, 0, 1);
  assert.deepEqual(m.plan("rail_straight", 0, 0, 0, 0).segments, [{ x: 0, z: 0, len: 1 }, { x: 2, z: 0, len: 2 }]);
});

test("線路の列は、近くの線路とマップのふちに そろう", () => {
  const { plan, put, drag, map } = game();
  assert.equal(plan("rail_straight", 4, 14).z, 13, "手前にはみ出す分は内側へ");
  assert.equal(plan("rail_straight", 4, 15).reason, "outside", "中心がマップの外なら置かない");
  put("rail_straight", 0, 12);
  for (const z of [10, 11, 13]) assert.equal(plan("rail_straight", 4, z).z, 12, `z=${z}`);
  assert.deepEqual(new Set(drag("rail_straight", [4, 15], [9, 15]).cells.map((c) => c.z)), new Set([12, 13, 14]));
  // ずれた列どうしは、端から端まであっても電車は走れない
  const m = new StationMap(map.grid, catalog);
  for (let x = 0; x < 24; x += 4) m.add("rail_straight", 0, x, x < 12 ? 2 : 3, 0, 0);
  assert.equal(m.placements.size, 6);
  assert.deepEqual(m.railRows(), []);
});

test("新しく置けるマスがなければ「もう せんろが あるよ」。床の上には置けない", () => {
  const { plan } = game();
  assert.equal(plan("rail_straight", 4, 4).reason, "railFull");
  assert.equal(plan("rail_straight", -2, 4).reason, "railFull");
  assert.equal(plan("rail_straight", 2, 6).reason, "floorInWay");
});

// ---- 四角の一括配置 ----

test("四角：始点から終点まで床をしきつめる。どの角から始めても同じ", () => {
  for (const [a, b] of [[[2, 11], [5, 13]], [[5, 13], [2, 11]], [[5, 11], [2, 13]]]) {
    const { builder, drag, map, progress } = game();
    const n = map.placements.size, coins = progress.coins;
    const p = drag("floor_normal", a, b);
    assert.equal(p.cells.length, 12);
    assert.equal(p.cost, 0);
    assert.deepEqual([p.cells[0].x, p.cells[0].z], a, "始点から順にならぶ");
    assert.equal(builder.place(p).length, 12);
    assert.equal(map.placements.size, n + 12);
    assert.equal(progress.coins, coins);
    for (let z = 11; z <= 13; z++) for (let x = 2; x <= 5; x++) assert.ok(map.isFloor(0, x, z));
  }
});

test("四角：置けないマスはとばし、マップの外へなぞっても中だけに置く", () => {
  const { builder, drag, map } = game();
  const p = drag("platform_edge", [0, 1], [-5, 5]); // z=2〜4 は線路
  assert.deepEqual(okCells(p), [[0, 1], [0, 5]]);
  assert.equal(p.cells.find((c) => c.z === 4).reason, "railInWay");
  assert.equal(p.cost, 20);
  builder.place(p);
  assert.ok(map.isFloor(0, 0, 1) && map.isFloor(0, 0, 5));
  const same = drag("floor_normal", [2, 6], [6, 7]);
  assert.equal(same.ok, false);
  assert.equal(same.reason, "same");
  assert.equal(drag("floor_normal", [-3, -3], [-1, -1]).reason, "outside");
});

test("四角：ゆかを ホームのはしに置きかえると、もとの分は返金される", () => {
  const { builder, drag, map, progress, state } = game();
  builder.place(drag("platform_edge", [2, 11], [4, 11]));
  const mid = state();
  assert.equal(mid.coins, 270);
  builder.place(drag("floor_normal", [2, 11], [4, 12]));
  assert.equal(progress.coins, 300);
  assert.equal(map.floorAt(0, 3, 11).part, "floor_normal");
  builder.undo();
  assert.deepEqual(state(), mid, "置きかえる前のパーツも戻る");
});

test("コインが足りないときは、始点に近いほうから買える分だけ置く", () => {
  const { builder, drag, progress } = game();
  progress.adjustCoins(35 - progress.coins);
  const p = drag("platform_edge", [7, 12], [2, 12]);
  assert.deepEqual(okCells(p), [[7, 12], [6, 12], [5, 12]]);
  assert.equal(p.cells.at(-1).reason, "noCoins");
  builder.place(p);
  assert.equal(progress.coins, 5);
  assert.equal(drag("platform_edge", [2, 13], [4, 13]).reason, "noCoins");
});

// ---- 1列の一括配置 ----

test("1列：線路は長いほうの軸にそろい、1回で端から端まで引ける", () => {
  const { builder, drag, map, progress, sim } = game();
  const p = drag("rail_straight", [0, 12], [30, 14]);
  assert.equal(p.rot, 0);
  assert.equal(p.count, 24);
  assert.equal(p.cells.length, 72);
  assert.ok(p.cells.every((c) => c.z >= 11 && c.z <= 13 && c.ok));
  assert.equal(p.cost, 60);
  const placed = builder.place(p);
  assert.deepEqual(placed.map((pl) => pl.x), [0, 4, 8, 12, 16, 20]);
  assert.equal(placed.reduce((s, pl) => s + pl.paid, 0), 60);
  assert.equal(progress.coins, 240);
  assert.equal(rails(map, 12), "1".repeat(24));
  sim.mapChanged();
  assert.ok(sim.trains.trains.some((t) => t.z === 12), "つながったので電車が走る");
});

test("1列：ある線路はとばして、あいたところだけにつなぐ", () => {
  const { builder, put, drag, map } = game();
  put("rail_straight", 3, 12);
  const p = drag("rail_straight", [9, 12], [1, 12]);
  assert.deepEqual(columns(p), [9, 8, 7, 2, 1]);
  assert.equal(p.cells.find((c) => c.x === 4).reason, "railFull");
  assert.equal(p.cost, 13);
  const placed = builder.place(p);
  assert.deepEqual(placed.map((pl) => [pl.x, pl.len]), [[1, 2], [7, 3]]);
  assert.equal(placed.reduce((s, pl) => s + pl.paid, 0), 13);
  assert.ok(rails(map, 12).startsWith("0111111111"));
  assert.equal(drag("rail_straight", [1, 12], [9, 12]).reason, "railFull");
});

test("1列：たてにも線路を引ける。セーブでき、電車の路線には数えない", () => {
  const { builder, drag, map, sim } = game();
  const p = drag("rail_straight", [22, 10], [21, 15]);
  assert.equal(p.rot, 1);
  const placed = builder.place(p);
  assert.deepEqual(placed.map((pl) => [pl.x, pl.z, pl.len]), [[21, 10, undefined], [21, 14, 2]]);
  for (let z = 10; z <= 15; z++) assert.ok(map.floorAt(0, 22, z));
  const copy = new StationMap(map.grid, catalog);
  copy.loadPlacements(JSON.parse(JSON.stringify(map.serialize())));
  assert.deepEqual(copy.serialize(), map.serialize());
  builder.place(drag("rail_straight", [0, 12], [23, 12]));
  sim.mapChanged();
  assert.equal(sim.trains.trains.length, 1);
  assert.equal(rails(map, 12), "1".repeat(24));
  assert.ok(!sim.trains.trains.some((t) => t.z === 12), "たて向きが混じった列は走れない");
});

test("1列：さくは列に沿う向きにそろう。床のないマスはとばす", () => {
  const { builder, drag, map } = game();
  const row = drag("fence_rail", [18, 6], [23, 7], { f: 0, rot: 1 });
  assert.equal(row.rot, 0);
  assert.deepEqual(okCells(row), [[18, 6], [19, 6], [20, 6]]);
  assert.equal(row.cells.at(-1).reason, "needFloor");
  assert.equal(row.cost, 30);
  builder.place(row);
  assert.ok(map.isEdgeBlocked(0, 19, 6, 0));
  const col = drag("fence_rail", [2, 6], [2, 8], { rot: 2 });
  assert.equal(col.rot, 3);
  assert.equal(builder.place(col).length, 3);
  assert.ok(map.isEdgeBlocked(0, 2, 7, 3));
  assert.equal(drag("fence_rail", [5, 6], [9, 6], { rot: 2 }).rot, 2, "もう沿っている向きは変えない");
});

// ---- もどす ----

test("もどす：1個でも一括でも、1回で元に戻る。コインも戻る", () => {
  const { builder, put, drag, state, map, progress } = game();
  progress.adjustCoins(1000);
  assert.equal(builder.undo(), null);
  const states = [state()];
  const placeRail = () => { builder.place(drag("rail_straight", [22, 8], [22, 11])); states.push(state()); return [...map.placements.values()].at(-1); };
  put("vending_machine", 5, 8);
  states.push(state());
  builder.place(drag("floor_normal", [2, 11], [9, 14]));
  states.push(state());
  builder.erase(placeRail());
  states.push(state());
  builder.place(drag("fence_rail", [2, 14], [9, 14]));
  while (states.length) {
    assert.ok(builder.undo());
    assert.deepEqual(state(), states.pop());
  }
  assert.equal(builder.canUndo, false);
});

test("もどす：けしたものも戻り、そのあと置いたところまでさかのぼれる", () => {
  const { builder, put, map, state } = game();
  const start = state();
  const [pl] = put("bench_std", 3, 7);
  const placed = state();
  builder.erase(pl);
  assert.deepEqual(state(), start);
  builder.undo();
  assert.deepEqual(state(), placed);
  assert.equal(map.placements.get(pl.id), pl);
  builder.undo();
  assert.deepEqual(state(), start);
});

test("値上げの前から あったパーツは、消しても もとの値段で置き直せる。コインは増えない", () => {
  const { builder, plan, put, map, progress, drag } = game();
  const coins = progress.coins, sign = [...map.placements.values()].find((p) => p.part === "station_sign");
  assert.equal(sign.paid, 0);
  builder.erase(sign);
  assert.deepEqual([progress.coins, plan("station_sign", sign.x, sign.z).cost, progress.credits.station_sign], [coins, 0, [0]]);
  const [again] = put("station_sign", sign.x, sign.z);
  assert.deepEqual([progress.coins, again.paid, plan("station_sign", 3, 7).cost], [coins, 0, 100], "2つめからは、いまの値段");
  // 古い値段（30）で買ったベンチ。2つ分の値段のうち、1つだけが安い
  const old = map.add("bench_std", 0, 3, 7, 0, 30);
  builder.erase(old);
  assert.equal(progress.coins, coins + 30);
  assert.deepEqual([builder.price(catalog.get("bench_std"), 1), builder.price(catalog.get("bench_std"), 2)], [30, 150]);
  // もどすと、安く置ける分も もとにもどる（消す→もどす をくり返しても、ふえない）
  builder.undo();
  assert.deepEqual([progress.coins, progress.credits.bench_std ?? []], [coins, []]);
  builder.erase(map.objectAt(0, 3, 7));
  // セーブにも残る。こわれた値は捨てる
  const copy = new Progress(CONFIG, new EventBus());
  copy.load(JSON.parse(JSON.stringify(progress.serialize())));
  assert.deepEqual(copy.credits.bench_std, [30]);
  copy.load({ credits: { bench_std: [-5, "x", 20, null], rail_jr: 3 } });
  assert.deepEqual(copy.credits, { bench_std: [20] });
  copy.load({ credits: "こわれた" });
  assert.deepEqual(copy.credits, {});
  // 線路は1マスずつ数える。いまの値段で買ったものは おぼえない
  builder.place(drag("rail_straight", [0, 12], [7, 12]));
  const rail = [...map.placements.values()].at(-1);
  builder.erase(rail);
  assert.ok(builder.price(catalog.get("rail_jr"), 4) <= 10);
});

test("もどす：電車が走っている線路でも戻せて、駅は動きつづける", () => {
  const { builder, drag, sim, map, run } = game();
  builder.place(drag("platform_edge", [1, 10], [20, 10]));
  builder.place(drag("rail_straight", [0, 12], [23, 12]));
  sim.mapChanged();
  const train = () => sim.trains.trains.find((t) => t.z === 12);
  for (let i = 0; i < 600 && train().phase !== "stopped"; i++) run(0.1);
  run(3);
  builder.undo();
  sim.mapChanged();
  assert.equal(train(), undefined);
  assert.equal(rails(map, 12), "0".repeat(24));
  run(60);
});

test("もどす：営業中にでたらめに一括配置・削除・取り消しをしても、ずれない", () => {
  for (let seed = 1; seed <= 4; seed++) {
    const { builder, drag, map, sim, progress, run } = game({ seed });
    const rnd = seeded(seed * 31), pick = (n) => Math.floor(rnd() * n);
    progress.setTestMode(true);
    const rows = () => map.serialize().map(String).sort();
    const draggable = catalog.parts.filter((p) => p.drag), stack = [];
    for (let i = 0; i < 60; i++) {
      const r = rnd();
      const before = rows();
      if (r < 0.5) {
        const p = drag(draggable[pick(draggable.length)].id, [pick(24), pick(16)], [pick(24), pick(16)], { f: pick(2), rot: pick(4) });
        if (p.ok) { builder.place(p); stack.push(before); }
      } else if (r < 0.7) {
        const pl = [...map.placements.values()][pick(map.placements.size)];
        if (pl && !sim.eraseBlocker(pl)) { builder.erase(pl); stack.push(before); }
      } else if (stack.length) {
        builder.undo();
        assert.deepEqual(rows(), stack.pop(), `seed ${seed} / ${i}`);
      }
      sim.mapChanged();
      run(0.5);
    }
    const copy = new StationMap(map.grid, catalog);
    copy.loadPlacements(JSON.parse(JSON.stringify(map.serialize())));
    assert.deepEqual(copy.serialize(), map.serialize());
  }
});

// ---- 吹き出し ----

test("バッジは最大 4 個。種類をばらけさせ、同じ種類は 2 個まで", () => {
  const crowd = Array.from({ length: 30 }, (_, i) => ({ id: i, kind: "crowd", on: false }));
  assert.equal(pickBubbles(crowd).size, 2);
  const mixed = [...crowd, { id: 90, kind: "rest" }, { id: 91, kind: "thirst" }, { id: 92, kind: "stairs" }, { id: 93, kind: "thanks" }, { id: 94, kind: "noroute" }];
  const ids = pickBubbles(mixed);
  assert.equal(ids.size, BUBBLE_MAX);
  assert.equal(BUBBLE_MAX, 4);
  assert.ok(ids.has(93));
  crowd[20].on = crowd[25].on = true;
  assert.deepEqual([...pickBubbles(crowd)], [20, 25], "いま出ている人を優先する");
  const near = [{ id: 1, kind: "rest", sx: 0, sy: 0 }, { id: 2, kind: "thirst", sx: 0.05, sy: 0 }, { id: 3, kind: "thirst", sx: 0.5, sy: 0 }, { id: 4, kind: "crowd", sx: 0.52, sy: 0 }];
  assert.deepEqual([...pickBubbles(near, { size: 0.1 })], [4, 2], "重なる人は出さない");
});

// ---- 線路のセーブ、走行中、検証モード ----

test("短い線路もセーブして読み直せる。こわれた長さは捨てる", () => {
  const { put, map } = game();
  put("rail_straight", -2, 12);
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
  const { put, sim } = game();
  for (const x of [-2, 2, 6, 10, 14, 18, 22]) put("rail_straight", x, 12);
  sim.mapChanged();
  assert.ok(sim.trains.trains.some((t) => t.z === 13), "電車は、線路の中心の行を走る");
});

test("電車が入線・停車・発車している間も、パーツを置ける", () => {
  const { put, sim, run, progress } = game();
  progress.adjustCoins(1000);
  const seen = new Set();
  const spots = { arriving: 2, stopped: 3, departing: 5 };
  for (let i = 0; i < 600 && seen.size < 3; i++) {
    run(0.2);
    const { phase } = sim.trains.trains[0];
    if (!(phase in spots) || seen.has(phase)) continue;
    put("station_sign", spots[phase], 7);
    put("rail_straight", 4 * seen.size, 12);
    sim.mapChanged();
    seen.add(phase);
  }
  assert.equal(seen.size, 3);
  run(30);
});

test("停車中にドアの前の床を置きかえても、電車は発車できる", () => {
  const { put, sim, run } = game();
  const train = sim.trains.trains[0];
  for (let i = 0; i < 600 && train.phase !== "stopped"; i++) run(0.1);
  for (const door of train.doors) put("floor_normal", door.x, door.z);
  sim.mapChanged();
  run(30);
  assert.notEqual(train.phase, "stopped");
});

test("電車が走っている線路だけは消せない", () => {
  const { put, sim, map, run } = game();
  const [other] = put("rail_straight", 0, 12);
  sim.mapChanged();
  const onRoute = map.floorAt(0, 0, 4);
  assert.equal(sim.eraseBlocker(onRoute), null);
  const train = sim.trains.trains[0];
  for (let i = 0; i < 600 && train.phase === "away"; i++) run(0.1);
  assert.equal(sim.eraseBlocker(onRoute), "trainHere");
  assert.equal(sim.eraseBlocker(other), null);
});

test("検証モードはコイン 99999 のまま減らず、OFF で元に戻る。もどしても増えない", () => {
  const { builder, put, progress } = game();
  progress.setTestMode(true);
  assert.equal(progress.coins, 99999);
  for (const x of [2, 5]) assert.equal(put("bench_std", x, 7)[0].paid, 0, "ただで置いたものは返金しない");
  assert.equal(progress.coins, 99999);
  assert.equal(progress.serialize().coins, 300, "99999 はセーブしない");
  progress.earn(20);
  progress.adjustCoins(10);
  assert.equal(progress.coins, 99999);
  progress.setTestMode(false);
  assert.equal(progress.coins, 330);
  builder.undo();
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
