import * as THREE from "three";
import { canvasTexture } from "./materials.js";

export const BADGE_SIZE = 0.042; // カメラから 1m の面での大きさ（画面の高さの約 6%）
const COIN_SIZE = [0.084, 0.028];

const ICONS = { crowd: "💢", stairs: "💦", thirst: "🥤", rest: "🪑", noroute: "❓", thanks: "😊" };

const cache = new Map();
function material(key, w, h, draw) {
  if (!cache.has(key)) cache.set(key, new THREE.SpriteMaterial({ map: canvasTexture(w, h, draw), transparent: true, depthTest: false, sizeAttenuation: false }));
  return cache.get(key);
}

function sprite(mat, w, h) {
  const s = new THREE.Sprite(mat);
  s.center.set(0.5, 0);
  s.scale.set(w, h, 1);
  s.renderOrder = 20;
  return s;
}

/** お客さんの頭の上に出す、アイコンだけの丸いバッジ。画面上でいつも同じ大きさに見える。 */
export function createBadge(kind, scale) {
  const good = kind === "thanks";
  const mat = material(kind, 128, 128, (g) => {
    g.fillStyle = good ? "#fff6c9" : "#ffffff";
    g.strokeStyle = good ? "#ffb52e" : "#4a90d9";
    g.lineWidth = 8;
    g.beginPath(); g.arc(64, 64, 58, 0, Math.PI * 2); g.fill(); g.stroke();
    g.fillStyle = "#26323b"; g.font = "72px sans-serif"; g.textAlign = "center"; g.textBaseline = "middle";
    g.fillText(ICONS[kind], 64, 69);
  });
  return sprite(mat, BADGE_SIZE * scale, BADGE_SIZE * scale);
}

/** 「+10🪙」のように、うかんで消える文字。 */
export function createCoinText(text, scale) {
  const mat = material(`coin|${text}`, 384, 128, (g) => {
    g.lineWidth = 16; g.lineJoin = "round"; g.strokeStyle = "#fff"; g.fillStyle = "#d97800";
    g.font = "bold 88px sans-serif"; g.textAlign = "center"; g.textBaseline = "middle";
    g.strokeText(text, 192, 66); g.fillText(text, 192, 66);
  });
  return sprite(mat, COIN_SIZE[0] * scale, COIN_SIZE[1] * scale);
}
