import test from "node:test";
import { fuzz } from "./fuzz.mjs";

test("営業中にでたらめに編集しても壊れない（9〜12）", () => fuzz(9, 12));
