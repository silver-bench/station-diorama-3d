// 終電のあとの「きょうの えきちょうレポート」。お店の収支・たすけたお客さん・おしまいスタンプを 1 枚にまとめる。
import { el } from "./dom.js";
import { minuteText } from "../core/sim/quests.js";
import { stationReport } from "./stationCard.js";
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

/** きょうの べんきょう。study は StudyLog.report()、nameOf は 単元 → [絵, 名前]。 */
function studyList(study, nameOf) {
  if (!study?.rows.length) return [el("p", { className: "empty", textContent: "「❗」や「ドリル」で、ことばの もんだいに チャレンジしよう！" })];
  return [
    ...(study.ok ? [el("p", { className: "kokugo" }, "きょうの こくご ", el("strong", { textContent: `${study.ok}もん` }), "・1かいで せいかい ", el("strong", { textContent: `${study.first}もん` }))] : []),
    el("div", { className: "helped" }, ...study.rows.map((r) => { const [icon, name] = nameOf(r.topic); return el("span", { textContent: `${icon} ${name}：${r.ok}` }); })),
    ...(study.review ? [el("p", { className: "goal", textContent: `📌 あした もういちど：「${study.review}」` })] : []),
  ];
}

/** finished は { time }（まだ「おわる」を押していなければ null）。 */
export function reportBody({ day, stats, shops, helped, goal, finished, study, minutes, station }, catalog, nameOf, icons) {
  const stat = (name, value) => el("span", {}, name, el("b", { textContent: value }));
  const stamp = finished
    ? el("div", { className: "stamp on" }, el("i", { textContent: "💮" }), el("b", { textContent: "じぶんで おしまいに できた！" }))
    : el("div", { className: "stamp" }, el("i", { textContent: "💮" }), el("b", { textContent: "「しごとを おわる」を おすと スタンプが もらえるよ" }));
  return el("div", { className: "report" },
    el("h3", { textContent: `📋 きょうの えきちょうレポート（${day}にちめ）` }),
    el("div", { className: "stats" }, stat("🚃 のった", `${stats.boarded}にん`), stat("🚶 おりた", `${stats.alighted}にん`), stat("😊 えがお", `${stats.smiles}こ`), stat("🪙 かせいだ", `${stats.coins}まい`)),
    ...(station ? [el("h4", { textContent: "そうえきちょうの えきチェック" }), ...stationReport(station, catalog, icons)] : []),
    el("h4", { textContent: "きょうの べんきょう" }), ...studyList(study, nameOf),
    el("h4", { textContent: "おみせの もうけ" }), ...shopList(shops, catalog),
    el("h4", { textContent: "たすけた おきゃくさん" }), helpedList(helped),
    ...(goal === "elevator" ? [el("p", { className: "goal", textContent: "🎯 つぎの もくひょう：エレベーターを おこう" })] : []),
    el("p", { className: "played", textContent: `⏰ あそんだ じかん ${minuteText(minutes)}` }), stamp);
}
