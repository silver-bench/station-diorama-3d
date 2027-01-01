// 「ホームの はし」の自動の向き合わせと、手で回した向きの優先。
import test from "node:test";
import assert from "node:assert/strict";
import { Builder } from "../src/core/build.js";
import { catalog, setup } from "./helpers.mjs";

const start = () => {
  const s = setup();
  s.progress.adjustCoins(5000);
  return { ...s, builder: new Builder(s) };
};
/** 24×16 の空いた手前側（z = 11〜13）に、横向きの線路を引く。 */
const withRail = () => {
  const s = start();
  for (let x = 4; x < 12; x += 4) s.place("rail_straight", 0, x, 11);
  return s;
};

test("となりに線路があれば、点字ブロックがそちらを向く", () => {
  const { builder } = withRail();
  for (const rot of [0, 1, 2, 3]) {
    assert.equal(builder.single("platform_edge", 0, 5, 10, rot).rot, 0, "線路の奥側");
    assert.equal(builder.single("platform_edge", 0, 5, 14, rot).rot, 2, "線路の手前側");
    assert.equal(builder.single("platform_edge", 0, 12, 12, rot).rot, 3, "線路のはし");
    assert.equal(builder.single("platform_edge", 0, 15, 14, rot).rot, rot, "線路がなければ、そのまま");
  }
});

test("置いた結果にも、その向きが入る", () => {
  const { builder } = withRail();
  const [pl] = builder.place(builder.single("platform_edge", 0, 5, 14, 1));
  assert.equal(pl.rot, 2);
});

test("一括配置では、1マスずつ線路のほうを向く", () => {
  const { builder } = withRail();
  const near = builder.stroke("platform_edge", 0, { x: 4, z: 14 }, { x: 11, z: 15 }, 1);
  assert.equal(near.items.length, 16);
  for (const it of near.items) assert.equal(it.rot, it.z === 14 ? 2 : 1);
  assert.deepEqual(near.units.map((u) => u.rot), near.items.map((i) => i.rot), "プレビューも同じ向き");
  // 線路をまたいでなぞると、両側がそれぞれ線路を向く
  const both = builder.stroke("platform_edge", 0, { x: 4, z: 10 }, { x: 11, z: 14 }, 0);
  for (const it of both.items) assert.equal(it.rot, it.z === 10 ? 0 : 2);
});

test("自分で回したときは、その向きのまま置く", () => {
  const { builder } = withRail();
  assert.equal(builder.single("platform_edge", 0, 5, 14, 1, true).rot, 1);
  assert.ok(builder.stroke("platform_edge", 0, { x: 4, z: 14 }, { x: 11, z: 14 }, 3, true).items.every((i) => i.rot === 3));
});

test("両側に線路があれば、いまの向きのほうを選ぶ", () => {
  const { builder, map, place } = start();
  map.loadPreset({ fill: [] });
  for (const z of [7, 11]) place("rail_straight", 0, 4, z);
  assert.equal(builder.single("platform_edge", 0, 5, 10, 2).rot, 2);
  assert.equal(builder.single("platform_edge", 0, 5, 10, 0).rot, 0);
});

test("ホームの はし のほかは、自動で向きが変わらない", () => {
  const { builder, map } = withRail();
  map.add("floor_normal", 0, 5, 14, 0, 0);
  assert.equal(builder.single("bench_std", 0, 5, 14, 1).rot, 1);
  assert.equal(builder.single("floor_normal", 0, 6, 14, 3).rot, 3);
});

test("矢印で正面を見せるパーツ", () => {
  const front = catalog.parts.filter((p) => p.facing === "front").map((p) => p.id);
  for (const id of ["ticket_machine", "vending_machine", "kiosk_shop", "soba_shop", "bench_std", "ticket_gate", "station_exit", "platform_edge"]) assert.ok(front.includes(id), id);
  assert.equal(catalog.get("floor_normal").facing, null);
  assert.equal(catalog.get("rail_straight").facing, "axis");
});
