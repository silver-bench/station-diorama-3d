import * as THREE from "three";
import { COLORS as C, fitText, mat, textureMat } from "./materials.js";
import { ShapeBuilder } from "./shapeBuilder.js";
import { TRACKS } from "./tracks.js";

// 仮モデル。原点は底面中心、正面は +Z。1マス = 1m。
// 動く部品（ドアなど）は full のときだけ含める（アイコンとプレビュー用）。

const tileMat = () => textureMat("tile", 128, 128, (g) => {
  g.fillStyle = "#c9c0b1"; g.fillRect(0, 0, 128, 128);
  for (const [x, y, c] of [[0, 0, "#e6dfd2"], [1, 0, "#ded6c8"], [0, 1, "#dcd4c5"], [1, 1, "#e4ddcf"]]) {
    g.fillStyle = c; g.fillRect(x * 64 + 2, y * 64 + 2, 60, 60);
  }
});

const tactileMat = () => textureMat("tactile", 128, 40, (g) => {
  g.fillStyle = "#e2b443"; g.fillRect(0, 0, 128, 40);
  for (let x = 0; x < 6; x++) for (let y = 0; y < 2; y++) {
    g.fillStyle = "#b98a2c"; g.beginPath(); g.arc(12 + x * 21, 11 + y * 19, 6, 0, 7); g.fill();
    g.fillStyle = "#efd083"; g.beginPath(); g.arc(11 + x * 21, 10 + y * 19, 4, 0, 7); g.fill();
  }
});

export const wheelchairMat = () => textureMat("wheelchair", 128, 128, (g) => {
  g.fillStyle = "#3f74a8"; g.fillRect(0, 0, 128, 128);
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


  fence_rail(b) {
    // 木の手すりと、すきとおった ガラスの板
    b.box(mat(C.steelDark), 0.07, 1.0, 0.07, -0.46, 0, 0.45).box(mat(C.steelDark), 1, 0.07, 0.07, 0, 0.02, 0.45);
    b.box(mat(C.wood), 1, 0.07, 0.11, 0, 0.99, 0.45);
    b.box(mat(C.glass, { opacity: 0.32 }), 0.9, 0.8, 0.025, 0.03, 0.14, 0.45);
  },

  stairs_std(b, { floorHeight: H }) {
    const n = 15, run = 6 / n, rise = H / n;
    for (let i = 0; i < n; i++) {
      const top = (i + 1) * rise, h = Math.min(top, 0.62), z = 3 - (i + 0.5) * run;
      b.box(mat("#d3ccbf"), 1.9, h, run, 0, top - h, z).box(mat(i % 2 ? "#c39468" : "#b98a5e"), 1.86, 0.03, run - 0.02, 0, top - 0.005, z);
      b.box(mat(C.yellow), 1.86, 0.014, 0.06, 0, top + 0.024, z + run / 2 - 0.035);
    }
    for (const x of [-0.95, 0.95]) {
      b.bar(mat(C.wood), 0.05, [x, 1.15, 3], [x, H + 0.95, -2.95], 6).bar(mat(C.steel), 0.025, [x, 0.7, 3], [x, H + 0.5, -2.95], 5);
      for (let i = 0; i <= 5; i++) {
        const z = 2.95 - i * 1.18, y = ((3 - z) / 6) * H;
        b.cyl(mat(C.steelDark), 0.035, 1.05, x, y, z, 6);
      }
    }
  },

  elevator_std(b, { floorHeight: H, floors, full }) {
    const top = (floors.length - 1) * H + 3;
    for (const x of [-0.93, 0.93]) for (const z of [-0.93, 0.93]) b.box(mat(C.green), 0.12, top, 0.12, x, 0, z);
    const glass = mat(C.glass, { opacity: 0.32 });
    b.box(glass, 0.03, top, 1.76, -0.95, 0, 0).box(glass, 0.03, top, 1.76, 0.95, 0, 0).box(glass, 1.76, top, 0.03, 0, 0, -0.95);
    b.box(mat(C.green), 2.06, 0.14, 2.06, 0, top, 0).box(mat(C.steelDark), 0.9, 0.22, 0.9, 0, top + 0.14, -0.2);
    floors.forEach((_, i) => {
      const y = i * H;
      b.box(mat(C.steel), 0.36, 2.2, 0.1, -0.7, y, 0.93).box(mat(C.steel), 0.36, 2.2, 0.1, 0.7, y, 0.93);
      b.box(mat("#eee7da"), 1.76, 0.75, 0.1, 0, y + 2.2, 0.93);
      b.panel(wheelchairMat(), 0.62, 0.62, 0, y + 2.57, 0.99);
      if (i < floors.length - 1) b.box(glass, 1.76, H - 2.95, 0.03, 0, y + 2.95, 0.95);
      b.box(mat(C.steelDark), 1.9, 0.08, 0.06, 0, y - 0.08 + (i ? 0 : 0.08), 0.97);
    });
    if (full) floors.forEach((_, i) => { for (const x of [-0.26, 0.26]) b.box(mat("#d3cec3"), 0.51, 2.2, 0.05, x, i * H, 0.9); });
  },

  ticket_gate(b, { full }) {
    for (const s of [-1, 1]) {
      const x = s * 0.4;
      b.box(mat("#cfcabf"), 0.18, 0.92, 1.8, x, 0, 0).box(mat(C.dark), 0.19, 0.1, 1.82, x, 0, 0);
      b.box(mat("#efe9dd"), 0.2, 0.05, 1.84, x, 0.92, 0);
      for (const z of [-0.62, 0.62]) b.box(mat("#4b86b8", { glow: 0.55 }), 0.17, 0.05, 0.36, x, 0.97, z);
      b.box(mat(C.green, { glow: 0.5 }), 0.1, 0.16, 0.02, x, 0.6, 0.905).box(mat(C.green, { glow: 0.5 }), 0.1, 0.16, 0.02, x, 0.6, -0.905);
      if (full) b.box(mat(C.red), 0.3, 0.34, 0.05, s * 0.16, 0.45, 0);
    }
  },

  // しゅどう かいさつ：木の らっちと 金ぞくの手すり。よこに 駅員さんが立つ。まん中は通れる
  manual_gate(b) {
    const wood = mat(C.wood), dark = mat("#6e4526"), brass = mat("#d9a93a"), steel = mat(C.steel);
    for (const s of [-1, 1]) {
      const x = s * 0.42;
      for (const z of [-0.8, 0, 0.8]) b.box(wood, 0.13, 0.86, 0.13, x, 0, z).box(brass, 0.15, 0.06, 0.15, x, 0.86, z);
      b.box(wood, 0.08, 0.1, 1.6, x, 0.68, 0).box(wood, 0.06, 0.1, 1.6, x, 0.34, 0);
      b.bar(steel, 0.028, [x, 0.98, -0.8], [x, 0.98, 0.8]);
    }
    // 金ぞくの らっち（開いた形）
    b.bar(steel, 0.03, [0.36, 0.72, 0.8], [0.3, 0.72, 0.4]).box(brass, 0.07, 0.1, 0.07, 0.3, 0.67, 0.4);
    // 駅員さん
    const x = -0.42, z = 0.42;
    b.box(mat("#2b3a55"), 0.17, 0.46, 0.13, x, 0, z).box(mat("#33508a"), 0.22, 0.5, 0.17, x, 0.86, z);
    b.box(brass, 0.04, 0.04, 0.01, x + 0.04, 1.18, z + 0.09);
    b.add(mat("#f6c79d"), new THREE.SphereGeometry(0.15, 12, 9), x, 1.52, z);
    b.cyl(mat("#23365e"), 0.16, 0.1, x, 1.61, z, 12).box(dark, 0.2, 0.025, 0.11, x, 1.61, z + 0.15);
    for (const s of [-1, 1]) b.add(mat("#2a2320"), new THREE.SphereGeometry(0.018, 6, 5), x + s * 0.05, 1.52, z + 0.142);
    const sign = textMat("manual", 256, 80, "#7a4a28", "#fff6df", "かいさつ", 54);
    b.box(dark, 0.08, 1.75, 0.08, 0.44, 0, -0.86).panel(sign, 0.6, 0.2, 0.22, 1.72, -0.84).panel(sign, 0.6, 0.2, 0.22, 1.72, -0.88, Math.PI);
  },

  ticket_machine(b) {
    b.box(mat(C.green), 0.9, 1.75, 0.6, 0, 0, -0.12).box(mat(C.dark), 0.92, 0.1, 0.62, 0, 0, -0.12);
    b.panel(textMat("kippu", 256, 72, "#2d6b4f", "#fff", "きっぷ", 52), 0.84, 0.24, 0, 1.58, 0.185);
    b.box(mat("#e8e4d8"), 0.78, 0.72, 0.03, 0, 0.7, 0.18);
    b.panel(textureMat("screen", 128, 96, (g) => {
      g.fillStyle = "#bdf0ff"; g.fillRect(0, 0, 128, 96);
      ["#ff8f6b", "#ffd45c", "#6fd58c", "#6bb5ff", "#c59bff", "#ff9ecb"].forEach((c, i) => { g.fillStyle = c; g.fillRect(8 + (i % 3) * 39, 12 + Math.floor(i / 3) * 40, 33, 32); });
    }, 0.8), 0.48, 0.38, -0.1, 1.16, 0.2);
    b.box(mat(C.dark), 0.12, 0.2, 0.02, 0.27, 1.1, 0.19).box(mat(C.yellow), 0.12, 0.05, 0.02, 0.27, 0.95, 0.19);
    b.box(mat(C.dark), 0.42, 0.13, 0.03, 0, 0.75, 0.19);
  },

  station_exit(b) {
    for (const x of [-0.9, 0.9]) b.box(mat("#fff7e8"), 0.2, 2.35, 0.3, x, 0, 0).box(mat(C.wood), 0.26, 0.22, 0.36, x, 0, 0);
    b.box(mat(C.green), 2.1, 0.62, 0.32, 0, 2.3, 0).box(mat("#b9684a"), 2.3, 0.14, 0.52, 0, 2.92, 0);
    const sign = textMat("exit", 512, 140, "#3a8564", "#fff", "えき いりぐち", 82);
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

  // ばいてん：しまの ひさしと、おかしや しんぶんが ならぶ台
  kiosk_shop(b) {
    b.box(mat("#4a7ba8"), 1.92, 0.82, 0.5, 0, 0, 0.1).box(mat("#f1eadc"), 1.94, 0.06, 0.62, 0, 0.82, 0.12);
    b.box(mat("#e9e0cf"), 1.88, 2.05, 0.1, 0, 0, -0.42);
    for (const x of [-0.89, 0.89]) b.box(mat("#e9e0cf"), 0.08, 1.88, 0.76, x, 0, -0.06);
    b.panel(textureMat("snacks", 224, 96, (g) => {
      g.fillStyle = "#fff6df"; g.fillRect(0, 0, 224, 96);
      const cs = ["#ff7b54", "#ffd23f", "#6cc24a", "#38a3f1", "#e35d9a", "#8d5a34", "#b388eb"];
      for (let r = 0; r < 2; r++) {
        for (let i = 0; i < 9; i++) { g.fillStyle = cs[(i * 3 + r * 2) % 7]; g.fillRect(6 + i * 24, 8 + r * 46, 19, 30); g.fillStyle = "#ffffffaa"; g.fillRect(9 + i * 24, 17 + r * 46, 13, 8); }
        g.fillStyle = "#b98b5a"; g.fillRect(0, 40 + r * 46, 224, 5);
      }
    }, 0.6), 1.7, 0.74, 0, 1.32, -0.36);
    ["#ffffff", "#efd083", "#ff9ecb", "#bdf0ff"].forEach((c, i) => b.box(mat(c), 0.3, 0.12 + (i % 2) * 0.07, 0.3, -0.62 + i * 0.41, 0.88, 0.16));
    for (let i = 0; i < 8; i++) b.add(mat(i % 2 ? "#ffffff" : "#c2564a"), new THREE.BoxGeometry(0.245, 0.05, 0.62), -0.8575 + i * 0.245, 1.96, 0.2, 0.32, 0, 0);
    b.box(mat("#3c6796"), 1.94, 0.4, 0.12, 0, 2.05, -0.1);
    const sign = textMat("kiosk", 256, 52, "#3c6796", "#fff", "ばいてん", 40, null, 0.5);
    b.panel(sign, 1.86, 0.36, 0, 2.25, -0.035).panel(sign, 1.86, 0.36, 0, 2.25, -0.165, Math.PI);
  },

  // えきそば：木の店がまえに、のれんと カウンター。なべから ゆげが出る
  soba_shop(b) {
    b.box(mat("#8a5a34"), 2.84, 2.1, 0.1, 0, 0, -0.9);
    for (const x of [-1.38, 1.38]) b.box(mat("#8a5a34"), 0.1, 2.1, 1.3, x, 0, -0.3);
    for (const x of [-1.38, 1.38]) b.box(mat("#6e4526"), 0.14, 2.1, 0.14, x, 0, 0.38);
    b.box(mat("#a9713f"), 2.66, 0.86, 0.34, 0, 0, 0.26).box(mat("#e7c08a"), 2.84, 0.07, 0.56, 0, 0.86, 0.34);
    b.box(mat("#fff1cf", { glow: 0.35 }), 2.66, 1.1, 0.02, 0, 0.9, -0.84);
    b.cyl(mat(C.steelDark), 0.24, 0.34, -0.85, 0.72, -0.35, 14).cyl(mat("#f3f6f8"), 0.2, 0.03, -0.85, 1.06, -0.35, 14);
    for (const [x, y, r] of [[-0.85, 1.22, 0.1], [-0.78, 1.38, 0.12], [-0.9, 1.56, 0.09]]) b.add(mat("#ffffff", { glow: 0.3 }), new THREE.SphereGeometry(r, 8, 6), x, y, -0.35);
    for (const x of [-0.7, 0.1, 0.9]) {
      b.add(mat("#b9503f"), new THREE.CylinderGeometry(0.15, 0.09, 0.12, 14), x, 0.99, 0.4);
      b.cyl(mat("#f0d9a0"), 0.125, 0.015, x, 1.045, 0.4, 14).cyl(mat("#5fae57"), 0.04, 0.02, x + 0.04, 1.055, 0.42, 8);
    }
    b.add(mat("#4b5560"), new THREE.BoxGeometry(3, 0.08, 1.5), 0, 2.2, -0.16, 0.1, 0, 0);
    const noren = textureMat("noren", 320, 64, (g) => {
      g.fillStyle = "#1d3f78"; g.fillRect(0, 0, 320, 64);
      g.fillStyle = "#0f2a55"; for (const x of [79, 159, 239]) g.fillRect(x, 14, 3, 50);
      g.fillStyle = "#fff"; ["え", "き", "そ", "ば"].forEach((c, i) => fitText(g, c, 40 + i * 80, 34, 70, 44));
    }, 0.45);
    b.panel(noren, 2.7, 0.54, 0, 1.82, 0.56).panel(noren, 2.7, 0.54, 0, 1.82, 0.54, Math.PI);
    b.bar(mat("#6e4526"), 0.03, [-1.45, 2.09, 0.55], [1.45, 2.09, 0.55]);
    b.cyl(mat("#ff6a4d", { glow: 0.45 }), 0.13, 0.32, 1.3, 1.5, 0.62, 12).cyl(mat(C.dark), 0.08, 0.38, 1.3, 1.47, 0.62, 10);
  },

  bench_std(b) {
    const seat = mat("#4a7ba8"), leg = mat(C.steelDark);
    for (const x of [-0.5, 0.5]) {
      b.box(seat, 0.88, 0.08, 0.46, x, 0.42, 0.04);
      b.box(seat, 0.88, 0.46, 0.07, x, 0.56, -0.24);
    }
    b.box(leg, 1.9, 0.06, 0.08, 0, 0.36, 0);
    for (const x of [-0.8, 0.8]) b.box(leg, 0.08, 0.4, 0.44, x, 0, 0.02).box(leg, 0.06, 0.6, 0.05, x, 0.4, -0.29);
  },

  station_sign(b) {
    for (const x of [-0.42, 0.42]) b.cyl(mat(C.steelDark), 0.04, 2.0, x, 0, 0);
    b.box(mat("#f2ecdf"), 0.98, 0.62, 0.08, 0, 1.36, 0);
    const face = textureMat("nameplate", 512, 320, (g) => {
      g.fillStyle = "#fff"; g.fillRect(0, 0, 512, 320);
      g.fillStyle = "#3a8564"; g.fillRect(0, 196, 512, 52);
      g.fillStyle = "#d98a45"; g.fillRect(230, 196, 52, 52);
      g.fillStyle = "#1d2a33"; fitText(g, "うつのみや", 256, 100, 480, 96);
      fitText(g, "◀ おやま　　　おかもと ▶", 256, 284, 480, 34);
    }, 0.3);
    b.panel(face, 0.94, 0.58, 0, 1.67, 0.045).panel(face, 0.94, 0.58, 0, 1.67, -0.045, Math.PI);
  },

  // ---- えきチェックの ごほうび。動かない、かるい形だけで作る ----

  flower_bed(b) {
    b.box(mat("#b5714a"), 1.9, 0.34, 0.86).box(mat("#5d4030"), 1.74, 0.04, 0.7, 0, 0.33, 0);
    const colors = ["#d9808f", "#e3bd55", "#ffffff", "#9a86b8"];
    for (let i = 0; i < 10; i++) {
      const x = -0.76 + (i % 5) * 0.38, z = i < 5 ? 0.17 : -0.17, h = 0.16 + (i * 7 % 4) * 0.05;
      b.add(mat("#6f9b52"), new THREE.ConeGeometry(0.14, h + 0.12, 5), x, 0.4 + h / 2, z).add(mat(colors[(i * 3) % 4]), new THREE.SphereGeometry(0.12, 7, 5), x, 0.5 + h, z);
    }
  },

  led_board(b) {
    for (const x of [-0.82, 0.82]) b.cyl(mat(C.steelDark), 0.05, 1.5, x, 0, 0);
    b.box(mat("#20272e"), 1.92, 0.86, 0.16, 0, 1.4, 0);
    const face = textureMat("led", 384, 160, (g) => {
      g.fillStyle = "#0b0f12"; g.fillRect(0, 0, 384, 160);
      g.fillStyle = "#ffab2e"; fitText(g, "JR　おやま　　 9：15", 192, 42, 350, 34); fitText(g, "JR　くろいそ　 9：30", 192, 88, 350, 34);
      g.fillStyle = "#58e08a"; fitText(g, "まもなく でんしゃが まいります", 192, 132, 350, 24);
    }, 0.7);
    b.panel(face, 1.8, 0.75, 0, 1.83, 0.085).panel(face, 1.8, 0.75, 0, 1.83, -0.085, Math.PI);
  },

  clock_tower(b) {
    b.box(mat("#9c5b3c"), 0.94, 0.4, 0.94).box(mat("#f4e9d4"), 0.6, 2.9, 0.6, 0, 0.4, 0).box(mat("#9c5b3c"), 0.9, 0.9, 0.9, 0, 3.1, 0);
    b.add(mat("#2f7d68"), new THREE.ConeGeometry(0.78, 0.8, 4), 0, 4.4, 0, 0, Math.PI / 4).add(mat(C.yellow), new THREE.SphereGeometry(0.1, 8, 6), 0, 4.84, 0);
    const face = textureMat("clock", 128, 128, (g) => {
      g.fillStyle = "#9c5b3c"; g.fillRect(0, 0, 128, 128);
      g.fillStyle = "#fffdf4"; g.beginPath(); g.arc(64, 64, 58, 0, 7); g.fill();
      g.strokeStyle = g.fillStyle = "#2b3a44"; g.lineCap = "round";
      for (let i = 0; i < 12; i++) { const a = (i * Math.PI) / 6; g.beginPath(); g.arc(64 + Math.sin(a) * 48, 64 - Math.cos(a) * 48, i % 3 ? 2.5 : 5, 0, 7); g.fill(); }
      g.lineWidth = 7; g.beginPath(); g.moveTo(64, 64); g.lineTo(44, 48); g.stroke();
      g.lineWidth = 5; g.beginPath(); g.moveTo(64, 64); g.lineTo(98, 42); g.stroke();
    }, 0.35);
    for (let i = 0; i < 4; i++) { const a = (i * Math.PI) / 2; b.panel(face, 0.8, 0.8, Math.sin(a) * 0.46, 3.55, Math.cos(a) * 0.46, a); }
  },

  /** 大きな ぎょうざ。ひだの ついた かわと、にこにこの顔。 */
  gyoza_statue(b) {
    b.box(mat("#8f8a80"), 1.8, 0.3, 1.8).box(mat("#bdb6a8"), 1.5, 0.4, 1.3, 0, 0.3, 0);
    const skin = mat("#f6deb0"), fold = mat("#e6bf7c"), ink = mat("#3b2a20");
    b.add(skin, new THREE.SphereGeometry(0.85, 16, 10).scale(1, 0.72, 0.46), 0, 1.24, 0);
    for (let i = 0; i < 9; i++) { const a = -1.15 + i * 0.2875; b.add(fold, new THREE.SphereGeometry(0.15, 8, 6).scale(0.8, 1.15, 1.25), Math.sin(a) * 0.86, 1.28 + Math.cos(a) * 0.58, 0, 0, 0, -a); }
    for (const x of [-0.26, 0.26]) b.add(ink, new THREE.SphereGeometry(0.06, 8, 6), x, 1.34, 0.37).add(mat("#f59a8a"), new THREE.SphereGeometry(0.08, 8, 6).scale(1.2, 0.7, 0.5), x * 1.75, 1.18, 0.33);
    b.add(ink, new THREE.TorusGeometry(0.12, 0.028, 6, 10, Math.PI), 0, 1.24, 0.385, 0, 0, Math.PI);
  },

  fountain(b) {
    const stone = mat("#d9d3c6"), water = mat("#84b9c9", { glow: 0.15 }), foam = mat("#e6f8ff", { glow: 0.2 });
    b.cyl(stone, 1.42, 0.42, 0, 0, 0, 24).cyl(water, 1.24, 0.03, 0, 0.42, 0, 24).cyl(stone, 0.2, 1.0, 0, 0.4, 0, 12);
    b.add(stone, new THREE.CylinderGeometry(0.72, 0.3, 0.24, 20), 0, 1.38, 0).cyl(water, 0.62, 0.03, 0, 1.5, 0, 20).cyl(foam, 0.06, 0.7, 0, 1.5, 0, 8).add(foam, new THREE.SphereGeometry(0.17, 8, 6), 0, 2.24, 0);
    for (let i = 0; i < 8; i++) { const a = (i * Math.PI) / 4, x = Math.sin(a), z = Math.cos(a); b.bar(foam, 0.035, [x * 0.7, 1.46, z * 0.7], [x * 0.92, 1.1, z * 0.92], 6).bar(foam, 0.035, [x * 0.92, 1.1, z * 0.92], [x * 1.0, 0.44, z * 1.0], 6); }
  },

  gold_sign(b) {
    const gold = mat("#d9ae48", { glow: 0.18 }), deep = mat("#a97c2c", { glow: 0.1 });
    for (const x of [-0.84, 0.84]) b.cyl(gold, 0.07, 2.2, x, 0, 0).cyl(deep, 0.14, 0.12, x, 0, 0).add(gold, new THREE.SphereGeometry(0.13, 10, 8), x, 2.3, 0);
    b.box(deep, 1.9, 0.94, 0.12, 0, 1.16, 0);
    const face = textureMat("goldplate", 384, 176, (g) => {
      const shine = g.createLinearGradient(0, 0, 384, 176);
      for (const [at, color] of [[0, "#ffe58a"], [0.45, "#f0b92d"], [0.55, "#fff3b8"], [1, "#eab024"]]) shine.addColorStop(at, color);
      g.fillStyle = shine; g.fillRect(0, 0, 384, 176);
      g.strokeStyle = "#9a6a0c"; g.lineWidth = 6; g.strokeRect(8, 8, 368, 160);
      g.fillStyle = "#5a3a04"; fitText(g, "うつのみや", 192, 80, 340, 66);
      fitText(g, "★ えいこうの えき ★", 192, 140, 340, 28);
    }, 0.3);
    b.panel(face, 1.8, 0.84, 0, 1.63, 0.065).panel(face, 1.8, 0.84, 0, 1.63, -0.065, Math.PI);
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
  const b = new ShapeBuilder(), track = TRACKS[part.procedural];
  if (track) track(b, part.size[0], true);
  else (PARTS[part.procedural] ?? fallback)(b, { ...ctx, size: part.size });
  return b.build();
}
