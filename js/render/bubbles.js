import * as THREE from "three";
import { canvasTexture, fitText } from "./materials.js";

export const BUBBLE_SIZE = [0.168, 0.056];

export const BUBBLE_TEXT = {
  crowd: "💢 こんでるよ〜",
  stairs: "💦 かいだんムリ…",
  thirst: "🥤 のみたいな",
  rest: "🪑 すわりたいな",
  noroute: "❓ みちが ないよ",
  thanks: "😊 ありがとう！",
};

const cache = new Map();
function bubbleMaterial(text, style) {
  const key = `${style}|${text}`;
  if (cache.has(key)) return cache.get(key);
  const tex = canvasTexture(384, 128, (g) => {
    if (style === "coin") {
      g.lineWidth = 14; g.lineJoin = "round"; g.strokeStyle = "#fff"; g.fillStyle = "#d97800";
      g.font = "bold 64px sans-serif"; g.textAlign = "center"; g.textBaseline = "middle";
      g.strokeText(text, 192, 60); g.fillText(text, 192, 60);
      return;
    }
    g.fillStyle = style === "good" ? "#fff6c9" : "#ffffff";
    g.strokeStyle = style === "good" ? "#ffb52e" : "#4a90d9";
    g.lineWidth = 7;
    g.beginPath(); g.roundRect(6, 6, 372, 88, 40); g.fill(); g.stroke();
    g.beginPath(); g.moveTo(174, 91); g.lineTo(192, 120); g.lineTo(210, 91); g.fill();
    g.beginPath(); g.moveTo(172, 95); g.lineTo(192, 121); g.lineTo(212, 95); g.stroke();
    g.fillStyle = "#26323b"; fitText(g, text, 192, 52, 344, 42);
  });
  const m = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false, sizeAttenuation: false });
  cache.set(key, m);
  return m;
}

/** 画面上でいつも同じ大きさに見えるフキダシ。 */
export function createBubble(text, style = "worry") {
  const s = new THREE.Sprite(bubbleMaterial(text, style));
  s.center.set(0.5, 0.05);
  s.scale.set(...BUBBLE_SIZE, 1);
  s.renderOrder = 20;
  return s;
}
