import { placementCenter } from "../world/grid.js";

/** エレベーターのかご。待っている人の階へ動き、乗せて行き先で降ろす。 */
export class ElevatorSystem {
  constructor(map, config) {
    this.map = map;
    this.cfg = config.elevator;
    this.cars = new Map();
    this.refresh();
  }

  refresh() {
    const live = new Set();
    for (const pl of this.map.byBehavior("vertical")) {
      const part = this.map.part(pl);
      if (part.link !== "elevator") continue;
      live.add(pl.id);
      if (!this.cars.has(pl.id)) {
        const c = placementCenter(this.map.grid, part, pl);
        this.cars.set(pl.id, { pid: pl.id, x: c.x, z: c.z, y: this.map.grid.floorY(pl.floor), floor: pl.floor, target: pl.floor, phase: "open", t: 0, door: 0, waiting: [], riders: [] });
      }
    }
    for (const id of this.cars.keys()) if (!live.has(id)) this.cars.delete(id);
  }

  call(pid, p, from, to) {
    const car = this.cars.get(pid);
    if (!car) return false;
    p.ev = { pid, from, to, phase: "wait" };
    car.waiting.push(p);
    return true;
  }

  leave(p) {
    const car = p.ev && this.cars.get(p.ev.pid);
    if (car) {
      car.waiting = car.waiting.filter((q) => q !== p);
      car.riders = car.riders.filter((q) => q !== p);
    }
    p.ev = null;
  }

  update(dt) {
    for (const car of this.cars.values()) {
      if (car.phase === "moving") {
        const goal = this.map.grid.floorY(car.target);
        const d = goal - car.y;
        // 止まる直前はゆっくりにする。
        const v = Math.min(this.cfg.speed, 0.4 + Math.abs(d) * 2.2);
        car.y += Math.sign(d) * Math.min(Math.abs(d), v * dt);
        if (Math.abs(goal - car.y) < 0.005) {
          car.y = goal;
          car.floor = car.target;
          car.phase = "open";
          car.t = 0;
          for (const p of car.riders) if (p.ev.to === car.floor) p.ev.phase = "out";
          car.riders = car.riders.filter((p) => p.ev.to !== car.floor);
        }
        car.door = Math.max(0, car.door - dt * 3);
        continue;
      }

      car.t += dt;
      const here = car.waiting.filter((p) => p.ev.from === car.floor);
      for (const p of here) {
        if (car.riders.length >= this.cfg.capacity) break;
        car.waiting.splice(car.waiting.indexOf(p), 1);
        car.riders.push(p);
        p.ev.phase = "in";
        p.ev.spot = car.riders.length - 1;
        car.t = Math.min(car.t, 0.4);
      }
      const next = car.riders[0]?.ev.to ?? car.waiting[0]?.ev.from ?? null;
      const active = next !== null || car.t < this.cfg.openTime;
      const boarded = car.riders.every((p) => p.ev.phase === "ride");
      const closing = next !== null && next !== car.floor && boarded && car.t >= this.cfg.openTime;
      const target = active && !closing ? 1 : 0;
      car.door += Math.sign(target - car.door) * Math.min(Math.abs(target - car.door), dt * 2.5);
      if (closing && car.door === 0) {
        car.target = next;
        car.phase = "moving";
      }
    }
  }
}
