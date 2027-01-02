// 「むずかしさ」の画面。Lv.1〜10 から選ぶと、つぎの問題から変わる。
import { el } from "./dom.js";
import { PARENT_FROM } from "./questCard.js";

/** 2つずつの段の、もんだいの めやす。 */
const GUIDE = [
  ["🌱 はじめて", "「3じ 30ぷん」の とけい、10までの けいさん、100えんの おつり"],
  ["🌼 なれてきた", "5ふんずつの とけい、くりあがり・くりさがり、300えんまでの おつり"],
  ["⭐ とくい", "1ぷんずつの とけい、500えんの おつり、2けたの たしざん、まとめて かぞえる"],
  ["🔥 むずかしい", "「なんぷんご」の とけい、1000えんの おつり、かけざんの はじめ"],
  ["👑 めいじん", "ながい ぶんしょうの もんだい、2000えんの おつり、かけざんと ひきざん"],
];

/** reward(level) は [1もんの コインの はば, ラッシュの ボーナス]。choose(level) で切りかえる。 */
export function levelPicker(current, levels, reward, choose) {
  const info = el("div", { className: "levelInfo" });
  info.setAttribute("role", "status");
  const show = (lv) => {
    const [title, text] = GUIDE[Math.ceil(lv / 2) - 1], [coins, rush] = reward(lv);
    info.replaceChildren(el("b", { textContent: `Lv.${lv} ${title}` }), ...(lv >= PARENT_FROM ? [" ", el("small", { className: "parent", textContent: "👪 おうちの人と" })] : []), el("p", { textContent: text }), el("p", { className: "levelCoins", }, el("span", { textContent: `🪙 1もん ${coins}` }), " ", el("span", { textContent: `🔔 ラッシュ ＋${rush}` })));
  };
  const buttons = Array.from({ length: levels }, (_, i) => {
    const lv = i + 1, b = el("button", { type: "button", className: `t${Math.ceil(lv / 2)}` }, el("small", { textContent: "Lv." }), el("b", { textContent: lv }), ...(lv >= PARENT_FROM ? [el("i", { textContent: "👪" })] : []));
    b.dataset.level = lv;
    b.setAttribute("aria-label", `レベル ${lv}`);
    b.setAttribute("aria-pressed", lv === current);
    b.onclick = () => {
      if (!choose(lv)) return;
      for (const o of buttons) o.setAttribute("aria-pressed", o === b);
      show(lv);
    };
    return b;
  });
  show(current);
  return [el("h2", { textContent: "🎓 むずかしさ" }), el("p", { className: "trainNote", textContent: "すきな レベルを えらんでね。いつでも かえられるよ。👪は おうちの人と。" }), el("div", { className: "levels" }, ...buttons), info];
}
