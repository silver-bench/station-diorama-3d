import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { TRAIN, fitText, mat, textureMat } from "./materials.js";
import { Mesher } from "./mesher.js";
import { RAIL } from "./tracks.js";

// 車両の形。どの路線も、data/trains_catalog.json の shape と colors から組み立てる。
// 車体の幅は、幅3マスの線路いっぱい。ドアの厚みを足しても、ホームとの間に すき間が残る。
const W = 2.8, BOTTOM = 0.06, HEIGHT = 2.75, TOP = BOTTOM + HEIGHT, DOOR_W = 1.1, DOOR_H = 2.0;
const GLASS = () => mat("#587180", { glow: -1.6 }), DARK = mat("#3d4245"), INSIDE = mat("#f7e6bd", { glow: 0.35 }), FRONT_GLASS = mat("#2c3b45", { glow: 0.05 });
const HEAD = mat("#fff8d6", { glow: 1 }), TAIL = mat("#ff4538", { glow: 0.8 });

/** 車体の断面（右まわりに、左下 → 屋根 → 右下）。[左右, 高さ] の割合で、かどを丸める。 */
const HALF = [[1, 0], [1, 0.31], [1, 0.64], [0.985, 0.76], [0.93, 0.86], [0.8, 0.94], [0.56, 0.985], [0.28, 1]];
const SECTION = [...HALF.map(([u, v]) => [-u, v]), ...HALF.toReversed()];
const SIDE = SECTION.length - 2; // 最後の面の番号
/** 面の番号 k が、下半分の横 / 横の全体 / 肩から上 / 屋根 のどれか。 */
const low = (k) => k === 0 || k === SIDE, wall = (k) => k <= 1 || k >= SIDE - 1, shoulder = (k) => k > 3 && k < SIDE - 3, top = (k) => k > 4 && k < SIDE - 4;

/** 断面を x の向きにつないで、車体や先頭の形を作る。paint(面の番号, 区間の番号) が塗り方を返す。 */
function loft(b, sections, paint) {
  const at = ({ x, w, y0, y1 }, [u, v]) => [x, y0 + (y1 - y0) * v, (u * w) / 2];
  for (let k = 0; k + 1 < sections.length; k++) {
    const [p, q] = sections[k].x < sections[k + 1].x ? [sections[k], sections[k + 1]] : [sections[k + 1], sections[k]];
    for (let i = 0; i <= SIDE; i++) b.quad(paint(i, k), at(q, SECTION[i]), at(p, SECTION[i]), at(p, SECTION[i + 1]), at(q, SECTION[i + 1]));
  }
  // いちばん先をふさぐ
  const e = sections.at(-1), dir = Math.sign(e.x - sections[0].x), mid = [e.x, (e.y0 + e.y1) / 2, 0];
  for (let i = 0; i <= SIDE; i++) {
    const [s, t] = dir > 0 ? [SECTION[i], SECTION[i + 1]] : [SECTION[i + 1], SECTION[i]];
    b.quad(paint(i, sections.length - 1), mid, at(e, s), at(e, t), mid, [dir, 0, 0]);
  }
}

/** 両がわの面に、四角をはる。x はまん中、y は下のはし。 */
function both(b, m, x, y, w, h, out = 0.006) {
  for (const s of [-1, 1]) b.panel(m, w, h, x, y + h / 2, s * (W / 2 + out), s > 0 ? 0 : Math.PI);
}

/** 横の上半分を、屋根と同じ色にする（しんかんせん）。 */
const upperSide = (b, m, x, len) => both(b, m, x, 0.93, len, 0.9, 0.004);

function wheels(b, L) {
  b.box(DARK, L - 1, 0.34, 1.9, 0, -0.32, 0);
  for (const x of [-L / 2 + 1.1, L / 2 - 1.1]) for (const dx of [-0.45, 0.45]) for (const z of [-RAIL.gauge, RAIL.gauge]) {
    b.add(mat("#59656f"), new THREE.CylinderGeometry(0.26, 0.26, 0.14, 12).rotateX(Math.PI / 2), x + dx, -0.42, z);
  }
}

/** ドアのあなと、あかるい車内。ドアの板は別に描く。 */
function doorways(b, offsets) {
  for (const off of offsets) {
    both(b, INSIDE, off, BOTTOM + 0.02, DOOR_W, DOOR_H, 0.012);
    for (const s of [-1, 1]) b.box(DARK, DOOR_W + 0.1, 0.06, 0.09, off, BOTTOM + DOOR_H + 0.02, s * (W / 2));
  }
}

const signMat = (text) => textureMat(`dest-${text}`, 192, 48, (g, w, h) => {
  g.fillStyle = "#1d2a33"; g.fillRect(0, 0, w, h);
  g.fillStyle = "#ffb43a"; fitText(g, text, w / 2, h / 2 + 2, w - 12, 34);
}, 0.8);

/** end は 1（前）か -1（うしろ）。outer は、編成のいちばん はしか。 */
const isOuter = (i, cars, end) => (i === 0 && end < 0) || (i === cars - 1 && end > 0);

/** ひし形の パンタグラフ。 */
function pantograph(b, x) {
  const m = mat("#5c6264"), y = TOP;
  b.box(m, 0.9, 0.06, 1.1, x, y, 0);
  for (const z of [-0.42, 0.42]) for (const s of [-1, 1]) {
    b.add(m, new THREE.BoxGeometry(0.045, 0.5, 0.045).rotateZ(s * 0.95), x + s * 0.2, y + 0.2, z);
    b.add(m, new THREE.BoxGeometry(0.045, 0.5, 0.045).rotateZ(-s * 0.95), x + s * 0.2, y + 0.48, z);
  }
  for (const dx of [-0.1, 0.1]) b.box(m, 0.06, 0.04, 1.5, x + dx, y + 0.62, 0);
}

/** 箱形の電車。classic は、まえの顔が丸いライトの、むかしの色の電車。 */
function boxCar(b, spec, i, L) {
  const { body, upper, band, band2, face } = spec.colors, classic = spec.shape === "classic";
  const ends = [-L / 2, L / 2].map((x) => ({ x, w: W, y0: BOTTOM, y1: TOP }));
  loft(b, ends, (k) => (shoulder(k) ? mat("#a9adac") : mat(body)));
  // 屋根：冷房の箱・みぞ・パンタグラフ
  b.box(mat("#b6b9b6"), 2.1, 0.22, 1.5, 0, TOP - 0.02, 0).box(mat("#868c8d"), 1.5, 0.02, 1.0, 0, TOP + 0.2, 0);
  for (const x of [-2.4, -1.9, -1.4, 1.4, 1.9, 2.4]) b.box(mat("#989d9c"), 0.05, 0.03, 1.9, x, TOP - 0.02, 0);
  if (i === 0) pantograph(b, -2.15);
  else for (const x of [-2.15, 2.15]) b.box(mat("#b6b9b6"), 0.8, 0.14, 0.9, x, TOP - 0.01, 0);
  wheels(b, L);
  if (classic) both(b, mat(band), 0, 1.02, L, 0.98);
  else {
    both(b, mat(band), 0, 0.72, L, 0.14);
    both(b, mat(band2), 0, 0.56, L, 0.14);
    both(b, mat(upper), 0, 1.8 + 0.1, L, 0.08);
  }
  for (const x of [-spec.carLength / 2 + 0.75, 0, spec.carLength / 2 - 0.75]) both(b, GLASS(), x, 1.1, x ? 0.72 : 2.3, 0.74, 0.01);
  for (const end of [-1, 1]) {
    const x = end * (L / 2), ry = end * (Math.PI / 2);
    const put = (m, w, h, y, z = 0, out = 0.02) => b.panel(m, w, h, x + end * out, y + h / 2, z, ry);
    if (!isOuter(i, spec.cars, end)) { b.box(DARK, 0.2, 2.2, 1.3, x, BOTTOM + 0.05, 0); continue; }
    put(mat(face), W - 0.04, classic ? 1.1 : 0.85, BOTTOM + 0.04);
    if (classic) put(mat(body), W - 0.04, 0.3, BOTTOM + 0.04, 0, 0.026);
    put(mat(band), W - 0.04, 0.12, 0.92, 0, 0.026);
    put(FRONT_GLASS, W - 0.34, 0.9, 1.16, 0, 0.03);
    if (classic) for (const z of [-0.42, 0.42]) put(mat(body), 0.1, 0.9, 1.16, z, 0.036);
    for (const z of [-0.98, 0.98]) {
      if (classic) b.add(end > 0 ? HEAD : TAIL, new THREE.CylinderGeometry(0.17, 0.17, 0.06, 14).rotateZ(Math.PI / 2), x + end * 0.05, 0.66, z);
      else b.box(end > 0 ? HEAD : TAIL, 0.08, 0.2, 0.36, x + end * 0.04, 0.46, z);
    }
    put(signMat(spec.sign), 1.3, 0.32, 2.2, 0, 0.04);
  }
}

/** 先がとがった電車。bullet は しんかんせんの長い鼻、express は とっきゅうの ななめの顔。鼻は、停車位置の長さより外へ出る。 */
function noseCar(b, spec, i, L) {
  const { body, upper, band, band2, face } = spec.colors, bullet = spec.shape === "bullet";
  const roof = bullet ? mat(upper) : mat("#d9d6cd"), strip = spec.windows === "strip";
  const skin = (k) => (low(k) ? mat(body) : bullet || top(k) ? roof : mat(body));
  const tail = { w: W, y0: BOTTOM, y1: TOP };
  const nose = bullet
    ? [[0, 1, 0, 1], [0.5, 0.995, 0, 0.965], [0.95, 0.98, 0, 0.89], [1.4, 0.955, 0, 0.78], [1.85, 0.92, 0, 0.67], [2.3, 0.865, 0.005, 0.575], [2.75, 0.785, 0.015, 0.49], [3.15, 0.67, 0.03, 0.41], [3.45, 0.52, 0.055, 0.34], [3.62, 0.34, 0.09, 0.28]]
    : [[0, 1, 0, 1], [0.35, 0.99, 0, 0.97], [0.95, 0.93, 0, 0.62], [1.3, 0.85, 0.01, 0.4], [1.42, 0.78, 0.04, 0.3]];
  const from = bullet ? 2.85 : 2.95; // ドアをよけて、鼻がはじまるところ
  loft(b, [-1, 1].map((end) => ({ x: isOuter(i, spec.cars, end) ? end * from : end * (L / 2), ...tail })), skin);
  wheels(b, L);
  b.box(bullet ? mat("#c9cdc8") : mat("#c6c2b8"), 2.6, 0.12, 1.3, 0, TOP - 0.03, 0);
  // 帯は、鼻のはじまるところか、となりの車両まで
  const lo = isOuter(i, spec.cars, -1) ? -from : -L / 2, hi = isOuter(i, spec.cars, 1) ? from : L / 2, mid = (lo + hi) / 2, len = hi - lo;
  if (bullet) {
    upperSide(b, mat(upper), mid, len);
    both(b, mat(band), mid, 0.86, len, 0.07, 0.009);
    for (let x = -1.1; x <= 1.11; x += 0.44) both(b, GLASS(), x, 1.2, 0.28, 0.44, 0.01);
    for (const x of [-2.75, 2.75]) both(b, GLASS(), x, 1.2, 0.18, 0.44, 0.01);
  } else if (strip) {
    // 旧型の スペーシア：黒い まどの帯を、オレンジの線ではさむ
    both(b, mat("#37383a"), mid, 1.06, len, 0.66);
    for (const [y, h] of [[0.92, 0.1], [1.77, 0.07], [0.5, 0.06]]) both(b, mat(y > 0.9 ? band : band2), mid, y, len, h, 0.008);
    for (const x of [-1.05, -0.35, 0.35, 1.05]) both(b, GLASS(), x, 1.14, 0.56, 0.5, 0.012);
  } else {
    both(b, mat(band), mid, 1.02, len, 0.9);
    both(b, mat(band2), mid, 0.84, len, 0.06);
    // まどは、六角形が つながった もよう
    for (const x of [-1.02, -0.34, 0.34, 1.02]) for (const s of [-1, 1]) {
      const z = s * (W / 2 + 0.012), p = (dx, y) => [x + s * dx, y, z];
      b.quad(GLASS(), p(-0.3, 1.46), p(-0.15, 1.12), p(0.15, 1.12), p(0.3, 1.46), [0, 0, s]).quad(GLASS(), p(-0.3, 1.46), p(0.3, 1.46), p(0.15, 1.8), p(-0.15, 1.8), [0, 0, s]);
    }
  }
  for (const end of [-1, 1]) {
    if (!isOuter(i, spec.cars, end)) { b.box(DARK, 0.2, 2.2, 1.3, end * (L / 2), BOTTOM + 0.05, 0); continue; }
    const at = nose.map(([d, w, y0, y1]) => ({ x: end * (from + d), w: W * w, y0: BOTTOM + HEIGHT * y0, y1: BOTTOM + HEIGHT * y1 }));
    const last = at.length - 1;
    loft(b, at, (k, part) => {
      if (bullet) return top(k) && (part === 2 || part === 3) ? FRONT_GLASS : low(k) ? mat(body) : mat(face);
      if (part === 1) return shoulder(k) ? FRONT_GLASS : mat(body);
      if (strip && part >= 1 && low(k)) return mat(band);
      return part >= 2 && part < last && top(k) ? mat(face) : top(k) ? roof : mat(body);
    });
    const light = end > 0 ? HEAD : TAIL;
    // ライトは、鼻の両わきに
    const a = at[bullet ? 6 : 2], c = at[bullet ? 7 : 3];
    // しんかんせんの ピンクの線は、鼻の とちゅうまで のびる
    if (bullet) for (let j = 0; j < 6; j++) for (const s of [-1, 1]) {
      const y = (q) => q.y0 + (q.y1 - q.y0) * 0.31, p = (q, h) => [q.x, y(q) + h, s * (q.w / 2 + 0.012)], [u, v] = s * end > 0 ? [at[j], at[j + 1]] : [at[j + 1], at[j]];
      b.quad(mat(band), p(u, -0.035), p(v, -0.035), p(v, 0.035), p(u, 0.035), [0, 0, s]);
    }
    for (const s of [-1, 1]) b.box(light, 0.3, 0.12, 0.3, (a.x + c.x) / 2, ((a.y1 + c.y1) / 2) * 0.86, (s * (a.w + c.w)) / 4 * 0.84, true);
  }
}

/** LRT の 1両。front なら +X が先頭。ゆかが低く、大きなまど。 */
function tramCar(b, spec, front) {
  const L = spec.carLength - 0.3, { body, upper, band, band2, face } = spec.colors, half = L / 2, floor = -0.58;
  const full = { w: W, y0: floor, y1: TOP - 0.1 };
  const skin = (k) => (low(k) ? mat(body) : top(k) ? mat("#b7bab7") : mat(upper));
  loft(b, front ? [{ x: -half, ...full }, { x: half - 0.62, ...full }] : [{ x: -half, ...full }, { x: half, ...full }], skin);
  for (const s of front ? [-1] : [-1, 1]) b.quad(DARK, ...[[-1, floor], [1, floor], [1, TOP - 0.3], [-1, TOP - 0.3]].map(([u, y]) => [s * half, y, s * -u * (W / 2 - 0.1)]));
  for (const x of [-0.95, 0.35]) b.box(mat("#8f9494"), 1.0, 0.24, 1.7, x, TOP - 0.12, 0).box(mat("#6f7575"), 0.7, 0.02, 1.2, x, TOP + 0.12, 0);
  if (!front) pantograph(b, -0.3);
  const w = front ? L - 0.64 : L - 0.02, x = front ? -0.31 : 0;
  both(b, mat(band), x, 0.92, w, 1.1);
  both(b, mat(band2), x, 0.3, w, 0.07);
  for (const dx of front ? [-half + 0.55, half - 1.02] : [-half + 0.55, half - 0.55]) both(b, GLASS(), dx, 1.0, 0.82, 0.92, 0.01);
  if (!front) return;
  const at = [[0, 1, 0, 1], [0.3, 0.97, 0, 0.94], [0.72, 0.9, 0, 0.55], [0.86, 0.8, 0.02, 0.3]].map(([d, u, y0, y1]) => ({ x: half - 0.62 + d, w: W * u, y0: floor + (TOP - 0.1 - floor) * y0, y1: floor + (TOP - 0.1 - floor) * y1 }));
  loft(b, at, (k, part) => (part === 1 && shoulder(k) ? FRONT_GLASS : part === 1 && !low(k) ? mat(face) : mat(part > 1 || low(k) ? body : face)));
  for (const s of [-1, 1]) b.box(HEAD, 0.16, 0.12, 0.34, half + 0.18, 0.42, s * 0.92, true).box(TAIL, 0.12, 0.07, 0.3, half + 0.22, 0.24, s * 0.9, true);
  b.panel(signMat(spec.sign), 1.2, 0.3, half - 0.16, TOP - 0.34, 0, Math.PI / 2);
}

const shapes = new Map(); // 車両の id → 形。同じ車両は 1 回だけ作る
const M = new THREE.Matrix4(), T = new THREE.Matrix4();
const loader = new GLTFLoader(), models = new Map();

function buildShape(spec) {
  const { cars, carLength, doorOffsets } = spec, tram = spec.shape === "tram", leaves = [], bodies = [];
  const centers = Array.from({ length: cars }, (_, i) => -(cars * carLength) / 2 + carLength * (i + 0.5));
  if (tram) {
    for (const front of [true, false]) {
      const b = new Mesher();
      tramCar(b, spec, front);
      doorways(b, doorOffsets);
      const list = centers.map((_, i) => i).filter((i) => (i === 0 || i === cars - 1) === front);
      if (list.length) bodies.push({ geometry: b.build(), cars: list.map((i) => ({ i, flip: front && i === 0 && cars > 1 })) });
    }
  } else {
    const b = new Mesher();
    centers.forEach((x, i) => {
      b.at(x);
      (["bullet", "express"].includes(spec.shape) ? noseCar : boxCar)(b, spec, i, carLength - 0.16);
      doorways(b, doorOffsets);
    });
    bodies.push({ geometry: b.build(), cars: null });
  }
  for (let car = 0; car < cars; car++) for (const side of [-1, 1]) for (const off of doorOffsets) for (const h of [-1, 1]) {
    leaves.push({ car, side, h, x: off + (h * DOOR_W) / 4, y: BOTTOM + 0.02, z: side * (W / 2 + 0.045) });
  }
  const d = new Mesher(), plain = spec.colors.body === "#d9dad4" ? "#c8cac5" : spec.colors.body;
  if (spec.shape === "bullet") d.box(mat(plain), DOOR_W / 2 - 0.01, 0.82, 0.05, 0, 0, 0, true).box(mat(spec.colors.upper), DOOR_W / 2 - 0.01, DOOR_H - 0.82, 0.05, 0, 0.82, 0, true).box(GLASS(), 0.32, 0.6, 0.06, 0, 1.12, 0);
  else d.box(mat(plain), DOOR_W / 2 - 0.01, DOOR_H, 0.05, 0, 0, 0, true).box(GLASS(), 0.32, 0.78, 0.06, 0, 1.02, 0);
  return { bodies, door: d.build(), leaves, centers };
}

/** modelPath の .glb を読む。だめなら null で、コードの絵のままになる。 */
function loadModel(path) {
  if (!models.has(path)) models.set(path, loader.loadAsync(path).then((g) => g.scene, (e) => { console.warn(`${path} を読めないので、コードの絵を使います`, e); return null; }));
  return models.get(path);
}

/**
 * 1 編成。原点は編成の中心、Y = 0 がホームの床面、進む向きは +X。車体とドアを、それぞれ 1 回で描く（LRT は車体が 2 回）。
 * pose(f) は、f(編成の中心からの位置) → { x, y, z, yaw } で、1 両ずつ曲げて並べる（LRT だけ）。
 */
export function createTrain(spec) {
  const key = spec.id ?? "plain";
  if (!shapes.has(key)) shapes.set(key, buildShape(spec));
  const shape = shapes.get(key), root = new THREE.Group(), code = new THREE.Group();
  const bodies = shape.bodies.map(({ geometry, cars }) => {
    const m = cars ? new THREE.InstancedMesh(geometry, TRAIN, cars.length) : new THREE.Mesh(geometry, TRAIN);
    m.castShadow = m.receiveShadow = true;
    if (cars) m.frustumCulled = false;
    m.userData.cars = cars;
    return m;
  });
  const doors = new THREE.InstancedMesh(shape.door, TRAIN, shape.leaves.length);
  doors.receiveShadow = true;
  doors.frustumCulled = false;
  code.add(...bodies, doors);
  root.add(code);
  const places = shape.centers.map((x) => new THREE.Matrix4().makeTranslation(x, 0, 0));
  let last = null, moved = true;
  const drawBodies = () => {
    for (const m of bodies) {
      if (!m.userData.cars) continue;
      m.userData.cars.forEach(({ i, flip }, k) => m.setMatrixAt(k, flip ? M.multiplyMatrices(places[i], T.makeRotationY(Math.PI)) : places[i]));
      m.instanceMatrix.needsUpdate = true;
    }
  };
  const setDoors = (open, sides) => {
    const now = `${open}|${[...sides]}`;
    if (now === last && !moved) return;
    last = now;
    moved = false;
    shape.leaves.forEach(({ car, x, y, z, side, h }, i) => doors.setMatrixAt(i, M.multiplyMatrices(places[car], T.makeTranslation(x + (sides.has(side) ? h * open * DOOR_W * 0.46 : 0), y, z))));
    doors.instanceMatrix.needsUpdate = true;
  };
  const pose = (f) => {
    shape.centers.forEach((x, i) => { const p = f(x); places[i].makeRotationY(p.yaw).setPosition(p.x, p.y, p.z); });
    moved = true;
    drawBodies();
  };
  drawBodies();
  setDoors(0, new Set());
  const train = { root, setDoors, pose, spec, bends: spec.shape === "tram" };
  if (spec.modelPath) loadModel(spec.modelPath).then((scene) => {
    if (!scene) return;
    const copy = scene.clone();
    copy.rotation.y = Math.PI / 2; // 正面 +Z を、進む向き +X へ
    copy.traverse((o) => { if (o.isMesh) o.castShadow = o.receiveShadow = true; });
    code.visible = false;
    root.add(copy);
    train.bends = false;
    train.onModel?.();
  });
  return train;
}
