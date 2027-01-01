/**
 * 電車。左端から右端まで線路がつながったところごとに 1 編成を走らせる。t.z は線路の中心の行、t.line は路線、t.spec は車両（core/fleet.js）。
 * phase: away → arriving → stopped → departing
 */
export class TrainSystem {
  constructor(map, config, bus, fleet) {
    this.map = map;
    this.fleet = fleet;
    this.cfg = config.train;
    this.bus = bus;
    this.trains = [];
    /** 降車客を出す処理。PassengerSystem が登録する。 */
    this.onAlight = () => {};
    /** 車両が替わって、ドアの場所が変わった。PassengerSystem が登録する。 */
    this.onRefit = () => {};
    /** 次の電車を出してよいか。1日の本数を数える Simulation が登録する。 */
    this.canStart = () => true;
    this.refresh();
  }

  /** 線路の変更を反映する。走っている電車はそのまま残す。 */
  refresh() {
    this.trains = this.map.railRows().map((t, i) => this.trains.find((o) => o.f === t.f && o.z === t.z && o.line === t.line) ?? this.create(t, i));
    for (const t of this.trains) if (t.phase === "away") this.refit(t);
  }

  /** えらんだ車両に替える。電車がいる間は替えず、走り去ってから替わる。 */
  refit(t) {
    const spec = this.fleet.current(t.line), changed = spec !== t.spec;
    t.spec = spec;
    this.locate(t);
    if (changed) this.onRefit(t);
  }

  create({ f, z, line }, i) {
    const t = { key: `${f}:${z}`, f, z, line, spec: this.fleet.current(line), phase: "away", t: 0, wait: this.cfg.firstWait + i * 9, x: -this.cfg.farX, stopX: 0, doorOpen: 0, seats: [], pending: 0, alight: [] };
    this.locate(t);
    return t;
  }

  /** 停車位置とドアの場所を決める。ドアはかならずマスの中心にそろう。 */
  locate(t) {
    const { grid } = this.map;
    const beside = this.map.railHalf + 1; // 線路の中心から、となりのホームの行まで
    const xs = [];
    for (let x = 0; x < grid.width; x++) for (const s of [-1, 1]) if (this.isEdge(t.f, x, t.z + s * beside)) xs.push(grid.worldX(x));
    const { cars, carLength, doorOffsets } = t.spec;
    const half = (cars * carLength) / 2;
    const shift = (half + carLength / 2 + 0.5) % 1; // ドアがマスの中心に来るように、半マスずらすことがある
    const mid = xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0;
    // ドアの前にホームがいちばん多い位置。同じならホームの中央に近いほう（広いマップで、はなれたホームの間に止まらないように）。
    const edges = new Set(xs);
    const doorsAt = (x) => {
      let n = 0;
      for (let car = 0; car < cars; car++) for (const off of doorOffsets) if (edges.has(x - half + carLength * (car + 0.5) + off)) n++;
      return n;
    };
    let best = -Infinity;
    for (let x = Math.ceil(half - grid.originX - shift) + shift; x <= grid.width - grid.originX - half; x++) {
      const score = doorsAt(x) * 1000 - Math.abs(x - mid);
      if (score > best) { best = score; t.stopX = x; }
    }
    t.doors = [];
    for (let car = 0; car < cars; car++) {
      const cx = t.stopX - half + carLength * (car + 0.5);
      for (const off of doorOffsets) {
        const x = grid.cellAt(cx + off, 0).x;
        for (const s of [-1, 1]) {
          const z = t.z + s * beside;
          if (this.isEdge(t.f, x, z)) t.doors.push({ car, x, z, side: s, f: t.f });
        }
      }
    }
  }

  isEdge(f, x, z) {
    const pl = this.map.floorAt(f, x, z);
    return !!pl && !!this.map.part(pl).boarding && this.map.isWalkable(f, x, z);
  }

  /** 電車を待てるマス。ドアの正面とその両どなり。 */
  waitSlots() {
    const out = [];
    for (const train of this.trains) {
      for (const door of train.doors) {
        for (const dx of [0, -1, 1]) {
          if (this.isEdge(door.f, door.x + dx, door.z)) out.push({ f: door.f, x: door.x + dx, z: door.z, train, door });
        }
      }
    }
    return out;
  }

  /** 右へ走り去って見えなくなるところ。広いマップでは、遠くにする。 */
  exitX() { return Math.max(this.cfg.farX, this.map.grid.width - this.map.grid.originX + this.cfg.farX - this.map.grid.originX); }

  get busy() { return this.trains.some((t) => t.phase !== "away"); }

  /** ホームで待つべき時間帯か（もうすぐ来る、または停車中）。 */
  isNear(t) { return t.phase === "arriving" || t.phase === "stopped" || (t.phase === "away" && t.wait < 3); }

  canBoard(t, car) {
    return this.trains.includes(t) && t.phase === "stopped" && t.t >= this.cfg.boardAfter && !t.closing && t.seats[car] > 0;
  }

  update(dt) {
    const c = this.cfg;
    for (const t of this.trains) {
      t.t += dt;
      if (t.phase === "away") {
        t.wait -= dt;
        if (t.wait <= 0 && this.canStart()) {
          this.locate(t);
          t.x = -c.farX;
          this.setPhase(t, "arriving");
          this.bus.emit("train:arriving", { train: t });
        }
      } else if (t.phase === "arriving") {
        const k = Math.min(1, t.t / c.arriveTime);
        t.x = -c.farX + (t.stopX + c.farX) * (1 - (1 - k) ** 2.4);
        if (k === 1) this.openDoors(t);
      } else if (t.phase === "stopped") {
        this.updateStopped(t, dt);
      } else {
        const k = Math.min(1, t.t / c.departTime);
        t.x = t.stopX + (this.exitX() - t.stopX) * k ** 2.4;
        if (k === 1) {
          this.setPhase(t, "away");
          t.wait = c.interval;
          this.refit(t);
          this.bus.emit("train:departed", { train: t });
        }
      }
    }
  }

  setPhase(t, phase) { t.phase = phase; t.t = 0; }

  openDoors(t) {
    const c = this.cfg;
    this.setPhase(t, "stopped");
    this.locate(t);
    t.x = t.stopX;
    t.closing = false;
    t.pending = 0;
    const { cars } = t.spec;
    t.seats = Array(cars).fill(c.perCar);
    t.alight = [];
    for (let car = 0; car < cars; car++) {
      const doors = t.doors.filter((d) => d.car === car);
      for (let i = 0; doors.length && i < c.perCar; i++) t.alight.push({ at: c.doorTime + i * c.alightEvery, door: doors[i % doors.length] });
    }
    this.bus.emit("train:stopped", { train: t });
  }

  updateStopped(t, dt) {
    const c = this.cfg;
    const due = t.alight.filter((a) => a.at <= t.t);
    t.alight = t.alight.filter((a) => a.at > t.t);
    for (const a of due) this.onAlight(t, a.door);
    if (!t.closing && ((t.t >= c.dwell && t.pending <= 0) || t.t >= c.maxDwell)) t.closing = true;
    const target = t.closing || !t.doors.length ? 0 : 1;
    t.doorOpen += Math.sign(target - t.doorOpen) * Math.min(Math.abs(target - t.doorOpen), dt / c.doorTime);
    if (t.closing && t.doorOpen === 0) {
      this.setPhase(t, "departing");
      this.bus.emit("train:departing", { train: t });
    }
  }
}
