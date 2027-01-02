// 実行: node --test（ファイルごとに並列で走る）
import test from "node:test";
import assert from "node:assert/strict";
import { SaveStore } from "../src/core/save.js";
import { CONFIG, EventBus, Progress, StationMap, catalog, setup, step } from "./helpers.mjs";

test("カタログに基本のパーツ 18 種と、とくべつな かざり 6 種がある", () => {
  assert.deepEqual([catalog.parts.filter((p) => !p.special).length, catalog.parts.filter((p) => p.special).length], [18, 6]);
  assert.deepEqual(catalog.get("rail_straight").size, [4, 3]);
  assert.deepEqual([...new Set(catalog.parts.map((p) => p.behavior))].sort(), ["decor", "gate", "rail", "rest", "shop", "vertical", "walkable"]);
});

test("座標の規格：床は 5m ごと、線路は -1m", () => {
  const { map } = setup();
  assert.equal(map.grid.floorY(0), 0);
  assert.equal(map.grid.floorY(1), 5);
  assert.equal(catalog.get("rail_straight").yOffset, -1);
});

test("プリセットのパーツはすべて規則どおりに置ける", () => {
  const { map } = setup();
  const rows = map.serialize();
  const fresh = new StationMap(map.grid, catalog);
  for (const [id, f, x, z, rot] of rows) {
    const r = fresh.check(id, f, x, z, rot);
    assert.ok(r.ok, `${id} (${f},${x},${z}): ${r.reason}`);
    fresh.add(id, f, x, z, rot, 0);
  }
  assert.equal(fresh.placements.size, rows.length);
});

test("出入口からホームへの道は、改札 → 階段の順に通る", () => {
  const { sim } = setup();
  const path = step({ f: 1, x: 18, z: 14, paid: false }, [{ f: 0, x: 5, z: 5, paid: true }], sim);
  assert.deepEqual(path.steps.filter((s) => s.link).map((s) => s.link.kind), ["gate", "stairs"]);
  assert.equal(path.steps.at(-1).paid, true);
});

test("車いすは階段を通れず、エレベーターがあれば通れる", () => {
  const { sim, place } = setup();
  const from = { f: 1, x: 18, z: 14, paid: false }, goal = [{ f: 0, x: 5, z: 5, paid: true }];
  assert.equal(step(from, goal, sim, { noStairs: true }), null);
  place("elevator_std", 0, 16, 7, 2);
  const path = step(from, goal, sim, { noStairs: true });
  assert.deepEqual(path.steps.filter((s) => s.link).map((s) => s.link.kind), ["gate", "elevator"]);
});

test("階段は真上の 2F 床をくり抜き、消すと元に戻る", () => {
  const { map, sim, place } = setup();
  const pl = place("stairs_std", 0, 15, 7, 1);
  assert.ok(map.isFloor(1, 16, 7));
  assert.ok(map.isOpening(1, 16, 7) && !map.isWalkable(1, 16, 7));
  assert.equal(map.check("bench_std", 1, 16, 7, 0).ok, false);
  map.remove(pl.id);
  sim.mapChanged();
  assert.ok(map.isWalkable(1, 16, 7));
});

test("てすりは通行を止める", () => {
  const { sim } = setup();
  const path = step({ f: 1, x: 15, z: 8, paid: true }, [{ f: 1, x: 15, z: 9 }], sim);
  assert.ok(path === null || path.steps.length > 1);
});

test("物の下の床は消せない。電車の線路には物を置けない", () => {
  const { map } = setup();
  assert.equal(map.removeBlocker(map.floorAt(0, 4, 8)), "hasObject");
  assert.equal(map.removeBlocker(map.floorAt(0, 4, 7)), null);
  assert.equal(map.check("bench_std", 0, 3, 4, 0).ok, false);
  assert.equal(map.check("rail_straight", 1, 0, 0, 0).reason, "wrongFloor");
});

test("セーブして読み直すと同じ駅になる。壊れたデータは無視する", () => {
  const mem = new Map();
  const store = new SaveStore({ getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, v), removeItem: (k) => mem.delete(k) });
  assert.equal(store.load(), null);
  const { map, progress } = setup();
  progress.addSmiles(55);
  store.save({ placements: map.serialize(), progress: progress.serialize() });
  const data = store.load();
  const copy = new StationMap(map.grid, catalog);
  copy.loadPlacements([...data.placements, ["unknown_part", 0, 1, 1, 0, 0], ["bench_std", 0, 23, 0, 0, 0]]);
  assert.deepEqual(copy.serialize(), map.serialize());
  const p2 = new Progress(CONFIG, new EventBus());
  p2.load(data.progress);
  assert.equal(p2.rankName, "ふく えきちょう");
  mem.set([...mem.keys()][0], "{こわれた");
  assert.equal(store.load(), null);
});

test("正面がふさがった置き方を見分ける", () => {
  const { sim, place } = setup();
  assert.equal(sim.isUsable(place("bench_std", 0, 2, 9, 0)), false);
  assert.equal(sim.isUsable(place("bench_std", 0, 5, 9, 2)), true);
  assert.equal(sim.isUsable(place("elevator_std", 0, 16, 7, 2)), true);
});
