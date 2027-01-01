// 接客イベント6種：問題づくり・正誤・報酬と、「❗」の出かた。
import test from "node:test";
import assert from "node:assert/strict";
import { COINS, COLORS, QUEST_KINDS, SHAPES, createQuest, judgeQuest, timeText } from "../src/core/sim/quests.js";
import { CONFIG, seeded, setup } from "./helpers.mjs";

/** 種類ごとに、いろいろな問題を作って調べる。 */
function each(kind, fn, place) {
  for (let level = 0; level <= 3; level++) for (let seed = 1; seed <= 300; seed++) {
    const q = createQuest(kind, seeded(seed * 7 + level), level, place);
    try { fn(q, level); } catch (e) { e.message = `${kind} level ${level} seed ${seed}: ${e.message}\n${JSON.stringify(q)}`; throw e; }
  }
}
const nums = (text) => [...text.matchAll(/\d+/g)].map((m) => Number(m[0]));

test("6種とも：正解は1つだけ。まちがえたらヒントが出て、何度でもやり直せる", () => {
  assert.equal(QUEST_KINDS.length, 6);
  for (const kind of QUEST_KINDS) each(kind, (q) => {
    assert.equal(q.kind, kind);
    assert.doesNotMatch(q.text + q.hint, /[一-龠a-zA-Z]/, "ひらがな・カタカナ・数字だけ");
    assert.deepEqual(judgeQuest(q, q.answer), { ok: true, hint: "" });
    if (q.input === "choice") {
      assert.ok(q.options.length >= 2 && q.options.length <= 3);
      assert.equal(new Set(q.options.map((o) => JSON.stringify(o))).size, q.options.length, "同じ選択肢がない");
      q.options.forEach((_, i) => {
        if (i !== q.answer) assert.ok(!judgeQuest(q, i).ok && judgeQuest(q, i).hint);
      });
    }
    for (const bad of [null, undefined, -1, NaN]) assert.equal(judgeQuest(q, bad).ok, false);
  });
});

test("とけい：正時・30分 → 15分 → 5分刻み → 「あと 5ふん」", () => {
  const seen = [new Set(), new Set(), new Set(), new Set()];
  each("clock", (q, level) => {
    seen[level].add(q.clock.m);
    assert.ok(q.clock.h >= 1 && q.clock.h <= 12);
    let { h, m } = q.clock;
    if (level === 3) { m += 5; if (m === 60) { m = 0; h = (h % 12) + 1; } assert.match(q.text, /あと 5ふん/); }
    assert.equal(q.options[q.answer], timeText({ h, m }));
  });
  assert.deepEqual([...seen[0]].sort((a, b) => a - b), [0, 30]);
  assert.deepEqual([...seen[1]].sort((a, b) => a - b), [0, 15, 30, 45]);
  assert.equal(seen[2].size, 8);
  assert.deepEqual([[3, 0], [3, 5], [3, 10], [3, 15], [3, 30]].map(([h, m]) => timeText({ h, m })), ["3じ", "3じ 5ふん", "3じ 10ぷん", "3じ 15ふん", "3じ 30ぷん"]);
  each("clock", (q, level) => { if (level === 3) assert.ok(q.options[q.answer] !== timeText(q.clock)); });
});

test("おつり：100・50・10円玉で ちょうど渡せる。ひき算と、合計のたし算がある", () => {
  let sums = 0;
  each("change", (q) => {
    const [a, b] = nums(q.text);
    assert.equal(q.answer, q.sum ? a + b : b - a);
    if (q.sum) sums++;
    assert.ok(q.answer > 0 && q.answer <= 500);
    let rest = q.answer, n = 0;
    for (const c of COINS) { n += Math.floor(rest / c); rest %= c; }
    assert.equal(rest, 0);
    assert.ok(n <= 10, "おぼんに のりきる");
    assert.match(judgeQuest(q, q.answer - 10).hint, /たりない/);
    assert.match(judgeQuest(q, q.answer + 10).hint, /おおい/);
  });
  assert.ok(sums > 100);
});

test("かんばん：読みと漢字が合う。お願いされた例はすべて出る", () => {
  const read = { でぐち: "出口", いりぐち: "入口", うえ: "上", した: "下", みぎ: "右", ひだり: "左", いち: "一", に: "二", さん: "三", くるま: "車", やすみ: "休", おおきい: "大", ちいさい: "小" };
  const seen = new Set();
  each("kanji", (q) => {
    const word = q.text.match(/「(.+?)」/)[1];
    assert.equal(q.options[q.answer], read[word]);
    seen.add(word);
  });
  assert.equal(seen.size, Object.keys(read).length);
});

test("にんずう：ひいて、たす。とちゅうで 0 より少なくならず、20人まで", () => {
  each("count", (q) => {
    const [now, off, on] = nums(q.text);
    assert.ok(off < now && now - off + on <= 20 && on > 0);
    assert.equal(q.options[q.answer], `${now - off + on}にん`);
  });
});

test("わすれもの：色と形の両方が合うのは1つだけ。片方だけ合うものが混ざる", () => {
  each("lost", (q) => {
    const fits = (o) => [q.text.includes(COLORS[o.color]), q.text.includes(SHAPES[o.shape])];
    assert.deepEqual(q.options.map((o) => fits(o).filter(Boolean).length).sort(), [1, 1, 2]);
    assert.deepEqual(fits(q.options[q.answer]), [true, true]);
  });
});

test("バリアフリー：エレベーターが正解。いる階と反対の階をたずねる", () => {
  each("access", (q) => { assert.match(q.options[q.answer], /エレベーター/); assert.match(q.text, /2かいに/); });
  assert.match(createQuest("access", seeded(1), 0, { floor: 1 }).text, /1かいの ホームに/);
});

test("正解すると、えがおとコインがもらえて、お客さんは歩き出す。まちがいでは何も減らない", () => {
  for (const kind of QUEST_KINDS) {
    const g = setup({ seed: 5, autoDay: false });
    g.run(8);
    const { service } = g.sim;
    service.plan = [];
    let p = null;
    for (let i = 0; i < 200 && !p; i++) { p = service.start(kind); if (!p) g.run(0.2); }
    assert.ok(p, `${kind} を出せない`);
    assert.equal(p.type === "wheel", kind === "access");
    const q = service.open(p);
    const before = { coins: g.progress.coins, smiles: g.progress.smiles };
    assert.equal(service.answer(p, -1).ok, false);
    assert.deepEqual({ coins: g.progress.coins, smiles: g.progress.smiles }, before);
    if (kind !== "access") assert.equal(service.open(p), q, "やり直しても同じ問題");
    const r = service.answer(p, service.open(p).answer);
    assert.ok(r.ok && r.coins >= 20 && r.coins <= 30);
    assert.deepEqual([g.progress.coins - before.coins, g.progress.smiles - before.smiles], [r.coins, CONFIG.service.smiles]);
    assert.deepEqual([g.progress.helped[kind], g.progress.helpedTotal[kind], p.quest], [1, 1, null]);
    assert.notEqual(p.state, "ask");
    assert.equal(service.answer(p, 0).ok, false, "2回はもらえない");
    g.run(20);
  }
});

test("エレベーターがない駅では目標に記録し、置くとかなう", () => {
  const g = setup({ seed: 2, autoDay: false });
  let done = 0;
  g.bus.on("goal:done", () => done++);
  const ask = () => { const p = g.sim.service.start("access"); g.run(0.5); return g.sim.service.answer(p, g.sim.service.open(p).answer); };
  assert.equal(ask().needsElevator, true);
  assert.equal(g.progress.goal, "elevator");
  g.sim.mapChanged();
  assert.equal(done, 0);
  g.place("elevator_std", 0, 16, 7, 2);
  assert.deepEqual([g.progress.goal, done], [null, 1]);
  assert.equal(ask().needsElevator, false);
});

test("「❗」は1日に 2〜3回。タップしなくても、お客さんはまた歩き出す", () => {
  const counts = new Set();
  for (let seed = 1; seed <= 12; seed++) {
    const g = setup({ seed, autoDay: false });
    const kinds = [];
    g.bus.on("quest:new", ({ kind }) => kinds.push(kind));
    for (let i = 0; i < 400 && !g.progress.dayDone; i++) g.run(1);
    assert.ok(kinds.length === 2 || kinds.length === 3, `seed ${seed}: ${kinds.length}回`);
    assert.equal(new Set(kinds).size, kinds.length, "同じ日に同じ種類は出ない");
    assert.equal(g.sim.service.waiting.length, 0);
    counts.add(kinds.length);
  }
  assert.equal(counts.size, 2);
});

test("路線が多くて1日が短くても 2〜3回。読み直しても、たすけた分は増えない", () => {
  const g = setup({ seed: 3, autoDay: false });
  g.progress.load({ smiles: 50 });
  g.sim.syncArea();
  for (const z of [15, 18, 21]) for (let x = 0; x < 32; x += 4) g.map.add("rail_straight", 0, x, z, 0, 0);
  g.sim.mapChanged();
  let n = 0;
  g.bus.on("quest:new", () => n++);
  for (let i = 0; i < 400 && !g.progress.dayDone; i++) g.run(0.5);
  assert.ok(n >= 2 && n <= 3, String(n));
  for (const k of ["clock", "count", "lost"]) g.progress.help(k);
  g.progress.trains = 0;
  g.sim.service.begin();
  assert.equal(g.sim.service.plan.length, 0);
});

test("待っている人の足もとを消しても、しまい忘れがない", () => {
  const g = setup({ seed: 1, autoDay: false });
  g.sim.service.plan = [];
  g.run(12);
  const p = g.sim.service.start("lost"), c = g.map.grid.cellAt(p.pos.x, p.pos.z);
  p.cell = { f: p.cell.f, ...c };
  g.map.remove(g.map.objectAt(p.cell.f, c.x, c.z)?.id ?? g.map.floorAt(p.cell.f, c.x, c.z).id);
  g.sim.mapChanged();
  g.run(5);
  assert.equal(g.sim.service.waiting.length, 0);
});
