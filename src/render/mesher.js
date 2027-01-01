import * as THREE from "three";

const colors = new Map(), tmp = new THREE.Color();
function rgb(hex) {
  if (!colors.has(hex)) { tmp.set(hex); colors.set(hex, [tmp.r, tmp.g, tmp.b]); }
  return colors.get(hex);
}

/** 箱の 6つの面。[法線, 4つの角（左下・右下・右上・左上）]。角は -1 か 1。 */
const FACES = {
  px: [[1, 0, 0], [[1, -1, 1], [1, -1, -1], [1, 1, -1], [1, 1, 1]]],
  nx: [[-1, 0, 0], [[-1, -1, -1], [-1, -1, 1], [-1, 1, 1], [-1, 1, -1]]],
  py: [[0, 1, 0], [[-1, 1, 1], [1, 1, 1], [1, 1, -1], [-1, 1, -1]]],
  ny: [[0, -1, 0], [[-1, -1, -1], [1, -1, -1], [1, -1, 1], [-1, -1, 1]]],
  pz: [[0, 0, 1], [[-1, -1, 1], [1, -1, 1], [1, 1, 1], [-1, 1, 1]]],
  nz: [[0, 0, -1], [[1, -1, -1], [-1, -1, -1], [-1, 1, -1], [1, 1, -1]]],
};
const ALL = Object.keys(FACES), NO_BOTTOM = ALL.filter((f) => f !== "ny");

/**
 * たくさんの箱や板を、SOLID で描く 1 つの形へ直接書きこむ。街や高架のように数が多いときに使う。
 * 図形を 1 つずつ作る ShapeBuilder より、ずっと軽い。塗り方は、どちらも materials.js の mat() と textureMat()。
 * at() で、これから書く図形の置き場所（位置と、上から見た回転）を決める。
 */
export class Mesher {
  constructor() {
    Object.assign(this, { pos: [], nor: [], uv: [], col: [], glow: [], index: [] });
    this.at();
  }

  at(x = 0, y = 0, z = 0, ry = 0) {
    Object.assign(this, { ox: x, oy: y, oz: z, c: Math.cos(ry), s: Math.sin(ry) });
    return this;
  }

  vertex(m, x, y, z, nx, ny, nz, u, v) {
    const { c, s } = this, [r, g, b] = rgb(m.color), a = m.region;
    this.pos.push(this.ox + x * c + z * s, this.oy + y, this.oz - x * s + z * c);
    this.nor.push(nx * c + nz * s, ny, -nx * s + nz * c);
    this.uv.push(a.u + u * a.w, a.v + v * a.h);
    this.col.push(r, g, b);
    this.glow.push(m.glow);
  }

  /** 点は、表から見て左回り（左下・右下・右上・左上）。法線は、渡さなければ面の向き。 */
  quad(m, a, b, c, d, n = null) {
    if (!n) {
      const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], v = [d[0] - a[0], d[1] - a[1], d[2] - a[2]];
      n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
      const l = Math.hypot(...n) || 1;
      n = n.map((k) => k / l);
    }
    const i = this.pos.length / 3;
    [[a, 0, 0], [b, 1, 0], [c, 1, 1], [d, 0, 1]].forEach(([p, u, v]) => this.vertex(m, p[0], p[1], p[2], n[0], n[1], n[2], u, v));
    this.index.push(i, i + 1, i + 2, i, i + 2, i + 3);
    return this;
  }

  /** (x, y, z) は箱の底面の中心。底は見えないので、bottom を true にしたときだけ描く。 */
  box(m, w, h, d, x = 0, y = 0, z = 0, bottom = false) {
    for (const f of bottom ? ALL : NO_BOTTOM) {
      const [n, corners] = FACES[f], i = this.pos.length / 3;
      corners.forEach(([a, b, e], k) => this.vertex(m, x + (a * w) / 2, y + h / 2 + (b * h) / 2, z + (e * d) / 2, n[0], n[1], n[2], k === 1 || k === 2 ? 1 : 0, k > 1 ? 1 : 0));
      this.index.push(i, i + 1, i + 2, i, i + 2, i + 3);
    }
    return this;
  }

  /** 上を向いた板。 */
  flat(m, w, d, x, y, z) { return this.quad(m, [x - w / 2, y, z + d / 2], [x + w / 2, y, z + d / 2], [x + w / 2, y, z - d / 2], [x - w / 2, y, z - d / 2], [0, 1, 0]); }

  /** 正面 (+Z) を向いた板。ry で回す。 */
  panel(m, w, h, x, y, z, ry = 0) {
    const c = Math.cos(ry) * (w / 2), s = -Math.sin(ry) * (w / 2);
    return this.quad(m, [x - c, y - h / 2, z - s], [x + c, y - h / 2, z + s], [x + c, y + h / 2, z + s], [x - c, y + h / 2, z - s]);
  }

  /** 円柱や円すい。r2 は上の半径。 */
  cyl(m, r, h, x = 0, y = 0, z = 0, seg = 8, r2 = r) {
    const slope = (r - r2) / h, ring = (k) => { const a = (k / seg) * Math.PI * 2; return [Math.sin(a), Math.cos(a)]; };
    for (let k = 0; k < seg; k++) {
      const [s0, c0] = ring(k), [s1, c1] = ring(k + 1), [sm, cm] = ring(k + 0.5);
      this.quad(m, [x + s0 * r, y, z + c0 * r], [x + s1 * r, y, z + c1 * r], [x + s1 * r2, y + h, z + c1 * r2], [x + s0 * r2, y + h, z + c0 * r2], [sm, slope, cm]);
      if (r2 > 0.01) this.quad(m, [x, y + h, z], [x + s0 * r2, y + h, z + c0 * r2], [x + s1 * r2, y + h, z + c1 * r2], [x, y + h, z], [0, 1, 0]);
    }
    return this;
  }

  /** できている図形を足す。 */
  add(m, geometry, x = 0, y = 0, z = 0) {
    const g = geometry, p = g.attributes.position, n = g.attributes.normal, uv = g.attributes.uv, i0 = this.pos.length / 3;
    for (let i = 0; i < p.count; i++) this.vertex(m, p.getX(i) + x, p.getY(i) + y, p.getZ(i) + z, n.getX(i), n.getY(i), n.getZ(i), uv.getX(i), uv.getY(i));
    if (g.index) for (let i = 0; i < g.index.count; i++) this.index.push(i0 + g.index.getX(i));
    else for (let i = 0; i < p.count; i++) this.index.push(i0 + i);
    g.dispose();
    return this;
  }

  get empty() { return !this.index.length; }

  build() {
    const g = new THREE.BufferGeometry(), set = (name, list, n) => g.setAttribute(name, new THREE.Float32BufferAttribute(list, n));
    set("position", this.pos, 3);
    set("normal", this.nor, 3);
    set("uv", this.uv, 2);
    set("color", this.col, 3);
    set("glow", this.glow, 1);
    g.setIndex(this.index);
    return g;
  }
}
