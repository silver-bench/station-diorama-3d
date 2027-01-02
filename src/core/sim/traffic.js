// 外周の道路を走る、バス・タクシー・車。1車線を一方通行でぐるっと回る。ふみきりでは、電車が通りすぎるまで待つ。

/** 車の長さと速さ。 */
export const CARS = { bus: { length: 5, speed: 3 }, taxi: { length: 2.9, speed: 4 }, car: { length: 2.8, speed: 3.8 } };
const CORNER = 1.6, GAP = 1.3, BUS_WAIT = 5, CROSS = 2.1;

export class TrafficSystem {
  constructor(town, trains, config) {
    Object.assign(this, { town, trains });
    this.lane = config.town.car;
    this.cars = []; // { kind, s（道のり）, v（いまの速さ）, x, z, dx, dz }
    this.refresh();
  }

  /** 道路が変わったら、走る道と車を作り直す。同じ台数なら、いまのところから走り続ける。 */
  refresh() {
    const { town } = this;
    if (this.key === town.key) return;
    this.key = town.key;
    const { width: w, depth: d } = town, e = this.lane;
    // 角を丸めた四角。手前の辺を右へ、右の辺を奥へ、奥の辺を左へ、左の辺を手前へ（左がわ通行）。
    const x0 = -e, x1 = w + e, z0 = -e, z1 = d + e, c = CORNER, arc = (Math.PI / 2) * c;
    this.segments = [];
    const line = (x, z, dx, dz, n) => this.segments.push({ n, at: (t) => ({ x: x + dx * t, z: z + dz * t, dx, dz }) });
    const turn = (cx, cz, a0) => this.segments.push({ n: arc, at: (t) => { const a = a0 - t / c; return { x: cx + Math.cos(a) * c, z: cz + Math.sin(a) * c, dx: Math.sin(a), dz: -Math.cos(a) }; } });
    line(x0 + c, z1, 1, 0, w + e * 2 - c * 2); turn(x1 - c, z1 - c, Math.PI / 2);
    line(x1, z1 - c, 0, -1, d + e * 2 - c * 2); turn(x1 - c, z0 + c, 0);
    line(x1 - c, z0, -1, 0, w + e * 2 - c * 2); turn(x0 + c, z0 + c, -Math.PI / 2);
    line(x0, z0 + c, 0, 1, d + e * 2 - c * 2); turn(x0 + c, z1 - c, Math.PI);
    this.length = this.segments.reduce((s, g) => s + g.n, 0);
    const front = this.segments[0].n, side = this.segments[2].n;
    this.stop = town.plaza ? town.plaza.busStop.x - (x0 + c) : null;
    // ふみきり。右の辺は手前から奥へ、左の辺は奥から手前へ進む。まっすぐ進む LRT もふくむ。
    const rightAt = front + arc, leftAt = front * 2 + side + arc * 3;
    this.crossings = [...town.ground, ...town.trams].flatMap(({ z }) => [
      { z, side: 1, s: rightAt + (z1 - c - (z + 0.5)) }, { z, side: -1, s: leftAt + (z + 0.5 - (z0 + c)) }]);
    const kinds = town.cars;
    if (kinds.length !== this.cars.length || this.cars.some((k) => k.s >= this.length)) this.cars = kinds.map((kind, i) => ({ kind, s: (i * this.length) / kinds.length, v: 0, wait: 0, served: false }));
    this.clearCrossings();
    for (const car of this.cars) this.locate(car);
  }

  /** はじめから ふみきりの中にいる車は、手前まで下げる。 */
  clearCrossings() {
    for (const car of this.cars) for (const c of this.crossings) {
      const half = CARS[car.kind].length / 2;
      if (Math.abs(c.s - car.s) < CROSS + half) car.s = this.wrap(c.s - CROSS - half - 0.3);
    }
    this.cars.sort((a, b) => a.s - b.s);
    for (let i = this.cars.length - 1; i > 0; i--) {
      const limit = this.cars[i].s - this.need(this.cars[i - 1], this.cars[i]);
      if (this.cars[i - 1].s > limit) this.cars[i - 1].s = this.wrap(limit);
    }
  }

  wrap(s) { return ((s % this.length) + this.length) % this.length; }
  need(a, b) { return (CARS[a.kind].length + CARS[b.kind].length) / 2 + GAP; }

  locate(car) {
    let s = car.s;
    for (const g of this.segments) {
      if (s <= g.n) return Object.assign(car, g.at(s));
      s -= g.n;
    }
    return Object.assign(car, this.segments[0].at(0));
  }

  /** 電車が、駅のその側（-1：左 / 1：右）の道路を通っている、またはもうすぐ通るか。 */
  isBusy({ z, side }) {
    const t = this.trains.trains.find((o) => o.f === 0 && o.z === z);
    if (!t) return false;
    if (t.phase === "away") return side < 0 && this.trains.isNear(t);
    const { originX } = this.town.grid, { outer } = this.town.cfg, half = (t.spec.cars * t.spec.carLength) / 2;
    if (side < 0) return t.phase === "arriving" && t.x - half < -originX - 1;
    return (t.phase === "departing" && t.x - half < this.town.width - originX + outer) || (t.phase === "stopped" && (t.closing || t.t > this.trains.cfg.dwell - 2));
  }

  update(dt) {
    const { cars } = this;
    for (const car of cars) {
      const def = CARS[car.kind], half = def.length / 2;
      let room = Infinity;
      for (const o of cars) if (o !== car) room = Math.min(room, this.wrap(o.s - car.s) - this.need(car, o));
      for (const c of this.crossings) {
        const ahead = this.wrap(c.s - car.s) - CROSS - half;
        if (ahead >= -0.01 && ahead < room && ahead < 6 && this.isBusy(c)) room = ahead;
      }
      if (car.kind === "bus" && this.stop !== null) {
        const ahead = this.wrap(this.stop - car.s);
        if (ahead > 8 && ahead < this.length - 8) car.served = false;
        if (!car.served && ahead < 4) {
          room = Math.min(room, ahead);
          if (ahead < 0.15 && (car.wait += dt) > BUS_WAIT) { car.served = true; car.wait = 0; }
        }
      }
      // 前が近いほどゆっくりにして、ぶつかる前に止まる。
      const want = Math.min(def.speed, Math.max(0, room) * 1.6);
      car.v += Math.max(-dt * 9, Math.min(dt * 2.5, want - car.v));
      car.s = this.wrap(car.s + Math.min(Math.max(0, car.v) * dt, Math.max(0, room)));
      this.locate(car);
    }
  }
}
