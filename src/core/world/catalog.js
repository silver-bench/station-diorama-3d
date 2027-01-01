const SLOT_BY_BEHAVIOR = { walkable: "floor", rail: "floor" };
export const BEHAVIORS = ["walkable", "rail", "vertical", "gate", "shop", "rest", "decor"];

/** パーツ定義の JSON を検証し、省略値を補う。壊れた行は読み飛ばす。 */
export class Catalog {
  constructor(json) {
    this.parts = [];
    this.byId = new Map();
    this.variants = new Map();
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
        facing: raw.behavior === "rail" ? "axis" : raw.behavior === "walkable" && !raw.boarding ? null : "front",
        ...raw,
      };
      this.parts.push(part);
      this.byId.set(part.id, part);
    }
  }

  get(id) { return this.byId.get(id); }

  /** 長さを縮めたパーツ（はみ出しや重なりを除いて置く線路）。len がなければ元のまま。 */
  sized(id, len) {
    const part = this.byId.get(id);
    if (!len || !part || len === part.size[0]) return part;
    const key = `${id}@${len}`;
    if (!this.variants.has(key)) this.variants.set(key, { ...part, size: [len, part.size[1]], variant: len });
    return this.variants.get(key);
  }
}
