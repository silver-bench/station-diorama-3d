import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

// お客さんの形。頂点カラーで 1 つの形にまとめ、1 人を 1 回で描く。
const SKIN = ["#ffd9b8", "#f6c79d", "#e8b083"];
const SHIRT = ["#ff7f6b", "#4aa3ff", "#5cc98a", "#ffc241", "#a783ee", "#ff8fbf", "#3fc4c9", "#f4f4f4"];
const PANTS = ["#39506b", "#6b4f3a", "#4d4d57", "#2f6f8f"];
const HAIR = ["#3a2a22", "#5b3b26", "#1f1f24", "#8a5a34"];
const material = new THREE.MeshLambertMaterial({ vertexColors: true });
const cache = new Map();

function paint(list, geo, color, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) {
  geo.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(rx, ry, rz)).setPosition(x, y, z));
  const c = new THREE.Color(color), n = geo.attributes.position.count, a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) c.toArray(a, i * 3);
  geo.setAttribute("color", new THREE.BufferAttribute(a, 3));
  list.push(geo);
}

const box = (w, h, d) => new THREE.BoxGeometry(w, h, d);
const ball = (r) => new THREE.SphereGeometry(r, 14, 10);
const cyl = (a, b, h) => new THREE.CylinderGeometry(a, b, h, 12);

function face(L, skin, hair, y, z = 0) {
  paint(L, ball(0.25), skin, 0, y, z);
  paint(L, new THREE.SphereGeometry(0.27, 14, 8, 0, Math.PI * 2, 0, Math.PI * 0.5), hair, 0, y + 0.03, z - 0.03, -0.25);
  for (const s of [-1, 1]) paint(L, ball(0.032), "#2a2320", s * 0.09, y - 0.01, z + 0.235);
  paint(L, box(0.08, 0.02, 0.02), "#d4675a", 0, y - 0.1, z + 0.225);
}

function standing(L, { skin, hair, shirt, pants, h = 1 }) {
  for (const s of [-1, 1]) {
    paint(L, box(0.12, 0.42 * h, 0.15), pants, s * 0.09, 0.21 * h, 0);
    paint(L, box(0.13, 0.08, 0.22), "#4a3b35", s * 0.09, 0.04, 0.03);
    paint(L, cyl(0.05, 0.05, 0.42), shirt, s * 0.24, 0.72 * h, 0.02, -0.15, 0, s * 0.18);
    paint(L, ball(0.06), skin, s * 0.28, 0.5 * h, 0.05);
  }
  paint(L, cyl(0.16, 0.23, 0.56), shirt, 0, 0.7 * h, 0);
  face(L, skin, hair, 1.2 * h);
}

function build(type, v) {
  const L = [];
  const o = { skin: SKIN[v % 3], hair: HAIR[v % 4], shirt: SHIRT[v % 8], pants: PANTS[(v >> 1) % 4] };
  if (type === "elder") {
    standing(L, { ...o, hair: "#dcdfe2", shirt: ["#9a7bb0", "#7d9a78", "#b58a62"][v % 3], h: 0.93 });
    paint(L, cyl(0.022, 0.022, 0.72), "#8a5a34", 0.33, 0.36, 0.2);
    paint(L, box(0.05, 0.04, 0.16), "#8a5a34", 0.33, 0.73, 0.17);
  } else if (type === "wheel" && v % 3 === 2) {
    standing(L, o); // ベビーカーを押す人
    paint(L, box(0.36, 0.22, 0.46), "#ff9ecb", 0, 0.48, 0.52);
    paint(L, new THREE.SphereGeometry(0.22, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2), "#ff7db4", 0, 0.58, 0.42);
    paint(L, ball(0.12), SKIN[0], 0, 0.64, 0.6);
    for (const x of [-0.17, 0.17]) {
      for (const z of [0.36, 0.7]) paint(L, cyl(0.09, 0.09, 0.05), "#3b4650", x, 0.09, z, 0, 0, Math.PI / 2);
      paint(L, box(0.03, 0.4, 0.03), "#9aa7b1", x, 0.28, 0.52);
      paint(L, cyl(0.02, 0.02, 0.46), "#9aa7b1", x, 0.72, 0.2, -0.5);
    }
  } else if (type === "wheel") {
    for (const x of [-0.27, 0.27]) {
      paint(L, new THREE.TorusGeometry(0.29, 0.035, 8, 20), "#3b4650", x, 0.32, -0.05, 0, Math.PI / 2);
      paint(L, cyl(0.05, 0.05, 0.05), "#c3ccd3", x, 0.32, -0.05, 0, 0, Math.PI / 2);
      paint(L, cyl(0.08, 0.08, 0.05), "#3b4650", x * 0.8, 0.08, 0.36, 0, 0, Math.PI / 2);
    }
    paint(L, box(0.44, 0.07, 0.44), "#2f86e0", 0, 0.42, 0);
    paint(L, box(0.44, 0.5, 0.06), "#2f86e0", 0, 0.68, -0.23);
    paint(L, cyl(0.16, 0.2, 0.46), o.shirt, 0, 0.7, -0.03);
    paint(L, box(0.32, 0.13, 0.36), o.pants, 0, 0.52, 0.18);
    paint(L, box(0.3, 0.34, 0.12), o.pants, 0, 0.3, 0.36);
    paint(L, box(0.34, 0.05, 0.2), "#8b98a3", 0, 0.12, 0.42);
    face(L, o.skin, o.hair, 1.14, -0.03);
  } else {
    standing(L, o);
    if (v % 3 === 0) paint(L, box(0.28, 0.32, 0.14), SHIRT[(v + 3) % 8], 0, 0.76, -0.25);
  }
  return mergeGeometries(L);
}

export function createPersonMesh(type, look) {
  const v = look % 24;
  const key = `${type}:${v}`;
  if (!cache.has(key)) cache.set(key, build(type, v));
  const m = new THREE.Mesh(cache.get(key), material);
  m.castShadow = true;
  return m;
}
