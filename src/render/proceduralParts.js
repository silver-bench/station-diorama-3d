import * as THREE from "three";
import { COLORS as C, fitText, mat, textureMat } from "./materials.js";
import { ShapeBuilder } from "./shapeBuilder.js";

// 仮モデル。原点は底面中心、正面は +Z。1マス = 1m。
// 動く部品（ドアなど）は full のときだけ含める（アイコンとプレビュー用）。

const tileMat = () => textureMat("tile", 128, 128, (g) => {
  g.fillStyle = "#c9d0d4"; g.fillRect(0, 0, 128, 128);
  for (const [x, y, c] of [[0, 0, "#edf0f1"], [1, 0, "#e4e8ea"], [0, 1, "#e2e6e8"], [1, 1, "#eceff0"]]) {
    g.fillStyle = c; g.fillRect(x * 64 + 2, y * 64 + 2, 60, 60);
  }
});

const tactileMat = () => textureMat("tactile", 128, 40, (g) => {
  g.fillStyle = "#ffcc1f"; g.fillRect(0, 0, 128, 40);
  for (let x = 0; x < 6; x++) for (let y = 0; y < 2; y++) {
    g.fillStyle = "#d99c00"; g.beginPath(); g.arc(12 + x * 21, 11 + y * 19, 6, 0, 7); g.fill();
    g.fillStyle = "#ffe27a"; g.beginPath(); g.arc(11 + x * 21, 10 + y * 19, 4, 0, 7); g.fill();
  }
});

const wheelchairMat = () => textureMat("wheelchair", 128, 128, (g) => {
  g.fillStyle = "#1c6fd0"; g.fillRect(0, 0, 128, 128);
  g.strokeStyle = g.fillStyle = "#fff"; g.lineWidth = 9; g.lineCap = g.lineJoin = "round";
  g.beginPath(); g.arc(56, 24, 9, 0, 7); g.fill();
  g.beginPath(); g.moveTo(56, 40); g.lineTo(58, 70); g.lineTo(84, 70); g.lineTo(96, 100); g.lineTo(106, 96); g.stroke();
  g.beginPath(); g.moveTo(58, 54); g.lineTo(80, 54); g.stroke();
  g.beginPath(); g.arc(58, 82, 26, 0.35, 4.1); g.stroke();
});

const textMat = (key, w, h, bg, fg, text, size, extra, glow = 0.25) => textureMat(key, w, h, (g) => {
  g.fillStyle = bg; g.fillRect(0, 0, w, h);
  extra?.(g, w, h);
  g.fillStyle = fg; fitText(g, text, w / 2, h / 2, w * 0.9, size);
}, glow);

const PARTS = {
  floor_normal(b) { b.box(tileMat(), 1, 0.2, 1); },

  platform_edge(b) {
    b.box(tileMat(), 1, 0.2, 1);
    b.panelTop(mat(C.white), 1, 0.1, 0, 0.206, 0.44);
    b.panelTop(tactileMat(), 1, 0.3, 0, 0.206, 0.17);
  },

  rail_straight(b, { size }) {
    const len = size[0];
    b.box(mat(C.ballast), len, 0.14, 1);
    for (let i = 0; i < len * 6; i++) {
      const r = (n) => ((Math.sin(i * 12.9 + n * 78.2) * 43758.5) % 1 + 1) % 1;
      b.box(mat(i % 2 ? "#968a7d" : "#bcb1a3"), 0.1 + r(1) * 0.08, 0.05, 0.1 + r(2) * 0.06, (r(3) - 0.5) * (len - 0.2), 0.13, (r(4) - 0.5) * 0.85);
    }
    const n = Math.round(len * 1.5);
    for (let i = 0; i < n; i++) b.box(mat(C.sleeper), 0.24, 0.08, 0.92, -len / 2 + (i + 0.5) * (len / n), 0.14);
    for (const z of [-0.3, 0.3]) b.box(mat("#d5dde3"), len, 0.1, 0.07, 0, 0.22, z);
  },

  fence_rail(b) {
    for (const x of [-0.46, 0.46]) b.cyl(mat(C.steel), 0.035, 1.05, x, 0, 0.45);
    for (const y of [0.55, 1.0]) b.bar(mat(C.steel), 0.03, [-0.5, y, 0.45], [0.5, y, 0.45]);
  },

  stairs_std(b, { floorHeight: H }) {
    const n = 15, run = 6 / n, rise = H / n;
    for (let i = 0; i < n; i++) {
      const top = (i + 1) * rise, h = Math.min(top, 0.62), z = 3 - (i + 0.5) * run;
      b.box(mat(i % 2 ? "#dfe4e7" : "#cfd6da"), 1.9, h, run, 0, top - h, z);
      b.box(mat("#ff9f43"), 1.9, 0.012, 0.07, 0, top, z + run / 2 - 0.035);
    }
    for (const x of [-0.95, 0.95]) {
      for (const h of [0.5, 0.95]) b.bar(mat(C.steel), 0.035, [x, h + 0.2, 3], [x, H + h, -2.95]);
      for (let i = 0; i <= 5; i++) {
        const z = 2.95 - i * 1.18, y = ((3 - z) / 6) * H;
        b.cyl(mat(C.steel), 0.035, 1.05, x, y, z);
      }
    }
  },

  elevator_std(b, { floorHeight: H, floors, full }) {
    const top = (floors.length - 1) * H + 3;
    for (const x of [-0.93, 0.93]) for (const z of [-0.93, 0.93]) b.box(mat(C.steel), 0.12, top, 0.12, x, 0, z);
    const glass = mat(C.glass, { opacity: 0.32 });
    b.box(glass, 0.03, top, 1.76, -0.95, 0, 0).box(glass, 0.03, top, 1.76, 0.95, 0, 0).box(glass, 1.76, top, 0.03, 0, 0, -0.95);
    b.box(mat(C.steelDark), 2, 0.16, 2, 0, top, 0);
    floors.forEach((_, i) => {
      const y = i * H;
      b.box(mat(C.steel), 0.36, 2.2, 0.1, -0.7, y, 0.93).box(mat(C.steel), 0.36, 2.2, 0.1, 0.7, y, 0.93);
      b.box(mat("#eef3f6"), 1.76, 0.75, 0.1, 0, y + 2.2, 0.93);
      b.panel(wheelchairMat(), 0.62, 0.62, 0, y + 2.57, 0.99);
      if (i < floors.length - 1) b.box(glass, 1.76, H - 2.95, 0.03, 0, y + 2.95, 0.95);
      b.box(mat(C.steelDark), 1.9, 0.08, 0.06, 0, y - 0.08 + (i ? 0 : 0.08), 0.97);
    });
    if (full) floors.forEach((_, i) => { for (const x of [-0.26, 0.26]) b.box(mat("#dce4ea"), 0.51, 2.2, 0.05, x, i * H, 0.9); });
  },

  ticket_gate(b, { full }) {
    for (const s of [-1, 1]) {
      const x = s * 0.4;
      b.box(mat("#d7dee3"), 0.18, 0.92, 1.8, x, 0, 0).box(mat(C.dark), 0.19, 0.1, 1.82, x, 0, 0);
      b.box(mat("#f5f8fa"), 0.2, 0.05, 1.84, x, 0.92, 0);
      for (const z of [-0.62, 0.62]) b.box(mat("#1a78e6", { glow: 0.55 }), 0.17, 0.05, 0.36, x, 0.97, z);
      b.box(mat(C.green, { glow: 0.5 }), 0.1, 0.16, 0.02, x, 0.6, 0.905).box(mat(C.green, { glow: 0.5 }), 0.1, 0.16, 0.02, x, 0.6, -0.905);
      if (full) b.box(mat(C.red), 0.3, 0.34, 0.05, s * 0.16, 0.45, 0);
    }
  },

  ticket_machine(b) {
    b.box(mat(C.green), 0.9, 1.75, 0.6, 0, 0, -0.12).box(mat(C.dark), 0.92, 0.1, 0.62, 0, 0, -0.12);
    b.panel(textMat("kippu", 256, 72, "#0c6b3e", "#fff", "きっぷ", 52), 0.84, 0.24, 0, 1.58, 0.185);
    b.box(mat("#eef6f1"), 0.78, 0.72, 0.03, 0, 0.7, 0.18);
    b.panel(textureMat("screen", 128, 96, (g) => {
      g.fillStyle = "#bdf0ff"; g.fillRect(0, 0, 128, 96);
      ["#ff8f6b", "#ffd45c", "#6fd58c", "#6bb5ff", "#c59bff", "#ff9ecb"].forEach((c, i) => { g.fillStyle = c; g.fillRect(8 + (i % 3) * 39, 12 + Math.floor(i / 3) * 40, 33, 32); });
    }, 0.8), 0.48, 0.38, -0.1, 1.16, 0.2);
    b.box(mat(C.dark), 0.12, 0.2, 0.02, 0.27, 1.1, 0.19).box(mat(C.yellow), 0.12, 0.05, 0.02, 0.27, 0.95, 0.19);
    b.box(mat(C.dark), 0.42, 0.13, 0.03, 0, 0.75, 0.19);
  },

  station_exit(b) {
    for (const x of [-0.9, 0.9]) b.box(mat("#fff7e8"), 0.2, 2.35, 0.3, x, 0, 0).box(mat(C.wood), 0.26, 0.22, 0.36, x, 0, 0);
    b.box(mat(C.green), 2.1, 0.62, 0.32, 0, 2.3, 0).box(mat("#e2703a"), 2.3, 0.14, 0.52, 0, 2.92, 0);
    const sign = textMat("exit", 512, 140, "#1f9d61", "#fff", "えき いりぐち", 82);
    b.panel(sign, 1.98, 0.54, 0, 2.61, 0.165).panel(sign, 1.98, 0.54, 0, 2.61, -0.165, Math.PI);
  },

  vending_machine(b) {
    b.box(mat(C.red), 0.9, 1.8, 0.7, 0, 0, -0.08).box(mat(C.dark), 0.86, 0.08, 0.66, 0, -0.0, -0.06);
    b.panel(textureMat("bottles", 192, 200, (g) => {
      g.fillStyle = "#fdfefe"; g.fillRect(0, 0, 192, 200);
      const cs = ["#38a3f1", "#ff7b54", "#6cc24a", "#8d5a34", "#ffd23f", "#e35d9a"];
      for (let r = 0; r < 3; r++) for (let i = 0; i < 6; i++) {
        const x = 14 + i * 29, y = 10 + r * 64;
        g.fillStyle = cs[(i + r * 2) % 6]; g.fillRect(x, y + 10, 20, 38); g.fillRect(x + 6, y, 8, 12);
        g.fillStyle = "#fff"; g.fillRect(x, y + 24, 20, 9);
        g.fillStyle = "#4aa3ff"; g.fillRect(x, y + 51, 20, 6);
      }
    }, 0.75), 0.74, 0.88, 0, 1.24, 0.275);
    b.box(mat(C.dark), 0.56, 0.24, 0.03, -0.06, 0.24, 0.265).box(mat("#9fb0bb"), 0.5, 0.06, 0.05, -0.06, 0.42, 0.27);
    b.box(mat(C.steel), 0.1, 0.22, 0.03, 0.34, 0.5, 0.265);
  },

  bench_std(b) {
    const seat = mat("#2f86e0"), leg = mat(C.steelDark);
    for (const x of [-0.5, 0.5]) {
      b.box(seat, 0.88, 0.08, 0.46, x, 0.42, 0.04);
      b.box(seat, 0.88, 0.46, 0.07, x, 0.56, -0.24);
    }
    b.box(leg, 1.9, 0.06, 0.08, 0, 0.36, 0);
    for (const x of [-0.8, 0.8]) b.box(leg, 0.08, 0.4, 0.44, x, 0, 0.02).box(leg, 0.06, 0.6, 0.05, x, 0.4, -0.29);
  },

  station_sign(b) {
    for (const x of [-0.42, 0.42]) b.cyl(mat(C.steelDark), 0.04, 2.0, x, 0, 0);
    b.box(mat("#f7fafb"), 0.98, 0.62, 0.08, 0, 1.36, 0);
    const face = textureMat("nameplate", 512, 320, (g) => {
      g.fillStyle = "#fff"; g.fillRect(0, 0, 512, 320);
      g.fillStyle = "#1f9d61"; g.fillRect(0, 196, 512, 52);
      g.fillStyle = "#ff8a1f"; g.fillRect(230, 196, 52, 52);
      g.fillStyle = "#1d2a33"; fitText(g, "うつのみや", 256, 100, 480, 96);
      fitText(g, "◀ おやま　　　おかもと ▶", 256, 284, 480, 34);
    }, 0.3);
    b.panel(face, 0.94, 0.58, 0, 1.67, 0.045).panel(face, 0.94, 0.58, 0, 1.67, -0.045, Math.PI);
  },
};

/** 未知のパーツ用の予備。大きさと正面だけは分かるようにする。 */
function fallback(b, { size: [w, d] }) {
  b.box(mat("#c9b6ea"), w * 0.9, 1, d * 0.9).box(mat(C.yellow), w * 0.4, 0.3, 0.05, 0, 0.4, d * 0.45);
}

ShapeBuilder.prototype.panelTop = function (m, w, d, x, y, z) {
  return this.add(m, new THREE.PlaneGeometry(w, d), x, y, z, -Math.PI / 2, 0, 0);
};

export function buildProcedural(part, ctx) {
  const b = new ShapeBuilder();
  (PARTS[part.procedural] ?? fallback)(b, { ...ctx, size: part.size });
  return b.build();
}
