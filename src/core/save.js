const KEY = "station-diorama-3d/save";
export const VERSION = 1;

/**
 * セーブの駅を読み込み、いまの階級の広さまで広げる。progress を先に読んでおくこと。
 * area のない古いセーブは 24×16 の駅として読む。広がった分には、電車の線路が自動でのびる。
 */
export function restoreMap(map, progress, saved) {
  const { map: base, ranks } = progress.config;
  const known = [base, ...ranks.map((r) => r.area)].find((a) => a.width === saved.area?.[0] && a.depth === saved.area?.[1]);
  map.grid.resize(known ?? (saved.area === undefined ? base : progress.area));
  map.loadPlacements(saved.placements);
  map.expandTo(progress.area);
}

/** localStorage への保存。使えない環境（プライベートモードなど）でもゲームは続ける。 */
export class SaveStore {
  constructor(storage) { this.storage = storage; }

  load() {
    try {
      const data = JSON.parse(this.storage.getItem(KEY));
      // 形式を変えたら VERSION を上げ、ここで古いデータを変換する。
      return data && data.version === VERSION && Array.isArray(data.placements) ? data : null;
    } catch { return null; }
  }

  /** データひきつぎ用。書きこめたら、そのあとの自動保存を止める（読み直すまで上書きさせない）。 */
  replace(data) {
    const ok = this.save(data);
    if (ok) this.locked = true;
    return ok;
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
