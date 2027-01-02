// 改札収入・減額・単線削除ガード・直前バックアップ・問題パック・教科バランス・手動改札・チュートリアル。
import test from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { Builder } from "../src/core/build.js";
import { recommend } from "../src/core/advisor/recommend.js";
import { SaveStore } from "../src/core/save.js";
import { Settings } from "../src/core/settings.js";
import { StudyBook, TEMPLATES, loadStudyBook } from "../src/core/study.js";
import { decodeSave, encodeSave } from "../src/core/transfer.js";
import { STEPS, Tutorial } from "../src/core/tutorial.js";
import { createQuest, judgeQuest } from "../src/core/sim/quests.js";
import { RushSystem } from "../src/core/sim/rush.js";
import { Simulation } from "../src/core/sim/simulation.js";
import { MATH } from "../src/core/sim/topics.js";
import { Grid } from "../src/core/world/grid.js";
import { CONFIG, EventBus, Progress, StationMap, catalog, newBook, newFleet, seeded, setup } from "./helpers.mjs";

const read = (p) => JSON.parse(readFileSync(new URL(p, import.meta.url), "utf8"));
const study = await loadStudyBook(async (path) => read(`../${path.replace("./", "")}`));
const PACKS = read("../data/study_packs/index.json").packs;

// ---- 経済 ----

test("改札は 1回 2コイン。初期の駅の1日の改札収入は、およそ 260コイン", () => {
  assert.equal(catalog.get("ticket_gate").effect.coins, 2);
  assert.equal(catalog.get("manual_gate").effect.coins, 2);
  let total = 0;
  for (let seed = 1; seed <= 6; seed++) {
    const g = setup({ seed, autoDay: false });
    let gate = 0;
    g.bus.on("gate:pass", ({ coins }) => (gate += coins));
    for (let i = 0; i < 600 && !g.progress.dayDone; i++) g.run(1);
    total += gate;
  }
  const average = total / 6;
  assert.ok(average > 180 && average < 340, `1日の改札収入 ${average}`);
});

test("3択は、まちがえたあとの正解が半分。1回で正解なら全額", () => {
  const g = setup({ seed: 5, autoDay: false });
  g.run(8);
  const { service } = g.sim;
  service.plan = [];
  const ask = (miss) => {
    let p = null;
    for (let i = 0; i < 200 && !p; i++) { p = service.start("lost", true); if (!p) g.run(0.2); }
    const q = service.open(p);
    if (miss) assert.equal(service.answer(p, (q.answer + 1) % q.options.length).ok, false);
    return service.answer(p, q.answer);
  };
  const first = ask(false), second = ask(true);
  assert.deepEqual([first.coins, first.reduced], [20, false]);
  assert.deepEqual([second.coins, second.reduced], [10, true]);
});

test("ラッシュも、まちがえたら クリアボーナスが半分", () => {
  const g = setup();
  g.sim.settings.setSubject("math");
  assert.ok(g.sim.rush.start());
  const { rush } = g.sim;
  let r;
  for (let i = 0; i < 3; i++) {
    const { quest } = rush.open();
    if (!i) { rush.answer(-1); if (quest.input !== "choice") rush.offer.missed = true; }
    r = rush.answer(quest.answer);
  }
  assert.deepEqual([r.coins, r.reduced], [30, true]);
});

// ---- 誤操作の防止 ----

test("4こ以上まとめて消すときは確認。3こまでは すぐ消す", () => {
  const g = setup();
  const builder = new Builder({ map: g.map, progress: g.progress });
  const plan = (n) => builder.eraseStroke(0, { x: 1, z: 6 }, { x: n, z: 6 });
  assert.deepEqual([plan(3).targets.length, plan(3).confirm], [3, false]);
  assert.deepEqual([plan(4).targets.length, plan(4).confirm], [4, true]);
});

test("電車の通る線路は「でんしゃが こなくなる」、ほかの物は そのまま消せる", () => {
  const g = setup();
  const rail = g.map.byBehavior("rail")[0];
  assert.equal(g.sim.stopsTrain(rail), true);
  assert.equal(g.sim.stopsTrain(g.map.objectAt(0, 4, 8)), false);
  const extra = g.place("rail_jr", 0, 0, 11, 0); // 端まで つながっていない線路
  assert.equal(g.sim.stopsTrain(extra), false);
});

test("「さいしょから」の前のセーブを1つ残し、そのまま読み戻せる", () => {
  const data = new Map();
  const store = new SaveStore({ getItem: (k) => data.get(k) ?? null, setItem: (k, v) => data.set(k, String(v)), removeItem: (k) => data.delete(k) });
  assert.equal(store.loadBeforeReset(), null);
  store.keepBeforeReset({ placements: [["rail_jr", 0, 0, 2, 0, 0]], progress: { coins: 900 } });
  store.save({ placements: [], progress: { coins: 300 } });
  assert.deepEqual([store.loadBeforeReset().progress.coins, store.load().progress.coins], [900, 300]);
  store.keepBeforeReset({ placements: [], progress: { coins: 5 } });
  assert.equal(store.loadBeforeReset().progress.coins, 5, "残すのは直前の1つだけ");
});

// ---- 問題パック ----

test("index.json に書いたパックが全部読めて、ひな形は4種類、どの問題も形がそろっている", () => {
  const files = readdirSync(new URL("../data/study_packs/", import.meta.url)).filter((f) => f !== "index.json").map((f) => f.replace(".json", ""));
  assert.deepEqual(files.sort(), [...PACKS].sort());
  assert.deepEqual([...study.packs.keys()], PACKS);
  assert.deepEqual([...new Set([...study.packs.values()].map((p) => p.template))].sort(), [...TEMPLATES].sort());
  for (const name of PACKS) {
    const raw = read(`../data/study_packs/${name}.json`);
    assert.equal(study.packs.get(name).items.length, raw.items.length, `${name}: 使えない問題がある`);
    assert.ok(raw.items.length >= 10);
  }
});

test("国語の全ジャンル：正解は1つ（ならべかえは、書いてある順だけ）。文はひらがな・カタカナ・数字だけ", () => {
  for (const pack of PACKS) {
    for (let seed = 1; seed <= 200; seed++) {
      const q = createQuest(`study:${pack}`, seeded(seed), 3, { study, book: newBook() });
      assert.deepEqual([q.kind, q.pack, q.level], ["study", pack, 3]);
      if (q.input === "order") {
        assert.doesNotMatch([q.text, q.hint, ...q.words].join(""), /[一-龠a-zA-Z]/);
        assert.equal(judgeQuest(q, q.words).ok, false, "はじめから正しい順");
        for (const a of q.answer) assert.equal(judgeQuest(q, a).ok, true);
        continue;
      }
      assert.ok(q.options.length >= 2 && q.options.length <= 4);
      assert.equal(new Set(q.options).size, q.options.length);
      assert.doesNotMatch([q.text, q.hint, q.sentence, q.question, ...(q.lines ?? []), ...q.options].join(""), /[一-龠a-zA-Z]/);
      assert.equal(judgeQuest(q, q.answer).ok, true);
      for (let i = 0; i < q.options.length; i++) if (i !== q.answer) assert.ok(!judgeQuest(q, i).ok && judgeQuest(q, i).hint);
    }
  }
});

test("カタカナ・くっつきことば・はんたいことばの中身", () => {
  const items = (id) => study.packs.get(id).items;
  for (const word of ["チューリップ", "チョコレート", "アイスクリーム", "タクシー", "エレベーター", "ハンバーガー", "サンドイッチ", "ジュース", "ロボット"]) {
    assert.ok(items("g1_katakana").some((i) => i.answer === word), word);
  }
  const blank = (s) => items("g1_particles").find((i) => i.sentence === s)?.answer;
  assert.deepEqual([blank("えき ［ ］ いこう！"), blank("きっぷ ［ ］ かうよ"), blank("でんしゃ ［ ］ はやい")], ["へ", "を", "は"]);
  const opposite = Object.fromEntries(items("g1_opposites").map((i) => [i.text.match(/「(.+?)」/)[1], i.answer]));
  for (const [a, b] of [["はやい", "おそい"], ["うえ", "した"], ["いりぐち", "でぐち"], ["あさ", "よる"], ["おおきい", "ちいさい"], ["ながい", "みじかい"]]) assert.equal(opposite[a], b, a);
  for (const i of items("g1_notices")) assert.ok(i.lines.length >= 2 && i.lines.length <= 3 && i.question.endsWith("？"));
});

test("こわれたパックや問題はとばす。読めないパックがあっても、ほかは使える", async () => {
  const good = { answer: "あ", wrong: ["い", "う"], picture: "🐜" };
  const book = new StudyBook([null, { id: "x", template: "nope", items: [good] }, { id: "ok", template: "picture_choice", text: "どれ？", hint: "ヒント", items: [good, { answer: "あ", wrong: ["あ", "い"], picture: "x" }, { answer: "あ" }, null] },
    { id: "f", template: "fill_blank", text: "t", hint: "h", items: [{ sentence: "あなが ない", answer: "は", wrong: ["を", "へ"] }] }]);
  assert.deepEqual(book.topics(), ["study:ok"]);
  assert.equal(book.packs.get("ok").items.length, 1);
  assert.equal(book.make("study:none"), null);
  assert.equal(createQuest("study:none", seeded(1), 1, { study: book, book: newBook() }).kind, "kanji");
  const partial = await loadStudyBook(async (path) => {
    if (path.endsWith("index.json")) return { packs: ["g1_katakana", "missing"] };
    if (path.endsWith("missing.json")) throw new Error("404");
    return read("../data/study_packs/g1_katakana.json");
  });
  assert.deepEqual(partial.topics(), ["study:g1_katakana"]);
});

// ---- 教科バランス ----

function school(mode, seed = 1) {
  const map = new StationMap(new Grid(CONFIG.map, CONFIG.floors, CONFIG.floorHeight), catalog);
  map.loadPreset(read("../data/preset_station.json"));
  const bus = new EventBus(), progress = new Progress(CONFIG, bus), settings = new Settings(CONFIG);
  settings.setSubject(mode);
  return new Simulation({ map, progress, bus, config: CONFIG, random: seeded(seed), fleet: newFleet(), book: newBook(), study, settings });
}
const subjectOf = (t) => (t === "kanji" || t.startsWith("study:") ? "kokugo" : MATH.includes(t) ? "math" : "life");

test("べんきょうの しかた：こくごメインは国語が7〜8割、さんすうメインは算数が7〜8割、バランスは半々", () => {
  const share = (mode) => {
    const { service } = school(mode, 11), n = { kokugo: 0, math: 0, life: 0 };
    for (let day = 0; day < 200; day++) {
      service.begin();
      for (let i = 0; i < 3; i++) { n[subjectOf(service.nextKind())]++; service.commit(); }
    }
    return Object.fromEntries(Object.entries(n).map(([k, v]) => [k, v / 600]));
  };
  const ko = share("kokugo"), ma = share("math"), mix = share("balance");
  assert.ok(ko.kokugo >= 0.7 && ko.kokugo <= 0.8, JSON.stringify(ko));
  assert.ok(ma.math >= 0.7 && ma.math <= 0.8, JSON.stringify(ma));
  assert.ok(Math.abs(mix.kokugo - mix.math) < 0.07, JSON.stringify(mix));
});

test("こくごメインでは、漢字と全ジャンルが出る。ラッシュの大部分も国語", () => {
  const sim = school("kokugo", 3), seen = new Set();
  for (let day = 0; day < 120; day++) {
    sim.service.begin();
    for (let i = 0; i < 3; i++) { seen.add(sim.service.nextKind()); sim.service.commit(); }
  }
  for (const t of ["kanji", ...study.topics()]) assert.ok(seen.has(t), t);
  let kokugo = 0, all = 0;
  for (let i = 0; i < 100; i++) for (const slot of sim.rush.slots()) { all++; if (subjectOf(slot[0]) === "kokugo") kokugo++; }
  assert.ok(kokugo / all > 0.75 && kokugo / all < 0.97, String(kokugo / all));
  assert.ok(sim.rush instanceof RushSystem);
});

test("べんきょうの しかたは、セーブと データうつしに のこる", () => {
  const a = new Settings(CONFIG);
  assert.equal(a.subject, "kokugo");
  assert.ok(a.setSubject("math") && !a.setSubject("eigo"));
  const save = { version: 2, placements: [], progress: {}, settings: a.serialize(), tutorial: { done: false, step: 2 } };
  const back = decodeSave(encodeSave(save)), b = new Settings(CONFIG);
  b.load(back.settings);
  assert.equal(b.subject, "math");
  assert.deepEqual(back.tutorial, { done: false, step: 2 });
});

// ---- 手動改札 ----

test("手動改札は、置けて通れて、自動改札より時間がかかる", () => {
  const passTime = (id) => {
    const g = setup({ seed: 2, autoDay: false });
    for (const pl of [...g.map.placements.values()]) if (pl.part === "ticket_gate") g.map.remove(pl.id);
    g.place(id, 1, 18, 9);
    const p = g.sim.passengers;
    let start = null, time = null, who = null;
    for (let t = 0; t < 120 && time === null; t += 0.05) {
      g.sim.update(0.05);
      who ??= p.list.find((q) => q.state === "link" && q.link.link.kind === "gate");
      if (who && start === null) start = t;
      if (who && who.state !== "link") time = t - start;
    }
    assert.ok(time !== null, `${id} を だれも通らない`);
    return time;
  };
  const manual = passTime("manual_gate"), auto = passTime("ticket_gate");
  assert.ok(manual > auto + 1, `手動 ${manual.toFixed(2)}秒 / 自動 ${auto.toFixed(2)}秒`);
  const part = catalog.get("manual_gate");
  assert.deepEqual([part.gate, part.manual, part.mark], ["ticket", true, "both"]);
  assert.ok(part.cost <= 20);
});

// ---- チュートリアル ----

/** 更地の、はじめてのゲーム。 */
function fresh(seed = 1) {
  const map = new StationMap(new Grid(CONFIG.map, CONFIG.floors, CONFIG.floorHeight), catalog);
  const bus = new EventBus(), progress = new Progress(CONFIG, bus), tutorial = new Tutorial(CONFIG);
  tutorial.start();
  const sim = new Simulation({ map, progress, bus, config: CONFIG, random: seeded(seed), fleet: newFleet(), book: newBook(), study, tutorial });
  const builder = new Builder({ map, progress });
  const change = () => sim.mapChanged();
  const build = (id, from, to = from, rot = 0) => {
    builder.allowed = tutorial.allowed;
    const plan = builder.stroke(id, 0, from, to, rot);
    assert.ok(plan.ok, `${id}: ${plan.reason}`);
    builder.place(plan);
    change();
  };
  const one = (id, x, z) => {
    builder.allowed = tutorial.allowed;
    const plan = builder.single(id, 0, x, z, 0);
    assert.ok(plan.ok, `${id}: ${plan.reason}`);
    builder.place(plan);
    change();
  };
  const run = (sec) => { for (let t = 0; t < sec; t += 0.05) sim.update(0.05); };
  const until = (test, sec = 120) => { for (let t = 0; t < sec && !test(); t += 0.05) sim.update(0.05); assert.ok(test(), `時間切れ（${tutorial.id}）`); };
  return { map, progress, sim, tutorial, builder, build, one, run, until };
}

test("建てている間は、何分たっても 電車も お客さんも ❗も ラッシュも来ず、1日が進まない", () => {
  const g = fresh();
  g.tutorial.next();
  g.build("rail_jr", { x: 0, z: 7 }, { x: 23, z: 7 });
  g.run(600);
  assert.deepEqual([g.progress.trains, g.progress.dayDone, g.sim.passengers.list.length, g.sim.service.waiting.length, g.progress.rushes, g.progress.coins], [0, false, 0, 0, 0, 240]);
  assert.ok(g.sim.trains.trains.every((t) => t.phase === "away"));
  assert.equal(g.sim.rush.offer, null);
});

test("7ステップ：あいさつ → 線路 → ホームのはし → 改札と出入口 → はじめての電車 → ❗の国語 → 完了", () => {
  const g = fresh(), { tutorial } = g;
  assert.deepEqual([tutorial.id, tutorial.guide().no, tutorial.guide().total, g.progress.coins], ["hello", 1, 7, 300]);
  assert.equal(g.builder.single("rail_jr", 0, 0, 6, 0).ok, true);
  g.builder.allowed = tutorial.allowed;
  for (let step = 0; step < STEPS.length; step++) { // どのステップでも、パーツバーは空にならず、案内のパーツが置ける
    const t = new Tutorial(CONFIG);
    t.sim = g.sim;
    t.start();
    t.step = step;
    assert.ok(t.allowed.size > 0 && (!t.guide().part || t.allowed.has(t.guide().part)), STEPS[step]);
  }
  tutorial.next();
  assert.deepEqual([tutorial.id, tutorial.guide().part, tutorial.guide().cells.length], ["rail", "rail_jr", 72]);
  g.builder.allowed = tutorial.allowed;
  assert.equal(g.builder.single("vending_machine", 0, 3, 3, 0).reason, "tutorialPart");
  g.build("rail_jr", { x: 0, z: 7 }, { x: 23, z: 7 });
  assert.equal(tutorial.id, "edge");
  g.build("platform_edge", { x: 7, z: 9 }, { x: 16, z: 9 }, 2);
  assert.deepEqual([tutorial.id, tutorial.guide().id], ["station", "floor"]);
  g.build("floor_normal", { x: 7, z: 10 }, { x: 16, z: 13 });
  assert.equal(tutorial.guide().id, "gate");
  g.one("manual_gate", 11, 11);
  assert.equal(tutorial.guide().id, "exit");
  g.one("station_exit", 13, 13);
  assert.equal(tutorial.id, "train");
  assert.equal(g.progress.coins, 300 - 60 - 100 - 20, "300コインで足りる");
  assert.equal(g.sim.passengers.list.length, CONFIG.tutorial.boarders);

  let gates = 0;
  g.sim.bus.on("gate:pass", () => gates++);
  g.until(() => tutorial.id === "quest");
  assert.ok(g.progress.stats.boarded > 0, "乗った人がいる");
  assert.ok(g.progress.stats.alighted > 0 && gates >= CONFIG.tutorial.boarders, `改札 ${gates}`);
  g.run(200);
  assert.equal(g.progress.trains, 0, "本数は進まない");
  assert.equal(g.sim.trains.trains.filter((t) => t.phase !== "away").length, 0, "練習の電車は1本だけ");

  const p = g.sim.service.waiting[0];
  assert.ok(p, "❗のお客さんがいる");
  g.run(CONFIG.service.waitFor + 5);
  assert.equal(g.sim.service.waiting[0], p, "ずっと待つ");
  const q = g.sim.service.open(p);
  assert.deepEqual([q.kind, q.pack, q.level], ["study", "g1_katakana", 1]);
  assert.equal(g.sim.service.answer(p, q.answer).ok, true);
  assert.equal(tutorial.id, "finish");

  const coins = g.progress.coins;
  assert.equal(tutorial.finish(), CONFIG.tutorial.reward);
  assert.deepEqual([tutorial.done, g.progress.coins - coins, g.progress.trains, g.builder.allowed && tutorial.allowed], [true, CONFIG.tutorial.reward, 0, null]);
  g.until(() => g.progress.trains >= 1, 90);
});

test("とちゅうで こわしたら、その前のステップに もどる。読み直しても つづきから", () => {
  const g = fresh(), { tutorial } = g;
  tutorial.next();
  g.build("rail_jr", { x: 0, z: 7 }, { x: 23, z: 7 });
  g.build("platform_edge", { x: 7, z: 9 }, { x: 16, z: 9 }, 2);
  g.map.remove(g.map.floorAt(0, 12, 7).id);
  g.sim.mapChanged();
  assert.equal(tutorial.id, "rail");

  const again = new Tutorial(CONFIG);
  again.load(JSON.parse(JSON.stringify(tutorial.serialize())));
  assert.deepEqual([again.active, again.id], [true, "rail"]);
});

test("古いセーブには チュートリアルを出さない。スキップしたら、そのあと ふつうに電車が来る", () => {
  for (const data of [undefined, null, 5, {}, { done: true, step: 3 }]) {
    const t = new Tutorial(CONFIG);
    t.load(data);
    assert.equal(t.active, false, JSON.stringify(data));
  }
  const t = new Tutorial(CONFIG);
  t.load({ done: false, step: 99 });
  assert.equal(t.id, "finish");
  const g = fresh();
  g.tutorial.skip();
  g.map.loadPreset(read("../data/preset_station.json"));
  g.sim.restart();
  g.until(() => g.progress.trains >= 1, 90);
});

test("「いま おすすめの こうじ」：駅の足りない所から順に教える", () => {
  const g = setup({ autoDay: false });
  assert.equal(recommend(g.sim), "advise_vending");
  g.place("vending_machine", 0, 12, 9, 2);
  assert.equal(recommend(g.sim), "advise_bench");
  for (const pl of g.map.byBehavior("rail")) g.map.remove(pl.id);
  g.sim.mapChanged();
  assert.equal(recommend(g.sim), "no_track");
  const lines = read("../data/advisor_lines.json");
  for (const key of ["advise_elevator", "advise_auto_gate", "advise_vending", "advise_bench", "advise_shop", "advise_rail", "advise_good", "no_track"]) assert.ok(lines[key]?.length, key);
});
