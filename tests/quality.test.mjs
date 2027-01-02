// 画質の自動調整と、古い機械で出ない絵文字を使っていないこと。
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { AutoQuality, LEVELS, firstLevel } from "../src/render/quality.js";

const make = (agent = "") => { const log = [], q = new AutoQuality(agent, (l) => log.push(l)); return { q, log }; };
const spin = (q, fps, sec) => { for (let i = 0; i < fps * sec; i++) q.tick(1 / fps); };

test("Fire（Silk）は「ふつう」、ほかは「きれい」から", () => {
  assert.equal(firstLevel("Mozilla/5.0 (Linux; Android 11; KFTUWI) Silk/120.1 like Chrome/120"), "mid");
  assert.equal(firstLevel("Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Silk/120.1 Safari"), "mid");
  for (const a of ["Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X) Safari", "Mozilla/5.0 (Windows NT 10.0) Chrome", ""]) assert.equal(firstLevel(a), "high");
  assert.ok(LEVELS.high.shadow > LEVELS.mid.shadow && LEVELS.low.shadow === 0);
});

test("5秒の平均が 28fps より遅ければ1だん下げる。「かるい」より下はない", () => {
  const { q, log } = make();
  q.choose("auto");
  spin(q, 60, 30);
  assert.deepEqual(log, ["high"]);
  spin(q, 30, 30);
  assert.equal(q.level, "high", "30fps なら そのまま");
  spin(q, 20, 6);
  assert.equal(q.level, "mid");
  spin(q, 20, 20);
  assert.deepEqual(log, ["high", "mid", "low"]);
});

test("自分でえらんだ段は、おそくても変えない。画面を見ていなかった間は数えない", () => {
  const { q } = make();
  q.choose("high");
  spin(q, 10, 30);
  assert.equal(q.level, "high");
  q.choose("auto");
  for (let i = 0; i < 20; i++) { spin(q, 60, 2); q.tick(40); }
  assert.equal(q.level, "high");
});

test("2020年より後の絵文字は、絵に置きかえるもの（ui/dom.js の DRAWN）だけ", () => {
  const late = /[\u{1F6D6}\u{1F6D7}\u{1F6DC}-\u{1F6DF}\u{1F6FB}\u{1F6FC}\u{1F90C}\u{1F972}\u{1F977}-\u{1F979}\u{1F9A3}\u{1F9A4}\u{1F9AB}-\u{1F9AD}\u{1F9CB}\u{1F9CC}\u{1FA74}-\u{1FA77}\u{1FA7B}\u{1FA7C}\u{1FA83}-\u{1FA8F}\u{1FA96}-\u{1FAFF}]/gu;
  const files = ["../index.html", ...["data", "data/study_packs", "src", "src/core", "src/core/sim", "src/core/advisor", "src/ui", "src/render"].flatMap((d) => readdirSync(new URL(`../${d}/`, import.meta.url)).filter((f) => /\.(js|json)$/.test(f)).map((f) => `../${d}/${f}`))];
  const drawn = new Set("🪙🛗🪜🪨");
  for (const f of files) for (const c of readFileSync(new URL(f, import.meta.url), "utf8").match(late) ?? []) assert.ok(drawn.has(c), `${f} ${c}`);
});
