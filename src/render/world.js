import * as THREE from "three";
import { COLORS, NIGHT, SOLID, mat, textureMat } from "./materials.js";
import { SIDEWALK_EDGE, drawGround } from "./groundView.js";
import { Mesher } from "./mesher.js";
import { ShapeBuilder, toGroup } from "./shapeBuilder.js";
import { nextMat } from "./townView.js";

const DAY = { sky: "#bfe6f7", hemiSky: "#f4fbff", hemiGround: "#b9c9a4", hemi: 1.9, sun: "#fff3dc", sunPower: 2.1, line: "#2f6fa8" };
const DARK = { sky: "#25386b", hemiSky: "#a9bdf5", hemiGround: "#5b6690", hemi: 1.25, sun: "#b9caff", sunPower: 0.85, line: "#a9d0ff" };
const LINE_Y = 0.012; // 編集中のマス目。広場の舗装のすぐ上
const NIGHT_TIME = 1.6; // 昼と夜が入れかわる秒数

/** レンダラー・光・まわりの景色。maxArea はマップがいちばん広がったときの大きさ。 */
export class World {
  constructor(canvas, grid, maxArea) {
    this.grid = grid;
    this.maxArea = maxArea;
    const renderer = (this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true }));
    renderer.debug.checkShaderErrors = false; // 絵が消えるしゅんかんに調べると、three.js の中で止まるため
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.autoUpdate = false; // いつ描くかは beforeRender() が決める
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    const scene = (this.scene = new THREE.Scene());
    scene.background = new THREE.Color(DAY.sky);
    scene.fog = new THREE.Fog(DAY.sky, 55, 105);
    this.hemi = new THREE.HemisphereLight(DAY.hemiSky, DAY.hemiGround, DAY.hemi);
    this.sun = new THREE.DirectionalLight(DAY.sun, DAY.sunPower);
    this.sun.shadow.bias = -0.0006;
    this.sun.shadow.normalBias = 0.03;
    scene.add(this.hemi, this.sun, this.sun.target);

    this.ground = new THREE.Mesh(undefined, SOLID);
    this.ground.receiveShadow = true;
    this.works = new THREE.Group(); // 工事フェンス・コーン・看板
    this.lines = new THREE.LineSegments(undefined, new THREE.LineBasicMaterial({ color: DAY.line, transparent: true, opacity: 0.32 }));
    this.lines.visible = false;
    scene.add(this.ground, this.works, this.lines);
    this.night = 0; // いま
    this.nightTo = 0; // 目標
    this.frames = 0;
  }

  /** 画質（render/quality.js の LEVELS の1つ）。あとで、画面の大きさを合わせ直すこと。 */
  setQuality({ ratio, shadow, every }) {
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, ratio));
    this.sun.castShadow = shadow > 0;
    this.every = every;
    this.frames = 0;
    if (!shadow || this.sun.shadow.mapSize.x === shadow) return;
    this.sun.shadow.mapSize.set(shadow, shadow);
    this.sun.shadow.map?.dispose();
    this.sun.shadow.map = null;
  }

  /** 画面を描く直前に呼ぶ。影は every フレームに1回だけ描き直す。 */
  beforeRender() {
    if (this.frames++ % this.every === 0) this.renderer.shadowMap.needsUpdate = true;
  }

  // ---- 昼と夜 ----

  setNight(on, instant = false) {
    this.nightTo = on ? 1 : 0;
    if (instant) this.applyNight(this.nightTo);
  }

  update(dt) {
    if (this.night === this.nightTo) return;
    const d = this.nightTo - this.night;
    this.applyNight(this.night + Math.sign(d) * Math.min(Math.abs(d), dt / NIGHT_TIME));
  }

  applyNight(k) {
    this.night = NIGHT.value = k;
    const mix = (color, key) => color.set(DAY[key]).lerp(new THREE.Color(DARK[key]), k);
    mix(this.scene.background, "sky");
    mix(this.scene.fog.color, "sky");
    mix(this.hemi.color, "hemiSky");
    mix(this.hemi.groundColor, "hemiGround");
    mix(this.sun.color, "sun");
    mix(this.lines.material.color, "line");
    this.hemi.intensity = THREE.MathUtils.lerp(DAY.hemi, DARK.hemi, k);
    this.sun.intensity = THREE.MathUtils.lerp(DAY.sunPower, DARK.sunPower, k);
  }

  // ---- 広さ ----

  /**
   * 使える広さと、広場と外周の歩道（yard。core/world/yard.js）と、次に広がる場所（next。なければ null）を表示する。rows は線路が外へのびている行で、フェンスを立てない。
   * 外周に道路があるとき（hasRoad）は、フェンスやコーンは出さない（看板は townView.js が道路の外に立てる）。変わったときだけ作り直す。
   */
  setArea(next, rows, outside, hasRoad, yard) {
    const { grid } = this;
    if (hasRoad) next = null;
    const size = JSON.stringify([grid.width, grid.depth, next, rows]);
    const key = JSON.stringify([size, hasRoad, [...yard.paved].join(" "), [...yard.path].join(" "), yard.beds, yard.street]);
    if (key === this.areaKey) return;
    this.areaKey = key;
    const x0 = -grid.originX, z0 = -grid.originZ, x1 = x0 + grid.width, z1 = z0 + grid.depth;

    const b = new Mesher(), plane = (color, a, c, e, d, y) => b.at().flat(mat(color), e - a, d - c, (a + e) / 2, y, (c + d) / 2);
    plane("#a9d486", -130, -130, 140, 140, -1.06);
    if (next) {
      plane("#b6d08f", x0, z0, x0 + this.maxArea.width, z0 + this.maxArea.depth, -1.045);
      plane("#cbcf9f", x0, z0, x0 + next.width, z0 + next.depth, -1.03);
    }
    drawGround(b, outside, yard, hasRoad);
    this.ground.geometry.dispose();
    this.ground.geometry = b.build();
    if (size === this.sizeKey) return;
    this.sizeKey = size;

    this.works.traverse((o) => o.geometry?.dispose());
    this.works.clear();
    if (next) this.works.add(...buildWorks({ x0, z0, x1, z1, x2: x0 + next.width, z2: z0 + next.depth }, rows.map((z) => grid.worldZ(z))).children);

    const pts = [];
    for (let x = x0; x <= x1; x++) pts.push(x, LINE_Y, z0, x, LINE_Y, z1);
    for (let z = z0; z <= z1; z++) pts.push(x0, LINE_Y, z, x1, LINE_Y, z);
    this.lines.geometry.dispose();
    this.lines.geometry = new THREE.BufferGeometry().setAttribute("position", new THREE.Float32BufferAttribute(pts, 3));

    // 影を落とす範囲を、広さに合わせる。
    const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, sx = grid.width / 2 + 14, sz = grid.depth / 2 + 12;
    this.sun.target.position.set(cx, 0, cz);
    this.sun.position.set(cx - 14, 30, cz + 18);
    Object.assign(this.sun.shadow.camera, { left: -sx, right: sx, top: sz, bottom: -sz, near: 1, far: 90 });
    this.sun.shadow.camera.updateProjectionMatrix();
  }
}

/** いまの広さのふちに黄色と黒のフェンス、次の広さのふちにコーン、まん中に看板。全部で 1 つの形にする。 */
function buildWorks({ x0, z0, x1, z1, x2, z2 }, rows) {
  const b = new ShapeBuilder();
  const Y = -1.02;
  const stripe = textureMat("stripe", 128, 32, (g, w, h) => {
    g.fillStyle = "#ffd02e"; g.fillRect(0, 0, w, h);
    g.fillStyle = "#26282b";
    for (let x = -32; x < w; x += 32) { g.beginPath(); g.moveTo(x, h); g.lineTo(x + 16, h); g.lineTo(x + 48, 0); g.lineTo(x + 32, 0); g.fill(); }
  }, 0.2);
  const onRail = (z) => rows.some((r) => Math.abs(r - z) < 1.9); // 線路は幅3マス
  const fence = (x, z, ry) => {
    const c = Math.cos(ry), s = Math.sin(ry);
    const put = (m, w, h, d, dx, y, dz = 0) => b.add(m, new THREE.BoxGeometry(w, h, d), x + dx * c + dz * s, Y + y + h / 2, z - dx * s + dz * c, 0, ry);
    for (const y of [0.38, 0.78]) put(stripe, 0.94, 0.22, 0.05, 0, y);
    for (const dx of [-0.36, 0.36]) put(mat(COLORS.steelDark), 0.06, 1.02, 0.06, dx, 0).add(mat(COLORS.steelDark), new THREE.BoxGeometry(c ? 0.06 : 0.44, 0.05, c ? 0.44 : 0.06), x + dx * c, Y + 0.025, z - dx * s);
    put(mat("#ff9a2e", { glow: -1 }), 0.12, 0.12, 0.1, 0, 1.0); // 夜に光る工事灯
  };
  const E = SIDEWALK_EDGE; // 歩道の外がわに立てる
  if (x2 > x1) for (let z = z0 + 0.5; z < z1; z++) if (!onRail(z)) fence(x1 + E, z, Math.PI / 2);
  if (z2 > z1) for (let x = x0 + 0.5; x < x1; x++) fence(x, z1 + E, 0);

  const cone = (x, z) => {
    if (onRail(z)) return;
    if (x > x0 - E - 0.3 && x < x1 + E + 0.3 && z > z0 - E - 0.3 && z < z1 + E + 0.3) return; // 歩道の上
    b.box(mat("#e2622a"), 0.5, 0.06, 0.5, x, Y, z);
    b.add(mat("#ff7a33"), new THREE.CylinderGeometry(0.05, 0.2, 0.7, 10), x, Y + 0.4, z);
    b.add(mat("#ffffff", { glow: 0.15 }), new THREE.CylinderGeometry(0.1, 0.14, 0.16, 10), x, Y + 0.42, z);
  };
  const steps = (a, c) => Array.from({ length: Math.round((c - a) / 2) + 1 }, (_, i) => a + i * 2);
  if (x2 > x1) { for (const z of steps(z0, z2)) cone(x2, z); for (const x of steps(x1 + 2, x2 - 2)) { cone(x, z0); if (z2 === z1) cone(x, z2); } }
  if (z2 > z1) { for (const x of steps(x0, x2 > x1 ? x2 - 2 : x2)) cone(x, z2); for (const z of steps(z1 + 2, z2 - 2)) { cone(x0, z); if (x2 === x1) cone(x2, z); } }

  const sign = nextMat();
  const board = (x, z, w) => {
    const h = (w * 176) / 512;
    for (const dx of [-w * 0.36, w * 0.36]) b.box(mat(COLORS.steelDark), 0.12, 0.9 + h, 0.1, x + dx, Y, z - 0.08);
    b.box(mat("#26282b"), w + 0.1, h + 0.1, 0.06, x, Y + 0.85, z - 0.04).panel(sign, w, h, x, Y + 0.9 + h / 2, z);
  };
  // 線路と電車にかさならない場所に立てる。
  if (x2 > x1) {
    // 2階の建物にかくれにくい、手前のほうから探す。
    const free = [z1 - 2, z1 - 5, (z0 + z1) / 2 - 3].find((z) => !rows.some((r) => Math.abs(r - z) < 2.6)) ?? z1 - 1;
    const w = Math.min(5, Math.max(3.3, x2 - x1 - E));
    board(x1 + E + 0.4 + w / 2, free, w);
  }
  if (z2 > z1) board((x0 + x1) / 2, Math.max((z1 + z2) / 2, z1 + E + 0.5), 6);
  const group = toGroup(b.build());
  for (const m of group.children) m.castShadow = m.receiveShadow = true;
  return group;
}
