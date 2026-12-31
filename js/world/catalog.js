const SLOT_BY_BEHAVIOR = { walkable: "floor", rail: "floor" };
export const BEHAVIORS = ["walkable", "rail", "vertical", "gate", "shop", "rest", "decor"];

/** パーツ定義の JSON を検証し、省略値を補う。壊れた行は読み飛ばす。 */
export class Catalog {
  constructor(json) {
    this.parts = [];
    this.byId = new Map();
    for (const raw of json.parts ?? []) {
      const validSize = Array.isArray(raw.size) && raw.size.length === 2 && raw.size.every((n) => Number.isInteger(n) && n > 0);
      if (!raw.id || !validSize || !BEHAVIORS.includes(raw.behavior) || this.byId.has(raw.id)) {
        console.warn("parts_catalog: よめない パーツを とばしました", raw);
        continue;
      }
      const part = {
        yOffset: 0, model: null, cost: 0, name: raw.id, procedural: raw.id, rotations: [0, 1, 2, 3],
        slot: SLOT_BY_BEHAVIOR[raw.behavior] ?? "object",
        ...raw,
      };
      this.parts.push(part);
      this.byId.set(part.id, part);
    }
  }

  get(id) { return this.byId.get(id); }
}
