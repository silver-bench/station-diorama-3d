import { NavGraph } from "../world/navGraph.js";
import { frontCells } from "../world/grid.js";
import { ElevatorSystem } from "./elevators.js";
import { PassengerSystem } from "./passengers.js";
import { TrainSystem } from "./trains.js";

const MAX_STEP = 0.05;

/** 駅の運営シミュレーション全体。描画にも DOM にも依存しない。 */
export class Simulation {
  constructor({ map, progress, bus, config, random }) {
    this.map = map;
    this.progress = progress;
    this.bus = bus;
    this.config = config;
    this.nav = new NavGraph(map);
    this.trains = new TrainSystem(map, config, bus);
    this.elevators = new ElevatorSystem(map, config);
    this.passengers = new PassengerSystem({ map, nav: this.nav, trains: this.trains, elevators: this.elevators, progress, bus, config, random });
    this.time = 0;
    bus.on("train:departed", () => {
      if (progress.dayDone) return; // 同時に複数の電車が出たとき
      progress.countTrain();
      if (progress.dayDone) bus.emit("day:end");
    });
  }

  mapChanged() {
    this.nav.rebuild();
    this.trains.refresh();
    this.elevators.refresh();
    this.passengers.onMapChanged();
  }

  /** プリセットへ戻すとき。乗客も電車も最初の状態にする。 */
  restart() {
    this.passengers.clear();
    this.trains.trains = [];
    this.elevators.cars.clear();
    this.mapChanged();
  }

  /** 消せない理由。消せるなら null。電車が走っている行の線路だけは守る。 */
  eraseBlocker(pl) {
    if (this.map.part(pl).behavior === "rail" && this.trains.trains.some((t) => t.f === pl.floor && t.z === pl.z && t.phase !== "away")) return "trainHere";
    return this.map.removeBlocker(pl);
  }

  /** いまの駅でつながっていないところ。師匠の助言に使う。 */
  problems() {
    const out = [];
    if (!this.trains.trains.length) out.push("no_track");
    else if (!this.trains.waitSlots().length) out.push("no_edge");
    if (!this.passengers.exitGoals().length) out.push("no_exit");
    return out;
  }

  /** お客さんが使える置き方になっているか。正面のマスや、つなぐ先の床を調べる。 */
  isUsable(pl) {
    const part = this.map.part(pl);
    if (part.link || part.gate === "ticket") return this.nav.links.some((l) => l.pid === pl.id);
    if (part.effect?.need) return frontCells(part, pl).some((c) => this.map.isWalkable(pl.floor, c.x, c.z));
    return true;
  }

  update(dt) {
    let rest = Math.min(dt, 0.25);
    while (rest > 1e-6) {
      const h = Math.min(rest, MAX_STEP);
      rest -= h;
      this.time += h;
      this.trains.update(h);
      this.elevators.update(h);
      this.passengers.update(h);
    }
  }
}
