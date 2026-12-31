const KEY = "station-diorama-3d/save";
const VERSION = 1;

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

  save(data) {
    try {
      this.storage.setItem(KEY, JSON.stringify({ version: VERSION, ...data }));
      return true;
    } catch { return false; }
  }

  clear() {
    try { this.storage.removeItem(KEY); } catch { /* 保存できない環境 */ }
  }
}
