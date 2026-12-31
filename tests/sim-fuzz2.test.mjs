import test from "node:test";
import { fuzz } from "./fuzz.mjs";

test("営業中にでたらめに編集しても壊れない（5〜8）", () => fuzz(5, 8));
