// 「えきちょうしつ」（師匠をタップした画面）と、こくごドリルの単元えらび。
import { el } from "./dom.js";
import { minuteText } from "../core/sim/quests.js";

/** ぼうしをかぶった顔。主人公と そうえきちょうと きりこさん。 */
export const capFace = (face) => [face, el("i", { textContent: "🧢" })];
const PEOPLE = { player: capFace.bind(null, "👦"), socho: capFace.bind(null, "👴"), kiriko: capFace.bind(null, "👩"), ume: () => ["👵"], tokotoko: () => ["🧑", el("i", { className: "bag", textContent: "🎒" })], kodomo: () => ["🧒"] };
/** 登場人物（data/characters.json）の顔。 */
export const castFace = (id) => PEOPLE[id]?.() ?? null;

const meter = (name, now, max, text) => {
  const bar = el("div", { className: "meter" }, el("span"));
  bar.firstChild.style.width = `${Math.min(1, now / max) * 100}%`;
  return el("li", {}, el("b", { textContent: name }), bar, el("small", { textContent: text }));
};

/**
 * きょうの もくひょう。next は { name, left, from, min, smiles }（最高位なら null）、gained と limit は きょうの えがお、
 * time は { minutes, limit, ok, finished }（7じ30ぷん・30ぷんの ボーナス）。
 */
export function goalList({ next, gained, limit, time, bonus, goal }) {
  const rest = Math.max(0, time.limit - time.minutes);
  const clock = time.finished ? (time.ok ? "きょうは じかんないに おわれたよ！" : "きょうは おわったよ。また あした！")
    : time.ok ? `あと ${minuteText(rest)}。よる 7じ 30ぷん までに おわると、あした ${bonus}コイン` : "きょうの ボーナスの じかんは すぎたよ。きりの いい ところで おわろう";
  return el("ul", { className: "goals" },
    next ? meter("🎖️ しょうしん", next.smiles - next.from, next.min - next.from, `「${next.name}」まで あと ${next.left}えがお`) : meter("🎖️ しょうしん", 1, 1, "さいこうの えきちょうだよ！"),
    meter("😊 きょうの えがお", gained, limit, gained >= limit ? "いっぱい！ つづきは あした" : `${gained}／${limit}（1にちに ふえる かず）`),
    meter("⏰ あそんだ じかん", time.minutes, time.limit, clock),
    ...(goal === "elevator" ? [el("li", {}, el("b", { textContent: "🎯 こうじ" }), el("small", { textContent: "エレベーターを おこう" }))] : []));
}

/** ドリルの単元えらび。rows は [topic, 絵, 名前, きょう正解した数]。 */
export function drillPicker(rows, { weak, rate }, choose) {
  const button = (topic, icon, name, ok, className = "") => {
    const b = el("button", { type: "button", className, onclick: () => choose(topic) }, el("i", { textContent: icon }), el("b", { textContent: name }), el("small", { textContent: ok }));
    b.dataset.topic = topic ?? "mix";
    return b;
  };
  return [el("h2", { textContent: "✏️ こくごドリル" }), el("p", { className: "trainNote", textContent: `5もんで 1セット。${rate}` }),
    el("div", { className: "drills" }, button(null, "🎲", "おまかせ", weak ? "まちがえた もんだいも でるよ" : "いろいろ でるよ", "mix"), ...rows.map(([topic, icon, name, ok]) => button(topic, icon, name, ok ? `⭕${ok}` : "")))];
}
