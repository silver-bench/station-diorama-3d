// 「でんしゃを かえる」の画面。車両の一覧は data/trains_catalog.json。
import { el } from "./dom.js";

/** lines は { id, name, locked（解禁の階級名か null）, trains, current }。choose(line, id) で切りかえる。 */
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
    return el("section", { className: line.locked ? "locked" : "" }, el("h3", { textContent: line.locked ? `🔒 ${line.name}（${line.locked}に なると つかえるよ）` : line.name }), el("div", {}, ...buttons));
  });
  return [el("h2", { textContent: "🚃 でんしゃを かえる" }), note, el("div", { className: "trainList" }, ...rows)];
}
