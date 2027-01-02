// 1日の本数と順番（全路線均等）・つながっていない線路のヒント・LRT の曲がる向き・むずかしさ Lv.1〜10・価格。
import test from "node:test";
import assert from "node:assert/strict";
import { Builder } from "../src/core/build.js";
import { Settings } from "../src/core/settings.js";
import { QUEST_KINDS, createQuest, rewardFor } from "../src/core/sim/quests.js";
import { decodeSave, encodeSave } from "../src/core/transfer.js";
import { LRT_TURNS, crossingRise, tramPoint, tramTurn } from "../src/core/world/linePath.js";
import { rectCells } from "../src/core/world/outside.js";
import { planSupports } from "../src/core/world/supports.js";
import { planYard } from "../src/core/world/yard.js";
import { overlaps } from "../src/core/world/town.js";
import { CONFIG, EventBus, Progress, catalog, newBook, seeded, setup } from "./helpers.mjs";

/** いちばん広い駅に、指定した線路（[路線, 階, 手前の行]）を端から端まで敷く。 */
function station(rows, { seed = 1, lrtTurn = "auto" } = {}) {
  const s = setup({ seed, autoDay: false }), { map, sim, progress } = s;
  map.loadPreset({ fill: [], placements: [] });
  progress.load({ smiles: CONFIG.ranks.at(-1).min });
  sim.settings.setTurn(lrtTurn);
  sim.town.turnMode = lrtTurn;
  sim.syncArea();
  for (const [line, f, z] of rows) lay(map, line, f, z);
  sim.mapChanged();
  return s;
}
function lay(map, line, f, z, skip = []) {
  for (let x = 0; x < map.grid.width; x += 4) if (!skip.includes(x)) map.add(line, f, x, z, 0, 0);
}
/** 1日の終わりまで進めて、出た電車の [路線, 階, 行] を順に返す。 */
function runDay(s) {
  const out = [], off = s.bus.on("train:arriving", ({ train: t }) => out.push(t));
  let sec = 0;
  const ends = s.log.dayEnd;
  while (s.log.dayEnd === ends && sec < 600) { s.sim.update(0.1); sec += 0.1; }
  assert.equal(s.log.dayEnd, ends + 1, "1日が終わらない");
  off?.();
  return { out, sec };
}
const tally = (trains, key) => trains.reduce((m, t) => m.set(key(t), (m.get(key(t)) ?? 0) + 1), new Map());

const LINES = [["rail_jr", 0, 3], ["rail_tobu", 0, 9], ["rail_lrt", 0, 24], ["rail_shinkansen", 2, 14]];

test("1日の本数：路線系統が1つ増えるごとに +2本（6〜12本）。1日は3〜5分くらい", () => {
  for (let n = 1; n <= 4; n++) {
    const s = station(LINES.slice(0, n)), total = 4 + n * 2;
    assert.equal(s.progress.dayTrains, total);
    const { out, sec } = runDay(s);
    assert.equal(out.length, total);
    assert.ok(sec >= 180 && sec <= 300, `${n}路線: ${Math.round(sec)}秒`);
    const each = tally(out, (t) => t.line);
    assert.equal(each.size, n);
    assert.ok(Math.max(...each.values()) - Math.min(...each.values()) <= 1, JSON.stringify([...each]));
  }
});

test("1F に線路が5本あっても、3F の新幹線に毎日順番が回る。同じ系統の線路どうしも均等", () => {
  const s = station([["rail_jr", 0, 0], ["rail_jr", 0, 4], ["rail_jr", 0, 8], ["rail_tobu", 0, 12], ["rail_tobu", 0, 16], ["rail_shinkansen", 2, 20]]);
  assert.equal(s.sim.trains.trains.length, 6);
  const all = [];
  for (let day = 0; day < 3; day++) {
    const { out } = runDay(s);
    assert.equal(out.length, 10);
    const each = tally(out, (t) => t.line);
    assert.ok(each.get("rail_shinkansen") >= 3, `day ${day}: 新幹線 ${each.get("rail_shinkansen")}`);
    assert.ok(Math.max(...each.values()) - Math.min(...each.values()) <= 1);
    all.push(...out);
    s.sim.openDay();
  }
  const rows = tally(all, (t) => `${t.line}${t.z}`);
  assert.equal(rows.size, 6, "どの線路にも来る");
  const jr = [...rows].filter(([k]) => k.startsWith("rail_jr")).map(([, n]) => n);
  assert.ok(Math.max(...jr) - Math.min(...jr) <= 1);
});

test("順番はセーブに残る。読み直しても、はじめの路線ばかりにならない", () => {
  const s = station(LINES);
  for (let i = 0; i < 400 && s.progress.trains < 2; i++) s.sim.update(0.25);
  const p = new Progress(CONFIG, new EventBus());
  p.load(JSON.parse(JSON.stringify(s.progress.serialize())));
  assert.deepEqual(p.served, s.progress.served);
  assert.equal(p.dayTrains, 12);
  s.progress.load(s.progress.serialize());
  s.sim.restart();
  assert.equal(s.sim.trains.served, s.progress.served);
  const last = s.progress.served.at(-1).split("|")[0];
  assert.notEqual(s.sim.trains.next().line, last);
});

test("本数：営業中は減らず、夜は変わらない。次の日に数えなおす", () => {
  const s = station(LINES.slice(0, 2)), { progress, sim, map } = s;
  assert.equal(progress.dayTrains, 8);
  for (const pl of map.byBehavior("rail").filter((p) => p.part === "rail_tobu")) map.placements.delete(pl.id);
  map.rebuild?.();
  sim.mapChanged();
  assert.equal(progress.dayTrains, 8);
  progress.skipToNight();
  progress.setLines(4);
  assert.deepEqual([progress.dayTrains, progress.dayDone], [8, true]);
  progress.nextDay();
  assert.equal(progress.dayTrains, 6);
});

test("本数の記録がない古いセーブ：4本出ていれば夜のまま、途中なら続きから。壊れた値は直す", () => {
  const load = (d) => { const p = new Progress(CONFIG, new EventBus()); p.load(d); return p; };
  assert.equal(load({ trains: 4 }).dayDone, true);
  assert.deepEqual([load({ trains: 3 }).dayDone, load({ trains: 3 }).dayTrains], [false, 6]);
  assert.equal(load({ trains: 1, dayTrains: 999 }).dayTrains, 12);
  for (const served of [null, 5, "x", [null, 3, {}]]) assert.deepEqual(load({ served }).served, []);
  assert.equal(load({ served: Array(500).fill("rail_jr|0:4") }).served.length, 60);
});

// ---- つながっていない線路 ----

test("1F の電車が走っていても、とぎれた 3F の線路に気づく。端のマスがわかる", () => {
  const s = station([["rail_jr", 0, 3]]), { map, sim } = s;
  assert.deepEqual(map.brokenRows(), []);
  lay(map, "rail_shinkansen", 2, 14, [8]);
  sim.mapChanged();
  const [gap] = map.brokenRows();
  assert.deepEqual([gap.f, gap.z, gap.cells, gap.marks, gap.turned], [2, 15, [8, 9, 10, 11], [8, 11], false]);
  assert.equal(sim.problems()[0], "rail_gap");
  assert.ok(sim.trains.trains.length === 1);
  map.add("rail_shinkansen", 2, 8, 14, 0, 0);
  sim.mapChanged();
  assert.ok(!sim.problems().includes("rail_gap"));
});

test("右端が1マスだけ欠けていても、たて向きの線路が混ざっていても気づく", () => {
  const s = station([["rail_jr", 0, 3]]), { map, sim } = s, w = map.grid.width;
  lay(map, "rail_shinkansen", 2, 14, [w - 4]);
  map.add("rail_shinkansen", 2, w - 4, 14, 0, 0, 3);
  sim.mapChanged();
  assert.deepEqual(map.brokenRows()[0].cells, [w - 1]);
  const t = station([["rail_jr", 0, 3]]);
  lay(t.map, "rail_shinkansen", 2, 14, [12]);
  t.map.add("rail_shinkansen", 2, 12, 14, 1, 0);
  t.sim.mapChanged();
  assert.equal(t.map.brokenRows()[0].turned, true);
  assert.equal(t.sim.problems()[0], "rail_turn");
});

test("1F に線路が何本ならんでいても、3F の線路は両がわの柱と太い梁で支える。とちゅうまでの線路も", () => {
  for (const skip of [[], [12]]) {
    const s = station([["rail_jr", 0, 6], ["rail_jr", 0, 9], ["rail_tobu", 0, 12], ["rail_tobu", 0, 15]]), { map, sim } = s;
    lay(map, "rail_shinkansen", 2, 10, skip);
    sim.mapChanged();
    const { posts, beams } = planSupports(map, sim.outside), rails = new Set([6, 9, 12, 15].flatMap((z) => [z, z + 1, z + 2]));
    assert.ok(beams.length >= 5, `梁 ${beams.length}`);
    for (const b of beams) {
      assert.deepEqual(b.knees.map((k) => k.dir), [1, -1]);
      assert.ok(b.z0 <= 6 && b.z1 >= 18 && b.h > 0.6, JSON.stringify(b));
      for (const k of b.knees) assert.ok(posts.some((p) => p.f === 2 && p.x === b.x && p.z === k.z && p.y1 >= b.y));
    }
    for (const p of posts.filter((p) => p.f === 2)) assert.ok(!rails.has(Math.floor(p.z - 0.2)) && !rails.has(Math.floor(p.z + 0.1)), "柱が線路に立つ");
  }
});

// ---- 駅の中の空き地 ----

test("空き地は歩道と同じ高さに舗装する。線路の行・床・ふきぬけは のぞき、花だんと小物は通り道をふさがない", () => {
  for (const s of [setup(), station(LINES)]) {
    const { map, sim } = s, { grid } = map, o = sim.outside, yard = planYard(map, o, sim.town.plaza);
    for (let z = 0; z < grid.depth; z++) for (let x = 0; x < grid.width; x++) {
      const k = `${x},${z}`;
      assert.equal(yard.paved.has(k), !map.floorAt(0, x, z) && !map.isOpening(0, x, z) && !yard.low.has(k), k);
    }
    for (const r of yard.beds) for (const c of rectCells(r)) assert.ok(yard.paved.has(`${c.x},${c.z}`) && !o.paved.has(`${c.x},${c.z}`) && !o.reserved.has(`${c.x},${c.z}`));
    assert.ok(yard.beds.length && yard.street.length >= 4);
    for (const i of yard.street) assert.ok(o.isSidewalk(i.x, i.z) && !o.reserved.has(`${i.x},${i.z}`) && Math.max(-i.x, i.x - grid.width + 1, -i.z, i.z - grid.depth + 1) === 3, "歩道のいちばん外がわ");
  }
  const s = station([]);
  s.map.add("rail_jr", 0, 0, 5, 0, 0);
  assert.ok(planYard(s.map, s.sim.outside).low.has("30,6"), "とちゅうまでの線路の行も、線路がのびる場所として低いまま");
});

// ---- LRT の曲がる向き ----

test("LRT の4つの向き：道すじが、えらんだ側へ曲がる。まっすぐなら曲がらない", () => {
  const rows = [{ f: 0, z: 4 }, { f: 0, z: 25 }, { f: 2, z: 15 }];
  assert.deepEqual(Object.keys(LRT_TURNS), ["auto", "front", "back", "straight"]);
  assert.deepEqual(["auto", "front", "back", "straight"].map((m) => tramTurn(rows, 25, m)), [1, 1, -1, 0]);
  assert.deepEqual([tramTurn(rows, 4, "auto"), tramTurn(rows, 4, "front")], [-1, 1]);
  for (const mode of ["front", "back", "straight"]) for (const s of [-1, 1]) {
    const turn = LRT_TURNS[mode], width = 40, at = (o) => tramPoint(s < 0 ? -o : width + o, { width, z: 25, turn, town: CONFIG.town });
    let prev = at(0);
    for (let o = 0.25; o < 40; o += 0.25) {
      const p = at(o);
      assert.ok(Math.hypot(p.x - prev.x, p.z - prev.z) < 0.26, "とびとびにならない");
      assert.ok(Math.abs(Math.hypot(p.dx, p.dz) - 1) < 1e-9);
      prev = p;
    }
    assert.equal(Math.sign(Math.round(prev.z - 25.5)), turn);
    if (turn) assert.ok(Math.abs(s < 0 ? prev.x + CONFIG.town.tram : prev.x - width - CONFIG.town.tram) < 1e-6);
  }
});

test("向きを変えると、建物よけ・ふみきり・通り道がいっしょに変わる。電車どうしはぶつからない", () => {
  for (const mode of Object.keys(LRT_TURNS)) {
    const s = station(LINES, { lrtTurn: mode }), { town, trains, traffic } = s.sim, { grid } = s.map;
    const tram = town.trams[0];
    assert.equal(tram.turn, { auto: 1, front: 1, back: -1, straight: 0 }[mode]);
    assert.deepEqual(tram.over, mode === "back" ? [4.5, 10.5] : []);
    for (const a of town.avenues) for (const l of [...town.lots, ...town.legs.map((g) => ({ x: g.x - 0.4, z: g.z - 0.4, w: 0.8, d: 0.8 }))]) assert.ok(!overlaps(a, l), `${mode}: 併用軌道に建物や柱がある`);
    assert.equal(traffic.crossings.filter((c) => c.z === tram.z).length, 2);
    trains.headway = () => 0; // わざと、つめて走らせる
    s.progress.dayTrains = 12;
    const point = (t, o) => {
      const r = town.trams.find((q) => q.z === t.z), x = t.x + o + grid.originX;
      return r ? tramPoint(x, { ...r, width: grid.width, town: CONFIG.town }) : { x, z: t.z + 0.5 };
    };
    for (let i = 0; i < 2400 && !s.log.dayEnd; i++) {
      s.sim.update(0.1);
      const run = trains.trains.filter((t) => t.f === 0 && t.phase !== "away");
      for (const a of run) for (const b of run) if (a.z < b.z) {
        const spots = (t) => { const h = (t.spec.cars * t.spec.carLength) / 2; return [-h, -h / 2, 0, h / 2, h].map((o) => point(t, o)); };
        for (const p of spots(a)) for (const q of spots(b)) assert.ok(Math.hypot(p.x - q.x, p.z - q.z) > 2, `${mode}: ${a.line} と ${b.line} がぶつかる`);
      }
    }
    assert.equal(s.log.dayEnd, 1, "ゆずり合って止まったままにならない");
  }
});

test("ほかの線路を横切るところでは、レールの高さまで上がる", () => {
  const at = (z) => { for (let o = 4; o < 60; o += 0.02) { const p = tramPoint(40 + o, { width: 40, z: 25, turn: -1, over: [10.5], town: CONFIG.town }); if (p.z <= z) return p.y; } };
  assert.ok(Math.abs(at(10.5) - 0.03) < 0.01 && Math.abs(at(17) + 0.3) < 0.01);
  assert.deepEqual([crossingRise(0), crossingRise(3), crossingRise(9)], [1, 0, 0]);
});

test("LRT が外を走っている間に えらんでも、いなくなってから曲がる向きが変わる", () => {
  const s = station(LINES), { sim } = s, tram = () => sim.trains.trains.find((t) => t.line === "rail_lrt");
  for (let i = 0; i < 4000 && tram().phase !== "arriving"; i++) sim.update(0.05);
  sim.settings.setTurn("back");
  sim.update(0.05);
  assert.equal(sim.town.trams[0].turn, 1);
  for (let i = 0; i < 2000 && sim.town.trams[0].turn === 1; i++) { sim.update(0.05); }
  assert.equal(sim.town.trams[0].turn, -1);
  assert.equal(tram().phase, "stopped");
});

test("設定のセーブと引き継ぎ：古いセーブや壊れた値は Lv.1 と「じどう」", () => {
  const a = new Settings(CONFIG), b = new Settings(CONFIG);
  assert.deepEqual(a.serialize(), { level: 1, lrtTurn: "auto", subject: "kokugo", quality: "auto" });
  assert.ok(a.setLevel(7) && a.setTurn("back"));
  const save = { version: 2, placements: [], progress: {} };
  b.load(decodeSave(encodeSave({ ...save, settings: a.serialize() })).settings);
  assert.deepEqual(b.serialize(), { level: 7, lrtTurn: "back", subject: "kokugo", quality: "auto" });
  for (const bad of [decodeSave(encodeSave(save)).settings, null, 5, "x", [], { level: 11, lrtTurn: "up" }, { level: "3", lrtTurn: "toString" }, { level: 0.5, lrtTurn: null, subject: "eigo" }]) {
    b.load(bad);
    assert.deepEqual(b.serialize(), { level: 1, lrtTurn: "auto", subject: "kokugo", quality: "auto" });
  }
});

// ---- むずかしさ ----

test("報酬：Lv.1 は 20〜25、Lv.10 は 70〜80。レベルが上がって減ることはない", () => {
  for (const kind of QUEST_KINDS) {
    const coins = Array.from({ length: 10 }, (_, i) => rewardFor(CONFIG.quest.coins[kind], i + 1));
    assert.ok(coins[0] >= 20 && coins[0] <= 25 && coins[9] >= 70 && coins[9] <= 80, `${kind} ${coins}`);
    coins.forEach((c, i) => assert.ok(c % 5 === 0 && (!i || c > coins[i - 1]), `${kind} ${coins}`));
  }
  const rush = Array.from({ length: 10 }, (_, i) => rewardFor(CONFIG.rush.coins, i + 1));
  assert.deepEqual([rush[0], rush[9]], [60, 180]);
});

test("えらんだレベルで問題が出て、そのレベルの報酬になる。ひらいたあとで変えると作り直す", () => {
  const s = setup({ seed: 2, autoDay: false }), { service, settings } = s.sim;
  service.plan = [];
  s.run(8);
  const p = service.start("stock", true);
  assert.equal(service.open(p).level, 1);
  settings.setLevel(10);
  assert.equal(service.answer(p, service.open(p).answer).coins, 80);
  settings.setLevel(1);
  s.sim.rush.start();
  s.sim.rush.answer(s.sim.rush.open().quest.answer);
  settings.setLevel(10);
  const second = s.sim.rush.open();
  assert.deepEqual([second.no, second.quest.level], [2, 10]);
  s.sim.rush.answer(second.quest.answer);
  assert.equal(s.sim.rush.answer(s.sim.rush.open().quest.answer).coins, 60, "1問目だけ やさしくしても、大きなボーナスにはならない");
});

test("かんじ：Lv.1 では、かんたんな字から出る。レベルの外の値でもこわれない", () => {
  const book = newBook(), seen = new Set();
  for (let i = 0; i < 300; i++) seen.add(createQuest("kanji", seeded(i), 1, { book }).char);
  assert.ok(seen.size <= 40 && seen.has("山") && !seen.has("糸"), [...seen].join(""));
  for (const lv of [undefined, 0, -3, 99, NaN]) assert.ok(createQuest("seats", seeded(1), lv).level >= 1);
});

// ---- 価格 ----

test("価格：はじめの駅に いるものは 20まで。設備と店は しっかり高い。上の階級の線路は もっと高い", () => {
  const cost = (id) => catalog.get(id).cost, within = (ids, lo, hi) => ids.forEach((id) => assert.ok(cost(id) >= lo && cost(id) <= hi, `${id} ${cost(id)}`));
  within(["floor_normal", "station_exit", "platform_edge", "fence_rail", "rail_jr", "manual_gate"], 0, 20);
  within(["station_sign", "bench_std"], 100, 120);
  within(["stairs_std", "ticket_gate", "ticket_machine", "vending_machine"], 250, 500);
  within(["kiosk_shop", "soba_shop", "elevator_std"], 800, 1200);
  assert.deepEqual([cost("rail_tobu"), cost("rail_lrt"), cost("rail_shinkansen")], [40, 200, 400]);
});

test("買うと新しい価格が引かれ、消しても「もどす」でも同じだけ返る", () => {
  const g = setup({ autoDay: false }), b = new Builder(g);
  g.progress.adjustCoins(1000 - g.progress.coins);
  assert.equal(b.place(b.single("kiosk_shop", 0, 4, 7, 2)).length, 1);
  assert.equal(g.progress.coins, 200);
  b.erase(g.map.objectAt(0, 4, 7));
  assert.equal(g.progress.coins, 1000);
  b.undo();
  assert.equal(g.progress.coins, 200);
  b.undo();
  assert.equal(g.progress.coins, 1000);
  g.progress.adjustCoins(-301);
  assert.equal(b.single("kiosk_shop", 0, 4, 7, 2).reason, "noCoins");
});
