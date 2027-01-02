import * as THREE from "three";
import { CONFIG } from "../core/config.js";
import { CARS } from "../core/sim/traffic.js";
import { crossingRise, tramPoint } from "../core/world/linePath.js";
import { BUILDINGS } from "../core/world/town.js";
import { SOLID, fitText, mat, textureMat } from "./materials.js";
import { frameOf, inFrame } from "./frame.js";
import { Mesher } from "./mesher.js";
import { RAIL } from "./tracks.js";

// 駅のまわりの街の見た目。場所は core/world/town.js が決める。
// 道路・建物・木・街灯・看板・LRT の軌道を 1 つの形にまとめ、1 回で描く。走る車は、種類ごとに 1 回。

const GROUND = -1.06, ROAD = CONFIG.town.roadY;
const WALLS = ["#f3e7d3", "#e9d6c6", "#dfe7ea", "#f6efdc", "#d9e2d2", "#efdccf", "#e3e0ee", "#f8e7c0"];
const OFFICE = ["#c9d6df", "#b7c9d6", "#d7dde0", "#a9bccb", "#c6cfd9", "#dad4c8", "#b4c4c0", "#cfd8e6"];
const ROOFS = ["#d9704f", "#5a86b8", "#6d9b6a", "#a5694f", "#b8524a", "#4f7391", "#c98d4f", "#7d6a8f"];
const AWNINGS = ["#e8453c", "#2f86e0", "#1f9d61", "#ff9f43", "#a783ee", "#e0559a", "#3fc4c9", "#d8a200"];
const SHOPS = ["パンやさん", "おはなや", "ほんや", "ぎょうざ", "カフェ", "くだもの", "おもちゃ", "やおや"];
const LEAVES = ["#5fae57", "#74bf5f", "#8ccc6a", "#f3b7c8"];
const num = (hash, i) => ((Math.sin(hash * 91.7 + i * 47.3) * 43758.5) % 1 + 1) % 1;

/** まど。昼は青く、夜はあちこちに明かりがつく。 */
const PANE = mat("#8fb4cc"), LIT = [mat("#8fb4cc", { glow: -1.55 }), mat("#9abdd2", { glow: -1.8 }), mat("#86aac4", { glow: -1.35 })];

/** 四角い建物の、まわり 4面のまど。 */
function windows(b, { w, d, base, floors, storey, gap, size, seed }) {
  const [ww, wh] = size;
  for (const [len, out, ry] of [[w, d / 2, 0], [d, w / 2, Math.PI / 2], [w, d / 2, Math.PI], [d, w / 2, -Math.PI / 2]]) {
    const n = Math.max(1, Math.floor((len - 0.3) / gap)), sn = Math.sin(ry), cs = Math.cos(ry);
    for (let f = 0; f < floors; f++) for (let i = 0; i < n; i++) {
      const u = (i - (n - 1) / 2) * gap, r = num(seed + ry, f * 31 + i), o = out + 0.015;
      b.panel(r < 0.58 ? LIT[Math.floor(r * 100) % 3] : PANE, ww, wh, u * cs + o * sn, base + f * storey + storey * 0.55, -u * sn + o * cs, ry);
    }
  }
}

const BUILD = {
  house(b, { w, d, storey, tone }) {
    const wall = mat(WALLS[tone]), roof = mat(ROOFS[(tone * 3) % 8]), h = storey, e = 0.25, top = h + 1.35;
    b.box(wall, w, h, d);
    b.quad(roof, [-w / 2 - e, h - 0.1, d / 2 + e], [w / 2 + e, h - 0.1, d / 2 + e], [w / 2 + e, top, 0], [-w / 2 - e, top, 0]);
    b.quad(roof, [w / 2 + e, h - 0.1, -d / 2 - e], [-w / 2 - e, h - 0.1, -d / 2 - e], [-w / 2 - e, top, 0], [w / 2 + e, top, 0]);
    for (const s of [-1, 1]) b.quad(wall, [(s * w) / 2, h - 0.1, (s * d) / 2], [(s * w) / 2, h - 0.1, (-s * d) / 2], [(s * w) / 2, top - 0.16, 0], [(s * w) / 2, top - 0.16, 0], [s, 0, 0]);
    b.box(mat("#8a5a34"), 0.6, 1.3, 0.06, -w * 0.2, 0, d / 2);
    windows(b, { w, d, base: 0, floors: 1, storey: h, gap: 1.25, size: [0.6, 0.62], seed: tone + 2 });
  },
  shop(b, { w, d, storey, floors, tone }) {
    const h = storey * floors;
    b.box(mat(WALLS[(tone + 3) % 8]), w, h, d).box(mat("#8b98a3"), w + 0.1, 0.16, d + 0.1, 0, h, 0);
    b.panel(mat("#8fb4cc", { glow: -1.9 }), w - 0.5, 1.05, 0, 0.66, d / 2 + 0.02);
    b.box(mat("#6e4526"), 0.07, 1.1, 0.05, 0.5, 0.1, d / 2 + 0.02);
    for (let i = 0; i < 8; i++) {
      const x = -w / 2 + ((i + 0.5) * w) / 8, m = mat(i % 2 ? "#ffffff" : AWNINGS[tone]);
      b.quad(m, [x - w / 16, 1.18, d / 2 + 0.7], [x + w / 16, 1.18, d / 2 + 0.7], [x + w / 16, 1.5, d / 2], [x - w / 16, 1.5, d / 2]);
    }
    b.panel(signMat(tone), w * 0.8, 0.44, 0, 1.76, d / 2 + 0.05);
    if (floors > 1) windows(b, { w, d, base: storey, floors: floors - 1, storey, gap: 1.1, size: [0.66, 0.72], seed: tone + 4 });
  },
  flat(b, { w, d, storey, floors, tone }) {
    const h = storey * floors, white = mat("#fbf7ee");
    b.box(mat(WALLS[(tone + 1) % 8]), w, h, d).box(mat("#c9c2b4"), w + 0.12, 0.28, d + 0.12, 0, h, 0).box(mat("#aab4ba"), 1.1, 0.7, 1, w * 0.2, h + 0.2, 0);
    // 正面のベランダ
    for (let f = 1; f < floors; f++) b.box(white, w - 0.3, 0.42, 0.36, 0, f * storey + 0.04, d / 2 + 0.18, true);
    windows(b, { w, d, base: 0, floors, storey, gap: 1.12, size: [0.68, 0.74], seed: tone + 7 });
  },
  office(b, { w, d, storey, floors, tone }) {
    const h = storey * floors;
    b.box(mat(OFFICE[tone]), w, h, d).box(mat("#7d8b96"), w - 0.5, 0.5, d - 0.5, 0, h, 0).box(mat("#9fadb7"), 1.2, 0.5, 1.2, -w * 0.2, h + 0.5, -0.4);
    for (let f = 1; f < floors; f += 1) b.box(mat("#eef2f4"), w + 0.05, 0.1, d + 0.05, 0, f * storey - 0.05, 0);
    windows(b, { w, d, base: 0, floors, storey, gap: 0.86, size: [0.74, 0.98], seed: tone + 11 });
  },
  hotel(b, { w, d, storey, floors, tone }) {
    const h = storey * floors;
    b.box(mat("#f4ead8"), w, h, d).box(mat(ROOFS[tone]), w + 0.16, 0.34, d + 0.16, 0, h, 0);
    for (const s of [-1, 1]) b.box(mat(ROOFS[tone]), 0.34, h, 0.2, s * (w / 2 - 0.1), 0, d / 2 + 0.03);
    b.box(mat("#26323c"), 2.9, 0.9, 0.2, 0, h + 0.36, d / 2 - 0.2, true).panel(hotelMat(), 2.7, 0.75, 0, h + 0.81, d / 2 - 0.09);
    b.box(mat(ROOFS[tone]), 2.2, 0.16, 0.9, 0, 1.3, d / 2 + 0.4, true);
    windows(b, { w, d, base: 0, floors, storey, gap: 0.94, size: [0.58, 0.74], seed: tone + 17 });
  },
};

const signMat = (tone) => textureMat(`shop-${tone}`, 128, 30, (g, w, h) => {
  g.fillStyle = AWNINGS[tone]; g.fillRect(0, 0, w, h);
  g.fillStyle = "#fff"; fitText(g, SHOPS[tone], w / 2, h / 2 + 1, w - 10, 22);
}, -0.9);
const hotelMat = () => textureMat("hotel", 128, 36, (g, w, h) => {
  g.fillStyle = "#26323c"; g.fillRect(0, 0, w, h);
  g.fillStyle = "#ffe08a"; fitText(g, "ホテル", w / 2, h / 2 + 1, w - 10, 30);
}, -1);
/** 「つぎは ここが ひろがる！」の看板の絵。 */
export const nextMat = () => textureMat("nextArea", 512, 176, (g, w, h) => {
  g.fillStyle = "#ffd02e"; g.fillRect(0, 0, w, h);
  g.fillStyle = "#26282b"; g.fillRect(10, 10, w - 20, h - 20);
  g.fillStyle = "#ffd02e"; g.fillRect(16, 16, w - 32, h - 32);
  g.fillStyle = "#26282b"; fitText(g, "🚧 つぎは ここが", w / 2, 58, w - 60, 56); fitText(g, "ひろがる！", w / 2, 122, w - 60, 60);
}, 0.3);
const taxiMat = () => textureMat("taxiStop", 96, 48, (g, w, h) => { g.fillStyle = "#ffb400"; g.fillRect(0, 0, w, h); g.fillStyle = "#24323c"; fitText(g, "タクシー", w / 2, h / 2 + 1, w - 8, 24); }, -0.8);
const busMat = () => textureMat("busStop", 96, 48, (g, w, h) => { g.fillStyle = "#1f6fc4"; g.fillRect(0, 0, w, h); g.fillStyle = "#fff"; fitText(g, "バス", w / 2, h / 2 + 1, w - 8, 30); }, -0.8);

function tree(b, { x, z, s, tone }) {
  b.at(x, GROUND, z, (x * 7 + z * 3) % 6).cyl(mat("#8a5a3c"), 0.18 * s, 1.1 * s, 0, 0, 0, 5, 0.13 * s);
  const leaf = mat(LEAVES[tone]), dark = mat(["#52994c", "#66ae54", "#7dbd5d", "#e9a3b8"][tone]);
  // 重ねた六角形の、まるい木
  b.cyl(dark, 0.62 * s, 0.5 * s, 0, 0.9 * s, 0, 7, 1.05 * s).cyl(leaf, 1.05 * s, 0.8 * s, 0, 1.4 * s, 0, 7, 0.86 * s).cyl(leaf, 0.86 * s, 0.6 * s, 0, 2.2 * s, 0, 7, 0.3 * s);
}

export class TownView {
  constructor(scene, sim) {
    this.sim = sim;
    this.town = sim.town;
    this.mesh = new THREE.Mesh(new THREE.BufferGeometry(), SOLID);
    this.mesh.castShadow = this.mesh.receiveShadow = true;
    this.mesh.frustumCulled = false;
    scene.add(this.mesh);
    this.cars = new Map();
    for (const [kind, build] of Object.entries(CAR_SHAPES)) {
      const b = new Mesher();
      build(b);
      const m = new THREE.InstancedMesh(b.build(), SOLID, 12);
      m.count = 0;
      m.visible = false;
      m.frustumCulled = false;
      scene.add(m);
      this.cars.set(kind, m);
    }
    // 夜の車のライトと街灯の、地面の明かり。光源は増やさず、明るい絵を重ねる。
    const glow = new THREE.CanvasTexture(glowPicture());
    this.lightMaterial = new THREE.MeshBasicMaterial({ map: glow, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, fog: false });
    this.beams = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), this.lightMaterial, 12 + 80);
    this.beams.frustumCulled = false;
    this.beams.visible = false;
    this.beams.renderOrder = 1;
    scene.add(this.beams);
  }

  /** マスの番号と同じ単位の座標を、画面の座標に直す。 */
  X(x) { return x - this.town.grid.originX; }
  Z(z) { return z - this.town.grid.originZ; }

  /** 街が変わったときだけ、形を作り直す。 */
  refresh() {
    const { town } = this;
    if (this.key === town.key) return;
    this.key = town.key;
    const b = new Mesher();
    this.b = b;
    const f = (this.frame = frameOf(town.grid));
    this.lots = town.lots.filter((l) => inFrame(f, this.X(l.x + l.w / 2), this.Z(l.z + l.d / 2), Math.max(l.w, l.d) / 2 + 0.3));
    this.drawRoads(b);
    for (const l of this.lots) {
      const def = BUILDINGS[l.kind], turn = l.rot % 2, cx = this.X(l.x + l.w / 2), cz = this.Z(l.z + l.d / 2);
      b.at(cx, GROUND, cz).flat(mat("#c9c9b4"), l.w + 0.9, l.d + 0.9, 0, 0.012, 0).flat(mat("#8aa772"), l.w + 0.9, l.d + 0.9, 0.55, 0.006, -0.6);
      b.at(cx, GROUND, cz, l.rot * (Math.PI / 2));
      BUILD[l.kind](b, { w: turn ? l.d : l.w, d: turn ? l.w : l.d, storey: def.storey, floors: l.floors, tone: l.tone });
    }
    for (const t of town.trees) if (inFrame(f, this.X(t.x), this.Z(t.z), t.s + 0.2)) tree(b, { ...t, x: this.X(t.x), z: this.Z(t.z) });
    for (const { x, z } of town.lamps) {
      b.at(this.X(x), GROUND, this.Z(z)).cyl(mat("#55626d"), 0.06, 2.9, 0, 0, 0, 6).box(mat("#fff3cf", { glow: -1 }), 0.34, 0.26, 0.34, 0, 2.9, 0, true).box(mat("#55626d"), 0.42, 0.07, 0.42, 0, 3.16, 0);
    }
    if (town.sign) {
      const s = town.sign, w = s.w - 0.3, h = (w * 176) / 512;
      b.at(this.X(s.x + s.w / 2), GROUND, this.Z(s.z + s.d / 2));
      for (const dx of [-w * 0.36, w * 0.36]) b.box(mat("#8b98a3"), 0.14, 0.8 + h, 0.1, dx, 0, -0.1);
      b.box(mat("#26282b"), w + 0.1, h + 0.1, 0.08, 0, 0.75, -0.03, true).panel(nextMat(), w, h, 0, 0.8 + h / 2, 0.03).panel(nextMat(), w, h, 0, 0.8 + h / 2, -0.09, Math.PI);
    }
    this.mesh.geometry.dispose();
    this.mesh.geometry = b.build();
    this.b = null;
  }

  /** 四角の、木の枠に入る分。なければ null。 */
  cut({ x, z, w, d }) {
    const f = this.frame, ox = this.town.grid.originX, oz = this.town.grid.originZ;
    const x0 = Math.max(x, f.x0 + ox), z0 = Math.max(z, f.z0 + oz), x1 = Math.min(x + w, f.x1 + ox), z1 = Math.min(z + d, f.z1 + oz);
    return x1 > x0 && z1 > z0 ? { x: x0, z: z0, w: x1 - x0, d: z1 - z0 } : null;
  }

  rect(b, m, { x, z, w, d }, y) { b.at().flat(m, w, d, this.X(x + w / 2), y, this.Z(z + d / 2)); }

  drawRoads(b) {
    const { town } = this, { cfg, width: w, depth: d } = town;
    const asphalt = mat("#7b858c"), line = mat("#f4f6f4"), curb = mat("#d9d5c9"), walk = mat("#d3c5b3");
    const [a, e] = cfg.road;
    if (town.hasRoad) {
      for (const r of town.ring(a, e)) this.rect(b, asphalt, r, ROAD);
      for (const r of town.ring(a - 0.14, a)) this.rect(b, curb, r, ROAD + 0.006);
      for (const r of town.ring(e, e + 1.1)) this.rect(b, walk, r, ROAD + 0.006);
      // 車線の点線：車の道と、外がわ（のりば・LRT）の道の間
      const mid = 6.15, dash = (x, z, along) => this.rect(b, line, along ? { x: x - 0.45, z: z - 0.05, w: 0.9, d: 0.1 } : { x: x - 0.05, z: z - 0.45, w: 0.1, d: 0.9 }, ROAD + 0.008);
      const island = town.plaza?.island;
      for (let x = -mid + 1; x < w + mid; x += 2) { dash(x, -mid, true); if (!island || x < island.x - 0.8 || x > island.x + island.w + 0.8) dash(x, d + mid, true); }
      for (let z = -mid + 1; z < d + mid; z += 2) if (!this.nearRail(z, 2.4)) { dash(-mid, z, false); dash(w + mid, z, false); }
    }
    for (const long of town.avenues) {
      const r = this.cut(long);
      if (!r) continue;
      this.rect(b, asphalt, r, ROAD - 0.004);
      for (const s of [0, 1]) this.rect(b, curb, r.w > r.d ? { ...r, z: r.z + s * (r.d - 0.12), d: 0.12 } : { ...r, x: r.x + s * (r.w - 0.12), w: 0.12 }, ROAD + 0.006);
    }
    if (town.hasRoad) for (const r of town.ground) this.drawCrossing(b, r.z + 0.5);
    for (const t of town.trams) this.drawTram(b, t);
    if (town.plaza) this.drawPlaza(b, town.plaza);
  }

  /** 線路や、LRT の曲がるところか。車線の点線をかかない。 */
  nearRail(z, half) { return this.town.ground.some((r) => Math.abs(r.z + 0.5 - z) < half) || this.town.trams.some((t) => Math.abs(t.z + 0.5 + t.turn * 2 - z) < half + Math.abs(t.turn) * 2); }

  /** ふみきり：レールの高さまで道路を上げて、しゃだんきと けいほうきを立てる。 */
  drawCrossing(b, z) {
    const { cfg, width } = this.town, [a, e] = cfg.road, top = ROAD + RAIL.top + 0.005;
    for (const s of [-1, 1]) {
      const c = s < 0 ? -(a + e) / 2 : width + (a + e) / 2, cx = this.X(c), cz = this.Z(z), w = e - a, h = w / 2;
      const deck = mat("#99a2a8"), slope = mat("#868f96");
      b.at();
      for (const [z0, z1] of [[-1.55, -RAIL.gauge - 0.09], [-RAIL.gauge + 0.09, RAIL.gauge - 0.09], [RAIL.gauge + 0.09, 1.55]]) b.flat(deck, w, z1 - z0, cx, top, cz + (z0 + z1) / 2);
      for (const k of [-1, 1]) {
        const near = cz + k * 1.55, far = cz + k * 3, L = [cx - h, 0, 0], R = [cx + h, 0, 0], p = ([x], y, zz) => [x, y, zz];
        b.quad(slope, ...(k > 0 ? [p(L, ROAD, far), p(R, ROAD, far), p(R, top, near), p(L, top, near)] : [p(R, ROAD, far), p(L, ROAD, far), p(L, top, near), p(R, top, near)]));
        this.rect(b, mat("#ffffff"), { x: c - h, z: z + k * 3.25 - 0.1, w, d: 0.2 }, ROAD + 0.01);
        // けいほうき（黄色と黒）
        const px = cx - s * h * 1.06 * k * s, pz = cz + k * 2.1;
        b.box(mat("#ffd02e"), 0.14, 1.9, 0.14, px, GROUND, pz);
        for (const y of [0.4, 1.0, 1.6]) b.box(mat("#26282b"), 0.15, 0.24, 0.15, px, GROUND + y, pz);
        for (const q of [-1, 1]) b.quad(mat("#ffd02e"), ...[[-0.42, -0.06], [0.42, -0.06], [0.42, 0.06], [-0.42, 0.06]].map(([u, v]) => [px + k * (u - v * q) * 0.7, GROUND + 2.15 + (u * q + v) * 0.7, pz + k * 0.09]), [0, 0, k]);
        for (const dx of [-0.24, 0.24]) b.box(mat("#ff4538", { glow: 0.5 }), 0.18, 0.18, 0.2, px + dx, GROUND + 1.5, pz, true);
      }
    }
  }

  /** LRT の、駅の外の軌道。まっすぐのところから道路へ曲がり、道路にうまったレールになる。 */
  drawTram(b, { z, turn, over }) {
    const { width, cfg } = this.town, far = width + cfg.outer + 36;
    const bed = mat("#8d959b"), inner = mat("#a9b0b5"), rail = mat("#eef3f6"), edge = mat("#f4f6f7"), side = mat("#7b858c");
    for (const s of [-1, 1]) {
      // 曲がるところは細かく、まっすぐなところはあらく区切る。
      const stops = [0];
      while (stops.at(-1) < far - width) { const o = stops.at(-1); stops.push(o + (o < 12 ? 0.5 : 1)); }
      const at = stops.map((o) => tramPoint(s < 0 ? -o : width + o, { width, z, turn, over, town: cfg }));
      for (let i = 0; i + 1 < at.length; i++) {
        const [p, q] = s < 0 ? [at[i + 1], at[i]] : [at[i], at[i + 1]];
        if (![p, q].every((o) => inFrame(this.frame, this.X(o.x), this.Z(o.z)))) continue;
        // 進む向きの左（-1）と右（1）へ off だけずらした点
        const pt = (o, off, y) => [this.X(o.x - o.dz * off), ROAD + RAIL.top + o.y + y, this.Z(o.z + o.dx * off)];
        const strip = (m, a, c, y) => b.at().quad(m, pt(p, c, y), pt(q, c, y), pt(q, a, y), pt(p, a, y), [0, 1, 0]);
        strip(bed, -1.5, 1.5, -0.045);
        strip(inner, -1.38, 1.38, -0.03);
        for (const g of [-RAIL.gauge, RAIL.gauge]) strip(rail, g - 0.05, g + 0.05, -0.012);
        for (const g of [-1.44, 1.44]) strip(edge, g - 0.05, g + 0.05, -0.02);
        if (stops[i] < 4) for (const g of [-1.5, 1.5]) {
          const lo = (o) => { const v = pt(o, g, 0); return [v[0], GROUND, v[2]]; };
          b.quad(side, ...(g > 0 ? [lo(p), lo(q), pt(q, g, -0.045), pt(p, g, -0.045)] : [lo(q), lo(p), pt(p, g, -0.045), pt(q, g, -0.045)]));
        }
      }
    }
  }

  drawPlaza(b, { island, busStop, taxis }) {
    const cx = this.X(island.x + island.w / 2), cz = this.Z(island.z + island.d / 2);
    b.at(cx, ROAD, cz).box(mat("#e6dfd0"), island.w, 0.16, island.d).box(mat("#7cba62"), island.w - 0.3, 0.1, island.d - 0.25, 0, 0.14, 0);
    for (let x = -island.w / 2 + 0.8; x < island.w / 2 - 0.5; x += 0.55) b.box(mat(["#ff8fbf", "#ffd23f", "#ffffff", "#ff7b54"][Math.round(x * 2 + 40) % 4]), 0.2, 0.14, 0.2, x, 0.22, ((x * 10) % 2) * 0.05);
    // のりばの しるし。バスは歩道の側、タクシーは道路の外がわ
    const stop = (m, x, z) => b.at(this.X(x), 0, this.Z(z)).box(mat("#55626d"), 0.07, 1.7, 0.07).box(mat("#26323c"), 0.84, 0.46, 0.07, 0, 1.6, 0, true).panel(m, 0.78, 0.4, 0, 1.83, 0.045).panel(m, 0.78, 0.4, 0, 1.83, -0.045, Math.PI);
    stop(busMat(), busStop.x + 2.6, this.town.depth + 2.7);
    b.at(this.X(busStop.x), 0, this.Z(this.town.depth + 2.5)).box(mat("#1f6fc4"), 3, 0.1, 0.8, 0, 2.1, 0, true);
    for (const x of [-1.35, 1.35]) b.box(mat("#55626d"), 0.07, 2.1, 0.07, x, 0, -0.3);
    b.box(mat("#c98d4f"), 1.8, 0.08, 0.34, 0, 0.42, -0.2, true);
    this.rect(b, mat("#ffd02e"), { x: busStop.x - 3, z: busStop.z + 0.12, w: 6, d: 0.08 }, ROAD + 0.012);
    this.rect(b, mat("#ffd02e"), { x: busStop.x - 3, z: busStop.z + 2.1, w: 6, d: 0.08 }, ROAD + 0.012);
    const [first] = taxis;
    b.at(this.X(first.x - 2.4), GROUND, this.Z(first.z + 1.3)).box(mat("#55626d"), 0.07, 1.8, 0.07).box(mat("#26323c"), 0.84, 0.46, 0.07, 0, 1.6, 0, true).panel(taxiMat(), 0.78, 0.4, 0, 1.83, 0.045).panel(taxiMat(), 0.78, 0.4, 0, 1.83, -0.045, Math.PI);
    for (const t of taxis) { b.at(this.X(t.x), ROAD, this.Z(t.z), Math.PI / 2); CAR_SHAPES.taxi(b); }
  }

  /** ふみきりの上では、車も少し上がる。 */
  roadY(z) {
    let y = 0;
    for (const r of this.town.ground) y = Math.max(y, crossingRise(r.z + 0.5 - z) * RAIL.top);
    return ROAD + y;
  }

  update(night) {
    const { cars } = this.sim.traffic, count = new Map();
    let n = 0;
    for (const [k, c] of cars.entries()) {
      if (this.fewCars && k % 2 && c.kind !== "bus") continue; // かるい画質では、1台おき
      const mesh = this.cars.get(c.kind), i = count.get(c.kind) ?? 0, half = CARS[c.kind].length / 2;
      count.set(c.kind, i + 1);
      const front = this.roadY(c.z + c.dz * half * 0.7), back = this.roadY(c.z - c.dz * half * 0.7), pitch = Math.atan2(front - back, half * 1.4);
      E.set(-pitch, Math.atan2(c.dx, c.dz), 0);
      mesh.setMatrixAt(i, M4.compose(V.set(this.X(c.x), (front + back) / 2, this.Z(c.z)), Q.setFromEuler(E), ONE));
      mesh.setColorAt(i, TINT.set(c.kind === "car" ? CAR_COLORS[(i * 3) % CAR_COLORS.length] : "#ffffff"));
      if (night > 0) {
        const d = half + 1.7;
        this.beams.setMatrixAt(n++, M4.compose(V.set(this.X(c.x + c.dx * d), ROAD + 0.05, this.Z(c.z + c.dz * d)), Q.setFromEuler(E.set(0, Math.atan2(c.dx, c.dz), 0)), S.set(2.6, 1, 4.2)));
      }
    }
    for (const [kind, mesh] of this.cars) {
      mesh.count = count.get(kind) ?? 0;
      mesh.visible = mesh.count > 0;
      if (!mesh.visible) continue;
      mesh.instanceMatrix.needsUpdate = true;
      mesh.instanceColor.needsUpdate = true;
    }
    if (night > 0) for (const l of this.town.lamps) {
      if (n >= this.beams.instanceMatrix.count) break;
      this.beams.setMatrixAt(n++, M4.compose(V.set(this.X(l.x), ROAD + 0.045, this.Z(l.z)), Q.identity(), S.set(6, 1, 6)));
    }
    this.beams.count = n;
    this.beams.visible = n > 0;
    this.beams.instanceMatrix.needsUpdate = true;
    this.lightMaterial.opacity = night * 0.7;
  }
}

const M4 = new THREE.Matrix4(), V = new THREE.Vector3(), S = new THREE.Vector3(), ONE = new THREE.Vector3(1, 1, 1), Q = new THREE.Quaternion(), E = new THREE.Euler(0, 0, 0, "YXZ"), TINT = new THREE.Color();
const CAR_COLORS = ["#e8453c", "#4aa3ff", "#ffffff", "#ffd23f", "#7ad19a", "#c9a6f0"];

function glowPicture() {
  const c = document.createElement("canvas");
  c.width = c.height = 64;
  const g = c.getContext("2d"), r = g.createRadialGradient(32, 32, 0, 32, 32, 31);
  r.addColorStop(0, "rgb(255,186,92)"); r.addColorStop(0.4, "rgb(132,86,36)"); r.addColorStop(1, "rgb(0,0,0)");
  g.fillStyle = r; g.fillRect(0, 0, 64, 64);
  return c;
}

/** 車の形。底面の中心が原点で、正面は +Z。 */
const carBody = (body, glass) => (b) => {
  for (const x of [-0.56, 0.56]) for (const z of [-0.85, 0.85]) b.box(mat("#2b3137"), 0.2, 0.42, 0.44, x, 0, z);
  b.box(body, 1.3, 0.5, 2.8, 0, 0.2, 0, true).box(glass, 1.16, 0.42, 1.5, 0, 0.7, -0.15).box(body, 1.1, 0.06, 1.36, 0, 1.12, -0.15);
  for (const x of [-0.45, 0.45]) b.box(mat("#fff8d6", { glow: -1 }), 0.24, 0.14, 0.06, x, 0.42, 1.4, true).box(mat("#ff4538", { glow: -1 }), 0.24, 0.12, 0.06, x, 0.44, -1.4, true);
};
const CAR_SHAPES = {
  car: carBody(mat("#ffffff"), mat("#4b6478", { glow: -1.1 })),
  taxi(b) {
    carBody(mat("#ffc52e"), mat("#4b6478", { glow: -1.1 }))(b);
    b.box(mat("#1f9d61"), 1.32, 0.12, 2.82, 0, 0.42, 0, true).box(mat("#ffffff", { glow: -1 }), 0.44, 0.18, 0.22, 0, 1.18, 0);
  },
  bus(b) {
    const body = mat("#f6f3e6"), red = mat("#d8402f"), glass = mat("#6f9ab5", { glow: -1.6 });
    for (const x of [-0.72, 0.72]) for (const z of [-1.5, 1.5]) b.box(mat("#2b3137"), 0.24, 0.56, 0.6, x, 0, z);
    b.box(body, 1.66, 1.75, 5, 0, 0.26, 0, true).box(red, 1.68, 0.36, 5.02, 0, 0.46, 0, true).box(mat("#d9d5c6"), 1.2, 0.12, 3.4, 0, 2.01, -0.2);
    for (const s of [-1, 1]) for (let i = 0; i < 5; i++) b.panel(glass, 0.78, 0.66, s * 0.845, 1.38, -1.9 + i * 0.92, s * (Math.PI / 2));
    b.panel(mat("#48657a", { glow: 0.1 }), 1.5, 0.86, 0, 1.34, 2.52).panel(glass, 1.3, 0.6, 0, 1.4, -2.52, Math.PI).panel(busMat(), 0.8, 0.2, 0, 1.88, 2.525);
    for (const x of [-0.6, 0.6]) b.box(mat("#fff8d6", { glow: -1 }), 0.26, 0.16, 0.06, x, 0.6, 2.51, true).box(mat("#ff4538", { glow: -1 }), 0.24, 0.14, 0.06, x, 0.6, -2.51, true);
  },
};
