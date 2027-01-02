// 終電のあとの「きょうの えきちょうレポート」。お店の収支・たすけたお客さん・おしまいスタンプを 1 枚にまとめる。
import { el } from "./dom.js";
import { QUESTS } from "./texts.js";

const signed = (n) => `${n < 0 ? "−" : "＋"}${Math.abs(n)}`;

function shopList(shops, catalog) {
  if (!shops.length) return [el("p", { className: "empty", textContent: "おみせは まだ ないよ。「ばいてん」や「えきそば」を おいてみよう！" })];
  const levels = new Set(shops.map((s) => s.floor));
  const rows = shops.map((s) => {
    const part = catalog.get(s.part);
    const name = `${part?.icon ?? "🏪"} ${part?.name ?? "おみせ"}${s.no ? ` ${s.no}` : ""}`;
    return el("li", { className: s.profit < 0 ? "red" : "" },
      el("b", {}, name, ...(levels.size > 1 ? [el("small", { textContent: ` ${s.floor + 1}F` })] : [])),
      el("span", {}, `うりあげ ${s.sales} − おみせの おかね ${s.upkeep} ＝ `, el("strong", { textContent: signed(s.profit) })));
  });
  const total = shops.reduce((sum, s) => sum + s.profit, 0);
  return [el("ul", { className: "shops" }, ...rows), ...(shops.length > 1 ? [el("p", { className: "total" }, "ぜんぶの もうけ ", el("strong", { className: total < 0 ? "red" : "", textContent: `${signed(total)}🪙` }))] : [])];
}

function helpedList(helped) {
  const done = Object.entries(QUESTS).filter(([kind]) => helped[kind] > 0);
  if (!done.length) return el("p", { className: "empty", textContent: "「❗」の おきゃくさんを タップして、たすけて あげよう！" });
  return el("div", { className: "helped" }, ...done.map(([kind, q]) => el("span", { textContent: `${q.icon} ${q.short}：${helped[kind]}かい` })));
}

/** finished は { time }（まだ「おわる」を押していなければ null）。 */
export function reportBody({ day, stats, shops, helped, goal, finished }, catalog) {
  const stat = (name, value) => el("span", {}, name, el("b", { textContent: value }));
  const stamp = finished
    ? el("div", { className: "stamp on" }, el("i", { textContent: "💮" }), el("b", { textContent: "じぶんで おしまいに できた！" }))
    : el("div", { className: "stamp" }, el("i", { textContent: "💮" }), el("b", { textContent: "「しごとを おわる」を おすと スタンプが もらえるよ" }));
  return el("div", { className: "report" },
    el("h3", { textContent: `📋 きょうの えきちょうレポート（${day}にちめ）` }),
    el("div", { className: "stats" }, stat("🚃 のった", `${stats.boarded}にん`), stat("🚶 おりた", `${stats.alighted}にん`), stat("😊 えがお", `${stats.smiles}こ`), stat("🪙 かせいだ", `${stats.coins}まい`)),
    el("h4", { textContent: "おみせの もうけ" }), ...shopList(shops, catalog),
    el("h4", { textContent: "たすけた おきゃくさん" }), helpedList(helped),
    ...(goal === "elevator" ? [el("p", { className: "goal", textContent: "🎯 つぎの もくひょう：エレベーターを おこう" })] : []),
    stamp);
}
