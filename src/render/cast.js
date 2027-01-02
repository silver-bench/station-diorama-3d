import { HATS, HEAD_Y, body, flat, head, packs, putInto } from "./figure.js";
import * as THREE from "three";

// 絵本の登場人物。駅に立つ人形と、画面の顔アイコンは、どちらもここの形から作る。id は data/characters.json と同じ。

const box = (w, h, d) => new THREE.BoxGeometry(w, h, d);
const SKIN = "#f3c9a2", NAVY = "#2e3a55", GOLD = "#d2a33c", WHITE = "#f4efe6", BROWN = "#4a3226";
const buttons = (put, xs, ys) => { for (const x of xs) for (const y of ys) put(box(0.03, 0.03, 0.02), GOLD, x, y, 0.175); };

const DRAW = {
  player(put) {
    body(put, { skin: SKIN, shirt: "#39628f", pants: "#39628f", sleeve: WHITE, shorts: true, arms: [[0.3, 0.1], [2.3, 0]] });
    head(put, { skin: SKIN, hair: BROWN });
    HATS.cap(put, "#39628f");
    put(box(0.05, 0.16, 0.02), "#b5443c", 0, 0.85, 0.155, -0.12);
    put(box(0.16, 0.22, 0.03), "#b98a56", -0.27, 0.58, 0.1, 0, 0.3, 0);
  },
  socho(put) {
    body(put, { skin: SKIN, shirt: NAVY, pants: NAVY, shoes: "#2b2a2e", arms: [[0.3, 0.1], [0.75, 0.2]] });
    head(put, { skin: SKIN, hair: "#e9e6df" });
    HATS.cap(put, NAVY, GOLD);
    put(flat(new THREE.IcosahedronGeometry(0.2, 0).scale(1, 0.85, 0.7)), "#f1eee8", 0, HEAD_Y - 0.19, 0.1);
    for (const s of [-1, 1]) { put(box(0.13, 0.05, 0.05), "#f7f4ee", s * 0.06, HEAD_Y - 0.065, 0.262, 0, 0, s * -0.25); put(box(0.09, 0.025, 0.03), "#f1eee8", s * 0.1, HEAD_Y + 0.07, 0.25); }
    put(box(0.1, 0.13, 0.02), WHITE, 0, 0.9, 0.135, -0.1);
    buttons(put, [-0.07, 0.07], [0.6, 0.72]);
    // 出発の みどりの旗
    put(box(0.025, 0.5, 0.025), "#8d633f", 0.42, 0.72, 0.08);
    put(box(0.24, 0.17, 0.015), "#4c9162", 0.55, 0.87, 0.08);
  },
  kiriko(put) {
    body(put, { skin: SKIN, shirt: NAVY, pants: NAVY, sleeve: "#a9c4da", skirt: true, shoes: "#2b2a2e", arms: [[0.9, 0.5], [0.25, 0.1]] });
    head(put, { skin: SKIN, hair: BROWN });
    put(flat(new THREE.IcosahedronGeometry(0.11, 0)), BROWN, 0, HEAD_Y - 0.13, -0.25);
    HATS.brim(put, NAVY);
    put(box(0.12, 0.1, 0.02), "#c9dcea", 0, 0.91, 0.14, -0.1);
    put(box(0.14, 0.13, 0.07), "#7a4b33", 0.22, 0.52, 0.06);
  },
  ume(put) {
    body(put, { skin: SKIN, shirt: "#c9a673", pants: "#a5645a", skirt: true, arms: [[0.45, 0.8], [0.45, 0.8]] });
    head(put, { skin: SKIN, hair: "#a3a19d", smile: true });
    HATS.scarf(put, WHITE);
    put(box(0.25, 0.42, 0.03), WHITE, 0, 0.56, 0.18, -0.1);
  },
  tokotoko(put) {
    body(put, { skin: SKIN, shirt: "#7b8450", pants: "#45595c", shoes: "#80573a", arms: [[0.3, 0.1], [0.8, 0.7]] });
    head(put, { skin: SKIN, hair: BROWN });
    HATS.knit(put, "#dba73b");
    packs.rucksack(put, "#80603f");
    put(box(0.15, 0.1, 0.07), "#54585c", 0, 0.72, 0.19);
  },
  kodomo(put) {
    body(put, { skin: SKIN, shirt: "#f0e3c8", pants: "#8b6f50", shorts: true, shoes: "#5b86a8", arms: [[2, 0.2], [0.3, 0.1]] });
    for (const y of [0.56, 0.68, 0.8]) put(new THREE.CylinderGeometry(0.19 - (y - 0.5) * 0.11, 0.193 - (y - 0.5) * 0.11, 0.035, 7, 1, true), "#d0a04e", 0, y, 0);
    head(put, { skin: SKIN, hair: BROWN });
    HATS.school(put, "#ecc544");
    packs.school(put, "#ab3a38");
  },
};
/** 人形の背たけ。 */
const SIZE = { player: 0.86, socho: 1.12, kiriko: 1.04, ume: 0.96, tokotoko: 1.05, kodomo: 0.8 };
export const CAST = Object.keys(DRAW);

/** ShapeBuilder に、その人を書きこむ。at は { x, y, z, ry, scale }。same なら、背たけを みんな同じにする（顔の絵用）。 */
export function drawCast(b, id, at = {}) { DRAW[id](putInto(b, { ...at, scale: at.same ? 1 : SIZE[id] * (at.scale ?? 1) })); return b; }
