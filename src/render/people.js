import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

// お客さんの形は 5 種類。同じ形の人は InstancedMesh で 1 回にまとめて描く。
// 服や髪の色は人ごとにちがうので、頂点には「どの色を使うか」（role）だけを入れ、色は人ごとの属性で渡す。
const SKIN = ["#ffd9b8", "#f6c79d", "#e8b083"];
const SHIRT = ["#ff7f6b", "#4aa3ff", "#5cc98a", "#ffc241", "#a783ee", "#ff8fbf", "#3fc4c9", "#f4f4f4"];
const PANTS = ["#39506b", "#6b4f3a", "#4d4d57", "#2f6f8f"];
const HAIR = ["#3a2a22", "#5b3b26", "#1f1f24", "#8a5a34"];
const ROLES = ["skin", "hair", "shirt", "pants", "extra"]; // role は 1 から。0 なら頂点の色をそのまま使う

const material = new THREE.MeshLambertMaterial({ vertexColors: true });
material.onBeforeCompile = (s) => {
  const names = ROLES.map((r) => `c_${r}`);
  s.vertexShader = s.vertexShader
    .replace("#include <common>", `#include <common>\nattribute float role;\n${names.map((n) => `attribute vec3 ${n};`).join("\n")}`)
    .replace("#include <color_vertex>", `#include <color_vertex>\n${names.map((n, i) => `if (abs(role - ${i + 1}.0) < 0.5) vColor.rgb = ${n};`).join("\n")}`);
};

function paint(list, geo, color, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) {
  geo.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(rx, ry, rz)).setPosition(x, y, z));
  const role = ROLES.indexOf(color) + 1;
  const c = new THREE.Color(role ? "#ffffff" : color), n = geo.attributes.position.count, a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) c.toArray(a, i * 3);
  geo.setAttribute("role", new THREE.BufferAttribute(new Float32Array(n).fill(role), 1));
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

const ROLE = { skin: "skin", hair: "hair", shirt: "shirt", pants: "pants" };

const SHAPES = {
  plain(L) { standing(L, ROLE); },
  bag(L) {
    standing(L, ROLE);
    paint(L, box(0.28, 0.32, 0.14), "extra", 0, 0.76, -0.25);
  },
  elder(L) {
    standing(L, { ...ROLE, h: 0.93 });
    paint(L, cyl(0.022, 0.022, 0.72), "#8a5a34", 0.33, 0.36, 0.2);
    paint(L, box(0.05, 0.04, 0.16), "#8a5a34", 0.33, 0.73, 0.17);
  },
  /** ベビーカーを押す人 */
  stroller(L) {
    standing(L, ROLE);
    paint(L, box(0.36, 0.22, 0.46), "#ff9ecb", 0, 0.48, 0.52);
    paint(L, new THREE.SphereGeometry(0.22, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2), "#ff7db4", 0, 0.58, 0.42);
    paint(L, ball(0.12), SKIN[0], 0, 0.64, 0.6);
    for (const x of [-0.17, 0.17]) {
      for (const z of [0.36, 0.7]) paint(L, cyl(0.09, 0.09, 0.05), "#3b4650", x, 0.09, z, 0, 0, Math.PI / 2);
      paint(L, box(0.03, 0.4, 0.03), "#9aa7b1", x, 0.28, 0.52);
      paint(L, cyl(0.02, 0.02, 0.46), "#9aa7b1", x, 0.72, 0.2, -0.5);
    }
  },
  wheelchair(L) {
    for (const x of [-0.27, 0.27]) {
      paint(L, new THREE.TorusGeometry(0.29, 0.035, 8, 20), "#3b4650", x, 0.32, -0.05, 0, Math.PI / 2);
      paint(L, cyl(0.05, 0.05, 0.05), "#c3ccd3", x, 0.32, -0.05, 0, 0, Math.PI / 2);
      paint(L, cyl(0.08, 0.08, 0.05), "#3b4650", x * 0.8, 0.08, 0.36, 0, 0, Math.PI / 2);
    }
    paint(L, box(0.44, 0.07, 0.44), "#2f86e0", 0, 0.42, 0);
    paint(L, box(0.44, 0.5, 0.06), "#2f86e0", 0, 0.68, -0.23);
    paint(L, cyl(0.16, 0.2, 0.46), "shirt", 0, 0.7, -0.03);
    paint(L, box(0.32, 0.13, 0.36), "pants", 0, 0.52, 0.18);
    paint(L, box(0.3, 0.34, 0.12), "pants", 0, 0.3, 0.36);
    paint(L, box(0.34, 0.05, 0.2), "#8b98a3", 0, 0.12, 0.42);
    face(L, "skin", "hair", 1.14, -0.03);
  },
};

/** その人の形と、5 つの色（[r, g, b] × 5）。 */
export function personLook(type, look) {
  const v = look % 24;
  const c = { skin: SKIN[v % 3], hair: HAIR[v % 4], shirt: SHIRT[v % 8], pants: PANTS[(v >> 1) % 4], extra: SHIRT[(v + 3) % 8] };
  if (type === "elder") Object.assign(c, { hair: "#dcdfe2", shirt: ["#9a7bb0", "#7d9a78", "#b58a62"][v % 3] });
  const shape = type === "elder" ? "elder" : type === "wheel" ? (v % 3 === 2 ? "stroller" : "wheelchair") : v % 3 === 0 ? "bag" : "plain";
  return { shape, colors: ROLES.map((r) => new THREE.Color(c[r]).toArray()) };
}

/** 足もとの丸い影。人の影を太陽から描くより軽く、全員分を1回で描ける。 */
function blobShadows(max) {
  const geometry = new THREE.CircleGeometry(0.34, 16).rotateX(-Math.PI / 2).translate(0, 0.025, 0);
  const material = new THREE.MeshBasicMaterial({ color: "#1c2a33", transparent: true, opacity: 0.26, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 });
  const m = new THREE.InstancedMesh(geometry, material, max);
  m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  m.frustumCulled = false;
  return m;
}

const BLOB = new THREE.Matrix4(), AT = new THREE.Vector3(), TURN = new THREE.Quaternion(), SIZE = new THREE.Vector3();

/** お客さん全員の表示。毎フレーム begin → add（1人ずつ）→ end と呼ぶ。 */
export class Crowd {
  constructor(parent, max) {
    this.meshes = Object.fromEntries(Object.entries(SHAPES).map(([name, draw]) => {
      const L = [];
      draw(L);
      const geometry = mergeGeometries(L);
      const colors = ROLES.map((r) => {
        const a = new THREE.InstancedBufferAttribute(new Float32Array(max * 3), 3).setUsage(THREE.DynamicDrawUsage);
        geometry.setAttribute(`c_${r}`, a);
        return a;
      });
      const m = new THREE.InstancedMesh(geometry, material, max);
      m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      m.frustumCulled = false; // 毎フレーム動くので、範囲の計算はしない
      m.userData.colors = colors;
      parent.add(m);
      return [name, m];
    }));
    this.max = max;
    this.shadows = blobShadows(max);
    parent.add(this.shadows);
  }

  begin() {
    for (const m of Object.values(this.meshes)) m.count = 0;
    this.shadows.count = 0;
  }

  add({ shape, colors }, matrix) {
    const m = this.meshes[shape];
    if (m.count >= this.max) return;
    m.setMatrixAt(m.count, matrix);
    m.userData.colors.forEach((a, i) => a.set(colors[i], m.count * 3));
    m.count++;
    // 影は、傾きをつけずに 足もとに置く。
    const s = this.shadows;
    if (s.count >= this.max) return;
    matrix.decompose(AT, TURN, SIZE);
    s.setMatrixAt(s.count++, BLOB.makeScale(SIZE.x, 1, SIZE.z).setPosition(AT));
  }

  end() {
    this.shadows.visible = this.shadows.count > 0;
    this.shadows.instanceMatrix.needsUpdate = true;
    for (const m of Object.values(this.meshes)) {
      m.visible = m.count > 0;
      m.instanceMatrix.needsUpdate = true;
      for (const a of m.userData.colors) a.needsUpdate = true;
    }
  }
}
