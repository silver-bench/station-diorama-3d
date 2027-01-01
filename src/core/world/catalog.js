const SLOT_BY_BEHAVIOR = { walkable: "floor", rail: "floor" };
export const BEHAVIORS = ["walkable", "rail", "vertical", "gate", "shop", "rest", "decor"];

/**
 * プレビューの床に出すしるし。
 * feet：お客さんの立つマス（あしあと）/ up：のぼりの矢印 / edge：点字ブロックと電車の側 / both：通りぬける向き / arrow：正面の矢印 / null：なし
 */
function markOf({ facing, behavior, gate, link, boarding }) {
  if (facing !== "front") return null;
  if (boarding) return "edge";
  if (link === "stairs") return "up";
  if (gate === "ticket") return "both";
  return behavior === "shop" || behavior === "rest" || link === "elevator" ? "feet" : "arrow";
}

/** パーツ定義の JSON を検証し、省略値を補う。壊れた行は読み飛ばす。 */
export class Catalog {
  constructor(json) {
    this.parts = [];
    this.byId = new Map();
    this.variants = new Map();
    this.aliases = new Map(); // 前の id → いまの id（古いセーブを読むため）
    for (const raw of json.parts ?? []) {
      const validSize = Array.isArray(raw.size) && raw.size.length === 2 && raw.size.every((n) => Number.isInteger(n) && n > 0);
      if (!raw.id || !validSize || !BEHAVIORS.includes(raw.behavior) || this.byId.has(raw.id)) {
        console.warn("parts_catalog: よめない パーツを とばしました", raw);
        continue;
      }
      const part = {
        yOffset: 0, model: null, cost: 0, name: raw.id, procedural: raw.id, rotations: [0, 1, 2, 3],
        slot: SLOT_BY_BEHAVIOR[raw.behavior] ?? "object",
        // 正面があるか。"front"：矢印で正面を見せる / "axis"：たてか よこか だけ / null：向きの見た目がない
        group: raw.behavior === "rail" ? "rail" : "build", // パーツバーの分類
        unlock: 0, // 使えるようになる階級の番号（config.js の ranks）
        facing: raw.behavior === "rail" ? "axis" : raw.behavior === "walkable" && !raw.boarding ? null : "front",
        ...raw,
      };
      part.mark ??= markOf(part);
      this.parts.push(part);
      this.byId.set(part.id, part);
      for (const old of raw.aliases ?? []) this.aliases.set(old, part.id);
    }
  }

  get(id) { return this.byId.get(id) ?? this.byId.get(this.aliases.get(id)); }
  get rails() { return this.parts.filter((p) => p.behavior === "rail"); }

  /** 長さを縮めたパーツ（はみ出しや重なりを除いて置く線路）。len がなければ元のまま。 */
  sized(id, len) {
    const part = this.get(id);
    if (!len || !part || len === part.size[0]) return part;
    const key = `${part.id}@${len}`;
    if (!this.variants.has(key)) this.variants.set(key, { ...part, size: [len, part.size[1]], variant: len });
    return this.variants.get(key);
  }
}
