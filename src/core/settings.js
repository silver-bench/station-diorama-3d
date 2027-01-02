// プレイヤーがメニューで決める設定。むずかしさ（Lv.1〜10）と、LRT が外周で曲がる向き。
import { LRT_TURNS } from "./world/linePath.js";

export class Settings {
  constructor(config) {
    this.levels = config.quest.levels;
    this.load();
  }

  /** 古いセーブ（undefined）や壊れた値なら、Lv.1 と「じどう」にする。 */
  load(data) {
    this.level = 1;
    this.lrtTurn = "auto";
    if (!data || typeof data !== "object") return;
    this.setLevel(data.level);
    this.setTurn(data.lrtTurn);
  }

  setLevel(n) {
    if (!Number.isInteger(n) || n < 1 || n > this.levels) return false;
    this.level = n;
    return true;
  }

  setTurn(mode) {
    if (typeof mode !== "string" || !Object.hasOwn(LRT_TURNS, mode)) return false;
    this.lrtTurn = mode;
    return true;
  }

  serialize() { return { level: this.level, lrtTurn: this.lrtTurn }; }
}
