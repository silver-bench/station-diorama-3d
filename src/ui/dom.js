/** 2020年より前の機械では出ない絵文字。css/style.css の絵に置きかえる（文字としては残るので、読み上げも変わらない）。 */
export const DRAWN = { "🪙": "coin", "🛗": "lift", "🪜": "steps", "🪨": "rock" };
const SPLIT = new RegExp(`(${Object.keys(DRAWN).join("|")})`, "u");

/** 文を、文字と絵に分ける。 */
const rich = (text) => String(text).split(SPLIT).filter(Boolean).map((s) => (DRAWN[s] ? Object.assign(document.createElement("i"), { className: `emo ${DRAWN[s]}`, textContent: s }) : s));

/** textContent の代わり。新しい絵文字は絵になる。 */
export const setText = (e, text) => e.replaceChildren(...rich(text));

/** 要素を作る小さな関数。文字は textContent で入れるので、外部の文章も安全に出せる。 */
export function el(tag, { textContent, ...props } = {}, ...kids) {
  const e = Object.assign(document.createElement(tag), props);
  if (textContent !== undefined) setText(e, textContent);
  e.append(...kids.flatMap((k) => (typeof k === "string" ? rich(k) : [k])));
  return e;
}

/** SVG の要素。attrs はそのまま属性になる。 */
export function svg(tag, attrs = {}, ...kids) {
  const e = document.createElementNS("http://www.w3.org/2000/svg", tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  e.append(...kids);
  return e;
}
