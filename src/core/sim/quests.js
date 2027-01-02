// お客さんの困りごと（接客イベント）9種の、問題づくりと正誤の判定。画面にも音にも依存しない。
//
// 問題の形: { kind, level, text, input: "choice" | "coins" | "order", options?, answer, hint, ...見た目のための値 }
//   choice … options の番号で答える / coins … 渡した合計金額で答える / order … ならべた ことばの配列で答える（answer は、正しい ならべかたの一覧）
// 文はひらがな・カタカナ・数字だけで書く。例外は kanji の選択肢（小1で習う漢字）。
// 問題パック（core/study.js）の問題も、同じ形になる。
//
// むずかしさは Lv.1〜10。2つずつの段（tier 0〜4）で、問題の形が変わる。同じ段の中では、うしろのレベルのほうが数が大きい。

import { TOPIC } from "../study.js";
import { isKokugo } from "./topics.js";

export const QUEST_KINDS = ["clock", "change", "kanji", "count", "lost", "access", "stock", "family", "seats"];
export const COINS = [500, 100, 50, 10];
export const MAX_LEVEL = 10;

const pick = (list, random) => list[Math.floor(random() * list.length)];
const int = (a, b, random) => a + Math.floor(random() * (b - a + 1));
const tier = (level) => Math.ceil(level / 2) - 1;
/** 段のうしろのレベル（偶数）か。 */
const upper = (level) => level % 2 === 0;
function shuffle(list, random) {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/** 正解とまちがいを混ぜて並べる。まちがいは、正解と重ならないものを前から使う。 */
function choices(right, wrongs, n, random) {
  const key = (o) => JSON.stringify(o), seen = new Set([key(right)]), rest = [];
  for (const w of wrongs) if (rest.length < n - 1 && !seen.has(key(w))) { seen.add(key(w)); rest.push(w); }
  const options = shuffle([right, ...rest], random);
  return { options, answer: options.indexOf(right) };
}
/** 数の3択。wrongs は、ありがちなまちがい。たりなければ、近い数でうめる。 */
function numbers(right, wrongs, unit, random) {
  const near = shuffle([right + 1, right - 1, right + 2, right - 2, ...(right > 20 ? [right + 10, right - 10] : [])], random);
  return choices(`${right}${unit}`, [...wrongs, ...near].filter((n) => n > 0).map((n) => `${n}${unit}`), 3, random);
}

/** 正解したときのコイン。range は [Lv.1, Lv.10] の額（config.js）で、間は 5コイン単位で少しずつ増える。 */
export const rewardFor = ([low, high], level) => Math.round((low + ((high - low) * (level - 1)) / (MAX_LEVEL - 1)) / 5) * 5;

/** 国語の問題か（漢字と問題パック）。むずかしさで問題があまり変わらない。 */
export const kokugoQuest = (quest) => isKokugo(quest.topic ?? quest.kind);

/** まちがえずに正解したときの、もとのコイン。国語は config.limits.kokugoLevel のレベルの額まで。 */
export const baseReward = (config, quest) => rewardFor(config.quest.coins[quest.kind], kokugoQuest(quest) ? Math.min(quest.level, config.limits.kokugoLevel) : quest.level);

// ---- 1. とけい ----

/** 「5ふん」「30ぷん」。0・1・3・4・6・8 でおわる分は「ぷん」と読む。 */
export const minuteText = (m) => `${m}${m && [0, 1, 3, 4, 6, 8].includes(m % 10) ? "ぷん" : "ふん"}`;
export function timeText({ h, m }) { return m ? `${h}じ ${minuteText(m)}` : `${h}じ`; }
const addMinutes = ({ h, m }, n) => {
  const t = ((h % 12) * 60 + m + n + 720) % 720;
  return { h: Math.floor(t / 60) || 12, m: t % 60 };
};

function clock(random, level) {
  const t = tier(level), hour = int(1, 12, random), five = int(1, 11, random) * 5;
  const read = (now) => {
    // 長い針と短い針の読みちがい、1分・1時間ちがいなど、まちがえやすいものを先に出す。
    const swapped = { h: Math.round(now.m / 5) || 12, m: (now.h % 12) * 5 };
    const wrongs = [...(now.m % 5 ? [addMinutes(now, pick([-1, 1], random))] : []), swapped, addMinutes(now, 60), addMinutes(now, 30), addMinutes(now, -60)];
    return {
      text: "とけいの じかんに でんしゃが くるよ。なんじ なんぷん？", input: "choice", clock: now, ...choices(timeText(now), wrongs.map(timeText), 3, random),
      hint: now.m % 5 ? "ながい はりの めもりは、1つで 1ぷんだよ。すうじの ところは 5ふんずつ。" : "みじかい はりが「なんじ」、ながい はりが「なんぷん」だよ。",
    };
  };
  if (t === 0) return read({ h: hour, m: pick([0, 30], random) });
  if (t === 1) return read({ h: hour, m: five });
  if (t === 2 && !upper(level)) { const m = int(1, 59, random); return read({ h: hour, m: m % 5 ? m : m + 1 }); }
  const late = (now, wait, text, hint, wrongs = []) => {
    const right = addMinutes(now, wait);
    return { text, input: "choice", clock: now, ...choices(timeText(right), [...wrongs, addMinutes(right, 5), addMinutes(right, -5), now, addMinutes(right, 60)].map(timeText), 3, random), hint };
  };
  if (t === 2) {
    const wait = pick([5, 10], random);
    return late({ h: hour, m: int(0, 9, random) * 5 }, wait, `いまは とけいの じかんだよ。でんしゃは あと ${minuteText(wait)}で くるって。なんじ なんぷんに くる？`, "ながい はりが、めもり 1つぶん（すうじ 1つ）で 5ふん すすむよ。");
  }
  if (t === 3) {
    if (random() < 0.5) {
      const wait = pick(upper(level) ? [25, 35, 40, 45] : [15, 20, 30], random), now = { h: hour, m: five };
      return late(now, wait, `いまは とけいの じかんだよ。${minuteText(wait)}ごに でんしゃが くるよ。なんじ なんぷんに くる？`, "ながい はりが 12を すぎたら、つぎの「なんじ」に なるよ。", [addMinutes(now, wait - 60)]);
    }
    const now = { h: hour, m: int(0, 8, random) * 5 }, wait = int(2, Math.min(upper(level) ? 11 : 6, 11 - now.m / 5), random) * 5, at = addMinutes(now, wait);
    return {
      text: `いまは とけいの じかんだよ。でんしゃは ${timeText(at)}に くるよ。あと なんぷん？`, input: "choice", clock: now,
      ...choices(minuteText(wait), [...(at.m === wait ? [] : [at.m]), wait + 5, wait - 5, wait + 10].map(minuteText), 3, random), hint: "ながい はりが いくつ すすむか、5ふんずつ かぞえてみよう。",
    };
  }
  const a = pick([5, 10, 15], random), b = pick(upper(level) ? [25, 35, 40] : [10, 20, 30], random), now = { h: hour, m: five };
  return late(now, a + b, `いまは とけいの じかんだよ。${minuteText(a)} まって、でんしゃに ${minuteText(b)} のるよ。つくのは なんじ なんぷん？`,
    `まず ${minuteText(a)} すすめて、そのあと ${minuteText(b)} すすめよう。`, [addMinutes(now, a), addMinutes(now, b)]);
}

// ---- 2. おつり ----

function change(random, level) {
  const t = tier(level);
  const back = (paid, max = paid - 10) => {
    const answer = int(1, max / 10, random) * 10;
    return { text: `${paid - answer}えんの きっぷに ${paid}えん だすよ。おつりは いくら？`, input: "coins", sum: false, answer, hint: `${paid} から ${paid - answer} を ひいてみよう。` };
  };
  const sum = (low, high, unit) => {
    const [a, b] = [0, 0].map(() => int(low / unit, high / unit, random) * unit);
    return { text: `${a}えんの きっぷと ${b}えんの きっぷを かいたいな。ぜんぶで いくら？`, input: "coins", sum: true, answer: a + b, hint: `${a} と ${b} を たしてみよう。` };
  };
  if (t === 0) return back(100, upper(level) ? 90 : 50);
  if (t === 1) return random() < 0.35 ? sum(50, 150, 50) : back(upper(level) ? 300 : 200, 190);
  if (t === 2) return random() < 0.35 ? sum(50, 250, 10) : back(500, upper(level) ? 490 : 300);
  if (t === 3) return random() < 0.35 ? sum(150, 490, 10) : back(1000, upper(level) ? 990 : 500);
  const paid = upper(level) ? 2000 : 1000, [a, b] = [0, 0].map(() => int(12, upper(level) ? 75 : 45, random) * 10);
  return {
    text: `${a}えんの きっぷと ${b}えんの きっぷを かって、${paid}えん だすよ。おつりは いくら？`, input: "coins", sum: false, answer: paid - a - b,
    hint: `きっぷは ぜんぶで ${a + b}えん。${paid} から ひいてみよう。`,
  };
}

// ---- 3. かんじの かんばん ----

/** 図鑑（core/kanji.js）の、まだの字から1つ出す。Lv.1〜2 では、かんたんな字を先に出す。問題は、例文のその字を読みに置きかえて作る。 */
function kanji(random, level, { book }) {
  const k = book.next(random, book.lastAsked, tier(level) === 0);
  book.lastAsked = k.c;
  return { text: `${k.ex.replace(k.c, `「${k.read}」`)}。「${k.read}」の かんじは どれ？`, input: "choice", sign: true, char: k.c, ...choices(k.c, shuffle([...k.like], random), 3, random), hint: k.hint };
}

// ---- 4. のりおりの にんずう ----

function count(random, level) {
  const t = tier(level), up = upper(level);
  if (t === 2) {
    const a = int(11, up ? 49 : 29, random), b = int(up ? 11 : 10, up ? 49 : 20, random);
    return {
      text: `1りょうめに ${a}にん、2りょうめに ${b}にん のって いるよ。ぜんぶで なんにん？`, input: "choice",
      ...numbers(a + b, [a + b - 10, a + b + 10], "にん", random), hint: "10の まとまりと、ばらの かずに わけて たしてみよう。",
    };
  }
  if (t === 4) {
    const now = int(20, up ? 60 : 40, random), [off, on, off2] = [int(5, 15, random), int(6, up ? 25 : 15, random), int(2, 9, random)], right = now - off + on - off2;
    return {
      text: `${now}にん のって いるよ。つぎの えきで ${off}にん おりて、${on}にん のったよ。その つぎの えきで ${off2}にん おりたよ。いま なんにん？`, input: "choice",
      ...numbers(right, [right + off2, right + off2 * 2, right + 10], "にん", random), hint: `1つめの えきの あとは ${now - off + on}にん。そこから ${off2} を ひこう。`,
    };
  }
  // のりおりの ひき算と たし算。さいしょの段は 10 まで、つぎの段は くり上がり・くり下がり。
  const [now, off, on] = t === 0 ? (() => { const n = int(3, up ? 9 : 6, random), o = int(1, n - 1, random); return [n, o, int(1, Math.min(4, 10 - n + o), random)]; })()
    : t === 1 ? [int(11, up ? 16 : 13, random), int(4, 9, random), int(3, up ? 9 : 6, random)] : [int(25, up ? 79 : 49, random), int(11, 19, random), int(11, up ? 29 : 19, random)];
  const right = now - off + on;
  return {
    text: `いま ${now}にん のって いるよ。${off}にん おりて、${on}にん のったよ。ぜんぶで なんにん？`,
    input: "choice", ...(right <= 20 && { people: { now, off, on } }), ...numbers(right, [now + off + on, now - off, ...(t === 3 ? [right + 10, right - 10] : [])], "にん", random),
    hint: `まず ${now} から ${off} を ひいて、そのあと ${on} を たそう。`,
  };
}

// ---- 5. わすれもの ----

export const COLORS = { red: "あかくて", blue: "あおくて", yellow: "きいろくて", white: "しろくて" };
export const SHAPES = { square: "しかくい", round: "まるい", triangle: "さんかくの" };
export const THINGS = { bag: "かばん", purse: "おさいふ", lunch: "おべんとうばこ" };

function lost(random, level) {
  const [color, otherColor] = shuffle(Object.keys(COLORS), random), [shape, otherShape] = shuffle(Object.keys(SHAPES), random), [thing, otherThing] = shuffle(Object.keys(THINGS), random);
  // 色だけ、形だけが合うものを混ぜて、2つとも読まないと選べないようにする。Lv.5 からは、ものだけがちがうものも混ざる。
  const wrongs = [{ thing, color, shape: otherShape }, { thing, color: otherColor, shape }, { thing: otherThing, color, shape }], n = tier(level) >= 2 ? 4 : 3;
  return {
    text: `わすれものを しました。${COLORS[color]}、${SHAPES[shape]} ${THINGS[thing]}です。どれかな？`,
    input: "choice", items: true, ...choices({ thing, color, shape }, wrongs, n, random), hint: n > 3 ? "いろと、かたちと、しゅるいの ぜんぶが あって いるのは どれかな？" : "いろと かたちの、2つとも あって いるのは どれかな？",
  };
}

// ---- 6. バリアフリー ----

function access(random, level, { floor = 0, hasElevator = true }) {
  const { options, answer } = choices("🛗 エレベーター", ["🪜 かいだん", "🚧 せんろ"], 3, random);
  return {
    text: `${floor > 0 ? "1かいの ホーム" : "2かい"}に いきたいの。くるまいすや ベビーカーでも いけるのは どれ？`,
    input: "choice", options, answer, hasElevator, hint: "タイヤが ついて いると、だんだんは のぼれないよ。",
  };
}

// ---- 7. ばいてんの しいれ ----

const GOODS = [["おにぎり", "🍙"], ["おべんとう", "🍱"], ["おちゃ", "🍵"], ["パン", "🥐"]];

function stock(random, level) {
  const t = tier(level), up = upper(level), [name, icon] = pick(GOODS, random);
  if (t <= 1) {
    const goal = t === 0 ? (up ? 10 : int(5, 10, random)) : int(up ? 13 : 11, up ? 18 : 15, random), have = t === 0 ? int(1, goal - 1, random) : int(goal - 9, 9, random);
    return {
      text: `${name}が ${have}こ あるよ。${goal}こに するには あと なんこ？`, input: "choice", goods: { icon, have, goal },
      ...numbers(goal - have, [have, goal], "こ", random), hint: `${goal} から ${have} を ひいてみよう。あいている ばしょを かぞえても いいよ。`,
    };
  }
  const per = t === 2 ? pick([2, 5, 10], random) : int(3, up ? 9 : 6, random), boxes = t === 2 ? int(2, up ? 6 : 4, random) : int(2, up ? 7 : 5, random), all = per * boxes;
  const pic = all <= 30 ? { goods: { icon, per, boxes } } : {};
  const add = Array.from({ length: boxes }, () => per).join(" ＋ ");
  if (t < 4) return {
    text: `1はこ ${per}こいりの ${name}を ${boxes}はこ しいれると、ぜんぶで なんこ？`, input: "choice", ...pic, ...numbers(all, [per + boxes, all + per, all - per], "こ", random), hint: `${add} を けいさんしよう。`,
  };
  const less = random() < 0.5, n = int(2, Math.min(9, all - 1), random), right = less ? all - n : all + n;
  return {
    text: `1はこ ${per}こいりの ${name}を ${boxes}はこ しいれたよ。${less ? `${n}こ うれたら、のこりは` : `おみせに ${n}こ のこって いたよ。あわせて`} なんこ？`, input: "choice", ...pic,
    ...numbers(right, [all, less ? all + n : all - n, right + per], "こ", random), hint: `しいれたのは ${per} が ${boxes}つで ${all}こ。そこから ${less ? `${n} を ひこう` : `${n} を たそう`}。`,
  };
}

// ---- 8. かぞくの きっぷ ----

function family(random, level) {
  const t = tier(level), up = upper(level);
  const adult = pick([[100], [200, 100], [150, 200, 250], [180, 210, 240, 260], [190, 230, 280, 320]][t], random);
  const child = t <= 1 ? (adult === 200 ? 100 : 50) : Math.ceil(adult / 20) * 10;
  const adults = t === 0 ? (up ? int(1, 2, random) : 1) : int(1, 2, random), children = t === 0 ? 1 : int(1, t === 1 && !up ? 2 : 3, random);
  const sum = adult * adults + child * children;
  const family = { adult, child, adults, children }, who = `おとな ${adult}えんが ${adults}にん、こども ${child}えんが ${children}にん。`;
  const hint = `おとなは ${adult * adults}えん、こどもは ${child * children}えん。あわせて みよう。`;
  if (t < 4) return { text: `${who}ぜんぶで いくら？`, input: "coins", family, answer: sum, hint };
  const paid = sum < 1000 && !up ? 1000 : 2000;
  return { text: `${who}${paid}えん だすと、おつりは いくら？`, input: "coins", family, answer: paid - sum, hint: `きっぷは ぜんぶで ${sum}えん。${paid} から ひいてみよう。` };
}

// ---- 9. ホームの しゃりょうと にんずう ----

function seats(random, level) {
  const t = tier(level), up = upper(level);
  const [per, cars] = t === 0 ? (up ? pick([[3, 3], [4, 2], [5, 2]], random) : [int(2, 5, random), 2]) : t === 1 ? (up ? [int(4, 6, random), 3] : [int(6, 9, random), 2])
    : t === 2 ? [pick([5, 10], random), int(3, up ? 6 : 4, random)] : [int(up ? 6 : 3, up ? 9 : 7, random), int(3, up ? 7 : 5, random)];
  const all = per * cars, pic = all <= 30 ? { cars: { per, cars } } : {}, add = Array.from({ length: cars }, () => per).join(" ＋ ");
  if (t < 4) return {
    text: `1りょうに ${per}にん のれる でんしゃが ${cars}りょう。ぜんぶで なんにん のれる？`, input: "choice", ...pic, ...numbers(all, [per + cars, all + per, all - per], "にん", random), hint: `${add} を けいさんしよう。`,
  };
  const on = int(2, all - 2, random);
  return {
    text: `1りょうに ${per}にん のれる でんしゃが ${cars}りょう。もう ${on}にん のって いるよ。あと なんにん のれる？`, input: "choice", ...pic,
    ...numbers(all - on, [all, on, all - on + per], "にん", random), hint: `ぜんぶで ${all}にん のれるよ。そこから ${on} を ひこう。`,
  };
}

const MAKERS = { clock, change, kanji, count, lost, access, stock, family, seats };

/**
 * level は 1〜10。place は { floor, hasElevator }（access が使う）、{ book }（kanji が使う）、{ study }（問題パックが使う）。
 * kind は QUEST_KINDS のどれかか、"study:パックid"。パックの問題は kind が "study" になる。
 */
export function createQuest(kind, random = Math.random, level = 1, place = {}) {
  const lv = Math.max(1, Math.min(MAX_LEVEL, Math.round(level) || 1));
  if (kind.startsWith(TOPIC)) {
    const quest = place.study?.make(kind, random, lv);
    return quest ? { ...quest, level: lv } : createQuest("kanji", random, lv, place);
  }
  return { kind, level: lv, ...MAKERS[kind](random, lv, place) };
}

/** 答え合わせ。{ ok, hint } を返す。まちがえても、ヒントを出すだけ。 */
export function judgeQuest(quest, answer) {
  if (quest.input === "order") return Array.isArray(answer) && quest.answer.some((a) => a.join("|") === answer.join("|")) ? { ok: true, hint: "" } : { ok: false, hint: quest.hint };
  if (answer === quest.answer) return { ok: true, hint: "" };
  if (quest.input !== "coins") return { ok: false, hint: quest.hint };
  return { ok: false, hint: `${answer < quest.answer ? "もう すこし たりないよ。" : "ちょっと おおいみたい。"}${quest.hint}` };
}
