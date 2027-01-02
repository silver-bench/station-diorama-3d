// 「えきチェック」の画面。レポートの中（stationReport）と、えきちょうしつから開く くわしい画面（stationBody）。
import { el } from "./dom.js";

/** 点数と駅のランク、前の日との差。 */
function scoreLine({ total, name, diff }) {
  const change = diff === null ? null : diff > 0 ? `▲ まえの ひより ${diff}てん アップ！` : diff < 0 ? `▼ まえの ひより ${-diff}てん ダウン` : "まえの ひと おなじ";
  return el("div", { className: "score" }, el("strong", {}, String(total), el("small", { textContent: "てん" })),
    el("div", {}, el("b", { textContent: `🚉 ${name}` }), ...(change ? [el("small", { className: diff > 0 ? "up" : "", textContent: change })] : [])));
}

const notes = ({ goods, hint }) => el("ul", { className: "notes" },
  ...goods.map((text) => el("li", { textContent: `⭕ ${text}` })), ...(hint ? [el("li", { className: "hintLine", textContent: `💡 ${hint}` })] : []));

/** はじめて とどいたランクの ごほうび。 */
const gift = (station, catalog, icons) => station.reached.length
  ? [el("div", { className: "gift" }, el("b", { textContent: "🎁 あたらしい かざりが つかえるよ！" }),
    el("div", {}, ...station.reached.flatMap((i) => catalog.parts.filter((p) => p.stationRank === i)).map((p) => el("span", {}, el("img", { src: icons.get(p.id), alt: "" }), p.name))))] : [];

/** つぎの ごほうびの 影絵。 */
function nextGift({ next, total }, icons) {
  if (!next) return el("p", { className: "goal", textContent: "👑 ぜんぶの ランクに とどいたよ！ すごい！" });
  return el("div", { className: "nextGift" }, ...next.parts.map((p) => el("img", { src: icons.get(p.id), alt: "" })),
    el("p", {}, `あと ${Math.max(1, next.min - total)}てんで「${next.name}」`, el("br"), ...next.parts.map((p) => el("b", { textContent: `🔒「${p.name}」が つかえるよ` }))));
}

export const stationReport = (station, catalog, icons) => [scoreLine(station), ...gift(station, catalog, icons), notes(station), nextGift(station, icons)];

/** 5つの見かたを星で、コンボを札で見せる。 */
export function stationBody(station, catalog, icons) {
  const stars = (score, max) => { const n = Math.round((score / max) * 5); return el("span", { className: "stars", role: "img", ariaLabel: `ほし ${n}こ` }, "★".repeat(n), el("i", { textContent: "★".repeat(5 - n) })); };
  return el("div", { className: "report station" }, scoreLine(station), ...gift(station, catalog, icons),
    el("ul", { className: "axes" }, ...station.axes.map((a) => el("li", {}, el("b", { textContent: `${a.icon} ${a.name}` }), stars(a.score, a.max)))),
    ...(station.combos.length ? [el("div", { className: "helped" }, ...station.combos.map((c) => el("span", { textContent: `${c.icon} ${c.name} ＋${c.points}` })))] : []),
    notes(station), nextGift(station, icons));
}
