import test from "node:test";
import assert from "node:assert/strict";
import { StationMap, catalog, setup } from "./helpers.mjs";

const load = (rows) => {
  const { map } = setup();
  const copy = new StationMap(map.grid, catalog);
  copy.loadPlacements(rows);
  return copy.serialize();
};
const floor = (x, z, f = 0) => ["floor_normal", f, x, z, 0, 0];

test("初期プリセット駅は、読み直しても欠けない", () => {
  const { map } = setup();
  assert.deepEqual(load(map.serialize()), map.serialize());
});

test("形のこわれた行は捨てて、ほかは残す", () => {
  const bad = [
    null, 5, "floor_normal", {}, [], ["floor_normal"], ["__proto__", 0, 1, 1, 0, 0],
    ["floor_normal", 0, 1.5, 1, 0, 0], ["floor_normal", 0, "1", 1, 0, 0], ["floor_normal", 9, 1, 1, 0, 0],
    ["floor_normal", 0, -1, 1, 0, 0], ["floor_normal", 0, 1, 1, 7, 0],
  ];
  assert.deepEqual(load([...bad, floor(3, 3)]), [floor(3, 3)]);
  for (const notRows of [null, undefined, 5, {}, "x"]) assert.deepEqual(load(notRows), []);
});

test("重なる行は、先の1つだけ残す", () => {
  const bench = ["bench_std", 0, 2, 2, 0, 30];
  const rows = [floor(2, 2), floor(2, 2), ["platform_edge", 0, 2, 2, 0, 0], floor(3, 2), bench, bench, ["vending_machine", 0, 3, 2, 0, 50]];
  assert.deepEqual(load(rows), [floor(2, 2), floor(3, 2), bench]);
});

test("最上階をこえる階段と、床のない物は捨てる", () => {
  assert.deepEqual(load([["stairs_std", 2, 2, 2, 0, 40]]), []);
  assert.deepEqual(load([["bench_std", 0, 2, 2, 0, 30]]), []);
  assert.equal(load([["stairs_std", 0, 2, 2, 0, 40]]).length, 1);
});

test("おかしい支払い額は 0 にする", () => {
  for (const paid of [-5, NaN, "100", null, Infinity]) assert.deepEqual(load([["floor_normal", 0, 1, 1, 0, paid]]), [floor(1, 1)]);
});
