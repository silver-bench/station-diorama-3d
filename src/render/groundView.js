import { CONFIG } from "../core/config.js";
import { DIRS, rotToRadians } from "../core/world/grid.js";
import { COLORS as C, mat, textureMat } from "./materials.js";

// 駅の地面の見た目：広場（まだ何も置いていないマス）・花だん・外周の歩道。場所は core/world/yard.js と outside.js が決める。
// 全部を world.js の地面の形（Mesher）に書き足すので、描画の回数は増えない。

const GRASS_Y = -1.06, LOW_Y = -1.01, R = 1.6, N = CONFIG.outside.sidewalk;
/** 歩道の外の斜面の幅。道路があるときは道路の手前まで、ないときは、なだらかに草地へ下りる。 */
const slopeOf = (hasRoad) => (hasRoad ? 0.74 : 1.5);
/** マップのふちから、歩道の外の斜面のすぐ外まで。工事フェンスはここに立てる（道路がないときだけ）。 */
export const SIDEWALK_EDGE = N + slopeOf(false) + 0.2;

export const paveMat = () => textureMat("pave", 96, 96, (g) => {
  g.fillStyle = "#c2a692"; g.fillRect(0, 0, 96, 96);
  const cs = ["#d8b9a3", "#cfae98", "#dfc3ae", "#d3b49f"];
  for (let r = 0; r < 4; r++) for (let i = -1; i < 3; i++) {
    g.fillStyle = cs[(r * 3 + i + 1) % 4]; g.fillRect(i * 48 + (r % 2) * 24 + 1, r * 24 + 1, 46, 22);
  }
});
/** 広場。歩道より少し明るい、大きめの石だたみ。 */
const yardMat = () => textureMat("yard", 96, 96, (g) => {
  g.fillStyle = "#cdb7a3"; g.fillRect(0, 0, 96, 96);
  ["#e0cdb9", "#dac6b1", "#dcc9b5", "#e3d1be"].forEach((c, i) => { g.fillStyle = c; g.fillRect((i % 2) * 48 + 1, (i >> 1) * 48 + 1, 46, 46); });
});

const LEAF = ["#5fae57", "#74bf5f", "#6bb35b"], FLOWERS = ["#ff8fbf", "#ffd23f", "#ffffff", "#ff7b54", "#b38cf0"];

function shrub(b, x, z, s, i) { b.cyl(mat(LEAF[i % 3]), 0.3 * s, 0.26 * s, x, 0.1, z, 7, 0.4 * s).cyl(mat(LEAF[(i + 1) % 3]), 0.4 * s, 0.3 * s, x, 0.1 + 0.26 * s, z, 7, 0.16 * s); }
function flower(b, x, z, i) { b.box(mat("#5fae57"), 0.16, 0.14, 0.16, x, 0.1, z).box(mat(FLOWERS[i % 5]), 0.2, 0.1, 0.2, x, 0.23, z); }
function planter(b, w, d) { b.box(mat("#cbb9a4"), w, 0.12, d).flat(mat("#86bf68"), w - 0.16, d - 0.16, 0, 0.125, 0); }

function bed(b, { w, d, kind, x, z }) {
  const W = w - 0.3, D = d - 0.3;
  planter(b, W, D);
  if (kind === 0) for (let i = 0; i < 12; i++) flower(b, ((i % 6) - 2.5) * 0.42, (i < 6 ? -0.34 : 0.34) + ((i * 3) % 2) * 0.1, i + x + z);
  else if (kind === 1) {
    b.cyl(mat("#8a5a3c"), 0.09, 0.9, 0, 0.1, 0, 6, 0.07).cyl(mat("#66ae54"), 0.34, 0.3, 0, 0.8, 0, 7, 0.6).cyl(mat("#7cc266"), 0.6, 0.55, 0, 1.1, 0, 7, 0.2);
    for (const s of [-1, 1]) { shrub(b, s * 0.95, 0.1, 0.9, 1); flower(b, s * 0.55, 0.52, s + 3); flower(b, s * 0.55, -0.5, s + 2); }
  } else for (let i = 0; i < 4; i++) { shrub(b, (i - 1.5) * 0.66, i % 2 ? 0.2 : -0.2, 1, i); flower(b, (i - 1.5) * 0.66, i % 2 ? -0.45 : 0.5, i); }
}

/** 歩道の小物。まん中が原点で、街の側が +Z。 */
const STREET = {
  flower(b) { planter(b, 2, 0.42); for (let i = 0; i < 5; i++) (i % 2 ? shrub(b, (i - 2) * 0.38, 0, 0.5, i) : flower(b, (i - 2) * 0.38, 0, i)); },
  bench(b) {
    for (const x of [-0.6, 0.6]) b.box(mat(C.steelDark), 0.07, 0.38, 0.34, x, 0, -0.02).box(mat(C.steelDark), 0.07, 0.42, 0.06, x, 0.38, 0.15);
    for (const z of [-0.13, 0.03]) b.box(mat("#c98d4f"), 1.6, 0.06, 0.14, 0, 0.38, z);
    b.box(mat("#c98d4f"), 1.6, 0.2, 0.05, 0, 0.56, 0.15);
  },
};

/** いろいろな形の面。pts は [x, z] で、上から見て左回り。1マスの中に模様を合わせる。 */
function tile(b, m, pts, X, Z, y) {
  const i = b.pos.length / 3;
  for (const [x, z] of pts) b.vertex(m, x, y, z, 0, 1, 0, x - X + 0.5, Z - z + 0.5);
  for (let k = 1; k + 1 < pts.length; k++) b.index.push(i, i + k, i + k + 1);
}

/** 地面をぜんぶ書きこむ。yard は planYard() の結果。 */
export function drawGround(b, outside, yard, hasRoad) {
  const { grid } = outside, pave = paveMat(), stone = yardMat(), curb = mat("#e2d3c2"), wall = mat("#bdb3a5");
  const slope = slopeOf(hasRoad), turf = [mat("#a3d07f"), mat("#a6d283"), mat("#a9d486")];
  // 斜面は、上のほうをゆるくして、丸みのある土手に見せる。[外への出っぱり, 高さ]
  const bank = [[0, 0], [slope * 0.3, -0.12], [slope * 0.72, -0.62], [slope, GRASS_Y]];
  const isYard = (x, z) => yard.paved.has(`${x},${z}`), X0 = -grid.originX, Z0 = -grid.originZ;
  b.at().flat(mat("#b9b3a4"), grid.width, grid.depth, X0 + grid.width / 2, LOW_Y, Z0 + grid.depth / 2);

  for (const k of yard.paved) {
    const [x, z] = k.split(",").map(Number), X = grid.worldX(x), Z = grid.worldZ(z);
    b.flat(yard.path.has(k) ? pave : stone, 1, 1, X, 0, Z);
    for (const { dx, dz } of DIRS) if (yard.low.has(`${x + dx},${z + dz}`)) edge(X, Z, dx, dz);
  }
  /** 線路へ落ちるところの、かべとふち。 */
  function edge(X, Z, dx, dz) {
    const s = [dz, -dx], p = (k, out, y) => [X + dx * (0.5 + out) + s[0] * k * 0.5, y, Z + dz * (0.5 + out) + s[1] * k * 0.5];
    b.quad(wall, p(-1, 0, GRASS_Y), p(1, 0, GRASS_Y), p(1, 0, 0), p(-1, 0, 0)).quad(curb, p(-1, -0.14, 0.008), p(1, -0.14, 0.008), p(1, 0, 0.008), p(-1, 0, 0.008), [0, 1, 0]);
  }

  const w = grid.width + N * 2, d = grid.depth + N * 2, ox = X0 - N, oz = Z0 - N; // 歩道もふくめた外わく
  const corner = (x, z) => (x < -N + 2 || x >= grid.width + N - 2) && (z < -N + 2 || z >= grid.depth + N - 2);
  /** 外わくの 1 辺（a → b）に、ふちと斜面をつける。na・nb は、その点での外向き。 */
  const shore = (a, c, na, nc) => {
    const p = ([x, z], [nx, nz], out, y) => [x + nx * out, y, z + nz * out];
    b.quad(curb, p(a, na, -0.1, 0.008), p(c, nc, -0.1, 0.008), p(c, nc, 0, 0.008), p(a, na, 0, 0.008), [0, 1, 0]);
    for (let i = 0; i + 1 < bank.length; i++) b.quad(turf[i], p(a, na, ...bank[i + 1]), p(c, nc, ...bank[i + 1]), p(c, nc, ...bank[i]), p(a, na, ...bank[i]));
  };
  for (let z = -N; z < grid.depth + N; z++) for (let x = -N; x < grid.width + N; x++) {
    if (!outside.isSidewalk(x, z)) continue;
    const X = grid.worldX(x), Z = grid.worldZ(z);
    if (!corner(x, z)) b.flat(pave, 1, 1, X, 0, Z);
    for (const { dx, dz } of DIRS) {
      const nx = x + dx, nz = z + dz;
      if (outside.isSidewalk(nx, nz)) continue;
      const s = [dz, -dx], at = (k) => [X + dx * 0.5 + s[0] * k * 0.5, Z + dz * 0.5 + s[1] * k * 0.5];
      if (!outside.isRing(nx, nz) && !grid.inBounds(nx, nz)) {
        if (corner(x, z)) continue; // 丸い角は、あとでまとめて
        shore(at(-1), at(1), [dx, dz], [dx, dz]);
        // 線路で切れるところは、斜面の横をふさぐ。
        for (const k of [-1, 1]) if (outside.isGap(x + s[0] * k, z + s[1] * k)) {
          const q = bank.map(([out, y]) => [at(k)[0] + dx * out, y, at(k)[1] + dz * out]), foot = [at(k)[0], GRASS_Y, at(k)[1]];
          for (let i = 0; i + 1 < q.length; i++) b.quad(turf[2], ...(k > 0 ? [q[i + 1], foot, q[i], q[i]] : [foot, q[i + 1], q[i], q[i]]), [s[0] * k, 0, s[1] * k]);
        }
      } else if (outside.isGap(nx, nz)) {
        edge(X, Z, dx, dz);
        // 線路のわきの、黄色いさく
        b.at(X + dx * 0.42, 0, Z + dz * 0.42, Math.atan2(dx, dz));
        for (const y of [0.5, 0.95]) b.box(mat(C.yellow), 1, 0.06, 0.06, 0, y, 0);
        for (const px of [-0.47, 0.47]) b.box(mat(C.steelDark), 0.08, 1, 0.08, px, 0, 0);
        b.at();
      } else if (!isYard(nx, nz)) edge(X, Z, dx, dz);
    }
  }
  // 丸い角。角の 2×2 マスを、円の内がわだけ切りぬいて舗装し、まわりに斜面をつける。
  const STEPS = 7;
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    const ex = sx < 0 ? ox : ox + w, ez = sz < 0 ? oz : oz + d, cx = ex - sx * R, cz = ez - sz * R;
    const rim = Array.from({ length: STEPS + 1 }, (_, i) => { const a = (i / STEPS) * (Math.PI / 2); return [sx * Math.sin(a), sz * Math.cos(a)]; }); // 手前（奥）の辺から、右（左）の辺へ
    const points = [[[ex - sx * 2, ez], [0, sz]], ...rim.map((n) => [[cx + n[0] * R, cz + n[1] * R], n]), [[ex, ez - sz * 2], [sx, 0]]];
    if (sx * sz < 0) points.reverse(); // いつも、外を向いて左から右へ
    for (let i = 0; i + 1 < points.length; i++) shore(points[i][0], points[i + 1][0], points[i][1], points[i + 1][1]);
    for (const i of [0, 1]) for (const j of [0, 1]) {
      const X = ex - sx * (i + 0.5), Z = ez - sz * (j + 0.5);
      let poly = [[X - 0.5, Z + 0.5], [X + 0.5, Z + 0.5], [X + 0.5, Z - 0.5], [X - 0.5, Z - 0.5]];
      for (let k = 0; k + 1 < rim.length; k++) poly = clip(poly, [cx + rim[k][0] * R, cz + rim[k][1] * R], [cx + rim[k + 1][0] * R, cz + rim[k + 1][1] * R], [cx, cz]);
      if (poly.length > 2) tile(b, pave, poly, X, Z, 0);
    }
  }

  for (const r of yard.beds) bed(b.at(X0 + r.x + r.w / 2, 0, Z0 + r.z + r.d / 2), r);
  for (const s of yard.street) {
    const { dx, dz } = DIRS[s.dir];
    STREET[s.kind](b.at(grid.worldX(s.x) + dx * 0.24, 0, grid.worldZ(s.z) + dz * 0.24, rotToRadians(s.dir)));
  }
  b.at();
}

/** 多角形を、直線 ab の、点 keep がある側だけ残す。 */
function clip(poly, a, c, keep) {
  const side = ([x, z]) => (c[0] - a[0]) * (z - a[1]) - (c[1] - a[1]) * (x - a[0]), sign = Math.sign(side(keep)), out = [];
  poly.forEach((p, i) => {
    const q = poly[(i + 1) % poly.length], u = side(p) * sign, v = side(q) * sign;
    if (u >= 0) out.push(p);
    if (u * v < 0) { const t = u / (u - v); out.push([p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]); }
  });
  return out;
}
