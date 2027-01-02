// 問題パック（data/study_packs/）。学年や単元は、JSON を足して index.json に名前を書くだけで増える。
// ひな形（template）は4つ。画面は ui/questCard.js が共通で受けもつ。
//   picture_choice … picture（絵）＋ answer / wrong
//   fill_blank     … sentence（［ ］が1つ）＋ answer / wrong
//   short_reading  … lines（2〜3行のおしらせ）＋ question ＋ answer / wrong
//   order          … words（ことば）＋ accept（正しい ならべかた。いくつあってもよい）
// wrong は1〜3こ（2択〜4択）。level: [はじめ, おわり] があれば、その むずかしさのときだけ出す。

export const TEMPLATES = ["picture_choice", "fill_blank", "short_reading", "order"];
export const BLANK = "［ ］";
export const TOPIC = "study:";

const str = (v) => typeof v === "string" && v.trim().length > 0;
const strs = (v, min, max) => Array.isArray(v) && v.length >= min && v.length <= max && v.every(str);
const same = (a, b) => [...a].sort().join("|") === [...b].sort().join("|");

/** 1問の形を調べる。使えなければ false。 */
function usable(template, item, pack) {
  if (!item || !str(item.hint ?? pack.hint) || !str(item.text ?? pack.text)) return false;
  if (item.level !== undefined && !(Array.isArray(item.level) && item.level.length === 2 && item.level.every(Number.isInteger) && item.level[0] <= item.level[1])) return false;
  if (template === "order") return strs(item.words, 2, 5) && new Set(item.words).size === item.words.length && Array.isArray(item.accept) && item.accept.length > 0 && item.accept.every((a) => Array.isArray(a) && same(a, item.words));
  if (!str(item.answer) || !strs(item.wrong, 1, 3) || new Set([item.answer, ...item.wrong]).size !== item.wrong.length + 1) return false;
  if (template === "picture_choice") return str(item.picture);
  if (template === "fill_blank") return str(item.sentence) && item.sentence.split(BLANK).length === 2;
  return strs(item.lines, 2, 3) && str(item.question);
}

function shuffle(list, random) {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

export class StudyBook {
  /** packs は読み込んだ JSON の配列。 */
  constructor(packs = []) {
    this.packs = new Map();
    this.last = new Map(); // パックごとの、直前に出した問題
    this.add(packs);
  }

  /** パックを足す（はじめたあとに読み込めたとき）。こわれたパックや問題は、とばす。 */
  add(packs) {
    for (const pack of packs) {
      if (!pack || !str(pack.id) || !TEMPLATES.includes(pack.template) || this.packs.has(pack.id) || !Array.isArray(pack.items)) continue;
      const ids = new Set();
      const items = pack.items.map((item, i) => item && { ...item, id: str(item.id) ? item.id : String(i) })
        .filter((item) => usable(pack.template, item, pack) && !ids.has(item.id) && ids.add(item.id));
      if (items.length) this.packs.set(pack.id, { title: pack.id, icon: "📚", subject: "kokugo", grade: 1, ...pack, items });
    }
  }

  /** 出題の単位（"study:パックid"）。subject を渡すと、その教科だけ。 */
  topics(subject) {
    return [...this.packs.values()].filter((p) => !subject || p.subject === subject).map((p) => TOPIC + p.id);
  }

  /** topic の問題を1つ作る。なければ null。id を渡すと、その問題（ふくしゅう用）。 */
  make(topic, random = Math.random, level = 1, id = null) {
    const pack = this.packs.get(String(topic).slice(TOPIC.length));
    if (!pack) return null;
    const fit = pack.items.filter((i) => !i.level || (level >= i.level[0] && level <= i.level[1])), pool = fit.length ? fit : pack.items;
    const from = pool.length > 1 ? pool.filter((i) => i !== this.last.get(pack.id)) : pool;
    const item = (id && pack.items.find((i) => i.id === id)) || from[Math.floor(random() * from.length)];
    this.last.set(pack.id, item);
    const quest = {
      kind: "study", topic, pack: pack.id, item: item.id, title: pack.title, icon: pack.icon, template: pack.template, speaker: item.speaker ?? pack.speaker ?? null,
      text: item.text ?? pack.text, hint: item.hint ?? pack.hint,
    };
    if (pack.template === "order") {
      let words = shuffle(item.words, random);
      // はじめから正しい順なら、正しくない順になるまで ずらす。
      for (let i = 0; i < words.length && item.accept.some((a) => a.join("|") === words.join("|")); i++) words = [...words.slice(1), words[0]];
      return { ...quest, input: "order", words, answer: item.accept };
    }
    const options = shuffle([item.answer, ...item.wrong], random);
    return {
      ...quest, input: "choice", options, answer: options.indexOf(item.answer),
      ...(item.picture && { art: item.picture }), ...(item.sentence && { sentence: item.sentence }), ...(item.lines && { lines: item.lines, question: item.question }),
    };
  }
}

/** index.json と、そこに書かれたパックを、書かれた順に返す。1つ読めなくても、ほかは使う。 */
export async function loadPacks(loadJson, dir = "./data/study_packs") {
  try {
    const index = await loadJson(`${dir}/index.json`);
    return await Promise.all((index.packs ?? []).map((name) => loadJson(`${dir}/${name}.json`).catch((e) => (console.warn("study_packs", name, e), null))));
  } catch (e) {
    console.warn("study_packs", e);
    return [];
  }
}

export const loadStudyBook = async (loadJson, dir) => new StudyBook(await loadPacks(loadJson, dir));
