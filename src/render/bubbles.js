import * as THREE from "three";
import { canvasTexture } from "./materials.js";

export const BADGE_SIZE = 0.042; // カメラから 1m の面での大きさ（画面の高さの約 6%）
const COIN_SIZE = [0.084, 0.028];

const ICONS = { crowd: "💢", stairs: "💦", thirst: "🥤", rest: "🪑", noroute: "❓", thanks: "😊", quest: "!" };
const QUEST_SCALE = 1.5; // 「❗」は、見つけやすく押しやすいように大きくする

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
  const good = kind === "thanks", quest = kind === "quest";
  const mat = material(kind, 128, 128, (g) => {
    g.fillStyle = quest ? "#ffdf3d" : good ? "#fff6c9" : "#ffffff";
    g.strokeStyle = quest ? "#e8453c" : good ? "#ffb52e" : "#4a90d9";
    g.lineWidth = 8;
    g.beginPath(); g.arc(64, 64, 58, 0, Math.PI * 2); g.fill(); g.stroke();
    g.fillStyle = "#26323b"; g.font = "72px sans-serif"; g.textAlign = "center"; g.textBaseline = "middle";
    if (quest) { g.fillStyle = "#e0342b"; g.font = "bold 96px sans-serif"; }
    g.fillText(ICONS[kind], 64, 69);
  });
  const size = BADGE_SIZE * scale * (quest ? QUEST_SCALE : 1);
  return sprite(mat, size, size);
}

/** 「+10🪙」のように、うかんで消える文字。 */
export function createCoinText(text, scale) {
  const mat = material(`coin|${text}`, 384, 128, (g) => {
    g.lineWidth = 16; g.lineJoin = "round"; g.strokeStyle = "#fff"; g.fillStyle = "#d97800";
    g.font = "bold 88px sans-serif"; g.textAlign = "center"; g.textBaseline = "middle";
    // 🪙 は、古い機械では文字がないので、丸い絵で描く
    const coin = text.includes("🪙"), label = text.replace("🪙", ""), w = g.measureText(label).width, x = coin ? 192 - 44 : 192;
    g.strokeText(label, x, 66); g.fillText(label, x, 66);
    if (!coin) return;
    const cx = x + w / 2 + 48;
    for (const [r, color] of [[42, "#fff"], [35, "#d48a00"], [29, "#ffce3a"]]) { g.fillStyle = color; g.beginPath(); g.arc(cx, 64, r, 0, Math.PI * 2); g.fill(); }
    g.fillStyle = "#d48a00"; g.fillRect(cx - 5, 48, 10, 32);
  });
  return sprite(mat, COIN_SIZE[0] * scale, COIN_SIZE[1] * scale);
}
