import * as THREE from "three";

// 描画回数を減らすため、不透明な仮モデルはすべて 1 つの材質 SOLID で描く。
// 色は頂点カラー、もようは 1 枚の大きな画像（アトラス）の一部、光り方は頂点の glow で表す。

const SIZE = 1024, HEIGHT = 2048, GUTTER = 12;
const atlas = document.createElement("canvas");
atlas.width = SIZE;
atlas.height = HEIGHT;
const ctx = atlas.getContext("2d");
const atlasTexture = new THREE.CanvasTexture(atlas);
atlasTexture.colorSpace = THREE.SRGBColorSpace;
atlasTexture.anisotropy = 8;
const shelf = { x: 0, y: 0, h: 0 };
const regions = new Map();

/** アトラスに絵を 1 つ足し、UV の範囲を返す。遠くで となりの絵がにじまないよう、ふちを引きのばして余白にする。 */
function addRegion(w, h, draw) {
  const W = w + GUTTER * 2, H = h + GUTTER * 2;
  if (shelf.x + W > SIZE) Object.assign(shelf, { x: 0, y: shelf.y + shelf.h, h: 0 });
  if (shelf.y + H > HEIGHT) throw new Error("アトラスがいっぱいです（materials.js の HEIGHT を大きくする）");
  const x = shelf.x + GUTTER, y = shelf.y + GUTTER;
  shelf.x += W;
  shelf.h = Math.max(shelf.h, H);
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  draw(c.getContext("2d"), w, h);
  for (const [sx, sw, dx, dw] of [[0, 1, x - GUTTER, GUTTER], [w - 1, 1, x + w, GUTTER], [0, w, x, w]]) {
    for (const [sy, sh, dy, dh] of [[0, 1, y - GUTTER, GUTTER], [h - 1, 1, y + h, GUTTER], [0, h, y, h]]) ctx.drawImage(c, sx, sy, sw, sh, dx, dy, dw, dh);
  }
  atlasTexture.needsUpdate = true;
  return { u: x / SIZE, v: 1 - (y + h) / HEIGHT, w: w / SIZE, h: h / HEIGHT };
}

const WHITE = addRegion(8, 8, (g, w, h) => { g.fillStyle = "#fff"; g.fillRect(0, 0, w, h); });
const PLAIN = { u: WHITE.u + WHITE.w / 2, v: WHITE.v + WHITE.h / 2, w: 0, h: 0 };

/** 夜の度合い（0 = 昼、1 = 夜）。world.js が変える。 */
export const NIGHT = { value: 0 };

/** 電車を切る四角 [x の始まり, 終わり, z の始まり, 終わり]（ワールド座標）。木の枠の中だけに見せる。frame.js が変える。 */
export const CLIP = { value: new THREE.Vector4(-1e4, 1e4, -1e4, 1e4) };

const solid = () => new THREE.MeshLambertMaterial({ map: atlasTexture, vertexColors: true });
const night = (s) => {
  s.uniforms.uNight = NIGHT;
  s.vertexShader = s.vertexShader.replace("#include <common>", "#include <common>\nattribute float glow;\nvarying float vGlow;")
    .replace("#include <begin_vertex>", "#include <begin_vertex>\nvGlow = glow;");
  s.fragmentShader = s.fragmentShader.replace("#include <common>", "#include <common>\nuniform float uNight;\nvarying float vGlow;")
    .replace("#include <emissivemap_fragment>", "#include <emissivemap_fragment>\nif (vGlow < -1.01) diffuseColor.rgb *= 1.0 - 0.85 * uNight;\ntotalEmissiveRadiance += diffuseColor.rgb * (vGlow >= 0.0 ? vGlow * (1.0 + uNight * 0.7) : vGlow >= -1.01 ? -vGlow * uNight : 0.0) + vec3(1.0, 0.58, 0.2) * max(0.0, -vGlow - 1.0) * uNight;");
};
export const SOLID = solid();
SOLID.onBeforeCompile = (s) => night(s);

/** 電車だけの SOLID。枠の外へ出た分を描かない。 */
export const TRAIN = solid();
TRAIN.onBeforeCompile = (s) => {
  night(s);
  s.uniforms.uClip = CLIP;
  s.vertexShader = s.vertexShader.replace("#include <common>", "#include <common>\nvarying vec2 vAt;")
    .replace("#include <project_vertex>", `#include <project_vertex>
vec4 clipAt = vec4(transformed, 1.0);
#ifdef USE_INSTANCING
  clipAt = instanceMatrix * clipAt;
#endif
vAt = (modelMatrix * clipAt).xz;`);
  s.fragmentShader = s.fragmentShader.replace("#include <common>", "#include <common>\nuniform vec4 uClip;\nvarying vec2 vAt;")
    .replace("#include <clipping_planes_fragment>", "#include <clipping_planes_fragment>\nif (vAt.x < uClip.x || vAt.x > uClip.y || vAt.y < uClip.z || vAt.y > uClip.w) discard;");
};

/**
 * 塗り方。不透明なら SOLID に焼きこむための色（ShapeBuilder に渡す）、半透明なら Three.js の材質を返す。
 * glow はいつも光る強さ。負の値（-1 まで）にすると、夜だけ光る。-1 より小さくすると、夜だけ あたたかい窓明かりの色で光る。
 */
const clear = new Map();
export function mat(color, { glow = 0, opacity = 1 } = {}) {
  if (opacity >= 1) return { color, glow, region: PLAIN };
  const key = `${color}|${opacity}`;
  if (!clear.has(key)) clear.set(key, new THREE.MeshLambertMaterial({ color, transparent: true, opacity, depthWrite: false }));
  return clear.get(key);
}

export function textureMat(key, w, h, draw, glow = 0) {
  if (!regions.has(key)) regions.set(key, { color: "#ffffff", glow, region: addRegion(w, h, draw) });
  return regions.get(key);
}

const tint = new THREE.Color();
/** 図形に、SOLID で使う色・UV・光り方を書きこむ。 */
export function bake(geometry, { color, glow, region }) {
  const n = geometry.attributes.position.count, uv = geometry.attributes.uv;
  const colors = new Float32Array(n * 3);
  tint.set(color);
  for (let i = 0; i < n; i++) {
    tint.toArray(colors, i * 3);
    uv.setXY(i, region.u + uv.getX(i) * region.w, region.v + uv.getY(i) * region.h);
  }
  geometry.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  geometry.setAttribute("glow", new THREE.BufferAttribute(new Float32Array(n).fill(glow), 1));
  return geometry;
}

export const COLORS = {
  tile: "#ddd6ca", steel: "#bcbfbd", steelDark: "#858b8e", white: "#f5f1e8", yellow: "#e8bd45", red: "#c5513f",
  blue: "#4a7ba8", green: "#3a8564", wood: "#b9824e", dark: "#41474b", ballast: "#a3978a", sleeper: "#76563d", glass: "#b4d6d8",
};

const FONT = '"Hiragino Maru Gothic ProN", "BIZ UDPGothic", "Yu Gothic UI", "Meiryo", sans-serif';

export function canvasTexture(w, h, draw) {
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  draw(canvas.getContext("2d"), w, h);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

export function fitText(g, text, x, y, maxWidth, size, weight = "bold") {
  do { g.font = `${weight} ${size}px ${FONT}`; } while (g.measureText(text).width > maxWidth && (size -= 2) > 8);
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.fillText(text, x, y);
}

// ---- 半透明表示 ----

const faded = new Map();
function fadedMaterial(m, opacity) {
  const key = `${m.uuid}|${opacity}`;
  if (!faded.has(key)) {
    const c = m.clone();
    c.onBeforeCompile = m.onBeforeCompile; // clone() では引きつがれない
    c.transparent = true;
    c.opacity = m.opacity * opacity;
    c.depthWrite = false;
    faded.set(key, c);
  }
  return faded.get(key);
}

/** object 以下を半透明にする / 元に戻す。 */
export function setFaded(object, on, opacity = 0.16) {
  object.traverse((o) => {
    if (!o.isMesh || o.userData.noFade) return;
    o.userData.solid ??= o.material;
    o.userData.casts ??= o.castShadow;
    const swap = (m) => (on ? fadedMaterial(m, opacity) : m);
    o.material = Array.isArray(o.userData.solid) ? o.userData.solid.map(swap) : swap(o.userData.solid);
    o.castShadow = !on && o.userData.casts;
  });
}
