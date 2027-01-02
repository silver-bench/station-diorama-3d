import * as THREE from "three";
import { mat } from "./materials.js";

// ミニチュア人形の形。お客さん（people.js）と、名前のある 6人（cast.js）が、同じ体を使う。
// 原点は足もとの中心で、正面は +Z。面が見える多面体でそろえ、1人 およそ 400 三角形にする。

/** 面ごとに法線を分けて、紙を折ったような面を見せる。 */
export function flat(geometry) {
  const g = geometry.index ? geometry.toNonIndexed() : geometry;
  g.computeVertexNormals();
  g.setIndex([...Array(g.attributes.position.count).keys()]);
  return g;
}

const gem = (r, sx = 1, sy = 1, sz = 1, detail = 0) => flat(new THREE.IcosahedronGeometry(r, detail).scale(sx, sy, sz));
const box = (w, h, d) => new THREE.BoxGeometry(w, h, d);
const tube = (top, bottom, h, n = 7) => flat(new THREE.CylinderGeometry(top, bottom, h, n));
/** 半球。丸い帽子や髪に使う。 */
const dome = (r, n = 8, part = 0.5) => flat(new THREE.SphereGeometry(r, n, 3, 0, Math.PI * 2, 0, Math.PI * part));

export const INK = "#33271f", HEAD_Y = 1.2;
const GOLD = "#d2a33c";

/** 頭と顔。put(図形, 色, x, y, z, rx, ry, rz) で受けとった側が、自分の形に書きこむ。 */
export function head(put, { skin, hair, smile = false }, y = HEAD_Y, z = 0) {
  put(gem(0.27, 1, 0.98, 0.95, 1), skin, 0, y, z);
  put(dome(0.29, 8, 0.52), hair, 0, y + 0.03, z - 0.025, -0.42);
  for (const s of [-1, 1]) {
    put(flat(new THREE.OctahedronGeometry(0.06)), skin, s * 0.265, y - 0.02, z);
    if (smile) put(box(0.075, 0.018, 0.02), INK, s * 0.1, y + 0.012, z + 0.243, 0, 0, s * -0.3);
    else put(gem(0.031, 1, 1.45, 0.6), INK, s * 0.1, y + 0.005, z + 0.238);
    put(new THREE.CircleGeometry(0.042, 6), "#eda28d", s * 0.158, y - 0.075, z + 0.216, 0, s * 0.62, 0);
  }
  put(new THREE.CircleGeometry(0.052, 6, Math.PI, Math.PI), "#a1453c", 0, y - 0.072, z + 0.252);
}

/** 腕と手。a は体の横から開く角度（0 で下、3 で真上）、f は前へ出す角度。 */
export function arm(put, side, { sleeve, skin }, a = 0.25, f = 0.1, y = 0.9) {
  const dx = Math.sin(a) * side, dy = -Math.cos(a) * Math.cos(f), dz = Math.cos(a) * Math.sin(f);
  put(tube(0.05, 0.055, 0.34, 5), sleeve, side * 0.165 + dx * 0.16, y + dy * 0.16, dz * 0.16, -f, 0, side * a);
  put(flat(new THREE.OctahedronGeometry(0.062)), skin, side * 0.165 + dx * 0.36, y + dy * 0.36, dz * 0.36);
}

/** 立っている体。skirt なら、足もとを細くしてスカートを付ける。 */
export function body(put, { skin, shirt, pants, sleeve = shirt, shoes = "#5a4032", skirt = false, shorts = false, arms = [[0.25, 0.1], [0.25, 0.1]] }) {
  for (const s of [-1, 1]) {
    if (skirt || shorts) put(box(0.1, 0.4, 0.11), skin, s * 0.085, 0.24, 0);
    if (!skirt) put(box(0.135, shorts ? 0.2 : 0.4, 0.15), pants, s * 0.085, shorts ? 0.36 : 0.26, 0);
    put(box(0.13, 0.09, 0.21), shoes, s * 0.088, 0.045, 0.03);
    arm(put, s, { sleeve, skin }, ...arms[s < 0 ? 0 : 1]);
  }
  if (skirt) put(tube(0.15, 0.2, 0.3), pants, 0, 0.4, 0);
  put(tube(0.13, 0.19, 0.5), shirt, 0, 0.7, 0);
}

export const HATS = {
  /** 駅長の帽子。まるい つばと、金のしるし。 */
  cap(put, color, band = INK, y = HEAD_Y) {
    put(tube(0.27, 0.285, 0.09, 9), band, 0, y + 0.15, -0.01, -0.08);
    put(tube(0.3, 0.33, 0.07, 9), color, 0, y + 0.225, -0.01, -0.08);
    put(tube(0.2, 0.3, 0.06, 9), color, 0, y + 0.288, -0.015, -0.08);
    put(box(0.32, 0.022, 0.12), INK, 0, y + 0.128, 0.28, 0.12);
    put(gem(0.05, 1, 1, 0.5), GOLD, 0, y + 0.185, 0.29);
  },
  /** きりこさんの、つばが上がった帽子。 */
  brim(put, color, y = HEAD_Y) {
    put(tube(0.25, 0.28, 0.19, 9), color, 0, y + 0.21, -0.01, -0.06);
    put(tube(0.37, 0.31, 0.06, 9), color, 0, y + 0.135, 0, -0.06);
    put(gem(0.045, 1, 1, 0.5), GOLD, 0, y + 0.22, 0.27);
  },
  /** 毛糸の帽子。 */
  knit(put, color, y = HEAD_Y) {
    put(dome(0.3, 9), color, 0, y + 0.1, -0.02, -0.12);
    put(tube(0.305, 0.315, 0.1, 9), color, 0, y + 0.11, -0.02, -0.12);
    put(gem(0.075), color, 0, y + 0.43, -0.05);
  },
  /** 通学の黄色い帽子。 */
  school(put, color, y = HEAD_Y) {
    put(dome(0.3, 9), color, 0, y + 0.08, -0.02, -0.1);
    put(tube(0.3, 0.33, 0.025, 9), color, 0, y + 0.1, 0.05, 0.1);
  },
  /** うめさんの三角巾。 */
  scarf(put, color, y = HEAD_Y) {
    put(dome(0.305, 8, 0.55), color, 0, y + 0.06, -0.035, -0.5);
    put(flat(new THREE.ConeGeometry(0.11, 0.2, 4)), color, 0, y - 0.13, -0.27, 2.5);
  },
};

/** 背中の荷物。 */
export const packs = {
  rucksack(put, color) { put(box(0.3, 0.34, 0.15), color, 0, 0.76, -0.23); put(box(0.2, 0.14, 0.06), color, 0, 0.68, -0.32); },
  school(put, color) { put(box(0.29, 0.31, 0.16), color, 0, 0.78, -0.22); put(box(0.31, 0.2, 0.03), color, 0, 0.84, -0.31); },
};

/** ShapeBuilder に、場所と大きさを決めて書きこむ put を作る。 */
export function putInto(b, { x = 0, y = 0, z = 0, ry = 0, scale = 1 } = {}) {
  const M = new THREE.Matrix4().makeRotationY(ry).scale(new THREE.Vector3(scale, scale, scale)).setPosition(x, y, z), E = new THREE.Euler();
  return (geometry, color, px = 0, py = 0, pz = 0, rx = 0, qy = 0, rz = 0) => {
    geometry.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(E.set(rx, qy, rz)).setPosition(px, py, pz)).applyMatrix4(M);
    b.add(mat(color), geometry);
  };
}
