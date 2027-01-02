// おみせの売上・じゅんびひ・赤字と、立地で売上が変わること。終電後のレポートの集計。
import test from "node:test";
import assert from "node:assert/strict";
import { shopKey, shopRows } from "../src/core/sim/shops.js";
import { CONFIG, EventBus, Progress, catalog, setup } from "./helpers.mjs";

const untilNight = (g) => { for (let i = 0; i < 400 && !g.progress.dayDone; i++) g.run(1); assert.ok(g.progress.dayDone); };

test("値段・じゅんびひ・売上はカタログのとおり", () => {
  const row = (id) => { const p = catalog.get(id); return [p.name, p.cost, p.upkeep, p.effect.coins]; };
  assert.deepEqual(row("kiosk_shop"), ["ばいてん", 800, 30, 20]);
  assert.deepEqual(row("soba_shop"), ["えきそば", 1200, 50, 30]);
  assert.deepEqual(row("vending_machine"), ["じはんき", 300, 10, 20]);
});

test("うりあげ − じゅんびひ ＝ もうけ。じゅんびひは終電のあとにまとめて引かれる", () => {
  const g = setup({ autoDay: false, seed: 4 });
  const kiosk = g.place("kiosk_shop", 0, 4, 7, 2), machine = g.place("vending_machine", 0, 12, 9, 2);
  untilNight(g);
  const rows = g.progress.closing;
  assert.deepEqual(rows.map((r) => r.part), ["kiosk_shop", "vending_machine"]);
  for (const r of rows) {
    assert.equal(r.profit, r.sales - r.upkeep);
    assert.equal(r.sales % 20, 0);
  }
  assert.equal(rows[0].sales, g.progress.sales.get(shopKey(kiosk)) ?? 0);
  assert.equal(rows[1].sales, g.progress.sales.get(shopKey(machine)) ?? 0);
  assert.ok(rows[0].sales + rows[1].sales > 0);
  assert.equal(g.progress.coins, CONFIG.economy.startCoins + g.progress.stats.coins - 40);
});

test("赤字でもコインは 0 で止まり、お店はなくならない。検証モードでは引かれない", () => {
  const g = setup({ autoDay: false });
  g.place("soba_shop", 0, 1, 7, 2);
  const n = g.map.placements.size;
  g.progress.adjustCoins(20 - g.progress.coins);
  g.progress.skipToNight();
  g.sim.closeDay();
  assert.equal(g.progress.coins, 0);
  assert.equal(g.map.placements.size, n);
  assert.deepEqual(g.progress.closing, [{ part: "soba_shop", no: 0, floor: 0, sales: 0, upkeep: 50, profit: -50 }]);
  const p = new Progress(CONFIG, new EventBus());
  p.setTestMode(true);
  assert.equal(p.closeShops([{ upkeep: 50 }]), 0);
  p.setTestMode(false);
  assert.equal(p.coins, 300);
});

test("人の通る場所ほど売れる。通らない端っこでは、ほとんど売れない", () => {
  for (const [id, near, far] of [["kiosk_shop", [1, 16, 11, 0], [0, 19, 8, 0]], ["soba_shop", [1, 15, 11, 1], [0, 18, 7, 0]], ["vending_machine", [0, 6, 9, 2], [0, 20, 9, 2]]]) {
    const sales = [near, far].map(([f, x, z, rot]) => {
      let sum = 0;
      for (let seed = 1; seed <= 6; seed++) {
        const g = setup({ seed, autoDay: false });
        const pl = g.place(id, f, x, z, rot);
        assert.ok(g.sim.isUsable(pl));
        untilNight(g);
        sum += g.progress.closing[0].sales;
      }
      return sum / 6;
    });
    const { upkeep } = catalog.get(id);
    assert.ok(sales[0] > upkeep, `${id}: よい場所なら もうかる ${sales}`);
    assert.ok(sales[1] < sales[0] * 0.35, `${id}: 端っこは売れない ${sales}`);
  }
});

test("同じお店が2つ以上なら番号がつく。消したお店はレポートに出ない", () => {
  const g = setup();
  const a = g.place("kiosk_shop", 0, 2, 7, 0);
  g.place("kiosk_shop", 0, 15, 7, 0);
  g.progress.sell(shopKey(a), 40);
  assert.deepEqual(shopRows(g.map, g.progress.sales).map((r) => [r.no, r.sales, r.profit]), [[1, 40, 10], [2, 0, -30]]);
  g.map.remove(a.id);
  assert.deepEqual(shopRows(g.map, g.progress.sales).map((r) => [r.no, r.sales]), [[0, 0]]);
});

test("レポートの集計は、保存して読み直しても同じ。次の日は 0 から", () => {
  const g = setup({ autoDay: false });
  const pl = g.place("kiosk_shop", 0, 2, 7, 0);
  g.progress.sell(shopKey(pl), 80);
  g.progress.help("clock"); g.progress.help("change"); g.progress.help("clock");
  g.progress.goal = "elevator";
  const reload = () => { const p = new Progress(CONFIG, new EventBus()); p.load(JSON.parse(JSON.stringify(g.progress.serialize()))); return p; };
  assert.equal(reload().sales.get(shopKey(pl)), 80, "営業の途中でも残る");
  g.progress.skipToNight();
  g.sim.closeDay();
  const p = reload();
  assert.deepEqual(p.closing, [{ part: "kiosk_shop", no: 0, floor: 0, sales: 80, upkeep: 30, profit: 50 }]);
  assert.deepEqual([p.helped.clock, p.helped.change, p.helped.kanji, p.goal], [2, 1, 0, "elevator"]);
  p.nextDay();
  assert.deepEqual([p.closing, p.sales.size, p.helped.clock, p.helpedTotal.clock, p.goal], [null, 0, 0, 2, "elevator"]);
});

test("こわれた集計や、集計のない古いセーブでも読める", () => {
  for (const bad of [{}, { sales: 5, closing: "x", helped: null, goal: 3 }, { sales: [null, ["a"], ["a", -5], [1, 2]], closing: [null, {}, { part: 5 }], helped: { clock: "x" } }]) {
    const p = new Progress(CONFIG, new EventBus());
    p.load(bad);
    assert.equal(p.sales.size, 0);
    assert.ok(p.closing === null || p.closing.length === 0);
    assert.equal(p.helped.clock, 0);
    assert.equal(p.goal, null);
  }
});
