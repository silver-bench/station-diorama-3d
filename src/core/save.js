import { migrateRails } from "./migrate.js";

const KEY = "station-diorama-3d/save";
/** 1: 線路が幅1マス / 2: 線路が幅3マス。古い版は restoreMap() で直す。 */
export const VERSION = 2;
export const isKnownVersion = (v) => Number.isInteger(v) && v >= 1 && v <= VERSION;

/**
 * セーブの駅を読み込み、いまの階級の広さまで広げる。progress を先に読んでおくこと。
 * area のない古いセーブは 24×16 の駅として読む。広がった分には、電車の線路が自動でのびる。
 * 線路が幅1マスの版なら、幅3マスに直す。直したら { refund }（片づけた分の返金。ここで足しておく）、そうでなければ null を返す。
 */
export function restoreMap(map, progress, saved) {
  const { map: base, ranks } = progress.config;
  const known = [base, ...ranks.map((r) => r.area)].find((a) => a.width === saved.area?.[0] && a.depth === saved.area?.[1]);
  map.grid.resize(known ?? (saved.area === undefined ? base : progress.area));
  const moved = saved.version === 1 ? migrateRails(map.grid, map.catalog, saved.placements, progress.area) : null;
  map.loadPlacements(moved?.rows ?? saved.placements);
  map.expandTo(progress.area);
  if (moved?.refund) progress.adjustCoins(moved.refund);
  return moved && { refund: moved.refund };
}

/** localStorage への保存。使えない環境（プライベートモードなど）でもゲームは続ける。 */
export class SaveStore {
  constructor(storage) { this.storage = storage; }

  load() {
    try {
      const data = JSON.parse(this.storage.getItem(KEY));
      // 形式を変えたら VERSION を上げ、restoreMap() で古いデータを変換する。
      return data && isKnownVersion(data.version) && Array.isArray(data.placements) ? data : null;
    } catch { return null; }
  }

  /** データひきつぎ用。書きこめたら、そのあとの自動保存を止める（読み直すまで上書きさせない）。 */
  replace(data) {
    const ok = this.save(data);
    if (ok) this.locked = true;
    return ok;
  }

  /** 古い版のセーブを直す前に、そのままの写しを1つ残す。 */
  backup() {
    try { this.storage.setItem(`${KEY}-v1`, this.storage.getItem(KEY)); } catch { /* 容量が足りなければ、あきらめる */ }
  }

  /** 「さいしょから」の前のセーブを、1つだけ残す。data は、いまの駅（snapshot）。 */
  keepBeforeReset(data) {
    try {
      this.storage.setItem(`${KEY}-before-reset`, JSON.stringify({ version: VERSION, ...data }));
      return true;
    } catch { return false; }
  }

  /** 「さいしょから」の前のセーブ。なければ null。 */
  loadBeforeReset() {
    try {
      const data = JSON.parse(this.storage.getItem(`${KEY}-before-reset`));
      return data && isKnownVersion(data.version) && Array.isArray(data.placements) ? data : null;
    } catch { return null; }
  }

  save(data) {
    if (this.locked) return false;
    try {
      this.storage.setItem(KEY, JSON.stringify({ version: VERSION, ...data }));
      return true;
    } catch { return false; }
  }

  clear() {
    try { this.storage.removeItem(KEY); } catch { /* 保存できない環境 */ }
  }
}
