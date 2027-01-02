// 接客イベント9種：問題づくり・正誤・報酬と、「❗」の出かた。
import test from "node:test";
import assert from "node:assert/strict";
import { COINS, COLORS, QUEST_KINDS, SHAPES, THINGS, createQuest, judgeQuest, timeText } from "../src/core/sim/quests.js";
import { CONFIG, newBook, seeded, setup } from "./helpers.mjs";

/** 種類ごとに、いろいろな問題を作って調べる。 */
function each(kind, fn, place = {}) {
  place = { book: newBook(), ...place };
  for (let level = 1; level <= 10; level++) for (let seed = 1; seed <= 200; seed++) {
    const q = createQuest(kind, seeded(seed * 7 + level), level, place);
    try { fn(q, level); } catch (e) { e.message = `${kind} level ${level} seed ${seed}: ${e.message}\n${JSON.stringify(q)}`; throw e; }
  }
}
const nums = (text) => [...text.matchAll(/\d+/g)].map((m) => Number(m[0]));

test("9種とも：正解は1つだけ。まちがえたらヒントが出て、何度でもやり直せる", () => {
  assert.equal(QUEST_KINDS.length, 9);
  for (const kind of QUEST_KINDS) each(kind, (q) => {
    assert.equal(q.kind, kind);
    assert.doesNotMatch(q.text + q.hint, /[一-龠a-zA-Z]/, "ひらがな・カタカナ・数字だけ");
    assert.deepEqual(judgeQuest(q, q.answer), { ok: true, hint: "" });
    if (q.input === "choice") {
      assert.ok(q.options.length >= 3 && q.options.length <= 4);
      assert.equal(new Set(q.options.map((o) => JSON.stringify(o))).size, q.options.length, "同じ選択肢がない");
      q.options.forEach((_, i) => {
        if (i !== q.answer) assert.ok(!judgeQuest(q, i).ok && judgeQuest(q, i).hint);
      });
    }
    for (const bad of [null, undefined, -1, NaN]) assert.equal(judgeQuest(q, bad).ok, false);
  });
});

const plus = ({ h, m }, n) => { const t = (h % 12) * 60 + m + n; return { h: Math.floor(t / 60) % 12 || 12, m: t % 60 }; };

test("とけい：正時・30分 → 5分刻み → 1分刻み・◯分後 → 経過時間 → 2つの条件", () => {
  const seen = Array.from({ length: 11 }, () => new Set());
  each("clock", (q, level) => {
    seen[level].add(q.clock.m);
    assert.ok(q.clock.h >= 1 && q.clock.h <= 12);
    const right = q.options[q.answer], waits = [...q.text.matchAll(/(\d+)[ぷふ]ん/g)].map((m) => Number(m[1]));
    if (/あと なんぷん/.test(q.text)) {
      const at = q.text.match(/(\d+)じ(?: (\d+)[ぷふ]ん)?に くる/);
      assert.equal(timeText(plus(q.clock, parseInt(right, 10))), timeText({ h: Number(at[1]), m: Number(at[2] ?? 0) }));
    } else assert.equal(right, timeText(plus(q.clock, level >= 6 ? waits.reduce((x, y) => x + y, 0) : 0)));
    if (level >= 9) assert.equal(waits.length, 2);
  });
  for (const lv of [1, 2]) assert.deepEqual([...seen[lv]].sort((x, y) => x - y), [0, 30]);
  for (const lv of [3, 4]) assert.ok([...seen[lv]].every((m) => m % 5 === 0) && seen[lv].size === 11);
  assert.ok([...seen[5]].every((m) => m % 5));
  assert.deepEqual([[3, 0], [3, 5], [3, 10], [3, 15], [3, 30]].map(([h, m]) => timeText({ h, m })), ["3じ", "3じ 5ふん", "3じ 10ぷん", "3じ 15ふん", "3じ 30ぷん"]);
});

/** お金の問題で、答えが硬貨でちょうど渡せて、おぼんにのりきる。 */
function payable(q) {
  let rest = q.answer, n = 0;
  for (const c of COINS) { n += Math.floor(rest / c); rest %= c; }
  assert.equal(rest, 0);
  assert.ok(q.answer > 0 && n <= 14, `${n}枚`);
  assert.match(judgeQuest(q, q.answer - 10).hint, /たりない/);
  assert.match(judgeQuest(q, q.answer + 10).hint, /おおい/);
}

test("おつり：100円 → 300円 → 500円 → 1000円 → 2まいの きっぷ。硬貨で ちょうど渡せる", () => {
  const most = Array(11).fill(0);
  let sums = 0;
  each("change", (q, level) => {
    const [a, b, paid] = nums(q.text);
    assert.equal(q.answer, q.sum ? a + b : level >= 9 ? paid - a - b : b - a);
    if (q.sum) sums++;
    else most[level] = Math.max(most[level], paid ?? b);
    payable(q);
  });
  assert.ok(sums > 100);
  assert.deepEqual(most.slice(1), [100, 100, 200, 300, 500, 500, 1000, 1000, 1000, 2000]);
});

test("かんばん：読みと漢字が合う。お願いされた例はすべて出る", () => {
  const book = newBook(), seen = new Set();
  each("kanji", (q) => {
    const word = q.text.match(/「(.+?)」/)[1];
    assert.equal(q.options[q.answer], q.char);
    assert.equal(book.byChar.get(q.char).read, word);
    seen.add(q.char);
  }, { book });
  assert.equal(seen.size, 80);
});

test("にんずう：10までの加減 → くり上がり → 2けたの たし算 → 2けたどうし → 2つの駅", () => {
  each("count", (q, level) => {
    const n = nums(q.text), tier = Math.ceil(level / 2);
    const right = tier === 3 ? n[1] + n[3] : tier === 5 ? n[0] - n[1] + n[2] - n[3] : n[0] - n[1] + n[2];
    assert.equal(q.options[q.answer], `${right}にん`);
    assert.ok(right > 0);
    if (tier === 1) assert.ok(n[0] <= 10 && right <= 10 && n[1] < n[0]);
    if (q.people) assert.ok(right <= 20);
  });
});

test("しいれ：あと なんこ → まとめ数え → かけ算 → 売れた分や 残りも", () => {
  each("stock", (q, level) => {
    const n = nums(q.text), right = parseInt(q.options[q.answer], 10);
    if (level <= 4) return assert.equal(right, n[1] - n[0], q.text);
    const all = n[1] * n[2];
    assert.equal(right, level <= 8 ? all : /うれたら/.test(q.text) ? all - n[3] : all + n[3]);
    assert.ok(right > 0);
    if (level <= 6) assert.ok([2, 5, 10].includes(n[1]));
  });
});

test("かぞくの きっぷ：おとなと こどもの合計。Lv.9 からは おつり", () => {
  each("family", (q, level) => {
    const [adult, adults, child, children, paid] = nums(q.text), sum = adult * adults + child * children;
    assert.equal(q.answer, level >= 9 ? paid - sum : sum);
    assert.ok(child < adult);
    payable(q);
  });
});

test("しゃりょうと にんずう：1りょうの人数 × りょうすう。Lv.9 からは のこりの せき", () => {
  each("seats", (q, level) => {
    const [, per, cars, on] = nums(q.text);
    assert.equal(parseInt(q.options[q.answer], 10), per * cars - (level >= 9 ? on : 0));
    if (level <= 2) assert.ok(per * cars <= 10);
  });
});

test("わすれもの：色と形の両方が合うのは1つだけ。片方だけ合うものが混ざる", () => {
  each("lost", (q, level) => {
    const fits = (o) => [q.text.includes(COLORS[o.color]), q.text.includes(SHAPES[o.shape])];
    assert.deepEqual(q.options.map((o) => [...fits(o), q.text.includes(THINGS[o.thing])].filter(Boolean).length).sort(), level >= 5 ? [2, 2, 2, 3] : [2, 2, 3]);
    assert.deepEqual(fits(q.options[q.answer]), [true, true]);
  });
});

test("バリアフリー：エレベーターが正解。いる階と反対の階をたずねる", () => {
  each("access", (q) => { assert.match(q.options[q.answer], /エレベーター/); assert.match(q.text, /2かいに/); });
  assert.match(createQuest("access", seeded(1), 1, { floor: 1 }).text, /1かいの ホームに/);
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
    // 3択は、まちがえたあとの正解が半分になる
    assert.ok(r.ok && r.reduced === (q.input === "choice") && (r.reduced ? r.coins >= 10 && r.coins <= 15 : r.coins >= 20 && r.coins <= 25), `${kind} ${r.coins}`);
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
