// 接客イベントの画面の部品。問題づくりと判定は src/core/sim/quests.js が行い、ここは見せることと入力だけを受けもつ。
import { COINS, COLORS, SHAPES, THINGS } from "../core/sim/quests.js";
import { el, svg } from "./dom.js";
import { castFace } from "./officeCard.js";
import { QUESTS } from "./texts.js";

/** このレベルからは、おうちの人と いっしょに。 */
export const PARENT_FROM = 6;
const FACES = { normal: "🧑", elder: "👵", wheel: "🧑‍🦽" };
const PAINT = { red: "#e8453c", blue: "#2f86e0", yellow: "#ffd02e", white: "#ffffff" };
const LINE = { stroke: "#24323c", "stroke-width": 4, "stroke-linejoin": "round", "stroke-linecap": "round" };

/** 駅のアナログ時計。短い針は、分に合わせて少しずつ進む。 */
export function clockFace({ h, m }) {
  const at = (deg, r) => [100 + Math.sin((deg * Math.PI) / 180) * r, 100 - Math.cos((deg * Math.PI) / 180) * r];
  const line = (deg, r0, r1, attrs) => {
    const [x1, y1] = at(deg, r0), [x2, y2] = at(deg, r1);
    return svg("line", { x1, y1, x2, y2, "stroke-linecap": "round", ...attrs });
  };
  const face = svg("svg", { viewBox: "0 0 200 200", class: "clock", role: "img", "aria-label": "えきの とけい" },
    svg("circle", { cx: 100, cy: 100, r: 94, fill: "#fff", stroke: "#14834e", "stroke-width": 9 }));
  for (let i = 0; i < 60; i++) face.append(line(i * 6, i % 5 ? 84 : 80, 87, { stroke: i % 5 ? "#9aa8b1" : "#24323c", "stroke-width": i % 5 ? 1.5 : 4 }));
  for (let i = 1; i <= 12; i++) {
    const [x, y] = at(i * 30, 65);
    const n = svg("text", { x, y, "text-anchor": "middle", "dominant-baseline": "central", "font-size": 20, "font-weight": 700, fill: "#24323c" });
    n.textContent = i;
    face.append(n);
  }
  face.append(line((h % 12) * 30 + m / 2, -8, 42, { stroke: "#d43c33", "stroke-width": 9, class: "hour" }),
    line(m * 6, -10, 72, { stroke: "#1f6fc4", "stroke-width": 5.5, class: "minute" }), svg("circle", { cx: 100, cy: 100, r: 7, fill: "#24323c" }));
  return face;
}

/** わすれもの。形（四角・丸・三角）の本体に、種類がわかる飾りをつける。 */
function lostItem({ thing, color, shape }) {
  const label = `${COLORS[color]}、${SHAPES[shape]} ${THINGS[thing]}`;
  const fill = PAINT[color], top = shape === "triangle" ? 24 : 36;
  const pic = svg("svg", { viewBox: "0 0 100 100", role: "img", "aria-label": label });
  if (thing === "bag") pic.append(svg("path", { d: `M36 ${top + 8} V${top - 8} Q36 ${top - 20} 50 ${top - 20} Q64 ${top - 20} 64 ${top - 8} V${top + 8}`, fill: "none", ...LINE, "stroke-width": 6 }));
  const body = { fill, ...LINE };
  pic.append(shape === "square" ? svg("rect", { x: 17, y: 36, width: 66, height: 54, rx: 5, ...body })
    : shape === "round" ? svg("circle", { cx: 50, cy: 63, r: 30, ...body }) : svg("path", { d: "M50 24 L90 90 H10 Z", ...body }));
  if (thing === "bag") pic.append(svg("rect", { x: 42, y: 60, width: 16, height: 12, rx: 3, fill: "#fff3c9", ...LINE, "stroke-width": 3 }));
  if (thing === "purse") {
    pic.append(svg("circle", { cx: 44, cy: top - 4, r: 5, fill: "#ffd54a", ...LINE, "stroke-width": 3 }), svg("circle", { cx: 56, cy: top - 4, r: 5, fill: "#ffd54a", ...LINE, "stroke-width": 3 }));
    pic.append(svg("circle", { cx: 50, cy: 67, r: 10, fill: "#ffd54a", ...LINE, "stroke-width": 3 }), svg("circle", { cx: 50, cy: 67, r: 4, fill: "none", ...LINE, "stroke-width": 2 }));
  }
  if (thing === "lunch") {
    pic.append(svg("path", { d: `M50 ${top + 2} L34 ${top - 14} M50 ${top + 2} L66 ${top - 14}`, fill: "none", ...LINE, "stroke-width": 7 }));
    for (const [x, y] of [[40, 72], [50, 72], [60, 72]]) pic.append(svg("circle", { cx: x, cy: y, r: 3.5, fill: "#24323c" }));
  }
  return pic;
}

/** 「3にん」を人のしるし 3つで見せる。数えてもわかるようにするため。 */
function crowd({ now, off, on }) {
  const row = (label, n, className) => el("div", { className }, el("b", { textContent: label }), el("span", { textContent: "🧍".repeat(n) }));
  return el("div", { className: "crowd" }, row("いま", now, "now"), row("おりる", off, "off"), row("のる", on, "on"));
}

/** しいれ。「あと なんこ」は、あいた わくを数えられる。まとめ数えは、1はこずつの まとまりで見せる。 */
function goods({ icon, have, goal, per, boxes }) {
  const box = (n, full = n) => el("div", { className: `box${n > 5 ? " ten" : ""}` }, ...Array.from({ length: n }, (_, i) => el("span", { textContent: i < full ? icon : "", className: i < full ? "" : "empty" })));
  return el("div", { className: "goods" }, ...(goal ? Array.from({ length: Math.ceil(goal / 10) }, (_, k) => box(Math.min(10, goal - k * 10), have - k * 10)) : Array.from({ length: boxes }, () => box(per))));
}

/** かぞくの きっぷ。おとなと こどもの、ねだんと人数。 */
function familyRow({ adult, child, adults, children }) {
  const row = (icon, name, price, n) => el("div", {}, el("span", { textContent: icon.repeat(n) }), el("b", { textContent: `${name} ${price}えん × ${n}にん` }));
  return el("div", { className: "family" }, row("🧑", "おとな", adult, adults), row("🧒", "こども", child, children));
}

/** しゃりょう。1りょうに のれる人数を、まどの 人のしるしで見せる。 */
function carRow({ per, cars }) {
  return el("div", { className: "cars" }, ...Array.from({ length: cars }, (_, i) => el("div", {}, el("small", { textContent: `${i + 1}りょうめ` }), el("span", { textContent: "🧍".repeat(per) }))));
}

/** 問題パックのひな形。絵 / 穴のある文 / 短いおしらせ（ならべかえは orderBoard）。 */
function studyPicture(quest) {
  if (quest.input === "order") return null;
  if (quest.art) return el("div", { className: "studyArt", textContent: quest.art });
  if (quest.sentence) {
    const [before, after] = quest.sentence.split("［ ］");
    return el("p", { className: "sentence" }, before, el("span", { className: "blank", textContent: "？" }), after);
  }
  return el("div", { className: "notice" }, el("b", { textContent: "📢 おしらせ" }), ...quest.lines.map((line) => el("p", { textContent: line })), el("p", { className: "ask", textContent: quest.question }));
}

function picture(quest) {
  if (quest.kind === "study") return studyPicture(quest);
  if (quest.clock) return clockFace(quest.clock);
  if (quest.people) return crowd(quest.people);
  if (quest.goods) return goods(quest.goods);
  if (quest.family) return familyRow(quest.family);
  return quest.cars ? carRow(quest.cars) : null;
}

function optionLabel(quest, option) {
  if (quest.items) return lostItem(option);
  return el("span", { textContent: option });
}

/**
 * 問題のカードの中身。answer(value) は { ok, hint } を返す。正解したら solved(result) を呼ぶ。
 * まちがえたら、師匠のヒントを出してそのままやり直せる。
 * cast は data/characters.json。話し手がきまっている問題は、その人の顔と名前で話す。
 */
export function questBody(quest, type, { answer, solved, talk, cast }) {
  const meta = quest.kind === "study" ? quest : QUESTS[quest.kind];
  const who = quest.speaker ?? cast?.quests[quest.kind];
  const hint = el("div", { className: "hint", hidden: true });
  hint.setAttribute("role", "status");
  const tryAnswer = (value) => {
    const result = answer(value);
    if (result.ok) return solved(result);
    hint.replaceChildren(el("b", { textContent: "💡 おしい！ " }), el("span", { textContent: result.hint }));
    hint.hidden = false;
    hint.scrollIntoView({ block: "nearest" });
  };
  const head = [el("h2", {}, `${meta.icon} ${meta.title} `, el("small", { className: "lv", textContent: `Lv.${quest.level}` }),
    ...(quest.level >= PARENT_FROM ? [" ", el("small", { className: "parent", textContent: "👪 おうちの人と" })] : [])), talk(quest.text, castFace(who) ?? FACES[type] ?? FACES.normal, cast?.characters.find((c) => c.id === who)?.name)];
  const pic = picture(quest);
  if (pic) head.push(pic);
  return [...head, quest.input === "coins" ? coinTray(tryAnswer) : quest.input === "order" ? orderBoard(quest, tryAnswer) : optionList(quest, tryAnswer), hint];
}

function optionList(quest, tryAnswer) {
  const list = el("div", { className: `options${quest.sign ? " signs" : ""}${quest.items ? " items" : ""}${quest.kind === "study" ? " words" : ""}` }, ...quest.options.map((option, i) => {
    const b = el("button", { type: "button" }, optionLabel(quest, option));
    b.dataset.option = i;
    b.onclick = () => {
      tryAnswer(i);
      if (b.isConnected) b.classList.add("missed");
    };
    return b;
  }));
  return list;
}

/** ことばの ならべかえ。ことばを おすと上にならび、ならんだ ことばを おすと戻る。ぜんぶ ならべたら答え合わせ。 */
function orderBoard(quest, tryAnswer) {
  let line = [];
  const board = el("div", { className: "line" }), check = el("button", { type: "button", id: "checkOrder", textContent: "これで どう？", onclick: () => tryAnswer(line) });
  const cards = quest.words.map((word) => {
    const b = el("button", { type: "button", textContent: word, onclick: () => { line.push(word); draw(); } });
    b.dataset.word = word;
    return b;
  });
  const draw = () => {
    board.replaceChildren(...(line.length ? line.map((word, i) => {
      const b = el("button", { type: "button", textContent: word, onclick: () => { line = line.filter((_, k) => k !== i); draw(); } });
      b.setAttribute("aria-label", `${word}を もどす`);
      return b;
    }) : [el("small", { textContent: "したの ことばを じゅんばんに おしてね" })]));
    for (const b of cards) b.disabled = line.includes(b.dataset.word);
    check.disabled = line.length < quest.words.length;
  };
  draw();
  return el("div", { className: "order" }, board, el("div", { className: "options words" }, ...cards), check);
}

/** おつりのおぼん。硬貨のボタンで置き、置いた硬貨をタップすると戻る。 */
function coinTray(tryAnswer) {
  const max = 20; // おぼんがいっぱいになるまで
  let coins = [];
  const tray = el("div", { className: "tray" }), total = el("b", { id: "trayTotal" });
  const face = (value, onclick) => {
    const b = el("button", { type: "button", className: `yen c${value}`, onclick }, el("b", { textContent: value }), el("small", { textContent: "えん" }));
    return b;
  };
  const sum = () => coins.reduce((a, b) => a + b, 0);
  const draw = () => {
    coins.sort((a, b) => b - a);
    tray.replaceChildren(...(coins.length
      ? coins.map((value, i) => { const b = face(value, () => { coins.splice(i, 1); draw(); }); b.setAttribute("aria-label", `${value}えんを もどす`); return b; })
      : [el("small", { textContent: "したの コインを タップして ならべてね" })]));
    total.textContent = `${sum()}えん`;
    give.disabled = !coins.length;
  };
  const give = el("button", { type: "button", id: "giveCoins", textContent: "🤲 わたす", onclick: () => tryAnswer(sum()) });
  const supply = COINS.map((value) => {
    const b = face(value, () => { if (coins.length < max) { coins.push(value); draw(); } });
    b.dataset.coin = value;
    return b;
  });
  draw();
  return el("div", { className: "change" }, tray, el("div", { className: "supply" }, ...supply),
    el("div", { className: "pay" }, el("span", {}, "ぜんぶで ", total), give));
}
