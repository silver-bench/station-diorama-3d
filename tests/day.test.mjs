// 1日の区切り：終電 → 夜間工事 → 次の日とボーナス。じこしんこくと、AI なしの報告判定。
import test from "node:test";
import assert from "node:assert/strict";
import { createReportJudge, findTopics, judgeReport, MOODS } from "../src/core/advisor/reportJudge.js";
import { Builder } from "../src/core/build.js";
import { Daily, dateKey } from "../src/core/daily.js";
import { CONFIG, setup } from "./helpers.mjs";

const at = (day, h = 10, m = 0) => new Date(2027, 0, day, h, m);
/** 終電まで進める。 */
const untilNight = (g) => { for (let i = 0; i < 400 && !g.log.dayEnd; i++) g.run(1); assert.equal(g.log.dayEnd, 1, "終電にならない"); };

test("1路線なら 6本で営業が終わり、夜は電車もお客さんも来ない。収入もゼロ", () => {
  const g = setup({ autoDay: false });
  let arrived = 0;
  g.bus.on("train:arriving", () => arrived++);
  untilNight(g);
  assert.equal(g.progress.dayTrains, 6);
  assert.equal(arrived, 6);
  assert.equal(g.progress.dayDone, true);
  const { coins } = g.progress;
  g.run(200);
  g.progress.earn(50);
  assert.equal(arrived, 6);
  assert.equal(g.log.dayEnd, 1, "終電の知らせは 1回だけ");
  assert.equal(g.sim.passengers.list.length, 0);
  assert.equal(g.progress.coins, coins);
});

test("同じ路線の線路がいくつあっても、1日の電車は合わせて 6本", () => {
  const g = setup({ autoDay: false });
  g.progress.load({ smiles: 50 }); // 32×24
  g.sim.syncArea();
  for (const z of [15, 18, 21]) for (let x = 0; x < 32; x += 4) g.map.add("rail_straight", 0, x, z, 0, 0);
  g.sim.mapChanged();
  assert.equal(g.sim.trains.trains.length, 4);
  let arrived = 0, departed = 0;
  g.bus.on("train:arriving", () => arrived++);
  g.bus.on("train:departed", () => departed++);
  untilNight(g);
  assert.deepEqual([arrived, departed], [6, 6]);
});

test("夜間工事：手持ちコインの分だけ置けて、消すことも、もどすこともできる", () => {
  const g = setup({ autoDay: false });
  g.progress.skipToNight();
  g.sim.closeDay();
  g.progress.adjustCoins(320 - g.progress.coins);
  const b = new Builder(g);
  assert.equal(b.place(b.single("vending_machine", 0, 5, 8, 0)).length, 1);
  g.sim.mapChanged();
  assert.equal(g.progress.coins, 20);
  assert.equal(b.single("bench_std", 0, 2, 8, 0).reason, "noCoins");
  b.erase(g.map.objectAt(0, 5, 8));
  assert.equal(g.progress.coins, 320);
  b.undo();
  assert.equal(g.progress.coins, 20);
  g.run(5);
});

test("夜に保存して読み直しても、夜のまま", () => {
  const g = setup({ autoDay: false });
  g.progress.skipToNight();
  g.progress.load(JSON.parse(JSON.stringify(g.progress.serialize())));
  assert.equal(g.progress.dayDone, true);
});

test("次の日の朝は、また電車が来て、かせげる", () => {
  const g = setup({ autoDay: false });
  untilNight(g);
  g.sim.openDay();
  assert.deepEqual([g.progress.day, g.progress.trains, g.progress.stats.coins], [2, 0, 0]);
  g.run(60);
  assert.ok(g.progress.stats.coins > 0);
});

test("同じ日のうちは次の日にならない。日付が変わると次の日になる", () => {
  const d = new Daily(CONFIG);
  assert.equal(d.sync(at(1, 8)), null, "はじめて遊ぶ日");
  assert.equal(d.sync(at(1, 23, 59)), null);
  assert.deepEqual(d.sync(at(2, 0, 0)), { bonus: 0, early: false }, "おわるを押していなければボーナスなし");
  assert.equal(d.sync(at(2, 12)), null);
  assert.equal(dateKey(at(5)), "2027-01-05");
});

test("ボーナス：7じ30ぷん までに おわると 200、すぎたら 100。1回だけ", () => {
  for (const [h, m, bonus] of [[19, 30, 200], [19, 31, 100], [7, 5, 200]]) {
    const d = new Daily(CONFIG);
    d.sync(at(1, 6));
    assert.equal(d.finish(at(1, h, m)).time, `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`);
    const copy = new Daily(CONFIG);
    copy.load(JSON.parse(JSON.stringify(d.serialize())));
    assert.equal(copy.sync(at(1, 23)), null);
    assert.equal(copy.sync(at(2, 7)).bonus, bonus, `${h}:${m}`);
    assert.equal(copy.finished, null);
    assert.equal(copy.sync(at(3)).bonus, 0);
  }
  const d = new Daily(CONFIG);
  d.sync(at(1));
  d.finish(at(1, 18));
  assert.equal(d.finish(at(1, 22)).time, "18:00", "最初の記録を残す");
  const late = new Daily(CONFIG);
  late.sync(at(1));
  assert.equal(late.finish(at(2, 0, 30)).early, false, "日付をまたいだ夜中は、早い切り上げではない");
});

test("時計がもどされても次の日にはならず、そのあとの日付で進める", () => {
  const d = new Daily(CONFIG);
  d.sync(at(20));
  d.claim("homework");
  assert.equal(d.sync(at(3)), null);
  assert.equal(d.claim("homework"), 0);
  assert.ok(d.sync(at(4)));
});

test("検証モードの「つぎのひへ」：同じ日付でも次の日になり、翌日もふつうに進む", () => {
  const d = new Daily(CONFIG);
  d.sync(at(1));
  d.finish(at(1, 15));
  d.claim("chores");
  assert.equal(d.nextDay(at(1, 15)).bonus, 200);
  assert.equal(d.claim("chores"), 30);
  assert.equal(d.sync(at(1, 16)), null);
  assert.ok(d.sync(at(2)));
});

test("じこしんこくは、それぞれ 1日1回。次の日にまたできる", () => {
  const d = new Daily(CONFIG);
  d.sync(at(1));
  assert.deepEqual(["homework", "chores", "sports", "nazo"].map((id) => d.claim(id)), [50, 30, 30, 0]);
  const copy = new Daily(CONFIG);
  copy.load(JSON.parse(JSON.stringify(d.serialize())));
  for (const id of ["homework", "chores", "sports"]) assert.equal(copy.claim(id), 0);
  copy.sync(at(2));
  assert.equal(copy.claim("homework"), 50);
});

test("できごとの報告も 1日1回。読み直しても残る", () => {
  const d = new Daily(CONFIG);
  d.sync(at(1));
  const r = judgeReport({ text: "さんすう", mood: "effort" });
  assert.equal(d.submit({ mood: "effort", ...r }), 50);
  assert.equal(d.submit({ mood: "fun", ...r }), 0);
  const copy = new Daily(CONFIG);
  copy.load(JSON.parse(JSON.stringify(d.serialize())));
  assert.equal(copy.report.news, r.news);
  assert.equal(copy.submit(r), 0);
  copy.sync(at(2));
  assert.equal(copy.submit(r), 50);
});

test("こわれた記録は捨てて、まっさらな日として始める", () => {
  for (const bad of [undefined, null, 5, "x", [], {}, { date: "きのう" }, { date: 20270101 }]) {
    const d = new Daily(CONFIG);
    d.load(bad);
    assert.equal(d.sync(at(1)), null);
    assert.equal(d.claim("homework"), 50);
  }
  const d = new Daily(CONFIG);
  d.load({ date: "2027-01-01", finished: { time: 5 }, claimed: ["homework", "nazo", 3], report: "x" });
  assert.deepEqual([d.finished, [...d.claimed], d.report], [null, ["homework"], null]);
});

// ---- AI なしの報告判定 ----

test("キーワードから話題を見つける（カタカナ・漢字・空白まじりでも）", () => {
  const cases = { "さんすうの テスト": "math", "漢字を かいた": "kanji", "おさらを てつだった": "help", "ボルダリングに いった": "climbing", "スケボー した": "skate",
    "ともだちと はなした": "friend", "でん しゃを みた": "train", "こうえんで あそんだ": "play", "しゅくだい": "homework", "ｻｯｶｰ": "sports" };
  for (const [text, id] of Object.entries(cases)) assert.ok(findTopics(text).includes(id), `${text} → ${findTopics(text)}`);
  assert.deepEqual(findTopics("うーん"), []);
});

test("話題・気分・長さで答えが変わる。文は、ひらがな・カタカナだけ", () => {
  const texts = ["", "さんすう", "漢字", "おんどく", "ボルダリング", "スケボー", "てつだった", "しゅくだい", "なわとび", "でんしゃ", "ともだち", "きゅうしょく", "あそんだ", "がっこう", "けんかした", "あ".repeat(40)];
  const seen = new Set();
  for (const text of texts) for (const { id } of MOODS) {
    const r = judgeReport({ text, mood: id });
    assert.ok(r.comment && r.news);
    assert.doesNotMatch(r.comment + r.news, /[一-龠a-z]/i, r.comment + r.news);
    seen.add(r.comment);
  }
  assert.equal(seen.size, texts.length * MOODS.length - 2, "かなしい話のときだけ、気分にかかわらず同じ");
  assert.doesNotMatch(judgeReport({ text: "ともだちと けんかして かなしかった", mood: "fun" }).comment, /たのしい/);
  assert.match(judgeReport({ text: "きょうは ともだちと こうえんで おにごっこを して とても たのしかったよ", mood: "fun" }).comment, /くわしく/);
  for (const odd of [undefined, {}, { text: null, mood: 9 }]) assert.ok(judgeReport(odd).comment);
});

test("差し替えた判定が失敗・時間切れ・変な答えなら、定型文にもどる", async (t) => {
  t.mock.method(console, "warn", () => {});
  const input = { text: "でんしゃ", mood: "fun" }, plain = judgeReport(input);
  assert.deepEqual(await createReportJudge().judge(input), plain);
  const good = { comment: "いいね", news: "ニュース" };
  assert.deepEqual(await createReportJudge({ judge: async () => good }).judge(input), good);
  for (const judge of [async () => { throw new Error("offline"); }, async () => null, async () => ({ comment: 5 }), () => new Promise(() => {})]) {
    assert.deepEqual(await createReportJudge({ judge }, 30).judge(input), plain);
  }
});
