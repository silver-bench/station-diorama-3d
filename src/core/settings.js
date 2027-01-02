// プレイヤーがメニューで決める設定。むずかしさ（Lv.1〜10）、LRT が外周で曲がる向き、べんきょうの しかた（教科の割合）、がしつ。
import { SUBJECT_MODES } from "./sim/topics.js";
import { LRT_TURNS } from "./world/linePath.js";

/** 画面の きれいさ。auto は、機械に合わせて自動で決める（render/quality.js）。 */
export const QUALITY_MODES = ["auto", "high", "mid", "low"];

export class Settings {
  constructor(config) {
    this.levels = config.quest.levels;
    this.load();
  }

  /** 古いセーブ（undefined）や壊れた値なら、Lv.1・「じどう」・「こくご メイン」にする。 */
  load(data) {
    this.level = 1;
    this.lrtTurn = "auto";
    this.subject = SUBJECT_MODES[0];
    this.quality = QUALITY_MODES[0];
    if (!data || typeof data !== "object") return;
    this.setLevel(data.level);
    this.setTurn(data.lrtTurn);
    this.setSubject(data.subject);
    this.setQuality(data.quality);
  }

  setQuality(mode) {
    if (!QUALITY_MODES.includes(mode)) return false;
    this.quality = mode;
    return true;
  }

  setSubject(mode) {
    if (!SUBJECT_MODES.includes(mode)) return false;
    this.subject = mode;
    return true;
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

  serialize() { return { level: this.level, lrtTurn: this.lrtTurn, subject: this.subject, quality: this.quality }; }
}
