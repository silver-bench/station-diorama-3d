// データひきつぎの文字列。「版の接頭辞 + UTF-8 の JSON を Base64 にしたもの」。
import { VERSION, isKnownVersion } from "./save.js";

const PREFIX = "EKIDIO1:";
const MAX_LENGTH = 1_000_000;

export function encodeSave(data) {
  const bytes = new TextEncoder().encode(JSON.stringify({ version: VERSION, ...data }));
  return PREFIX + btoa(Array.from(bytes, (b) => String.fromCharCode(b)).join(""));
}

/** 読めない文字列は null。途中で入った空白や改行は無視する。 */
export function decodeSave(text) {
  try {
    const code = String(text).replace(/\s+/g, "");
    if (code.length > MAX_LENGTH || !code.startsWith(PREFIX)) return null;
    const bytes = Uint8Array.from(atob(code.slice(PREFIX.length)), (c) => c.charCodeAt(0));
    const data = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
    const ok = isKnownVersion(data?.version) && Array.isArray(data.placements) && typeof data.progress === "object" && data.progress !== null;
    if (!ok) return null;
    // area・daily・kanji・trains・settings・tutorial・study は、古い版のデータにはない。中身は読み込むときに調べる。
    const { version, placements, progress, muted, area, daily, kanji, trains, settings, tutorial, study } = data;
    // 古い版なら、版も残す。読み直したときに、線路が幅3マスに直る。
    return { ...(version < VERSION && { version }), placements, progress, muted: !!muted, ...(area && { area }), ...(daily && { daily }), ...(kanji && { kanji }), ...(trains && { trains }), ...(settings && { settings }), ...(tutorial && { tutorial }), ...(study && { study }) };
  } catch { return null; }
}
