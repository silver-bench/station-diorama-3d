import test from "node:test";
import assert from "node:assert/strict";
import { SaveStore } from "../src/core/save.js";
import { decodeSave, encodeSave } from "../src/core/transfer.js";
import { setup } from "./helpers.mjs";

const memory = () => {
  const mem = new Map();
  return { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, v), removeItem: (k) => mem.delete(k) };
};

test("書き出して読み込むと同じデータになる（日本語もこわれない）", () => {
  const { map, progress } = setup();
  const data = { placements: map.serialize(), progress: progress.serialize(), muted: true };
  const code = encodeSave(data);
  assert.match(code, /^EKIDIO1:[A-Za-z0-9+/]+=*$/);
  assert.deepEqual(decodeSave(`  ${code.slice(0, 40)}\n${code.slice(40)} \n`), JSON.parse(JSON.stringify(data)));
});

test("読めない文字列は null", () => {
  const b64 = (s) => "EKIDIO1:" + Buffer.from(s).toString("base64");
  const bad = ["", "abc", null, "EKIDIO1:", "EKIDIO1:%%%", "EKIDIO2:e30=", b64("{"), b64("null"), b64("[]"),
    b64('{"version":9,"placements":[],"progress":{}}'), b64('{"version":1,"placements":{},"progress":{}}'),
    b64('{"version":1,"placements":[],"progress":null}'), "EKIDIO1:" + "A".repeat(1_000_001)];
  for (const text of bad) assert.equal(decodeSave(text), null, String(text).slice(0, 40));
});

test("読み込んだあとの自動保存は、読み込んだデータを上書きしない", () => {
  const store = new SaveStore(memory());
  store.save({ placements: [["old"]] });
  assert.equal(store.replace({ placements: [["new"]] }), true);
  assert.equal(store.save({ placements: [["old"]] }), false); // pagehide の自動保存
  assert.deepEqual(store.load().placements, [["new"]]);
});

test("保存できない環境では、置きかえは失敗し、ロックもしない", () => {
  let fail = true;
  const storage = memory(), set = storage.setItem;
  storage.setItem = (k, v) => { if (fail) throw new Error("quota"); set(k, v); };
  const store = new SaveStore(storage);
  assert.equal(store.replace({ placements: [] }), false);
  fail = false;
  assert.equal(store.save({ placements: [] }), true);
});
