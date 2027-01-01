import { NavGraph } from "../world/navGraph.js";
import { frontCells } from "../world/grid.js";
import { Outside } from "../world/outside.js";
import { ElevatorSystem } from "./elevators.js";
import { PassengerSystem } from "./passengers.js";
import { ServiceSystem } from "./service.js";
import { shopRows } from "./shops.js";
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
    this.outside = new Outside(map, config);
    this.trains = new TrainSystem(map, config, bus);
    this.elevators = new ElevatorSystem(map, config);
    this.passengers = new PassengerSystem({ map, nav: this.nav, outside: this.outside, trains: this.trains, elevators: this.elevators, progress, bus, config, random });
    this.service = new ServiceSystem({ passengers: this.passengers, trains: this.trains, progress, nav: this.nav, bus, config, random });
    this.time = 0;
    // 走っている電車も数えて、1日の本数をこえる電車は出さない。最後の電車が出たとき、ほかの電車は残らない。
    this.trains.canStart = () => progress.trains + this.trains.trains.filter((t) => t.phase !== "away").length < config.day.trainsPerDay;
    bus.on("train:departed", () => { if (!progress.dayDone) progress.countTrain(); });
    this.wasOpen = !progress.dayDone; // 営業中に dayDone になった瞬間を見つけるため
  }

  mapChanged() {
    this.nav.rebuild();
    this.outside.refresh();
    this.trains.refresh();
    this.elevators.refresh();
    this.passengers.onMapChanged();
    this.service.checkGoal();
  }

  /** プリセットへ戻すときと、夜・朝になったとき。乗客も電車も最初の状態にする。 */
  restart() {
    this.wasOpen = !this.progress.dayDone;
    this.passengers.clear();
    this.trains.trains = [];
    this.elevators.cars.clear();
    this.mapChanged();
    this.service.begin();
  }

  /** 終電が出たあと。お店の収支をしめる。お客さんも電車もいなくなり、駅は夜になる。 */
  closeDay() {
    this.progress.closeShops(shopRows(this.map, this.progress.sales));
    this.restart();
    this.bus.emit("day:end");
  }

  /** 次の日の朝。 */
  openDay() {
    this.progress.nextDay();
    this.restart();
  }

  /** 昇進で使えるようになった広さを反映する。広がったら true。 */
  syncArea() {
    if (!this.map.expandTo(this.progress.area)) return false;
    this.mapChanged();
    this.bus.emit("area:open");
    return true;
  }

  /** その線路を走る電車。なければ null。 */
  routeTrain(pl) {
    if (this.map.part(pl).behavior !== "rail" || pl.rot % 2) return null;
    return this.trains.trains.find((t) => t.f === pl.floor && t.z === this.map.railCenter(pl)) ?? null;
  }

  /** 電車の通り道の線路か。まとめて消すときは、電車がいなくても守る。 */
  isRouteRail(pl) {
    return this.routeTrain(pl) !== null;
  }

  /** 消せない理由。消せるなら null。電車が走っている行の線路だけは守る。 */
  eraseBlocker(pl) {
    if ((this.routeTrain(pl)?.phase ?? "away") !== "away") return "trainHere";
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
    if (part.behavior === "shop" || part.effect?.need) return frontCells(part, pl).some((c) => this.map.isWalkable(pl.floor, c.x, c.z));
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
      this.service.update();
      // 乗客や電車をたどっている途中で変えないよう、1歩が終わってから反映する。
      this.syncArea();
      if (this.wasOpen && this.progress.dayDone) return this.closeDay();
    }
  }
}
