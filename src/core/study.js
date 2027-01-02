// 問題パック（data/study_packs/）。学年や単元は、JSON を足して index.json に名前を書くだけで増える。
// ひな形（template）は3つ。どれも3択で、画面は ui/questCard.js が共通で受けもつ。
//   picture_choice … picture（絵）＋ answer / wrong
//   fill_blank     … sentence（［ ］が1つ）＋ answer / wrong
//   short_reading  … lines（2〜3行のおしらせ）＋ question ＋ answer / wrong

export const TEMPLATES = ["picture_choice", "fill_blank", "short_reading"];
export const BLANK = "［ ］";
export const TOPIC = "study:";

const str = (v) => typeof v === "string" && v.trim().length > 0;

/** 1問の形を調べる。使えなければ false。 */
function usable(template, item, pack) {
  if (!item || !str(item.answer) || !Array.isArray(item.wrong) || item.wrong.length !== 2 || !item.wrong.every(str)) return false;
  if (new Set([item.answer, ...item.wrong]).size !== 3 || !str(item.hint ?? pack.hint)) return false;
  if (template === "picture_choice") return str(item.picture) && str(item.text ?? pack.text);
  if (template === "fill_blank") return str(item.sentence) && item.sentence.split(BLANK).length === 2 && str(item.text ?? pack.text);
  return Array.isArray(item.lines) && item.lines.length >= 2 && item.lines.length <= 3 && item.lines.every(str) && str(item.question) && str(item.text ?? pack.text);
}

export class StudyBook {
  /** packs は読み込んだ JSON の配列。こわれたパックや問題は、とばす。 */
  constructor(packs = []) {
    this.packs = new Map();
    for (const pack of packs) {
      if (!pack || !str(pack.id) || !TEMPLATES.includes(pack.template) || this.packs.has(pack.id) || !Array.isArray(pack.items)) continue;
      const items = pack.items.filter((item) => usable(pack.template, item, pack));
      if (items.length) this.packs.set(pack.id, { title: pack.id, icon: "📚", subject: "kokugo", grade: 1, ...pack, items });
    }
    this.last = new Map(); // パックごとの、直前に出した問題
  }

  /** 出題の単位（"study:パックid"）。subject を渡すと、その教科だけ。 */
  topics(subject) {
    return [...this.packs.values()].filter((p) => !subject || p.subject === subject).map((p) => TOPIC + p.id);
  }

  /** topic の問題を1つ作る。なければ null。 */
  make(topic, random = Math.random) {
    const pack = this.packs.get(String(topic).slice(TOPIC.length));
    if (!pack) return null;
    const from = pack.items.length > 1 ? pack.items.filter((i) => i !== this.last.get(pack.id)) : pack.items;
    const item = from[Math.floor(random() * from.length)];
    this.last.set(pack.id, item);
    const options = [item.answer, ...item.wrong];
    for (let i = options.length - 1; i > 0; i--) {
      const j = Math.floor(random() * (i + 1));
      [options[i], options[j]] = [options[j], options[i]];
    }
    return {
      kind: "study", topic, pack: pack.id, title: pack.title, icon: pack.icon, template: pack.template,
      text: item.text ?? pack.text, hint: item.hint ?? pack.hint, input: "choice", options, answer: options.indexOf(item.answer),
      ...(item.picture && { art: item.picture }), ...(item.sentence && { sentence: item.sentence }), ...(item.lines && { lines: item.lines, question: item.question }),
    };
  }
}

/** index.json と、そこに書かれたパックを読み込む。1つ読めなくても、ほかは使う。 */
export async function loadStudyBook(loadJson, dir = "./data/study_packs") {
  try {
    const index = await loadJson(`${dir}/index.json`);
    const packs = await Promise.all((index.packs ?? []).map((name) => loadJson(`${dir}/${name}.json`).catch((e) => (console.warn("study_packs", name, e), null))));
    return new StudyBook(packs);
  } catch (e) {
    console.warn("study_packs", e);
    return new StudyBook();
  }
}
