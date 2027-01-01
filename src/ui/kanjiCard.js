// かんじずかんの画面。字のデータと、あつめた字は src/core/kanji.js が持つ。
import { el } from "./dom.js";

/** 80字の一覧。タップすると、上に読みと例文が出る。まだの字は、かげだけ見せる。 */
export function kanjiBook(book) {
  const detail = el("div", { className: "kanjiDetail" });
  detail.setAttribute("role", "status");
  const hint = () => detail.replaceChildren(el("p", { textContent: book.count ? "かんじを タップすると、よみかたが みられるよ。" : "「かんばん みちあんない」や「おしごとラッシュ」で せいかいすると、スタンプが たまるよ！" }));
  const show = (k, got) => {
    if (!got) return detail.replaceChildren(el("b", { className: "shade", textContent: k.c }), el("p", { textContent: `まだ みつけて いないよ。「${book.cats[k.cat]}」の かんじだよ。` }));
    const [before, after] = k.ex.split(k.c), mark = el("em", { textContent: k.c });
    detail.replaceChildren(el("b", { textContent: k.c }), el("div", {}, el("strong", { textContent: k.yomi }), el("p", {}, before, mark, after)));
  };
  const cells = book.list.map((k) => {
    const got = book.got.has(k.c);
    const b = el("button", { type: "button", className: got ? "got" : "", textContent: k.c });
    b.setAttribute("aria-label", got ? `${k.c}（${k.read}）` : "まだの かんじ");
    b.dataset.kanji = k.c;
    b.onclick = () => {
      for (const c of cells) c.setAttribute("aria-pressed", c === b);
      show(k, got);
    };
    return b;
  });
  hint();
  const bar = el("div", { className: "kanjiBar" }, el("span"));
  bar.firstChild.style.width = `${(book.count / Math.max(1, book.total)) * 100}%`;
  return [
    el("h2", { textContent: "📖 かんじずかん" }),
    el("div", { className: "kanjiTop" }, el("p", { className: "kanjiCount", textContent: `${book.count} ／ ${book.total}じ${book.count === book.total ? "　🏆 コンプリート！" : ""}` }), bar, detail),
    el("div", { className: "kanjiGrid" }, ...cells),
  ];
}

/** 問題に正解したときの、スタンプのお知らせ。stamp は KanjiBook.collect() の結果。 */
export function kanjiStamp({ char, isNew, count, total }) {
  return el("div", { className: `kanjiStamp${isNew ? " new" : ""}` }, el("b", { textContent: char }),
    el("p", { textContent: isNew ? `かんじずかんに スタンプ！\n（${count}／${total}）` : "もう ずかんに ある かんじだね。ばっちり！" }));
}
