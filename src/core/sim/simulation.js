import { Fleet } from "../fleet.js";
import { KanjiBook } from "../kanji.js";
import { Settings } from "../settings.js";
import { StudyBook } from "../study.js";
import { Tutorial } from "../tutorial.js";
import { NavGraph } from "../world/navGraph.js";
import { frontCells } from "../world/grid.js";
import { Outside } from "../world/outside.js";
import { Town } from "../world/town.js";
import { DrillSystem } from "./drill.js";
import { ElevatorSystem } from "./elevators.js";
import { PassengerSystem } from "./passengers.js";
import { RushSystem } from "./rush.js";
import { ServiceSystem } from "./service.js";
import { StudyLog } from "./studyLog.js";
import { shopRows } from "./shops.js";
import { TrafficSystem } from "./traffic.js";
import { TrainSystem } from "./trains.js";

const MAX_STEP = 0.05;

/** 駅の運営シミュレーション全体。描画にも DOM にも依存しない。fleet（車両）・book（かんじ図鑑）・study（問題パック）・settings・tutorial・log（べんきょうの きろく）は省略できる。 */
export class Simulation {
  constructor({ map, progress, bus, config, random, fleet = new Fleet(null, map.catalog.rails.map((p) => p.id), config.train), book = new KanjiBook(null, config), study = new StudyBook(), settings = new Settings(config), tutorial = new Tutorial(config), log = new StudyLog(config) }) {
    this.map = map;
    this.progress = progress;
    this.bus = bus;
    this.config = config;
    this.fleet = fleet;
    this.book = book;
    this.settings = settings;
    this.study = study;
    this.log = log;
    this.tutorial = tutorial;
    // 3F は昇進で開く。検証モードなどで先に作った駅では、作ったところまで使える。
    map.openTop = () => Math.max(map.usedTop, ...config.floors.filter((f) => progress.canUse(f.unlock)).map((f) => f.level));
    this.nav = new NavGraph(map);
    this.outside = new Outside(map, config);
    this.town = new Town(map, this.outside, progress, config, settings.lrtTurn);
    this.trains = new TrainSystem(map, config, bus, fleet);
    // 走っている電車も数えて、1日の本数をこえる電車は出さない。最後の電車が出たとき、ほかの電車は残らない。
    // チュートリアル中は、練習の1本だけ。
    this.trains.left = () => (tutorial.active ? tutorial.trainsLeft : progress.dayTrains - progress.trains - this.trains.trains.filter((t) => t.phase !== "away").length);
    this.trains.headway = () => config.day.seconds / progress.dayTrains;
    this.trains.crosses = (a, b) => this.town.crosses(a, b);
    this.syncTrains();
    this.traffic = new TrafficSystem(this.town, this.trains, config);
    this.elevators = new ElevatorSystem(map, config);
    this.passengers = new PassengerSystem({ map, nav: this.nav, outside: this.outside, trains: this.trains, elevators: this.elevators, progress, bus, config, random });
    this.passengers.quiet = () => tutorial.active;
    this.service = new ServiceSystem({ passengers: this.passengers, trains: this.trains, progress, nav: this.nav, book, study, settings, log, bus, config, random });
    this.rush = new RushSystem({ trains: this.trains, progress, book, study, settings, log, bus, config, random });
    this.drill = new DrillSystem({ progress, book, study, settings, log, config, random });
    this.service.upper = () => map.openTop() >= 1;
    this.service.practice = () => tutorial.active;
    this.rush.quiet = () => tutorial.active;
    this.time = 0;
    bus.on("train:departed", () => { if (!progress.dayDone && !tutorial.active) progress.countTrain(); });
    this.wasOpen = !progress.dayDone; // 営業中に dayDone になった瞬間を見つけるため
    tutorial.attach(this);
  }

  /** 電車を出す順番の記録と、開通している路線系統の数で決まる本数を、progress と合わせる。 */
  syncTrains() {
    this.trains.served = this.progress.served;
    this.progress.setLines(new Set(this.trains.trains.map((t) => t.line)).size);
  }

  /** えらんだ LRT の曲がる向きを反映する。外を走っている LRT があれば、いなくなってから。変わったら true。 */
  syncTurn() {
    if (this.town.turnMode === this.settings.lrtTurn) return false;
    if (this.trains.trains.some((t) => (t.phase === "arriving" || t.phase === "departing") && this.town.isTram(t))) return false;
    this.town.turnMode = this.settings.lrtTurn;
    this.mapChanged();
    this.bus.emit("town:changed");
    return true;
  }

  mapChanged() {
    this.nav.rebuild();
    this.outside.refresh();
    this.town.refresh();
    this.traffic.refresh();
    this.trains.refresh();
    this.syncTrains();
    this.elevators.refresh();
    this.passengers.onMapChanged();
    this.service.checkGoal();
    this.tutorial.check();
  }

  /** プリセットへ戻すときと、夜・朝になったとき。乗客も電車も最初の状態にする。 */
  restart() {
    this.wasOpen = !this.progress.dayDone;
    this.passengers.clear();
    this.trains.trains = [];
    this.elevators.cars.clear();
    this.mapChanged();
    this.service.begin();
    this.rush.begin();
  }

  /** 漢字の問題に正解した。図鑑に入れ、10字ごとのボーナスを払う。char がなければ null。 */
  learn(char) {
    if (!char) return null;
    const stamp = this.book.collect(char);
    if (stamp.bonus) this.progress.adjustCoins(stamp.bonus);
    return stamp;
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
    this.log.begin();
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

  /** この線路を1つ消すと、電車が来なくなるか。消す前に、たしかめる。 */
  stopsTrain(pl) { return this.isRouteRail(pl); }

  /** 消せない理由。消せるなら null。電車が走っている行の線路だけは守る。 */
  eraseBlocker(pl) {
    if ((this.routeTrain(pl)?.phase ?? "away") !== "away") return "trainHere";
    return this.map.removeBlocker(pl);
  }

  /** いまの駅でつながっていないところ。師匠の助言に使う。 */
  problems() {
    const out = [], gaps = this.map.brokenRows();
    if (gaps.length) out.push(gaps[0].turned ? "rail_turn" : "rail_gap");
    if (this.map.mixedRows().length) out.push("rail_mixed");
    else if (gaps.length && !this.trains.trains.length) { /* 上の rail_gap が、同じことをくわしく伝える */ }
    else if (!this.trains.trains.length) out.push("no_track");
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
      if (this.tutorial.active) this.tutorial.update(); // 接客イベントとラッシュは、終わってから
      else {
        this.service.update();
        this.rush.update(h);
      }
      this.traffic.update(h);
      // 乗客や電車をたどっている途中で変えないよう、1歩が終わってから反映する。
      this.syncArea();
      this.syncTurn();
      if (this.wasOpen && this.progress.dayDone) return this.closeDay();
    }
  }
}
