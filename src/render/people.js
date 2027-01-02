import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { HATS, HEAD_Y, arm, body, flat, head, packs } from "./figure.js";

// お客さんの形は 2 種類（立つ人と、車いす・ベビーカー）。同じ形の人は InstancedMesh で 1 回にまとめて描く。
// 服や髪の色は人ごとにちがうので、頂点には「どの色を使うか」（role）だけを入れ、色は人ごとの属性で渡す。
// 持ち物や帽子は、全部を 1 つの形に入れておき、その人が持っていないもの（kit のビットが 0）は、1点につぶして消す。
const SKIN = ["#f5d0ab", "#eebf95", "#dca77c"];
const SHIRT = ["#c9735f", "#6c94b8", "#7fa27c", "#d9b25f", "#8f83ad", "#c78f9c", "#6fa09f", "#ece5d8"];
const PANTS = ["#46536a", "#6d5442", "#55545c", "#4f6f80"];
const HAIR = ["#3f2e26", "#5f4331", "#2c2829", "#7d5537"];
const ROLES = ["skin", "hair", "shirt", "pants", "extra"]; // role は 1 から。0 なら頂点の色をそのまま使う
const KIT = { bag: 1, cane: 2, knit: 3, school: 4, bun: 5, chair: 6, stroller: 7 };

const material = new THREE.MeshLambertMaterial({ vertexColors: true });
material.onBeforeCompile = (s) => {
  const names = ROLES.map((r) => `c_${r}`);
  s.vertexShader = s.vertexShader
    .replace("#include <common>", `#include <common>\nattribute vec2 role;\nattribute float kit;\n${names.map((n) => `attribute vec3 ${n};`).join("\n")}`)
    .replace("#include <color_vertex>", `#include <color_vertex>\n${names.map((n, i) => `if (abs(role.x - ${i + 1}.0) < 0.5) vColor.rgb = ${n};`).join("\n")}`)
    .replace("#include <begin_vertex>", "#include <begin_vertex>\nif (role.y > 0.5 && ((int(kit + 0.5) >> int(role.y + 0.5)) & 1) == 0) transformed = vec3(0.0);");
};

/** L に書きこむ put を返す。tag は、どの持ち物の一部か（0 なら、いつも見える）。 */
const painter = (L, tag = 0) => (geometry, color, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) => {
  geometry.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(rx, ry, rz)).setPosition(x, y, z));
  const role = ROLES.indexOf(color) + 1;
  const c = new THREE.Color(role ? "#ffffff" : color), n = geometry.attributes.position.count, a = new Float32Array(n * 3), r = new Float32Array(n * 2);
  for (let i = 0; i < n; i++) { c.toArray(a, i * 3); r[i * 2] = role; r[i * 2 + 1] = tag; }
  geometry.setAttribute("role", new THREE.BufferAttribute(r, 2));
  geometry.setAttribute("color", new THREE.BufferAttribute(a, 3));
  geometry.deleteAttribute("uv");
  L.push(geometry);
};

const box = (w, h, d) => new THREE.BoxGeometry(w, h, d);
const cyl = (a, b, h, n = 8) => new THREE.CylinderGeometry(a, b, h, n);
const WEAR = { skin: "skin", hair: "hair", shirt: "shirt", pants: "pants" };

const SHAPES = {
  stand(L) {
    const put = painter(L), bag = painter(L, KIT.bag), cane = painter(L, KIT.cane), knit = painter(L, KIT.knit), school = painter(L, KIT.school), bun = painter(L, KIT.bun);
    body(put, WEAR);
    head(put, WEAR);
    packs.rucksack(bag, "extra");
    cane(cyl(0.02, 0.02, 0.62, 5), "#7d5537", 0.3, 0.31, 0.16);
    cane(box(0.045, 0.04, 0.15), "#7d5537", 0.3, 0.62, 0.13);
    HATS.knit(knit, "#dba73b");
    packs.rucksack(knit, "extra");
    HATS.school(school, "#ecc544");
    packs.school(school, "extra");
    bun(flat(new THREE.IcosahedronGeometry(0.11, 0)), "hair", 0, HEAD_Y - 0.06, -0.28);
    bun(box(0.3, 0.14, 0.1), "extra", -0.28, 0.5, 0.05);
  },
  ride(L) {
    // ベビーカーを押す人
    const s = painter(L, KIT.stroller);
    body(s, { ...WEAR, arms: [[0.15, 1.1], [0.15, 1.1]] });
    head(s, WEAR);
    s(box(0.36, 0.22, 0.46), "#c78f9c", 0, 0.5, 0.56);
    s(flat(new THREE.SphereGeometry(0.22, 7, 3, 0, Math.PI * 2, 0, Math.PI / 2)), "#a86f80", 0, 0.58, 0.46);
    s(flat(new THREE.IcosahedronGeometry(0.11, 0)), SKIN[0], 0, 0.66, 0.66);
    for (const x of [-0.17, 0.17]) {
      for (const z of [0.4, 0.74]) s(cyl(0.09, 0.09, 0.05), "#46505a", x, 0.09, z, 0, 0, Math.PI / 2);
      s(box(0.03, 0.4, 0.03), "#9ba3a8", x, 0.28, 0.56);
    }
    // 車いす
    const w = painter(L, KIT.chair);
    for (const x of [-0.27, 0.27]) {
      w(new THREE.TorusGeometry(0.29, 0.035, 5, 14), "#46505a", x, 0.32, -0.05, 0, Math.PI / 2);
      w(cyl(0.05, 0.05, 0.05), "#b9bcbb", x, 0.32, -0.05, 0, 0, Math.PI / 2);
      w(cyl(0.08, 0.08, 0.05), "#46505a", x * 0.8, 0.08, 0.36, 0, 0, Math.PI / 2);
      arm(w, Math.sign(x), { sleeve: "shirt", skin: "skin" }, 0.3, 0.6, 0.9);
    }
    w(box(0.44, 0.07, 0.44), "#4d7396", 0, 0.42, 0);
    w(box(0.44, 0.5, 0.06), "#4d7396", 0, 0.68, -0.23);
    w(flat(cyl(0.13, 0.19, 0.46, 7)), "shirt", 0, 0.7, -0.03);
    w(box(0.32, 0.13, 0.36), "pants", 0, 0.52, 0.18);
    w(box(0.3, 0.34, 0.12), "pants", 0, 0.3, 0.36);
    w(box(0.34, 0.05, 0.2), "#8d9498", 0, 0.12, 0.42);
    head(w, WEAR, 1.14, -0.03);
  },
};

/** その人の形と、持ち物（kit）と、背たけ（size）と、5 つの色（[r, g, b] × 5）。 */
export function personLook(type, look) {
  const v = look % 24;
  const c = { skin: SKIN[v % 3], hair: HAIR[v % 4], shirt: SHIRT[v % 8], pants: PANTS[(v >> 1) % 4], extra: ["#80603f", "#5d6f63", "#7a4b4b"][v % 3] };
  let shape = "stand", kit = 0, size = 0.96 + (v % 5) * 0.025;
  if (type === "elder") { Object.assign(c, { hair: "#cfccc6", shirt: ["#8f7b99", "#7f9177", "#a88663"][v % 3] }); kit = 1 << KIT.cane; size = 0.93; }
  else if (type === "wheel") { shape = "ride"; kit = 1 << (v % 3 === 2 ? KIT.stroller : KIT.chair); size = 1; }
  // とことこさんと、ランドセルの子ども。キャラクターシートと同じ色にする
  else if (v === 7 || v === 16) { Object.assign(c, { shirt: "#7b8450", pants: "#45595c", extra: "#80603f", hair: HAIR[0] }); kit = 1 << KIT.knit; size = 1.05; }
  else if (v % 8 === 5) { Object.assign(c, { shirt: "#f0e3c8", pants: "#8b6f50", extra: "#ab3a38" }); kit = 1 << KIT.school; size = 0.78; }
  else if (v % 3 === 0) kit = 1 << KIT.bag;
  else if (v % 3 === 1) kit = 1 << KIT.bun;
  return { shape, kit, size, colors: ROLES.map((r) => new THREE.Color(c[r]).toArray()) };
}

/** 足もとの丸い影。人の影を太陽から描くより軽く、全員分を1回で描ける。 */
function blobShadows(max) {
  const geometry = new THREE.CircleGeometry(0.34, 12).rotateX(-Math.PI / 2).translate(0, 0.025, 0);
  const material = new THREE.MeshBasicMaterial({ color: "#3a2c22", transparent: true, opacity: 0.24, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 });
  const m = new THREE.InstancedMesh(geometry, material, max);
  m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  m.frustumCulled = false;
  return m;
}

const BLOB = new THREE.Matrix4(), AT = new THREE.Vector3(), TURN = new THREE.Quaternion(), SIZE = new THREE.Vector3(), TALL = new THREE.Vector3();

/** お客さん全員の表示。毎フレーム begin → add（1人ずつ）→ end と呼ぶ。 */
export class Crowd {
  constructor(parent, max) {
    this.meshes = Object.fromEntries(Object.entries(SHAPES).map(([name, draw]) => {
      const L = [];
      draw(L);
      const geometry = mergeGeometries(L);
      const each = (key, n) => {
        const a = new THREE.InstancedBufferAttribute(new Float32Array(max * n), n).setUsage(THREE.DynamicDrawUsage);
        geometry.setAttribute(key, a);
        return a;
      };
      const m = new THREE.InstancedMesh(geometry, material, max);
      m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      m.frustumCulled = false; // 毎フレーム動くので、範囲の計算はしない
      m.userData.colors = ROLES.map((r) => each(`c_${r}`, 3));
      m.userData.kit = each("kit", 1);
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

  add({ shape, kit, size, colors }, matrix) {
    const m = this.meshes[shape];
    if (m.count >= this.max) return;
    matrix.scale(TALL.setScalar(size));
    m.setMatrixAt(m.count, matrix);
    m.userData.colors.forEach((a, i) => a.set(colors[i], m.count * 3));
    m.userData.kit.array[m.count] = kit;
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
      m.instanceMatrix.needsUpdate = m.userData.kit.needsUpdate = true;
      for (const a of m.userData.colors) a.needsUpdate = true;
    }
  }
}
