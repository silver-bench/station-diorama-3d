// 路線4系統と車両、3F、駅のまわりの街（3つの帯）。
import test from "node:test";
import assert from "node:assert/strict";
import { Builder } from "../src/core/build.js";
import { Fleet } from "../src/core/fleet.js";
import { CARS } from "../src/core/sim/traffic.js";
import { CONFIG, StationMap, assertOutside, catalog, newFleet, seeded, setup, step, trainsJson } from "./helpers.mjs";
import { Grid } from "../src/core/world/grid.js";
import { tramPoint } from "../src/core/world/linePath.js";
import { planSupports } from "../src/core/world/supports.js";
import { buildingHeight, overlaps } from "../src/core/world/town.js";

const LINES = ["rail_jr", "rail_tobu", "rail_lrt", "rail_shinkansen"];
const layRail = (map, id, f, z) => { for (let x = 0; x < map.grid.width; x += 4) assert.ok(map.add(id, f, x, z - 1, 0, 0), `${id} ${x}`); };
/** 昇進した駅。 */
function ranked(rank, seed = 1, autoDay = true) {
  const s = setup({ seed, autoDay });
  s.progress.addSmiles(CONFIG.ranks[rank].min);
  s.sim.syncArea();
  s.sim.mapChanged();
  return s;
}

test("4系統の線路：幅3マス。階と解禁の階級が決まっている", () => {
  assert.deepEqual(catalog.rails.map((p) => p.id), LINES);
  for (const p of catalog.rails) assert.deepEqual([p.size, p.yOffset], [[4, 3], -1]);
  const { map, progress } = setup();
  progress.adjustCoins(1000);
  const reason = (id, f) => new Builder({ map, progress }).single(id, f, 0, 10, 0).reason;
  assert.deepEqual([reason("rail_lrt", 0), reason("rail_shinkansen", 2), reason("rail_jr", 0), reason("floor_normal", 2)], ["lockedPart", "lockedPart", null, "lockedFloor"]);
  progress.addSmiles(50);
  assert.deepEqual([reason("rail_lrt", 0), reason("rail_shinkansen", 2)], [null, "lockedPart"]);
  progress.addSmiles(50);
  assert.deepEqual([reason("rail_shinkansen", 2), reason("floor_normal", 2)], [null, null]);
  assert.equal(map.check("rail_shinkansen", 0, 0, 10, 0).reason, "wrongFloor");
  assert.equal(map.check("rail_jr", 2, 0, 10, 0).reason, "wrongFloor");
  assert.ok(map.check("rail_shinkansen", 2, 0, 10, 0).ok);
  assert.deepEqual([catalog.get("rail_lrt").unlock, catalog.get("rail_shinkansen").unlock], [2, 3]);
});

test("前の rail_straight は rail_jr として読む。セーブし直すと新しい名前になる", () => {
  const map = new StationMap(new Grid(CONFIG.map, CONFIG.floors, CONFIG.floorHeight), catalog);
  map.loadPlacements([["rail_straight", 0, 0, 2, 0, 10], ["rail_straight", 0, 4, 2, 0, 5, 2]]);
  assert.deepEqual(map.serialize(), [["rail_jr", 0, 0, 2, 0, 10], ["rail_jr", 0, 4, 2, 0, 5, 2]]);
});

test("車両カタログ：すべて読めて、どの路線にも2種類以上。壊れた行は飛ばす", () => {
  const fleet = newFleet();
  assert.equal(fleet.trains.length, trainsJson.trains.length);
  for (const l of LINES) assert.ok(fleet.of(l).length >= 2, l);
  for (const t of fleet.trains) assert.ok("modelPath" in t && t.name);
  const warn = console.warn;
  console.warn = () => {};
  const bad = new Fleet({ trains: [null, {}, { id: "x", line: "nope" }, { ...trainsJson.trains[0], cars: 99 }, trainsJson.trains[0], trainsJson.trains[0]] }, LINES, CONFIG.train);
  console.warn = warn;
  assert.equal(bad.trains.length, 1);
  assert.ok(new Fleet(null, LINES, CONFIG.train).current("rail_jr").cars > 0);
});

test("車両の切りかえ：ちがう路線の車両は選べない。走っている電車は、出てから替わる。セーブで戻る", () => {
  const { sim, run } = setup(), { fleet, trains } = sim;
  const [a, b] = fleet.of("rail_jr");
  run(CONFIG.train.firstWait + 1);
  const t = trains.trains[0];
  assert.equal(t.phase, "arriving");
  assert.equal(fleet.choose("rail_jr", fleet.of("rail_lrt")[0].id), false);
  assert.ok(fleet.choose("rail_jr", b.id));
  trains.refresh();
  assert.equal(t.spec, a);
  for (let i = 0; i < 60 && t.phase !== "away"; i++) run(1);
  assert.equal(t.spec, b);
  const again = newFleet();
  again.load(JSON.parse(JSON.stringify(fleet.serialize())));
  assert.equal(again.current("rail_jr").id, b.id);
  for (const old of [undefined, null, 3, { rail_jr: "nope", __proto__: null }]) { again.load(old); assert.equal(again.current("rail_jr"), again.of("rail_jr")[0]); }
});

test("どの車両でも、ドアはマスの中心にそろう。駅からはみ出さない", () => {
  for (const spec of newFleet().trains) {
    const s = ranked(4), { map, sim } = s;
    const f = catalog.get(spec.line).floors?.[0] ?? 0, z = f ? 12 : 20;
    for (let x = 0; x < map.grid.width; x++) for (let dz = -2; dz <= 2; dz++) { const pl = map.floorAt(f, x, z + dz); if (pl) map.remove(pl.id); }
    layRail(map, spec.line, f, z);
    for (let x = 4; x < 36; x++) map.add("platform_edge", f, x, z + 2, 2, 0);
    sim.fleet.choose(spec.line, spec.id);
    sim.mapChanged();
    const t = sim.trains.trains.find((o) => o.z === z && o.f === f), half = (spec.cars * spec.carLength) / 2;
    assert.equal(t.doors.length, spec.cars * spec.doorOffsets.length, spec.id);
    for (const d of t.doors) {
      const car = t.stopX - half + spec.carLength * (d.car + 0.5);
      assert.ok(spec.doorOffsets.some((o) => Math.abs(car + o - map.grid.worldX(d.x)) < 1e-6), `${spec.id}: ドアとマスがずれる`);
    }
    assert.ok(t.stopX - half >= -map.grid.originX && t.stopX + half <= map.grid.width - map.grid.originX);
  }
});

test("ちがう路線をまぜてつなぐと、電車は来ず、助言が出る", () => {
  const { map, sim } = setup();
  const first = map.byBehavior("rail")[0];
  map.remove(first.id);
  map.add("rail_tobu", 0, first.x, first.z, 0, 0);
  sim.mapChanged();
  assert.equal(sim.trains.trains.length, 0);
  assert.ok(sim.problems().includes("rail_mixed"));
});

/** 3F に新幹線のホームを作り、2F と階段・エレベーターでつなぐ。 */
function thirdFloor(s) {
  const { map, sim } = s;
  layRail(map, "rail_shinkansen", 2, 20);
  for (let x = 2; x < 34; x++) { map.add("platform_edge", 2, x, 18, 0, 0); for (const z of [12, 13, 14, 15, 16, 17]) map.add("floor_normal", 2, x, z, 0, 0); }
  for (let x = 2; x < 34; x++) for (let z = 12; z < 18; z++) if (!map.floorAt(1, x, z) && !map.objectAt(1, x, z)) map.add("floor_normal", 1, x, z, 0, 0);
  sim.mapChanged();
}

test("3F：高さは 10m。えきちょうから使え、検証モードでもすぐ使える", () => {
  const { map, progress } = setup();
  assert.equal(map.grid.floorY(2), 10);
  assert.equal(map.openTop(), 1);
  progress.addSmiles(100);
  assert.equal(map.openTop(), 2);
  const t = setup();
  t.progress.testMode = true;
  assert.equal(t.map.openTop(), 2);
  assert.equal(t.map.normalizeFloor(catalog.get("stairs_std"), 2), 1);
});

test("3F：2F と階段・エレベーターで行き来できる。車いすの人はエレベーターだけ", () => {
  const s = ranked(3), { map, sim } = s;
  thirdFloor(s);
  const up = { f: 2, x: 6, z: 17, paid: true };
  // 階段は、2F のあいている床から 3F の床へ
  let stairs = null;
  for (let z = 12; z < 17 && !stairs; z++) for (let x = 20; x < 30 && !stairs; x++) if (map.check("stairs_std", 1, x, z, 1).ok) stairs = map.add("stairs_std", 1, x, z, 1, 0);
  assert.ok(stairs, "階段を置ける");
  sim.mapChanged();
  const link = sim.nav.links.find((l) => l.pid === stairs.id);
  assert.ok(link, "2F と 3F がつながる");
  const from = { f: 1, x: 31, z: 17, paid: true };
  assert.ok(step(from, [up], sim));
  assert.equal(step(from, [up], sim, { noStairs: true }), null);
  let lift = null;
  for (let z = 12; z < 17 && !lift; z++) for (let x = 2; x < 34 && !lift; x++) if (map.check("elevator_std", 0, x, z, 0).ok) lift = map.add("elevator_std", 0, x, z, 0, 0);
  assert.ok(lift);
  sim.mapChanged();
  assert.ok(step(from, [up], sim, { noStairs: true }), "エレベーターなら行ける");
  assertOutside(map, sim);
  // 新幹線が来て、お客さんが 3F のホームで乗りおりする
  const seen = new Set();
  for (let i = 0; i < 260; i++) { s.run(0.5); for (const p of sim.passengers.list) seen.add(p.cell.f); }
  assert.ok(sim.trains.trains.some((t) => t.f === 2));
  assert.ok(seen.has(2), "3F に人がいる");
});

const box = (x, z, hw, hd) => ({ x: x - hw, z: z - hd, w: hw * 2, d: hd * 2 });
/** 街のものが、3つの帯を守り、線路・道路・外階段・高架・軌道とぶつからないこと。 */
function assertTown(s, tag) {
  const { map, sim } = s, { town, outside } = sim, { inner, outer } = CONFIG.town;
  for (const l of town.lots) {
    for (const [x, z] of [[l.x, l.z], [l.x + l.w, l.z], [l.x, l.z + l.d], [l.x + l.w, l.z + l.d]]) assert.equal(town.zoneOf(x, z), "town", `${tag}: 建物が外帯の外`);
    for (const c of [...town.corridors, ...town.roads]) assert.ok(!overlaps(c, l), `${tag}: 建物と 通り道`);
    assert.ok(buildingHeight(l) > 0 && l.floors >= 1);
  }
  town.lots.forEach((a, i) => { for (const b of town.lots.slice(i + 1)) assert.ok(!overlaps(a, b), `${tag}: 建物どうし`); });
  for (const t of town.trees) {
    assert.equal(town.zoneOf(t.x, t.z), "town", `${tag}: 木が外帯の外`);
    for (const l of town.lots) assert.ok(!overlaps(l, box(t.x, t.z, 0.2, 0.2)), `${tag}: 木と建物`);
  }
  for (const r of town.roads) for (const c of [[r.x, r.z], [r.x + r.w, r.z + r.d]]) assert.ok(town.distance(...c) <= outer);
  // 内帯：外階段・街側エレベーター・着地は歩道の中だけ
  for (const d of outside.descents) for (const r of [d.rect, d.landing]) {
    assert.ok(town.distance(r.x, r.z) <= inner && town.distance(r.x + r.w, r.z + r.d) <= inner, `${tag}: 外階段が内帯の外`);
    for (const c of [...town.roads, ...town.lots]) assert.ok(!overlaps(c, r), `${tag}: 外階段と街`);
  }
  // LRT の通り道（車体の幅 2.2m）
  for (const t of town.trams) for (let x = -45; x < map.grid.width + 45; x += 0.5) {
    const p = tramPoint(x, { width: map.grid.width, z: t.z, turn: t.turn, town: CONFIG.town });
    const r = box(p.x, p.z, 1.1, 1.1);
    for (const c of [...town.lots, ...town.trees.map((o) => box(o.x, o.z, 0.2, 0.2)), ...town.lamps.map((o) => box(o.x, o.z, 0.1, 0.1)), ...town.legs.map((o) => box(o.x, o.z, 0.35, 0.35)), ...(town.sign ? [town.sign] : [])]) assert.ok(!overlaps(c, r), `${tag}: LRT とぶつかる ${JSON.stringify({ c, p })}`);
    for (const d of outside.descents) assert.ok(!overlaps(d.rect, r), `${tag}: LRT と外階段`);
  }
  // 高架の柱は、道路と 1F の線路の上に立たない
  for (const l of town.legs) {
    assert.equal(town.zoneOf(l.x, l.z), "town");
    for (const r of town.ground) assert.ok(Math.abs(l.z - r.z - 0.5) > 1.5, `${tag}: 柱が線路の上`);
  }
}

test("街：どの階級でも、3つの帯が守られ、建物・道路・外階段・LRT・高架がぶつからない", () => {
  let last = 0;
  for (let rank = 0; rank <= 4; rank++) {
    const s = ranked(rank);
    assertTown(s, `階級${rank}`);
    assert.equal(s.sim.town.hasRoad, rank >= 1);
    assert.equal(!!s.sim.town.plaza, rank >= 1);
    const size = s.sim.town.lots.reduce((n, l) => n + l.floors, 0);
    assert.ok(size > last, "階級が上がるほど、街が大きくなる");
    last = size;
  }
});

test("街：線路の組み合わせを変えても、ぶつからない", () => {
  for (let seed = 1; seed <= 40; seed++) {
    const rnd = seeded(seed), rank = Math.floor(rnd() * 5), s = ranked(rank), { map, sim } = s;
    const ids = ["rail_lrt", "rail_jr", "rail_tobu", "rail_lrt"];
    for (let i = 0; i < 3; i++) {
      const z = 7 + Math.floor(rnd() * (map.grid.depth - 9)), id = ids[Math.floor(rnd() * 4)];
      for (let x = 0; x < map.grid.width; x += 4) { const p = map.plan(id, 0, x, z - 1, 0); if (p.ok) for (const g of p.segments) map.add(id, 0, g.x, g.z, 0, 0, g.len); }
    }
    if (rank >= 3) { const z = 1 + Math.floor(rnd() * (map.grid.depth - 2)); for (let x = 0; x < map.grid.width; x += 4) map.add("rail_shinkansen", 2, x, z - 1, 0, 0); }
    sim.mapChanged();
    assertTown(s, `seed ${seed}`);
    for (const p of planSupports(map, sim.outside).posts) {
      if (p.f < 2) continue;
      for (const [x, z] of [[p.x - 0.2, p.z - 0.2], [p.x + 0.1, p.z + 0.1]]) {
        const c = [Math.floor(x), Math.floor(z)];
        const rail = map.floorAt(0, ...c);
        assert.ok(p.y0 > 0 || !rail || map.part(rail).behavior !== "rail", "柱が線路に立つ");
        assert.ok(p.y0 > 0 || !outsideHas(sim.outside, c), "柱が外階段に立つ");
      }
    }
  }
});
const outsideHas = (o, [x, z]) => o.reserved.has(`${x},${z}`) || o.paved.has(`${x},${z}`);

test("LRT の通り道は、とぎれず、なめらかに道路へ曲がる", () => {
  for (const turn of [-1, 0, 1]) {
    const at = (x) => tramPoint(x, { width: 32, z: 10, turn, town: CONFIG.town });
    let prev = at(-44);
    for (let x = -43.9; x < 76; x += 0.1) {
      const p = at(x), d = Math.hypot(p.x - prev.x, p.z - prev.z);
      assert.ok(Math.abs(d - 0.1) < 0.02, `x=${x.toFixed(1)}: ${d}`);
      assert.ok(Math.abs(p.y - prev.y) < 0.03 && p.dx * prev.dx + p.dz * prev.dz > 0.99);
      assert.ok(((p.x - prev.x) * p.dx + (p.z - prev.z) * p.dz) / d > 0.99, "進む向きと合う");
      prev = p;
    }
    const mid = at(16);
    assert.deepEqual([mid.x, mid.z, Math.abs(mid.y)], [16, 10.5, 0]);
  }
});

test("車：車線からはみ出さず、車どうしも、ふみきりの電車ともぶつからない", () => {
  for (const [rank, lrt] of [[1, false], [3, true], [4, true]]) {
    const s = ranked(rank, 5), { map, sim } = s;
    if (lrt) for (let x = 0; x < map.grid.width; x += 4) { const p = map.plan("rail_lrt", 0, x, map.grid.depth - 4, 0); if (p.ok) for (const g of p.segments) map.add("rail_lrt", 0, g.x, g.z, 0, 0, g.len); }
    sim.mapChanged();
    const { cars } = sim.traffic;
    assert.ok(cars.length >= 3);
    const went = new Map(cars.map((c) => [c, 0]));
    for (let i = 0; i < 3000; i++) {
      const was = cars.map((c) => [c.x, c.z]);
      s.sim.update(0.05);
      cars.forEach((c, k) => {
        went.set(c, went.get(c) + Math.hypot(c.x - was[k][0], c.z - was[k][1]));
        const d = sim.town.distance(c.x, c.z);
        assert.ok(d >= CONFIG.town.road[0] + 0.5 && d <= CONFIG.town.road[1] - 1, `車線の外 ${d}`);
        for (const o of cars) if (o !== c) assert.ok(Math.hypot(o.x - c.x, o.z - c.z) > (CARS[c.kind].length + CARS[o.kind].length) / 2 - 1, "車どうし");
        for (const t of sim.trains.trains) {
          if (t.f !== 0 || t.phase === "away") continue;
          const half = (t.spec.cars * t.spec.carLength) / 2, cx = t.x + map.grid.originX, len = CARS[c.kind].length / 2;
          const hw = Math.abs(c.dx) * len + Math.abs(c.dz) * 0.8, hd = Math.abs(c.dz) * len + Math.abs(c.dx) * 0.8;
          assert.ok(!(Math.abs(c.x - cx) < half + hw && Math.abs(c.z - t.z - 0.5) < 1.1 + hd), `電車とぶつかる ${JSON.stringify({ c, x: cx, phase: t.phase, t: t.t })}`);
        }
      });
    }
    for (const n of went.values()) assert.ok(n > 60, `動けなくなった車 ${n}`);
  }
});
