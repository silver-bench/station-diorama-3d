export const BUBBLE_MAX = 4;
const SAME_KIND_MAX = 2;
const ORDER = ["quest", "thanks", "noroute", "stairs", "crowd", "thirst", "rest"];

/**
 * 画面に出すバッジを選ぶ。list は [{ id, kind, on, sx, sy }]（on は、いま出ているか。sx・sy は画面上の位置）。
 * いろいろな種類を先に選び、同じ種類は 2 個まで。ちらつかないよう、いま出ている人を優先する。
 * size はバッジの直径（sx・sy と同じ単位）。先に選んだバッジと重なる人は選ばない。
 */
export function pickBubbles(list, { max = BUBBLE_MAX, size = 0 } = {}) {
  const groups = ORDER.map((kind) => list.filter((b) => b.kind === kind).sort((a, b) => (b.on ? 1 : 0) - (a.on ? 1 : 0) || a.id - b.id));
  const out = [];
  // 出ているバッジは、少し重なるまでは消さない（人がすれちがうたびに、ついたり消えたりしないように）。
  const hits = (b) => size > 0 && out.some((o) => Math.hypot(o.sx - b.sx, o.sy - b.sy) < size * (b.on ? 0.7 : 1.1));
  for (let i = 0; i < SAME_KIND_MAX; i++) {
    for (const g of groups) {
      if (out.length >= max) break;
      const k = g.findIndex((b) => !hits(b));
      if (k >= 0) out.push(...g.splice(k, 1));
    }
  }
  return new Set(out.map((b) => b.id));
}
