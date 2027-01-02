// 小1かんじ図鑑と、おしごとラッシュ。
import test from "node:test";
import assert from "node:assert/strict";
import { createQuest } from "../src/core/sim/quests.js";
import { decodeSave, encodeSave } from "../src/core/transfer.js";
import { CONFIG, kanjiJson, newBook, seeded, setup } from "./helpers.mjs";

// 学習指導要領「学年別漢字配当表」の第1学年 80字
const GRADE1 = "一右雨円王音下火花貝学気九休玉金空月犬見五口校左三山子四糸字耳七車手十出女小上森人水正生青夕石赤千川先早草足村大男竹中虫町天田土二日入年白八百文木本名目立力林六";

test("漢字80字：小1の配当漢字とぴったり同じで、重なりがない。読み・例文・ヒント・分類がそろう", () => {
  const list = kanjiJson.kanji;
  assert.equal(list.length, 80);
  assert.equal(new Set(list.map((k) => k.c)).size, 80);
  assert.deepEqual(list.map((k) => k.c).sort(), [...GRADE1].sort());
  for (const k of list) {
    assert.ok(k.yomi && k.read && k.hint && kanjiJson.cats[k.cat], k.c);
    assert.equal(k.ex.split(k.c).length - 1, 1, `${k.c}: 例文に1回だけ出る`);
    assert.doesNotMatch(k.ex.replace(k.c, "") + k.hint + k.read + k.yomi, /[一-龠]/, `${k.c}: ほかの漢字を使わない`);
    assert.equal(new Set([k.c, ...k.like]).size, 3, `${k.c}: まちがいの選択肢が2つ`);
    for (const c of k.like) assert.ok(GRADE1.includes(c), `${k.c}: まちがいも小1の漢字（${c}）`);
  }
});

test("まだの字を先に出す。80字そろうまで同じ字は出ず、そろったあとも出題は続く", () => {
  const book = newBook(), random = seeded(3), seen = [];
  for (let i = 0; i < 80; i++) { const q = createQuest("kanji", random, 0, { book }); seen.push(q.char); book.collect(q.char); }
  assert.equal(new Set(seen).size, 80);
  const a = createQuest("kanji", random, 0, { book }).char, b = createQuest("kanji", random, 0, { book }).char;
  assert.ok(a && b && a !== b, "つづけて同じ字は出さない");
});

test("10字ごとに 100コイン。同じ字では増えない", () => {
  const { sim, progress } = setup();
  const before = progress.coins, paid = [];
  [...GRADE1].forEach((c, i) => {
    const s = sim.learn(c);
    assert.deepEqual([s.isNew, s.count], [true, i + 1]);
    if (s.bonus) paid.push(s.count);
    assert.equal(sim.learn(c).bonus, 0);
  });
  assert.deepEqual(paid, [10, 20, 30, 40, 50, 60, 70, 80]);
  assert.equal(progress.coins - before, 800);
  assert.equal(sim.learn(null), null);
});

test("図鑑のセーブ：書き出して戻る。古いセーブや壊れた値は 0 字から", () => {
  const a = newBook(), b = newBook();
  for (const c of "山川口") a.collect(c);
  const data = decodeSave(encodeSave({ version: 2, placements: [], progress: {}, kanji: a.serialize(), trains: { rail_jr: "jr_nikko" } }));
  b.load(data.kanji);
  assert.deepEqual([...b.got], ["山", "川", "口"]);
  assert.deepEqual(data.trains, { rail_jr: "jr_nikko" });
  for (const bad of [undefined, null, 5, {}, ["山"]]) { b.load(bad); assert.equal(b.count, 0); }
  b.load("山山海<x>川");
  assert.deepEqual([...b.got], ["山", "川"]);
});

/** ラッシュのボタンが出るまで進める。 */
function untilOffer(s) {
  for (let i = 0; i < 4000 && !s.sim.rush.offer; i++) s.run(0.05);
  assert.ok(s.sim.rush.offer);
}

test("ラッシュ：電車がついたときに 1日 2〜3回。放っておけば消えて、夜には出ない", () => {
  for (let seed = 1; seed <= 6; seed++) {
    const s = setup({ seed, autoDay: false });
    let n = 0, ends = 0;
    s.bus.on("rush:offer", () => { n++; assert.ok(s.sim.trains.trains.some((t) => t.phase === "stopped")); });
    s.bus.on("rush:end", () => ends++);
    for (let i = 0; i < 400 && !s.log.dayEnd; i++) s.run(1);
    assert.equal(s.log.dayEnd, 1);
    assert.ok(n >= 2 && n <= 3, `seed ${seed}: ${n}回`);
    assert.equal(ends, n);
    assert.equal(s.sim.rush.start(), false, "夜は出ない");
  }
});

test("ラッシュ：時計か人数→お金か仕入れ→漢字の3問。3問できたときだけ +60コイン・笑顔+5", () => {
  const s = setup();
  s.sim.settings.setSubject("math");
  untilOffer(s);
  const { rush } = s.sim, { progress } = s, before = [progress.coins, progress.smiles];
  const kinds = [];
  for (let no = 1; no <= 3; no++) {
    const q = rush.open();
    kinds.push(q.quest.kind);
    assert.deepEqual([q.no, q.total], [no, 3]);
    assert.equal(rush.answer(-1).ok, false);
    assert.deepEqual(rush.open(), q, "まちがえても同じ問題");
    s.sim.rush.offer.missed = false; // 減額は tests/study-tutorial.test.mjs で調べる
    assert.deepEqual([progress.coins, progress.smiles], before);
    const r = rush.answer(q.quest.answer);
    assert.deepEqual([r.ok, r.done], [true, no === 3]);
    if (no === 3) assert.deepEqual([r.coins, r.smiles, r.char], [60, 5, q.quest.char]);
  }
  CONFIG.rush.slots.forEach((slot, i) => assert.ok(slot.includes(kinds[i]), kinds.join()));
  assert.deepEqual([progress.coins - before[0], progress.smiles - before[1]], [60, 5]);
  assert.equal(rush.open(), null);
  assert.equal(rush.answer(0).ok, false, "二重に もらえない");
});

test("ラッシュ：とちゅうで「あとで」。報酬はなく、ボタンが残る間は続きから。消えたあとも安全", () => {
  const s = setup();
  untilOffer(s);
  const { rush } = s.sim, before = s.progress.coins;
  rush.answer(rush.open().quest.answer);
  rush.leave();
  assert.equal(s.progress.coins, before);
  assert.equal(rush.open().no, 2);
  rush.leave();
  s.run(CONFIG.rush.showFor + 1);
  assert.equal(rush.answer(0).ok, false);
});

test("ラッシュの回数はセーブに残り、開き直しても1日3回をこえない", () => {
  const s = setup();
  untilOffer(s);
  const saved = JSON.parse(JSON.stringify(s.progress.serialize()));
  const t = setup({ seed: 9 });
  t.progress.load(saved);
  t.sim.restart();
  assert.equal(t.progress.rushes, 1);
  assert.ok(t.sim.rush.plan.length <= 2);
});
