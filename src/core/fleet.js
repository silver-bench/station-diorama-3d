// 路線ごとの車両。カタログ（data/trains_catalog.json）を読み、いま走らせる車両を覚える。

const COLOR = /^#[0-9a-f]{6}$/i;
const PARTS = ["body", "upper", "band", "band2", "face"];
/** 車両の形（render/trainModel.js が描く）。 */
export const TRAIN_SHAPES = ["commuter", "classic", "express", "tram", "bullet"];
const whole = (n, lo, hi) => Number.isInteger(n) && n >= lo && n <= hi;

export class Fleet {
  /** lines は線路の id の一覧。壊れた行は読み飛ばし、省略値を補う。cars などの省略値は config.train。 */
  constructor(json, lines, train) {
    this.lines = lines;
    this.train = train;
    this.trains = [];
    for (const raw of json?.trains ?? []) {
      const t = { cars: train.cars, carLength: train.carLength, doorOffsets: train.doorOffsets, shape: "commuter", name: raw?.id, sign: "", modelPath: null, ...raw };
      const ok = typeof t.id === "string" && lines.includes(t.line) && TRAIN_SHAPES.includes(t.shape) && PARTS.every((k) => COLOR.test(t.colors?.[k]))
        && whole(t.cars, 1, 4) && whole(t.carLength, 3, 8) && t.cars * t.carLength <= 24 && Array.isArray(t.doorOffsets) && t.doorOffsets.length > 0 && t.doorOffsets.every(Number.isInteger)
        && (t.modelPath === null || typeof t.modelPath === "string") && !this.trains.some((o) => o.id === t.id);
      if (ok) this.trains.push(t);
      else console.warn("trains_catalog: よめない 車両を とばしました", raw);
    }
    this.chosen = new Map();
  }

  get(id) { return this.trains.find((t) => t.id === id); }
  of(line) { return this.trains.filter((t) => t.line === line); }

  /** その路線を走る車両。えらんでいなければ、カタログの先頭。1つもなければ、寸法だけのもの。 */
  current(line) { return this.chosen.get(line) ?? this.of(line)[0] ?? { id: null, line, ...this.train }; }

  /** 車両を切りかえる。その路線の車両でなければ false。 */
  choose(line, id) {
    const t = this.get(id);
    if (t?.line !== line) return false;
    this.chosen.set(line, t);
    return true;
  }

  /** セーブから読む。知らない路線や車両は捨てる。古いセーブ（undefined）なら、はじめの車両にもどる。 */
  load(data) {
    this.chosen.clear();
    if (data && typeof data === "object") for (const line of this.lines) if (Object.hasOwn(data, line)) this.choose(line, data[line]);
  }

  serialize() { return Object.fromEntries([...this.chosen].map(([line, t]) => [line, t.id])); }
}
