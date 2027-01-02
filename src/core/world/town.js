// 駅のまわりの街。場所は、駅の広さ・階級・線路から自動で決まり、セーブには入れない。
// 駅のふちからの距離で 3つの帯に分け、外階段・道路・建物がぶつからないようにする（数字は config.js の town）。
//   内帯：歩道（core/world/outside.js） / 中帯：道路・ロータリー・LRT の併用軌道 / 外帯：建物
// 座標はマスの番号と同じ単位で、駅の左上が (0, 0)。四角は { x, z, w, d }。
import { tramTurn } from "./linePath.js";

export const overlaps = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.z < b.z + b.d && b.z < a.z + a.d;

/** 場所ごとに決まった、でたらめな数（0〜1）。昇進しても、同じ場所には同じ建物が育つ。 */
function hash(...n) {
  let h = 2166136261;
  for (const v of n) { h = Math.imul(h ^ (v + 1013), 16777619); h ^= h >>> 13; }
  h = Math.imul(h ^ (h >>> 15), 2246822519);
  return ((h ^ (h >>> 14)) >>> 0) / 4294967296;
}

const LOT = 5.2, PITCH_X = 6.4, PITCH_Z = 8, FIRST = 10.6;
/** 建物の種類ごとの [横, 奥行]、1階分の高さ、階数の範囲。 */
export const BUILDINGS = {
  house: { size: [3, 2.6], storey: 2.2, floors: [1, 1], roof: 1.4 },
  shop: { size: [4.2, 3.4], storey: 1.9, floors: [1, 2], roof: 0.3 },
  flat: { size: [4.8, 3.4], storey: 1.5, floors: [3, 6], roof: 0.5 },
  office: { size: [4.4, 4.2], storey: 1.7, floors: [4, 8], roof: 0.8 },
  hotel: { size: [5, 4], storey: 1.6, floors: [8, 11], roof: 1.4 },
};
export const buildingHeight = (b) => BUILDINGS[b.kind].storey * b.floors + BUILDINGS[b.kind].roof;

/** 街の育ち方。階級ごとの、建物の出る割合（駅に近い列ほど先に育つ）と種類。 */
const STAGES = [
  { fill: [0.3, 0.3, 0.28, 0.25, 0.2], kinds: { house: 1 } },
  { fill: [0.7, 0.45, 0.35, 0.3, 0.25], kinds: { shop: 0.55, house: 0.45 } },
  { fill: [0.85, 0.7, 0.5, 0.4, 0.3], kinds: { shop: 0.3, flat: 0.35, office: 0.15, house: 0.2 } },
  { fill: [0.95, 0.85, 0.7, 0.55, 0.4], kinds: { shop: 0.15, flat: 0.3, office: 0.35, hotel: 0.12, house: 0.08 } },
  { fill: [1, 1, 0.95, 0.9, 0.8], kinds: { shop: 0.1, flat: 0.27, office: 0.38, hotel: 0.22, house: 0.03 } },
];
/** 走る車。階級が上がるほど増える。 */
const CARS = [[], ["bus", "taxi", "car"], ["bus", "taxi", "car", "car", "taxi"], ["bus", "taxi", "car", "bus", "car", "taxi", "car"], ["bus", "taxi", "car", "bus", "car", "taxi", "car", "bus", "car", "car"]];

/**
 * stage：育ち具合（階級の番号）/ hasRoad：外周の道路があるか / roads：道路の四角 / trams：LRT の曲がり方 { z, turn, over（道路の上で横切る線路の中心の z） }
 * corridors：線路・高架・併用軌道が通るので、建物を建てない四角 / lots：建物 { kind, x, z, w, d, rot, floors, tone } / trees / lamps / legs：高架の柱
 */
export class Town {
  /** turnMode は、プレイヤーがえらんだ LRT の曲がる向き（linePath.js の LRT_TURNS）。 */
  constructor(map, outside, progress, config, turnMode = "auto") {
    Object.assign(this, { map, outside, progress, turnMode });
    this.grid = map.grid;
    this.cfg = config.town;
    this.ranks = config.ranks;
    this.refresh();
  }

  /** 変わったときだけ作り直す。変わったら true。 */
  refresh() {
    const { width, depth } = this.grid, rows = this.map.railRows();
    const key = JSON.stringify([width, depth, this.progress.rank, rows, this.turnMode]);
    if (key === this.key) return false;
    Object.assign(this, { key, width, depth, rows, stage: this.progress.rank });
    this.ground = rows.filter((r) => r.f === 0 && !this.isTram(r));
    this.high = rows.filter((r) => r.f > 0);
    this.trams = rows.filter((r) => r.f === 0 && this.isTram(r)).map((r) => {
      const turn = tramTurn(rows, r.z, this.turnMode);
      return { z: r.z, turn, over: this.ground.filter((o) => turn && (o.z - r.z) * turn > 0).map((o) => o.z + 0.5) };
    });
    this.hasRoad = this.stage >= 1 || this.trams.length > 0;
    this.roads = this.hasRoad ? this.ring(...this.cfg.road) : [];
    this.avenues = this.trams.flatMap((t) => this.avenuesOf(t));
    this.sign = this.planSign();
    this.legs = this.high.flatMap((r) => this.viaductLegs(r));
    this.corridors = this.planCorridors();
    this.plaza = this.hasRoad && this.stage >= 1 ? this.planPlaza() : null;
    this.plant();
    return true;
  }

  isTram(r) { return this.map.catalog.get(r.line)?.track === "tram"; }

  /** 2本の電車の通り道が、駅の外でかさなるか。LRT が、曲がる先にあるほかの線路を横切るとき。 */
  crosses(a, b) {
    const over = (t, o) => { const turn = this.trams.find((r) => r.z === t.z)?.turn; return !!turn && (o.z - t.z) * turn > 0; };
    return a.f === 0 && b.f === 0 && (over(a, b) || over(b, a));
  }

  /** 駅のふちからの距離。中なら 0 より小さい。 */
  distance(x, z) { return Math.max(-x, x - this.width, -z, z - this.depth); }

  /** "station"（駅の中） / "walk"（内帯） / "road"（中帯） / "town"（外帯） */
  zoneOf(x, z) {
    const d = this.distance(x, z);
    return d <= 0 ? "station" : d <= this.cfg.inner ? "walk" : d < this.cfg.outer ? "road" : "town";
  }

  /** 駅のふちから a〜b の距離の、ぐるっと 1 周の帯。かさならない 4つの四角。 */
  ring(a, b) {
    const { width: w, depth: d } = this, t = b - a;
    return [{ x: -b, z: -b, w: w + b * 2, d: t }, { x: -b, z: d + a, w: w + b * 2, d: t }, { x: -b, z: -a, w: t, d: d + a * 2 }, { x: w + a, z: -a, w: t, d: d + a * 2 }];
  }

  /** LRT の併用軌道が通る、外帯のほうの道。 */
  avenuesOf({ z, turn }) {
    const { width, depth } = this, { outer, tram, reach } = this.cfg, half = 2.1;
    if (!turn) return [{ x: -outer - reach, z: z + 0.5 - half, w: reach, d: half * 2 }, { x: width + outer, z: z + 0.5 - half, w: reach, d: half * 2 }];
    return [-tram, width + tram].map((x) => ({ x: x - half, z: turn > 0 ? depth + outer : -outer - reach, w: half * 2, d: reach }));
  }

  planCorridors() {
    const { outer } = this.cfg, far = 200, out = [...this.avenues];
    const both = (z, half) => out.push({ x: -outer - far, z: z + 0.5 - half, w: far, d: half * 2 }, { x: this.width + outer, z: z + 0.5 - half, w: far, d: half * 2 });
    for (const r of this.ground) both(r.z, 2.4);
    for (const r of this.high) both(r.z, 2.6);
    for (const { x, z } of this.legs) out.push({ x: x - 0.6, z: z - 0.6, w: 1.2, d: 1.2 });
    if (this.sign) out.push(this.sign);
    return out;
  }

  /** 「つぎは ここが ひろがる！」の看板の場所。道路があるときは、道路の外に立てる。 */
  planSign() {
    const next = this.ranks[this.stage + 1]?.area;
    if (!next || !this.hasRoad) return null;
    if (next.depth > this.depth) return { x: this.width / 2 - 3, z: this.depth + 9.3, w: 6, d: 0.8 };
    const z = [this.depth - 2, this.depth - 7, this.depth + 3].find((z) => ![...this.ground, ...this.high].some((r) => Math.abs(r.z + 0.5 - z) < 3.4)) ?? this.depth + 3;
    return { x: this.width + 9.3, z, w: 5, d: 0.8 };
  }

  /** 3F の高架の柱。道路・1F の線路・併用軌道をよけ、よけられないところは横へずらして梁（はり）でつなぐ。 */
  viaductLegs({ f, z }) {
    const legs = [], c = z + 0.5;
    const free = (x, lz) => !this.ground.some((r) => Math.abs(r.z + 0.5 - lz) < 2.1) && !this.avenues.some((a) => overlaps(a, { x: x - 0.4, z: lz - 0.4, w: 0.8, d: 0.8 }))
      && !this.trams.some((t) => !t.turn && Math.abs(t.z + 0.5 - lz) < 2.4);
    for (let out = this.cfg.outer + 1; out <= this.cfg.outer + this.cfg.reach; out += 8) {
      for (const x of [-out, this.width + out]) {
        for (const s of [-1, 1]) {
          const off = Array.from({ length: 18 }, (_, i) => 1.1 + i).find((o) => free(x, c + s * o));
          if (off) legs.push({ f, x, z: c + s * off, center: c });
        }
      }
    }
    return legs;
  }

  /** 駅前ロータリー：手前の道路のまん中の島と、バスのりば・タクシーのりば。 */
  planPlaza() {
    const { depth, width } = this, { road, bay } = this.cfg, half = Math.min(7, width / 2 - 3);
    const x = Math.min(width - half - 3, Math.max(half + 3, width * 0.5));
    return {
      island: { x: x - half, z: depth + 6.15, w: half * 2, d: 0.7 },
      busStop: { x: x - 2, z: depth + road[0] - 0.05 },
      taxis: [0, 1, 2].slice(0, this.stage + 1).map((i) => ({ x: x - 3.5 + i * 3.4, z: depth + bay })),
    };
  }

  free(rect, extra = []) { return !this.corridors.some((c) => overlaps(c, rect)) && !extra.some((c) => overlaps(c, rect)); }

  /** 外帯の区画に、建物か木を置く。 */
  plant() {
    const { width, depth } = this, n = Math.round;
    this.lots = [];
    this.trees = [];
    this.lamps = [];
    const lot = (side, i, j, x, z, cap, face) => this.fillLot({ seed: [side, i, j], j, x, z, cap, face });
    // 奥：駅と同じ向きに、まっすぐ並ぶ。いちばん高い建物はここに建つ。
    for (let j = 0; j < 5; j++) for (let i = -6; i * PITCH_X < width + 34; i++) lot(0, i, j, i * PITCH_X + 0.6, -FIRST - LOT - j * PITCH_Z, 99, 0);
    // 左右：手前ほど低くして、駅をかくさない。
    for (let j = 0; j < 4; j++) for (let i = 0; i * PITCH_X - 8 < depth + 2; i++) {
      const z = i * PITCH_X - 8, cap = z < depth * 0.35 ? 12 - j : z < depth * 0.7 ? 7.5 : 4.5;
      lot(1, i, j, -FIRST - LOT - j * PITCH_Z, z, cap, 1);
      lot(2, i, j, width + FIRST + j * PITCH_Z, z, cap, 3);
    }
    // 手前：カメラの前なので、街が大きくなってから、低い建物だけ。
    for (let j = 0; j < 3; j++) for (let i = -6; i * PITCH_X < width + 34; i++) {
      const x = i * PITCH_X + 0.6, near = x > -16 && x < width + 14;
      if (this.stage < 3 && near) continue;
      lot(3, i, j, x, depth + FIRST + j * PITCH_Z, 4.3, 2);
    }
    if (!this.hasRoad) return;
    // 道路の外がわの並木と街灯
    const step = 5.2, e = this.cfg.outer + 0.55;
    const along = (x, z, k) => {
      const r = { x: x - 0.5, z: z - 0.5, w: 1, d: 1 };
      if (!this.free(r)) return;
      if (k % 2) this.lamps.push({ x, z });
      else this.trees.push({ x, z, s: 0.55, tone: n(hash(9, k, n(x)) * 3) });
    };
    for (let k = 0, x = -e + 2; x < width + e; x += step, k++) { along(x, -e, k); along(x, depth + e, k + 1); }
    for (let k = 0, z = -e + 4; z < depth + e - 2; z += step, k++) { along(-e, z, k); along(width + e, z, k); }
  }

  fillLot({ seed, j, x, z, cap, face }) {
    const r = (k) => hash(...seed, k), st = STAGES[this.stage];
    const cell = { x, z, w: LOT, d: LOT };
    if (r(1) < st.fill[j] && this.free(cell)) {
      const fits = Object.entries(st.kinds).filter(([k]) => BUILDINGS[k].storey * BUILDINGS[k].floors[0] + BUILDINGS[k].roof <= cap);
      let pick = r(2) * fits.reduce((s, [, p]) => s + p, 0);
      const [kind] = fits.find(([, p]) => (pick -= p) < 0) ?? fits.at(-1);
      const def = BUILDINGS[kind], turn = face % 2, [w, d] = turn ? [def.size[1], def.size[0]] : def.size;
      const [lo, hi] = def.floors, floors = Math.min(Math.floor((cap - def.roof) / def.storey), lo + Math.floor(r(3) * (hi - lo + 1)));
      this.lots.push({ kind, x: x + (LOT - w) / 2, z: z + (LOT - d) / 2, w, d, rot: face, floors, tone: Math.floor(r(4) * 8) });
      return;
    }
    const count = this.stage >= 3 ? 1 : 1 + Math.floor(r(5) * 2.6);
    for (let i = 0; i < count; i++) {
      const s = 0.75 + r(10 + i) * 0.55, t = { x: x + 1 + r(20 + i) * (LOT - 2), z: z + 1 + r(30 + i) * (LOT - 2) };
      if (this.free({ x: t.x - s, z: t.z - s, w: s * 2, d: s * 2 })) this.trees.push({ ...t, s, tone: Math.floor(r(40 + i) * 4) });
    }
  }

  get cars() { return this.hasRoad ? CARS[Math.max(1, this.stage)] : []; }
}
