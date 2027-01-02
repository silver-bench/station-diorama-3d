// 「でんしゃを かえる」の画面。車両の一覧は data/trains_catalog.json。
import { el } from "./dom.js";

/** LRT が、駅を出てから曲がる向き。id は core/world/linePath.js の LRT_TURNS。 */
const TURNS = [["auto", "🔄", "じどう"], ["front", "⬇️", "てまえへ まがる"], ["back", "⬆️", "おくへ まがる"], ["straight", "➡️", "まっすぐ"]];

function turnPicker({ current, choose }, note) {
  const buttons = TURNS.map(([id, icon, name]) => {
    const b = el("button", { type: "button" }, el("i", { textContent: icon }), el("b", { textContent: name }));
    b.dataset.turn = id;
    b.setAttribute("aria-pressed", id === current);
    b.onclick = () => {
      if (!choose(id)) return;
      for (const o of buttons) o.setAttribute("aria-pressed", o === b);
      note.textContent = `LRTは「${name}」に したよ！ そとを はしって いる ときは、とおりすぎてから かわるよ。`;
    };
    return b;
  });
  return [el("h4", { textContent: "えきを でたら どっちへ いく？" }), el("div", { className: "turns" }, ...buttons)];
}

/** lines は { id, name, locked（解禁の階級名か null）, trains, current, turn（曲がる向き { current, choose }。LRT だけ） }。choose(line, id) で切りかえる。 */
export function trainPicker(lines, icons, choose) {
  const note = el("p", { className: "trainNote", textContent: "すきな でんしゃを えらんでね。つぎに くる でんしゃから かわるよ。" });
  note.setAttribute("role", "status");
  const rows = lines.map((line) => {
    const buttons = line.trains.map((t) => {
      const b = el("button", { type: "button", disabled: !!line.locked }, el("img", { src: icons.get(t.id), alt: "" }), el("b", { textContent: t.name }));
      b.dataset.train = t.id;
      b.setAttribute("aria-pressed", t.id === line.current);
      b.onclick = () => {
        if (!choose(line.id, t.id)) return;
        for (const o of buttons) o.setAttribute("aria-pressed", o === b);
        note.textContent = `${t.name}に かえたよ！ つぎに くる でんしゃから かわるよ。`;
      };
      return b;
    });
    return el("section", { className: line.locked ? "locked" : "" }, el("h3", { textContent: line.locked ? `🔒 ${line.name}（${line.locked}に なると つかえるよ）` : line.name }), el("div", {}, ...buttons), ...(line.turn && !line.locked ? turnPicker(line.turn, note) : []));
  });
  return [el("h2", { textContent: "🚃 でんしゃを かえる" }), note, el("div", { className: "trainList" }, ...rows)];
}
