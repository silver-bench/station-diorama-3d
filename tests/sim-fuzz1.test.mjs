import test from "node:test";
import { fuzz } from "./fuzz.mjs";

test("営業中にでたらめに編集しても壊れない（1〜4）", () => fuzz(1, 4));
