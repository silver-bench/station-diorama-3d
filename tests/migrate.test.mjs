// 線路が幅1マスだった古いセーブ（version 1）を、幅3マスの駅に直す。
import test from "node:test";
import assert from "node:assert/strict";
import { SaveStore, restoreMap } from "../src/core/save.js";
import { decodeSave, encodeSave } from "../src/core/transfer.js";
import { Grid, footprintCells } from "../src/core/world/grid.js";
import { Simulation } from "../src/core/sim/simulation.js";
import { CONFIG, EventBus, Progress, StationMap, catalog, seeded, setup, step } from "./helpers.mjs";

const rail = (z, x0 = 0, x1 = 24) => Array.from({ length: (x1 - x0) / 4 }, (_, i) => ["rail_straight", 0, x0 + i * 4, z, 0, 10]);
const row = (part, z, x0, x1, f = 0, rot = 0, paid = 0) => Array.from({ length: x1 - x0 + 1 }, (_, i) => [part, f, x0 + i, z, rot, paid]);
/** はじめの駅の、線路のほかの部分。 */
const presetRows = setup().map.serialize().filter(([part]) => part !== "rail_jr");
const oldPreset = [...rail(4), ...presetRows];

function restore(placements, { smiles = 0, version = 1, area } = {}) {
  const progress = new Progress(CONFIG, new EventBus());
  progress.load({ coins: 100, smiles });
  const map = new StationMap(new Grid(CONFIG.map, CONFIG.floors, CONFIG.floorHeight), catalog);
  const moved = restoreMap(map, progress, JSON.parse(JSON.stringify({ version, placements, area })));
  return { map, progress, moved };
}
const countOf = (rows, part) => rows.filter((r) => r[0] === part).length;
/** 線路のマスに、ほかのものが重なっていないこと。 */
function assertClear(map) {
  for (const pl of map.byBehavior("rail")) for (const c of footprintCells(map.part(pl), pl.x, pl.z, pl.rot)) {
    assert.equal(map.floorAt(pl.floor, c.x, c.z), pl);
    assert.equal(map.objectAt(pl.floor, c.x, c.z), null);
  }
}
const doors = (map) => new Simulation({ map, progress: new Progress(CONFIG, new EventBus()), bus: new EventBus(), config: CONFIG, random: seeded(1) }).trains.trains.map((t) => t.doors.length);

test("はじめの駅：ホームのない側へ広がり、ホームも改札も動かない。新しい初期駅と同じになる", () => {
  const { map, progress, moved } = restore(oldPreset);
  assert.deepEqual(map.serialize().map(String).sort(), setup().map.serialize().map((r) => String(r[0] === "rail_jr" ? [...r.slice(0, 5), 10] : r)).sort());
  assert.deepEqual(map.railRows(), [{ f: 0, z: 3, line: "rail_jr" }]);
  assert.deepEqual([moved.refund, progress.coins], [0, 100]);
  assert.deepEqual(doors(map), [4]);
  assertClear(map);
});

test("新しい版のセーブは直さない", () => {
  const { map } = setup();
  const again = restore(map.serialize(), { version: 2 });
  assert.equal(again.moved, null);
  assert.deepEqual(again.map.serialize(), map.serialize());
});

test("ホームが奥にある線路は、手前へ広がる", () => {
  const { map } = restore([...row("platform_edge", 11, 1, 20, 0, 0), ...rail(12)]);
  assert.deepEqual(map.railRows(), [{ f: 0, z: 13, line: "rail_jr" }]);
  assert.deepEqual(doors(map), [4]);
});

test("両側にホームがあるときは、駅を2マスずらす。パーツは1つも欠けず、どちらのホームからも乗れる", () => {
  // 線路 4 の奥にもホームがある（奥の 2 行が空いている）
  const rows = [...oldPreset, ...row("platform_edge", 3, 1, 20, 0, 0, 10), ...row("bench_std", 5, 2, 2, 0, 0, 30)];
  const { map, moved } = restore(rows);
  assertClear(map);
  assert.equal(moved.refund, 0);
  const now = map.serialize();
  for (const part of ["rail_straight", "platform_edge", "stairs_std", "ticket_gate", "station_exit", "bench_std", "station_sign"]) assert.equal(countOf(now, catalog.get(part).id), countOf(rows, part), part);
  assert.equal(map.railRows().length, 1);
  assert.deepEqual(doors(map), [8]);
});

test("2F の橋の下の線路をずらしても、橋はつながったまま", () => {
  const bridge = [];
  for (let z = 4; z <= 11; z++) bridge.push(...row("floor_normal", z, 2, 3, 1), ["fence_rail", 1, 2, z, 3, 10]);
  const rows = [...rail(8), ...row("platform_edge", 7, 1, 20), ...row("platform_edge", 9, 1, 20), ...bridge];
  const { map, moved } = restore(rows);
  assertClear(map);
  assert.equal(moved.refund, 0);
  assert.deepEqual(doors(map), [8]);
  const zs = [...map.placements.values()].filter((p) => p.floor === 1 && p.part === "floor_normal" && p.x === 2).map((p) => p.z).sort((a, b) => a - b);
  assert.equal(zs.length, 10);
  assert.equal(zs.at(-1) - zs[0], 9, "すき間がない");
  assert.equal([...map.placements.values()].filter((p) => p.part === "fence_rail").length, 10);
});

test("ずらす場所もなければ、片側を片づけて返金し、電車は来つづける", () => {
  const rows = [...rail(7)];
  for (let z = 0; z < 16; z++) if (z !== 7) rows.push(...row(z === 6 || z === 8 ? "platform_edge" : "floor_normal", z, 0, 23, 0, 0, z === 6 || z === 8 ? 10 : 0));
  rows.push(["bench_std", 0, 4, 5, 0, 30], ["fence_rail", 0, 9, 6, 2, 10]);
  const { map, progress, moved } = restore(rows);
  assertClear(map);
  assert.equal(map.railRows().length, 1);
  assert.ok(doors(map)[0] >= 4);
  assert.equal(moved.refund, 240);
  assert.equal(progress.coins, 340);
  assert.equal(countOf(map.serialize(), "bench_std"), 1, "片づける数の少ない側を選ぶ");
});

test("となり合う2本の線路も、どちらも幅3マスになる", () => {
  const { map } = restore([...row("platform_edge", 6, 1, 20), ...rail(7), ...rail(8), ...row("platform_edge", 9, 1, 20)]);
  assertClear(map);
  assert.equal(map.railRows().length, 2);
  assert.deepEqual(doors(map), [4, 4]);
});

test("電車の走らない線路は、広げられれば広げ、だめなら返金する", () => {
  const { map, moved } = restore([...oldPreset, ["rail_straight", 0, 22, 9, 1, 10], ["rail_straight", 0, 0, 13, 0, 5, 2],
    ...row("floor_normal", 11, 8, 12), ["rail_straight", 0, 8, 12, 0, 10], ...row("floor_normal", 13, 8, 12)]);
  assertClear(map);
  assert.equal(moved.refund, 10);
  assert.ok([...map.placements.values()].some((p) => p.part === "rail_jr" && p.rot === 1));
  assert.ok([...map.placements.values()].some((p) => p.part === "rail_jr" && p.len === 2 && p.paid === 5));
});

test("昇進ずみの古いセーブ：広がった先まで線路がのび、改札からホームまで歩ける", () => {
  for (const [smiles, area] of [[60, undefined], [250, [40, 28]], [20, [32, 16]]]) {
    const { map, progress } = restore(oldPreset, { smiles, area });
    assert.deepEqual([map.grid.width, map.grid.depth], [progress.area.width, progress.area.depth]);
    if (!area) assert.equal(map.railRows().length, 1);
    const sim = new Simulation({ map, progress, bus: new EventBus(), config: CONFIG });
    assert.ok(step({ f: 1, x: 18, z: 14, paid: false }, [{ f: 0, x: 5, z: 5, paid: true }], sim));
  }
});

test("でたらめな古い駅でも、こわれず、めりこまず、コインが消えない", () => {
  const parts = catalog.parts.filter((p) => p.behavior !== "rail");
  for (let seed = 1; seed <= 150; seed++) {
    const rnd = seeded(seed), pick = (n) => Math.floor(rnd() * n);
    const rows = [], lanes = new Set(Array.from({ length: 1 + pick(3) }, () => pick(16)));
    for (const z of lanes) rows.push(...rail(z));
    for (let i = 0; i < 25; i++) {
      const p = parts[pick(4)], x = pick(20), z = pick(16), f = pick(2);
      if (p.behavior === "walkable") rows.push(...row(p.id, z, x, Math.min(23, x + pick(12)), f, 0, p.cost));
      else rows.push([p.id, 0, x, z, pick(4), p.cost]);
    }
    for (let i = 0; i < 20; i++) { const p = parts[pick(parts.length)]; rows.push([p.id, pick(2), pick(24), pick(16), pick(4), p.cost]); }
    for (let i = 0; i < 3; i++) rows.push(["rail_straight", 0, pick(24), pick(16), pick(2), 2, 1 + pick(3)]);
    const old = new StationMap(new Grid(CONFIG.map, CONFIG.floors, CONFIG.floorHeight), { ...catalog, get: (id) => catalog.get(id) && narrow(catalog.get(id)), sized: (id, len) => narrow(catalog.sized(id, len)), parts: catalog.parts.map(narrow), rails: catalog.rails.map(narrow) });
    old.loadPlacements(rows);
    const before = old.serialize(), { map, progress } = restore(rows);
    assertClear(map);
    const paid = (list) => list.reduce((s, r) => s + r[5], 0);
    assert.equal(paid(map.serialize()) + progress.coins - 100, paid(before), `seed ${seed}: 払ったコインの合計`);
    assert.ok(map.railRows().length >= Math.min(1, old.railRows().length), `seed ${seed}: 電車が来なくなった`);
  }
});
const narrow = (p) => (p?.behavior === "rail" ? { ...p, size: [p.size[0], 1] } : p);

test("古い引きつぎ文字列も読めて、版が残るので、開き直したときに直る。直す前の写しも残る", () => {
  const mem = new Map();
  const store = new SaveStore({ getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, v), removeItem: (k) => mem.delete(k) });
  const data = decodeSave(encodeSave({ version: 1, placements: oldPreset, progress: { coins: 5 } }));
  assert.equal(data.version, 1);
  assert.ok(store.replace(data));
  const saved = store.load();
  assert.equal(saved.version, 1);
  assert.equal(restore(saved.placements, saved).map.railRows()[0].z, 3);
  store.backup();
  assert.ok([...mem.keys()].some((k) => k.endsWith("-v1")));
  assert.equal(decodeSave(encodeSave({ placements: [], progress: {} })).version, undefined);
});
