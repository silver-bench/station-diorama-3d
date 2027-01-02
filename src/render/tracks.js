import { COLORS as C, mat } from "./materials.js";

/** 線路の寸法。gauge は中心からレールまで、sleeper はまくらぎの長さ。マップ外の線路と電車の車輪も、これに合わせる。 */
export const RAIL = { width: 3, gauge: 0.62, sleeper: 2.2, top: 0.32 };

const rand = (i, n) => ((Math.sin(i * 12.9 + n * 78.2) * 43758.5) % 1 + 1) % 1;

/** じゃりの線路。JR は茶色の木のまくらぎ、とうぶは明るいじゃりとコンクリートのまくらぎ。 */
const ballast = ({ bed, stones, sleeper, rail, mark }) => (b, len, pebbles) => {
  b.box(mat(bed), len, 0.14, RAIL.width);
  if (pebbles) for (let i = 0; i < len * 12; i++) {
    b.box(mat(stones[i % 2]), 0.1 + rand(i, 1) * 0.08, 0.05, 0.1 + rand(i, 2) * 0.06, (rand(i, 3) - 0.5) * (len - 0.2), 0.13, (rand(i, 4) - 0.5) * (RAIL.width - 0.15));
  }
  const n = Math.round(len * 1.5);
  for (let i = 0; i < n; i++) b.box(mat(sleeper), 0.26, 0.08, RAIL.sleeper, -len / 2 + (i + 0.5) * (len / n), 0.14);
  for (const z of [-RAIL.gauge, RAIL.gauge]) b.box(mat(rail), len, 0.1, 0.09, 0, 0.22, z);
  if (mark) for (const z of [-1.36, 1.36]) b.box(mat(mark), len, 0.05, 0.12, 0, 0.12, z);
};

/** 路面の線路。舗装の中に、みぞとレールがうまっている。 */
function street(b, len) {
  b.box(mat("#908e88"), len, 0.24, RAIL.width);
  b.box(mat("#aaa69c"), len, 0.05, 1.05, 0, 0.24, 0);
  for (const s of [-1, 1]) {
    b.box(mat("#aaa69c"), len, 0.05, 0.62, 0, 0.24, s * 1.05).box(mat("#f4f6f7"), len, 0.056, 0.08, 0, 0.24, s * 1.44);
    b.box(mat("#e3e9ed"), len, 0.06, 0.09, 0, 0.24, s * RAIL.gauge);
  }
  const n = Math.max(1, Math.round(len));
  for (let i = 0; i < n; i++) b.box(mat("#96938b"), 0.03, 0.054, 1.05, -len / 2 + (i + 0.5) * (len / n), 0.24, 0);
}

/** しんかんせんのスラブ軌道。コンクリートの板が並ぶ。 */
function slab(b, len) {
  b.box(mat("#b5b0a5"), len, 0.1, RAIL.width);
  const n = Math.max(1, Math.round(len / 2));
  for (let i = 0; i < n; i++) {
    const w = len / n, x = -len / 2 + (i + 0.5) * w;
    b.box(mat("#d8d3c8"), w - 0.1, 0.12, 2.1, x, 0.1, 0);
    for (const dx of [-w / 4, w / 4]) for (const z of [-RAIL.gauge, RAIL.gauge]) b.box(mat("#6d7a84"), 0.16, 0.03, 0.34, x + dx, 0.22, z);
  }
  for (const z of [-RAIL.gauge, RAIL.gauge]) b.box(mat("#f0f4f6"), len, 0.08, 0.1, 0, 0.24, z);
  for (const s of [-1, 1]) b.box(mat("#6b8ba3"), len, 0.04, 0.1, 0, 0.1, s * 1.3);
}

/** 路線ごとの線路の形。原点は底面の中心で、x の向きに長さ len。レールの上は、どれも y = RAIL.top。 */
export const TRACKS = {
  rail_jr: ballast({ bed: C.ballast, stones: ["#bcb1a3", "#968a7d"], sleeper: C.sleeper, rail: "#d5dde3" }),
  rail_tobu: ballast({ bed: "#b9bdbf", stones: ["#d6d9da", "#a0a6aa"], sleeper: "#eceae2", rail: "#dfe6ea", mark: "#b0788a" }),
  rail_lrt: street,
  rail_shinkansen: slab,
};
