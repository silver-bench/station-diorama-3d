// お客さんの困りごと（接客イベント）6種の、問題づくりと正誤の判定。画面にも音にも依存しない。
//
// 問題の形: { kind, text, input: "choice" | "coins", options?, answer, hint, ...見た目のための値 }
//   choice … options の番号で答える / coins … 渡した合計金額で答える
// 文はひらがな・カタカナ・数字だけで書く。例外は kanji の選択肢（小1で習う漢字）。

export const QUEST_KINDS = ["clock", "change", "kanji", "count", "lost", "access"];
export const COINS = [100, 50, 10];
export const MAX_LEVEL = 3;

const pick = (list, random) => list[Math.floor(random() * list.length)];
const int = (a, b, random) => a + Math.floor(random() * (b - a + 1));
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

// ---- 1. とけい ----

/** 「3じ」「3じ 5ふん」「3じ 30ぷん」。0・1・3・4・6・8 でおわる分は「ぷん」と読む。 */
export function timeText({ h, m }) { return m ? `${h}じ ${m}${[0, 1, 3, 4, 6, 8].includes(m % 10) ? "ぷん" : "ふん"}` : `${h}じ`; }
const addMinutes = ({ h, m }, n) => {
  const t = ((h % 12) * 60 + m + n + 720) % 720;
  return { h: Math.floor(t / 60) || 12, m: t % 60 };
};
const MINUTES = [[0, 30], [0, 15, 30, 45], [5, 10, 20, 25, 35, 40, 50, 55], [0, 5, 10, 15, 20, 25, 30, 35, 40, 45, 50]];

function clock(random, level) {
  const now = { h: int(1, 12, random), m: pick(MINUTES[level], random) };
  const later = level >= MAX_LEVEL;
  const right = later ? addMinutes(now, 5) : now;
  // 長い針と短い針の読みちがい、1時間ちがいなど、まちがえやすいものを先に出す。
  const swapped = { h: Math.round(right.m / 5) || 12, m: (right.h % 12) * 5 };
  const wrongs = [...(later ? [now] : []), swapped, addMinutes(right, 60), addMinutes(right, 30), addMinutes(right, -60)];
  const { options, answer } = choices(timeText(right), wrongs.map(timeText), 3, random);
  return {
    text: later ? "いまは とけいの じかんだよ。でんしゃは あと 5ふんで くるって。なんじ なんぷんに くる？" : "とけいの じかんに でんしゃが くるよ。なんじ なんぷん？",
    input: "choice", clock: now, options, answer,
    hint: later ? "ながい はりが めもり 1つぶん（5ふん）すすむよ。" : "みじかい はりが「なんじ」、ながい はりが「なんぷん」だよ。",
  };
}

// ---- 2. おつり ----

function change(random, level) {
  if (level > 0 && random() < 0.35) {
    const unit = level > 1 ? 10 : 50;
    const a = int(1, 300 / unit, random) * unit, b = int(1, 200 / unit, random) * unit;
    return { text: `${a}えんの きっぷと ${b}えんの きっぷを かいたいな。ぜんぶで いくら？`, input: "coins", sum: true, answer: a + b, hint: `${a} と ${b} を たしてみよう。` };
  }
  const paid = level > 1 ? pick([200, 300, 500], random) : pick([100, 200, 300], random);
  const unit = level > 0 ? 10 : 50;
  const back = int(1, Math.min(paid, 200) / unit - 1, random) * unit;
  return { text: `${paid - back}えんの きっぷに ${paid}えん だすよ。おつりは いくら？`, input: "coins", sum: false, answer: back, hint: `${paid} から ${paid - back} を ひいてみよう。` };
}

// ---- 3. かんじの かんばん ----

const SIGNS = [
  { ask: (w) => `「${w}」の かんばんは どっち？`, words: [["でぐち", "出口", "「でる」の かんじは、やまが 2つ かさなった みたいな かたちだよ。"], ["いりぐち", "入口", "「はいる」の かんじは、「ひと」に にた かたちだよ。"]] },
  { ask: (w) => `「${w}」の ホームへ いく かんばんは どっち？`, words: [["うえ", "上", "よこの せんの うえに、ぼうが たって いるよ。"], ["した", "下", "よこの せんの したに、ぼうが のびて いるよ。"]] },
  { ask: (w) => `「${w}」へ いきたいな。かんばんは どっち？`, words: [["みぎ", "右", "したに「くち」が かくれて いるよ。"], ["ひだり", "左", "したに カタカナの「エ」が かくれて いるよ。"]] },
  { ask: (w) => `「${w}」ばんせんの かんばんは どれ？`, words: [["いち", "一", "よこの せんが 1ぽんだよ。"], ["に", "二", "よこの せんが 2ほんだよ。"], ["さん", "三", "よこの せんが 3ぼんだよ。"]] },
  { ask: (w) => `「${w}」と かいて あるのは どっち？`, words: [["くるま", "車", "タイヤが 2つ ついた くるまを うえから みた かたちだよ。"], ["やすみ", "休", "ひとが「き」の そばで やすんで いるよ。"]] },
  { ask: (w) => `「${w}」と かいて あるのは どっち？`, words: [["おおきい", "大", "ひとが てと あしを ひろげた かたちだよ。"], ["ちいさい", "小", "まんなかの ぼうの りょうがわに、ちいさな てんが あるよ。"]] },
];

function kanji(random) {
  const set = pick(SIGNS, random), word = pick(set.words, random);
  const { options, answer } = choices(word[1], set.words.filter((w) => w !== word).map((w) => w[1]), 3, random);
  return { text: set.ask(word[0]), input: "choice", sign: true, options, answer, hint: word[2] };
}

// ---- 4. のりおりの にんずう ----

function count(random, level) {
  const max = [5, 9, 12, 15][level];
  const now = int(3, max, random), off = int(1, now - 1, random), on = int(1, Math.min(level ? 6 : 4, 20 - now + off), random);
  const right = now - off + on;
  const wrongs = [now + off + on, now - off, right + 1, right - 1, right + 2].filter((n) => n >= 0);
  const { options, answer } = choices(`${right}にん`, wrongs.map((n) => `${n}にん`), 3, random);
  return {
    text: `いま ${now}にん のって いるよ。${off}にん おりて、${on}にん のったよ。ぜんぶで なんにん？`,
    input: "choice", people: { now, off, on }, options, answer,
    hint: `まず ${now} から ${off} を ひいて、そのあと ${on} を たそう。`,
  };
}

// ---- 5. わすれもの ----

export const COLORS = { red: "あかくて", blue: "あおくて", yellow: "きいろくて", white: "しろくて" };
export const SHAPES = { square: "しかくい", round: "まるい", triangle: "さんかくの" };
export const THINGS = { bag: "かばん", purse: "おさいふ", lunch: "おべんとうばこ" };

function lost(random) {
  const [color, otherColor] = shuffle(Object.keys(COLORS), random), [shape, otherShape] = shuffle(Object.keys(SHAPES), random);
  const thing = pick(Object.keys(THINGS), random);
  // 色だけ、形だけが合うものを混ぜて、2つとも読まないと選べないようにする。
  const { options, answer } = choices({ thing, color, shape }, [{ thing, color, shape: otherShape }, { thing, color: otherColor, shape }], 3, random);
  return {
    text: `わすれものを しました。${COLORS[color]}、${SHAPES[shape]} ${THINGS[thing]}です。どれかな？`,
    input: "choice", items: true, options, answer, hint: `いろと かたちの、2つとも あって いるのは どれかな？`,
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

const MAKERS = { clock, change, kanji, count, lost, access };

/** level は 0〜3。同じ種類を たすけた回数でむずかしくなる。place は { floor, hasElevator }（access だけが使う）。 */
export function createQuest(kind, random = Math.random, level = 0, place = {}) {
  return { kind, ...MAKERS[kind](random, Math.max(0, Math.min(MAX_LEVEL, level)), place) };
}

/** 答え合わせ。{ ok, hint } を返す。まちがえても、ヒントを出すだけ。 */
export function judgeQuest(quest, answer) {
  if (answer === quest.answer) return { ok: true, hint: "" };
  if (quest.input !== "coins") return { ok: false, hint: quest.hint };
  return { ok: false, hint: `${answer < quest.answer ? "もう すこし たりないよ。" : "ちょっと おおいみたい。"}${quest.hint}` };
}
