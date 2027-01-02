import * as THREE from "three";
import { CLIP, mat, textureMat } from "./materials.js";

// 盤面のまわりの木の枠と、電車が出入りするトンネル。枠の外には何も描かず、机に置いたジオラマに見せる。
// 街（core/world/town.js）は枠より広いので、描く側で、枠に入るものだけをえらぶ。

/** 駅のふちから枠の内がわまで。手前は道路の外の歩道まで、左右は建物1列、奥は2列。 */
export const MARGIN = { side: 17, back: 24.5, front: 11 };
const WALL = 1.5, TOP = 0.35, FOOT = -2.7, GROUND = -1.06;
const MOUTH = 1.3; // トンネルの口から枠の内がわまで

/** 枠の内がわの四角（ワールド座標）。 */
export function frameOf(grid) {
  const x0 = -grid.originX, z0 = -grid.originZ;
  return { x0: x0 - MARGIN.side, x1: x0 + grid.width + MARGIN.side, z0: z0 - MARGIN.back, z1: z0 + grid.depth + MARGIN.front };
}
export const inFrame = (f, x, z, pad = 0) => x - pad > f.x0 && x + pad < f.x1 && z - pad > f.z0 && z + pad < f.z1;

const wood = (k) => textureMat(`wood${k}`, 256, 64, (g, w, h) => {
  g.fillStyle = ["#a8764c", "#9f6e46"][k]; g.fillRect(0, 0, w, h);
  for (let i = 0; i < 26; i++) {
    const y = (i * 37 + k * 11) % h, dark = i % 3;
    g.strokeStyle = dark ? "rgba(92,56,30,0.16)" : "rgba(224,178,128,0.2)";
    g.lineWidth = 1 + (i % 3);
    g.beginPath(); g.moveTo(0, y);
    g.bezierCurveTo(w * 0.3, y + ((i * 7) % 9) - 4, w * 0.6, y - ((i * 5) % 9) + 4, w, y); g.stroke();
  }
});

/** 枠の 4辺。角は 45度に合わせる。板は、木目が のびないように 7m ほどで つなぐ。 */
export function drawFrame(b, grid) {
  const { x0, x1, z0, z1 } = frameOf(grid), top = wood(0), side = wood(1);
  b.at();
  // [内がわの始まり, 内がわの終わり, 外向き]。外から見て、左から右へ
  for (const [a, c, n] of [[[x0, z1], [x1, z1], [0, 1]], [[x1, z1], [x1, z0], [1, 0]], [[x1, z0], [x0, z0], [0, -1]], [[x0, z0], [x0, z1], [-1, 0]]]) {
    const len = Math.hypot(c[0] - a[0], c[1] - a[1]), d = [(c[0] - a[0]) / len, (c[1] - a[1]) / len], k = Math.round(len / 7);
    const inner = (t, y) => [a[0] + d[0] * t, y, a[1] + d[1] * t], outer = (t, y) => { const s = t <= 0 ? -WALL : t >= len ? len + WALL : t; return [a[0] + d[0] * s + n[0] * WALL, y, a[1] + d[1] * s + n[1] * WALL]; };
    for (let i = 0; i < k; i++) {
      const s = (i * len) / k, e = ((i + 1) * len) / k;
      b.quad(top, outer(s, TOP), outer(e, TOP), inner(e, TOP), inner(s, TOP), [0, 1, 0]);
      b.quad(side, outer(s, FOOT), outer(e, FOOT), outer(e, TOP), outer(s, TOP));
      b.quad(side, inner(e, GROUND), inner(s, GROUND), inner(s, TOP), inner(e, TOP));
    }
  }
}

/** 電車の出入り口。dir は、内がわを向く向き（[dx, dz]）、y は地面の高さ。 */
function portal(b, x, z, y, [dx, dz]) {
  const post = wood(0), lintel = wood(1), dark = mat("#2c2622"), H = 4.3, W = 2;
  b.at(x, y, z, Math.atan2(dx, dz));
  b.quad(dark, [-W, 0, 0], [W, 0, 0], [W, H, 0], [-W, H, 0], [0, 0, 1]);
  b.quad(post, [W, 0, 0.42 - MOUTH], [-W, 0, 0.42 - MOUTH], [-W, H, 0.42 - MOUTH], [W, H, 0.42 - MOUTH], [0, 0, -1]);
  for (const s of [-1, 1]) b.box(post, 0.45, H, MOUTH, s * (W + 0.1), 0, -MOUTH / 2 + 0.45);
  b.box(lintel, W * 2 + 1, 0.5, MOUTH + 0.2, 0, H, -MOUTH / 2 + 0.5, true);
}

/** 電車を切る四角を合わせ、線路ごとにトンネルを書きこむ。 */
export function drawPortals(b, grid, town) {
  const f = frameOf(grid), m = MOUTH;
  CLIP.value.set(f.x0 + m, f.x1 - m, f.z0 + m, f.z1 - m);
  const ends = (z, y) => { portal(b, f.x0 + m, z, y, [1, 0]); portal(b, f.x1 - m, z, y, [-1, 0]); };
  for (const r of town.ground) ends(grid.worldZ(r.z), GROUND);
  for (const r of town.high) ends(grid.worldZ(r.z), grid.floorY(r.f) - 1.1);
  for (const t of town.trams) {
    if (!t.turn) { ends(grid.worldZ(t.z), GROUND); continue; }
    for (const x of [-town.cfg.tram - grid.originX, grid.width + town.cfg.tram - grid.originX]) portal(b, x, t.turn > 0 ? f.z1 - m : f.z0 + m, GROUND, [0, -t.turn]);
  }
}

/** 枠の下の、やわらかい影。机は描かず、背景の色の上にのせる。 */
export function groundShadow(grid) {
  const { x0, x1, z0, z1 } = frameOf(grid), pos = [], col = [], index = [], y = FOOT;
  const rect = (o, a) => { for (const [x, z] of [[x0 - o, z1 + o], [x1 + o, z1 + o], [x1 + o, z0 - o], [x0 - o, z0 - o]]) { pos.push(x + 1.2, y, z + 1); col.push(0.2, 0.13, 0.08, a); } };
  [[WALL - 1, 0.42], [WALL + 1, 0.3], [WALL + 3.5, 0.13], [WALL + 8, 0]].forEach(([o, a]) => rect(o, a));
  for (let r = 0; r < 3; r++) for (let i = 0; i < 4; i++) { const a = r * 4 + i, c = r * 4 + ((i + 1) % 4); index.push(a, a + 4, c + 4, a, c + 4, c); }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("color", new THREE.Float32BufferAttribute(col, 4));
  g.setIndex(index);
  return g;
}
