// 1日の上限・コインの減衰・ドリル・べんきょうの きろく・7じ30ぷんと30ぷんのボーナス・お店の品数・1Fの駅。
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { recommend } from "../src/core/advisor/recommend.js";
import { Daily } from "../src/core/daily.js";
import { Settings } from "../src/core/settings.js";
import { loadStudyBook } from "../src/core/study.js";
import { decodeSave, encodeSave } from "../src/core/transfer.js";
import { DrillSystem } from "../src/core/sim/drill.js";
import { baseReward, createQuest } from "../src/core/sim/quests.js";
import { shopKey } from "../src/core/sim/shops.js";
import { Simulation } from "../src/core/sim/simulation.js";
import { StudyLog } from "../src/core/sim/studyLog.js";
import { Grid } from "../src/core/world/grid.js";
import { CONFIG, EventBus, Progress, StationMap, catalog, newBook, newFleet, seeded, setup } from "./helpers.mjs";

const read = (p) => JSON.parse(readFileSync(new URL(p, import.meta.url), "utf8"));
const study = await loadStudyBook(async (path) => read(`../${path.replace("./", "")}`));
const at = (day, h = 10, m = 0) => new Date(2027, 0, day, h, m);
const copy = (v) => JSON.parse(JSON.stringify(v));

function desk(seed = 1) {
  const bus = new EventBus(), progress = new Progress(CONFIG, bus), settings = new Settings(CONFIG), log = new StudyLog(CONFIG);
  return { bus, progress, settings, log, drill: new DrillSystem({ progress, book: newBook(), study, settings, log, config: CONFIG, random: seeded(seed) }) };
}
const right = (q) => (q.input === "order" ? q.answer[0] : q.answer);
const wrong = (q) => (q.input === "order" ? q.words : (q.answer + 1) % q.options.length);
/** 1セットを全問正解でとく。 */
function solveSet(d, topic = null) {
  assert.ok(d.drill.start(topic));
  let r;
  do r = d.drill.answer(right(d.drill.open().quest)); while (!r.done);
  return r;
}

// ---- えがおの上限 ----

test("昇進に数える えがおは、1日に お客さん10・べんきょう20 まで。次の日にもどる", () => {
  const { progress, bus } = desk();
  let full = 0;
  bus.on("smiles:full", () => full++);
  assert.deepEqual([progress.gain("guest", 8), progress.gain("guest", 8), progress.gain("guest", 1)], [8, 2, 0]);
  assert.equal(full, 0);
  assert.deepEqual([progress.gain("study", 19), progress.gain("study", 5), progress.gain("study", 5)], [19, 1, 0]);
  assert.deepEqual([progress.smiles, full], [30, 1]);
  const again = new Progress(CONFIG, new EventBus());
  again.load(copy(progress.serialize()));
  assert.equal(again.gain("study", 2), 0, "読み直しても上限のまま");
  again.nextDay();
  assert.equal(again.gain("study", 2), 2);
});

test("昇進は1日に1回まで。最高位までは7日かかる", () => {
  const sum = Object.values(CONFIG.limits.smiles).reduce((a, b) => a + b, 0), mins = CONFIG.ranks.map((r) => r.min);
  for (let i = 1; i < mins.length; i++) assert.ok(mins[i] - mins[i - 1] >= sum || i === 1);
  const { progress } = desk();
  let days = 0;
  while (progress.rank < 4) {
    const before = progress.rank;
    days++;
    progress.gain("guest", 99); progress.gain("study", 99);
    assert.ok(progress.rank - before <= 1);
    progress.nextDay();
  }
  assert.equal(days, 7);
});

test("古いセーブ：えがおも階級も減らない。こわれた記録は 0 から", () => {
  const p = new Progress(CONFIG, new EventBus());
  p.load({ smiles: 120, coins: 500, helped: { clock: 2 }, gained: { guest: "x", study: -4 } });
  assert.deepEqual([p.smiles, p.rank, p.rankName, p.quests, p.gained], [120, 3, "えきちょう", 2, { guest: 0, study: 0 }]);
});

test("階級の名前と、2F は えきちょう ほさ から", () => {
  assert.deepEqual(CONFIG.ranks.map((r) => r.name), ["みならい えきちょう", "えきちょう ほさ", "ふく えきちょう", "えきちょう", "うつのみや エリアちょう"]);
  assert.deepEqual(CONFIG.floors.map((f) => f.unlock ?? 0), [0, 1, 3]);
});

// ---- コインの減衰 ----

test("コインは 10問まで全額、20問まで半分、40問まで5、そのあと0", () => {
  const log = new StudyLog(CONFIG), q = { kind: "kanji", input: "choice", options: ["a"], answer: 0 };
  const paid = Array.from({ length: 45 }, () => { const n = log.pay(40); log.solve(q, true); return n; });
  assert.deepEqual([paid[0], paid[9], paid[10], paid[19], paid[20], paid[39], paid[40], paid[44]], [40, 40, 20, 20, 5, 5, 0, 0]);
  assert.equal(log.topics.get("kanji").ok, 45, "記録は続く");
  assert.equal(new StudyLog(CONFIG).pay(0), 0);
  const few = new StudyLog(CONFIG);
  few.solved = 15;
  assert.equal(few.pay(5), 5, "0にはしない");
});

test("国語の報酬は Lv.5 の額まで。算数は Lv.10 まで増える", () => {
  const pay = (kind, lv) => { let s = 0; for (let i = 1; i <= 40; i++) s = Math.max(s, baseReward(CONFIG, createQuest(kind, seeded(i), lv, { study, book: newBook() }))); return s; };
  for (const t of ["kanji", "study:g1_katakana"]) assert.equal(pay(t, 10), pay(t, 5));
  assert.ok(pay("clock", 10) > pay("clock", 5));
});

// ---- ドリル ----

test("ドリル：1セット5問。さいごまで とくと えがお+2。夜でも コインがもらえる", () => {
  const d = desk();
  d.progress.skipToNight();
  assert.equal(d.progress.dayDone, true);
  const coins = d.progress.coins, r = solveSet(d);
  assert.deepEqual([r.size, r.first, r.smiles, d.log.solved], [5, 5, 2, 5]);
  assert.ok(r.total > 0 && d.progress.coins === coins + r.total);
  assert.equal(d.drill.open(), null);
});

test("ドリル：1セットの中で同じ問題は出ない。単元をえらぶと、その単元だけ", () => {
  for (let seed = 1; seed <= 20; seed++) {
    const d = desk(seed);
    for (const topic of [null, "kanji", ...study.topics()]) {
      assert.ok(d.drill.start(topic));
      const quests = d.drill.set.quests;
      assert.equal(new Set(quests.map((q) => q.char ?? `${q.topic}/${q.item}`)).size, 5, String(topic));
      if (topic) assert.ok(quests.every((q) => (q.topic ?? q.kind) === topic));
    }
    assert.equal(d.drill.start("clock"), false, "国語だけ");
  }
});

test("まちがえた問題は、つぎのドリルで先に出る。1かいで正解すると消える", () => {
  const d = desk(4);
  d.drill.start("study:g1_particles");
  const q = d.drill.open().quest;
  assert.equal(d.drill.answer(wrong(q)).ok, false);
  const r = d.drill.answer(right(q));
  assert.equal(r.reduced, true);
  d.drill.leave();
  assert.deepEqual(d.log.weak.map(([t, id]) => [t, id]), [["study:g1_particles", q.item]]);
  assert.equal(d.log.report().review, q.options[q.answer]);
  d.drill.start();
  const first = d.drill.open().quest;
  assert.deepEqual([first.review, first.topic, first.item], [true, "study:g1_particles", q.item]);
  d.drill.answer(right(first));
  assert.equal(d.log.weak.length, 0);
});

test("ならべかえ：まちがえると覚えて、正しい順はどれでも正解", () => {
  const d = desk(2);
  d.drill.start("study:g1_word_order");
  const q = d.drill.open().quest;
  assert.equal(d.drill.answer(q.words).ok, false);
  assert.equal(d.log.weak[0][2], q.answer[0].join(" "));
  assert.equal(d.drill.answer(q.answer.at(-1)).ok, true);
  for (const bad of [null, 3, [], ["x"]]) assert.equal(d.drill.answer(bad).ok, false);
});

test("むずかしさ：level のある問題は、その範囲のときだけ出る", () => {
  const items = study.packs.get("g1_notices").items, hard = new Set(items.filter((i) => i.level?.[0] > 1).map((i) => i.id));
  assert.ok(hard.size);
  const seen = (lv) => { const s = new Set(); for (let i = 0; i < 400; i++) s.add(study.make("study:g1_notices", seeded(i), lv).item); return s; };
  assert.ok([...seen(1)].every((id) => !hard.has(id)));
  assert.ok([...hard].every((id) => seen(5).has(id)));
});

test("きろくのセーブ：ひきつぎで もどる。こわれた値は捨てる", () => {
  const d = desk(3);
  solveSet(d);
  d.log.miss({ kind: "study", topic: "study:g1_particles", item: "pa01", input: "choice", options: ["へ"], answer: 0 });
  const back = decodeSave(encodeSave({ version: 2, placements: [], progress: {}, study: d.log.serialize() }));
  const b = new StudyLog(CONFIG);
  b.load(back.study);
  assert.deepEqual(b.serialize(), copy(d.log.serialize()));
  for (const bad of [undefined, null, 5, [], { solved: "x", topics: [null, [1, 2, 3], ["kanji", -1, 0]], weak: [["a"], 3, [1, 2, 3]] }]) {
    b.load(bad);
    assert.deepEqual(b.serialize(), { solved: 0, topics: [], weak: [] });
  }
  b.load(back.study);
  b.begin();
  assert.deepEqual([b.solved, b.topics.size, b.weak.length], [0, 0, 1], "次の日も、まちがえた問題は のこる");
});

// ---- ❗とラッシュ ----

test("❗もラッシュも記録に入る。コインの減衰に数えるのは❗だけ", () => {
  const g = setup({ seed: 5, autoDay: false });
  g.sim.settings.setSubject("math");
  assert.ok(g.sim.rush.start());
  for (let i = 0; i < 3; i++) g.sim.rush.answer(g.sim.rush.open().quest.answer);
  const total = () => [...g.sim.log.topics.values()].reduce((n, r) => n + r.ok, 0);
  assert.deepEqual([total(), g.sim.log.solved, g.progress.quests], [3, 0, 0]);
  assert.equal(Object.values(g.progress.helped).reduce((a, b) => a + b, 0), 3, "レポートにも出る");
  g.run(8);
  g.sim.service.plan = [];
  let p = null;
  for (let i = 0; i < 200 && !p; i++) { p = g.sim.service.start("lost", true); if (!p) g.run(0.2); }
  g.sim.service.answer(p, g.sim.service.open(p).answer);
  assert.deepEqual([total(), g.sim.log.solved, g.progress.quests], [4, 1, 1]);
});

test("ラッシュで まちがえずに正解した問題だけ、1かいで せいかい に数える", () => {
  const g = setup();
  g.sim.settings.setSubject("math");
  g.sim.rush.start();
  const q = g.sim.rush.open().quest;
  g.sim.rush.answer(-1);
  for (let i = 0; i < 3; i++) g.sim.rush.answer(g.sim.rush.open().quest.answer);
  assert.equal(g.sim.log.topics.get(q.kind).first, 0);
  assert.equal([...g.sim.log.topics.values()].reduce((n, r) => n + r.first, 0), 2);
});

// ---- よる 7じ30ぷん・30ぷん ----

const day = () => { const d = new Daily(CONFIG); d.sync(at(1, 6)); return d; };

test("7じ30ぷん までに、30ぷん いないで おわれば +100。どちらかをすぎたら なし", () => {
  for (const [h, m, min, bonus] of [[19, 30, 30, 200], [19, 31, 10, 100], [18, 0, 31, 100], [18, 0, 0, 200], [21, 0, 60, 100]]) {
    const d = day();
    d.tick(at(1, 12), min * 60);
    d.finish(at(1, h, m));
    assert.equal(d.sync(at(2)).bonus, bonus, `${h}:${m} ${min}ぷん`);
    assert.equal(d.played, 0, "次の日は 0 から");
  }
  const d = day();
  assert.equal(d.finish(at(2, 0, 30)).early, false, "日付をまたいだ夜中");
});

test("おわったあとも あそびつづけたら、増えるぶんは なし。2ふんまでは よい", () => {
  for (const [when, sec, bonus] of [[at(1, 20), 100, 200], [at(1, 20), 130, 100], [at(1, 18), 130, 200], [at(1, 18), 1900, 100]]) {
    const d = day();
    d.tick(at(1, 12), 60);
    d.finish(at(1, 17));
    d.tick(when, sec);
    const b = new Daily(CONFIG);
    b.load(copy(d.serialize()));
    assert.equal(b.sync(at(2)).bonus, bonus, `${sec}`);
  }
});

test("もうすぐの お知らせ：のこり5ふんから。すぎたら・おわったら 出ない", () => {
  const d = day();
  assert.equal(d.warning(at(1, 19, 24)), null);
  assert.equal(d.warning(at(1, 19, 25)), "play_late");
  assert.equal(d.warning(at(1, 19, 31)), null);
  d.tick(at(1, 10), 25 * 60);
  assert.equal(d.warning(at(1, 10)), "play_soon");
  d.tick(at(1, 10), 6 * 60);
  assert.equal(d.warning(at(1, 10)), null);
  const e = day();
  e.tick(at(1, 10), 26 * 60);
  e.finish(at(1, 10));
  assert.equal(e.warning(at(1, 10)), null);
});

test("あそんだ時間のセーブ：古いセーブは 0、こわれた値も 0", () => {
  for (const played of [undefined, "x", -5, null]) {
    const d = new Daily(CONFIG);
    d.load({ date: "2027-01-01", played });
    assert.equal(d.minutes, 0);
  }
});

// ---- お店の品数 ----

test("お店は1日の品数だけ売る。売り切れを知らせ、次の日にもどる", () => {
  const g = setup({ seed: 2, autoDay: false });
  const pl = g.place("vending_machine", 0, 6, 9, 2), part = catalog.get("vending_machine");
  let out = 0;
  g.bus.on("shop:soldout", () => out++);
  for (let i = 0; i < 600 && !g.progress.dayDone; i++) g.run(1);
  const sold = g.progress.sales.get(shopKey(pl)) ?? 0;
  assert.ok(sold <= part.stock * part.effect.coins && sold > 0, String(sold));
  g.progress.sales.set(shopKey(pl), part.stock * part.effect.coins);
  assert.equal(g.progress.soldOut(shopKey(pl), part), true);
  g.sim.openDay();
  assert.equal(g.progress.soldOut(shopKey(pl), part), false);
  assert.ok(out <= 1);
});

// ---- 1Fの駅・キャラクター ----

function small(smiles = 0) {
  const map = new StationMap(new Grid(CONFIG.map, CONFIG.floors, CONFIG.floorHeight), catalog);
  map.loadPreset(read("../data/preset_1f.json"));
  const bus = new EventBus(), progress = new Progress(CONFIG, bus);
  progress.load({ smiles });
  const sim = new Simulation({ map, progress, bus, config: CONFIG, random: seeded(1), fleet: newFleet(), book: newBook(), study });
  return { map, bus, progress, sim };
}

test("スキップ用の1Fの駅：2Fを使わず、電車が来て、お客さんが改札を通って乗る", () => {
  const g = small();
  assert.equal(g.map.usedTop, 0);
  assert.ok([...g.map.placements.values()].every((pl) => pl.floor === 0 && !catalog.get(pl.part).unlock));
  assert.ok([...g.map.placements.values()].some((pl) => pl.part === "manual_gate"));
  for (let t = 0; t < 120; t += 0.05) g.sim.update(0.05);
  assert.ok(g.progress.stats.boarded > 0 && g.progress.stats.alighted > 0, JSON.stringify(g.progress.stats));
});

test("2F が使えないうちは、2かいの問題も エレベーターの おすすめも出ない", () => {
  const g = small(), kinds = new Set();
  g.sim.settings.setSubject("balance");
  const spin = (s) => { for (let i = 0; i < 1500; i++) { kinds.add(s.sim.service.nextKind()); s.sim.service.commit?.(); } };
  spin(g);
  assert.ok(!kinds.has("access") && kinds.has("lost"));
  assert.notEqual(recommend(g.sim), "advise_elevator");
  const h = small(20);
  h.sim.settings.setSubject("balance");
  spin(h);
  assert.ok(kinds.has("access"));
});

test("登場人物：問題の話し手は全員いて、名前は ひらがなだけ", () => {
  const { characters, quests } = read("../data/characters.json"), ids = new Set(characters.map((c) => c.id));
  for (const c of characters) assert.doesNotMatch(c.name + c.role, /[一-龠a-zA-Z]/);
  for (const id of Object.values(quests)) assert.ok(ids.has(id), id);
  for (const p of study.packs.values()) for (const s of [p.speaker, ...p.items.map((i) => i.speaker)]) assert.ok(!s || ids.has(s), `${p.id} ${s}`);
});

test("問題は150問以上。ID はかさならず、2択と ならべかえもある", () => {
  const packs = [...study.packs.values()], ids = packs.flatMap((p) => p.items.map((i) => i.id));
  assert.ok(ids.length >= 150, String(ids.length));
  assert.equal(new Set(ids).size, ids.length);
  assert.ok(packs.some((p) => p.template === "order") && packs.some((p) => p.items.some((i) => i.wrong?.length === 1)));
  for (const i of study.packs.get("g1_word_order").items) assert.equal(new Set(i.accept.map((a) => a.join())).size, i.accept.length);
});
