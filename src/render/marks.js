import * as THREE from "three";
import { rotToRadians } from "../core/world/grid.js";
import { canvasTexture, fitText } from "./materials.js";

// プレビューの床に出す、向きのしるし。絵は上が「奥（正面の反対）」、下が「正面」。
// feet：お客さんの立つところ / up：のぼりの向き / edge：点字ブロックと電車の側 / both：両側から通れる / arrow：正面

const round = (g, x, y, w, h, r) => { g.beginPath(); g.roundRect(x, y, w, h, r); };
const poly = (g, pts, fill, line = null, width = 8) => {
  g.beginPath();
  pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
  g.closePath();
  if (line) { g.strokeStyle = line; g.lineWidth = width; g.lineJoin = "round"; g.stroke(); }
  g.fillStyle = fill;
  g.fill();
};

const DRAW = {
  // みどりの立ち位置マットに、あしあと。つま先は、きかいやお店のほう
  feet: { px: [160, 160], size: [0.98, 0.98], draw(g, w) {
    round(g, 6, 6, w - 12, w - 12, 30); g.fillStyle = "rgba(31,190,104,.88)"; g.fill(); g.lineWidth = 9; g.strokeStyle = "#fff"; g.stroke();
    for (const s of [-1, 1]) {
      g.save(); g.translate(w / 2 + s * 27, w / 2); g.rotate(s * 0.1);
      g.fillStyle = "#fff";
      g.beginPath(); g.ellipse(0, -13, 18, 27, 0, 0, 7); g.fill();
      g.beginPath(); g.ellipse(0, 33, 14, 17, 0, 0, 7); g.fill();
      for (let i = 0; i < 4; i++) { g.beginPath(); g.arc(-15 + i * 10 - s * 0, -46 + Math.abs(i - 1.5) * 4, 5.4, 0, 7); g.fill(); }
      g.restore();
    }
  } },
  // 低いほうから高いほうへ、大きな矢印
  up: { px: [160, 640], size: [1.75, 7.0], draw(g, w, h) {
    const c = w / 2;
    poly(g, [[c, 24], [w - 14, 160], [c + 32, 160], [c + 32, 420], [c - 32, 420], [c - 32, 160], [14, 160]], "#ff6a00", "#fff", 16);
    for (const y of [210, 275, 340]) poly(g, [[c, y - 24], [c + 24, y + 6], [c + 24, y + 24], [c, y - 4], [c - 24, y + 24], [c - 24, y + 6]], "#fff");
    round(g, 8, 452, w - 16, 150, 26); g.fillStyle = "#fff"; g.fill(); g.lineWidth = 9; g.strokeStyle = "#ff6a00"; g.stroke();
    g.fillStyle = "#d24e00"; fitText(g, "のぼり", c, 498, w - 34, 50); fitText(g, "↗", c, 560, w - 34, 64);
  } },
  // きいろい点字ブロックの帯と、その先に電車の側の線
  edge: { px: [128, 256], size: [1, 2], shift: 0.5, draw(g, w, h) {
    g.fillStyle = "#ffcc1f"; g.fillRect(0, 62, w, 46);
    g.fillStyle = "#c98a00"; for (let i = 0; i < 4; i++) for (const y of [74, 96]) { g.beginPath(); g.arc(16 + i * 32, y, 7, 0, 7); g.fill(); }
    g.fillStyle = "#fff"; g.fillRect(0, 116, w, 8);
    g.fillStyle = "rgba(47,134,224,.5)"; g.fillRect(0, 132, w, h - 132);
    g.fillStyle = "#1565d8"; g.fillRect(0, 132, w, 13);
    poly(g, [[22, 158], [w - 22, 158], [w / 2, 196]], "#fff");
    fitText(g, "🚃", w / 2, 222, w, 46);
  } },
  both: { px: [128, 512], size: [0.9, 3.6], draw(g, w, h) {
    const c = w / 2;
    poly(g, [[c, 16], [w - 12, 124], [c + 22, 124], [c + 22, h - 124], [w - 12, h - 124], [c, h - 16], [12, h - 124], [c - 22, h - 124], [c - 22, 124], [12, 124]], "#1f8fff", "#fff", 14);
  } },
  arrow: { px: [128, 160], size: [0.95, 1.2], shift: 0.58, draw(g, w, h) {
    const c = w / 2;
    poly(g, [[c - 20, 12], [c + 20, 12], [c + 20, 78], [w - 12, 78], [c, h - 12], [12, 78], [c - 20, 78]], "#ff6a00", "#fff", 14);
  } },
};

const looks = new Map();
/** しるしの形と材質。原点はパーツのまん中（shift の分だけ正面へずらしてある）。 */
function look(kind) {
  if (!looks.has(kind)) {
    const { px, size, shift = 0, draw } = DRAW[kind];
    looks.set(kind, {
      geometry: new THREE.PlaneGeometry(...size).rotateX(-Math.PI / 2).translate(0, 0, shift),
      material: new THREE.MeshBasicMaterial({ map: canvasTexture(...px, draw), side: THREE.DoubleSide, transparent: true, depthTest: false, depthWrite: false, fog: false }),
    });
  }
  return looks.get(kind);
}

const M = new THREE.Matrix4(), V = new THREE.Vector3(), Q = new THREE.Quaternion(), E = new THREE.Euler(0, 0, 0, "YXZ"), S = new THREE.Vector3();

/** 同じ種類のしるしを、1 回でまとめて描く。list は { x, y, z, rot, scale?, pitch? }。 */
export class Marks {
  constructor(parent, max) {
    Object.assign(this, { parent, max, kind: null, list: [], sets: new Map() });
  }

  set(kind, list) {
    this.kind = list.length ? kind : null;
    this.list = list;
    if (kind && !this.sets.has(kind)) {
      const { geometry, material } = look(kind), m = new THREE.InstancedMesh(geometry, material, this.max);
      m.renderOrder = 12;
      m.frustumCulled = false;
      this.parent.add(m);
      this.sets.set(kind, m);
    }
    for (const [k, m] of this.sets) m.visible = k === this.kind;
    this.move(0);
  }

  /** ゆっくり大きくしたり前後にゆらしたりして、目を引く。k は 0〜1。 */
  move(k) {
    const m = this.sets.get(this.kind);
    if (!m) return;
    const { kind } = this, slide = kind === "arrow" ? k * 0.18 : kind === "up" ? k * -0.25 : 0, grow = kind === "feet" ? 0.9 + k * 0.1 : 1;
    m.count = Math.min(this.max, this.list.length);
    for (let i = 0; i < m.count; i++) {
      const { x, y, z, rot, scale = 1, pitch = 0 } = this.list[i];
      Q.setFromEuler(E.set(pitch, rotToRadians(rot), 0));
      V.set(0, 0, slide * scale).applyQuaternion(Q).add(S.set(x, y, z));
      m.setMatrixAt(i, M.compose(V, Q, S.setScalar(scale * grow)));
    }
    m.instanceMatrix.needsUpdate = true;
  }
}

/** パーツ 1 個分のしるしの置き場所。(x, y, z) はパーツのまん中の床。H は 1 階分の高さ（階段だけが使う）。 */
export function markList(part, { x, y, z, rot }, H = 5) {
  const [w, d] = part.size, a = rotToRadians(rot), s = Math.sin(a), c = Math.cos(a);
  /** まん中から、右へ side、正面へ front だけ はなれたところ。 */
  const at = (side, front, more) => ({ x: x + side * c + front * s, y, z: z - side * s + front * c, rot, ...more });
  switch (part.mark) {
    case "feet": return Array.from({ length: w }, (_, i) => at(i - (w - 1) / 2, d / 2 + 0.5));
    case "up": return [at(0, 0, { y: y + H / 2 + 0.35, pitch: Math.atan2(H, d) })];
    case "arrow": return [at(0, part.slot === "object" ? d / 2 - 0.1 : -0.2)];
    case null: return [];
    default: return [at(0, 0)];
  }
}
