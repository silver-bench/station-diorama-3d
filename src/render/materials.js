import * as THREE from "three";

const cache = new Map();

/** 色ごとに使い回す材質。glow を付けると自分で光って見える。 */
export function mat(color, { glow = 0, opacity = 1 } = {}) {
  const key = `${color}|${glow}|${opacity}`;
  if (!cache.has(key)) {
    const m = new THREE.MeshLambertMaterial({ color, transparent: opacity < 1, opacity, depthWrite: opacity >= 1 });
    if (glow) { m.emissive = new THREE.Color(color); m.emissiveIntensity = glow; }
    cache.set(key, m);
  }
  return cache.get(key);
}

export const COLORS = {
  tile: "#e4e8ea", steel: "#c3ccd3", steelDark: "#8b98a3", white: "#ffffff", yellow: "#ffd02e", red: "#e8453c",
  blue: "#2f86e0", green: "#1f9d61", wood: "#c98d4f", dark: "#38434d", ballast: "#a89c8e", sleeper: "#7a5a41", glass: "#a9def5",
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

const texMats = new Map();
export function textureMat(key, w, h, draw, glow = 0) {
  if (!texMats.has(key)) {
    const map = canvasTexture(w, h, draw);
    const m = new THREE.MeshLambertMaterial({ map });
    if (glow) { m.emissive = new THREE.Color("#ffffff"); m.emissiveMap = map; m.emissiveIntensity = glow; }
    texMats.set(key, m);
  }
  return texMats.get(key);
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
    if (!o.isMesh) return;
    o.userData.solid ??= o.material;
    o.userData.casts ??= o.castShadow;
    const swap = (m) => (on ? fadedMaterial(m, opacity) : m);
    o.material = Array.isArray(o.userData.solid) ? o.userData.solid.map(swap) : swap(o.userData.solid);
    o.castShadow = !on && o.userData.casts;
  });
}
