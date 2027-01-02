import { createAdvisor } from "./core/advisor/advisor.js";
import { recommend } from "./core/advisor/recommend.js";
import { StudyBook, loadPacks } from "./core/study.js";
import { StudyLog } from "./core/sim/studyLog.js";
import { Tutorial } from "./core/tutorial.js";
import { Builder } from "./core/build.js";
import { CONFIG } from "./core/config.js";
import { AudioPlayer } from "./audio/audio.js";
import { EventBus } from "./core/events.js";
import { createReportJudge, MOODS, REPORT_MAX } from "./core/advisor/reportJudge.js";
import { Daily } from "./core/daily.js";
import { Fleet } from "./core/fleet.js";
import { Settings } from "./core/settings.js";
import { KanjiBook } from "./core/kanji.js";
import { SaveStore, VERSION, restoreMap } from "./core/save.js";
import { decodeSave, encodeSave } from "./core/transfer.js";
import { CameraRig } from "./render/cameraRig.js";
import { FacingGuide } from "./render/facingGuide.js";
import { PartLibrary } from "./render/partLibrary.js";
import { GuidePlates, PlacementPreview, StationView } from "./render/stationView.js";
import { AutoQuality, LEVELS } from "./render/quality.js";
import { TIMES, World } from "./render/world.js";
import { Progress } from "./core/sim/progress.js";
import { QUEST_KINDS, baseReward, rewardFor } from "./core/sim/quests.js";
import { Simulation } from "./core/sim/simulation.js";
import { StationCheck } from "./core/sim/stationCheck.js";
import { DebugHud } from "./ui/debugHud.js";
import { PointerInput, hitLevel } from "./ui/input.js";
import { COACH, QUALITIES, QUESTS, REASONS, UNLOCKS } from "./ui/texts.js";
import { setCastIcons } from "./ui/officeCard.js";
import { UI } from "./ui/ui.js";
import { Catalog } from "./core/world/catalog.js";
import { Grid, footprint } from "./core/world/grid.js";
import { StationMap } from "./core/world/stationMap.js";

async function loadJson(path) {
  const res = await fetch(path);
  if (!res.ok) throw new Error(`${path}: ${res.status}`);
  return res.json();
}

/** はじめに えらんでおくパーツ（チュートリアル中は、そのステップのパーツに変わる）。 */
const START_PART = "vending_machine";
/** その日の電車が、あと何本になったら夕方の光にするか。 */
const EVENING = 2;

/** おもに指で さわる機械か。タッチもできる PC は、マウスとして案内する。 */
const byFinger = () => matchMedia("(pointer: coarse)").matches;

function safeStorage() {
  try { return window.localStorage; } catch { return null; }
}

class Game {
  /** usePreset は、新しいゲームを 更地ではなく 出来上がった駅で始める（?preset=1。画面の検証用）。 */
  constructor({ catalogJson, preset, small, lines, trainsJson, kanjiJson, cast, stationJson, usePreset }) {
    this.checker = new StationCheck(stationJson);
    this.preset = preset;
    this.small = small; // おてほんを とばしたときの、1F だけの駅
    this.cast = cast;
    this.study = new StudyBook(); // 中身は、画面が出てから読む（loadStudy）
    this.log = new StudyLog(CONFIG);
    this.usePreset = usePreset;
    this.tutorial = new Tutorial(CONFIG);
    this.catalog = new Catalog(catalogJson);
    this.fleet = new Fleet(trainsJson, this.catalog.rails.map((p) => p.id), CONFIG.train);
    this.book = new KanjiBook(kanjiJson, CONFIG);
    this.settings = new Settings(CONFIG);
    this.bus = new EventBus();
    this.store = new SaveStore(safeStorage());
    this.audio = new AudioPlayer();
    this.advisor = createAdvisor(lines);
    this.judge = createReportJudge(); // 将来の Gemini 版は、ここに渡す
    this.daily = new Daily(CONFIG);
    this.grid = new Grid(CONFIG.map, CONFIG.floors, CONFIG.floorHeight);
    this.map = new StationMap(this.grid, this.catalog);
    this.progress = new Progress(CONFIG, this.bus);
    this.mode = "look";
    this.viewMode = "all";
    this.partId = START_PART;
    this.rot = 0;
    this.turned = false; // いまのパーツを、自分で回したか。回したら、ホームの はし の自動の向き合わせより優先する
    this.running = false;
    this.lastHint = -99;
    this.hints = {};
    this.placedCount = 0;
  }

  async init() {
    const saved = this.store.load();
    if (saved) {
      this.progress.load(saved.progress ?? {});
      this.daily.load(saved.daily);
      this.book.load(saved.kanji);
      this.fleet.load(saved.trains);
      this.settings.load(saved.settings);
      this.tutorial.load(saved.tutorial);
      this.log.load(saved.study);
      if (saved.version < VERSION) this.store.backup();
      this.migrated = restoreMap(this.map, this.progress, saved);
    } else this.newStation();
    this.audio.setMuted(!!saved?.muted);

    this.sim = new Simulation({ map: this.map, progress: this.progress, bus: this.bus, config: CONFIG, fleet: this.fleet, book: this.book, study: this.study, settings: this.settings, tutorial: this.tutorial, log: this.log });
    this.builder = new Builder({ map: this.map, progress: this.progress });
    const canvas = document.getElementById("view");
    const maxArea = CONFIG.ranks.at(-1).area;
    this.world = new World(canvas, this.grid, maxArea);
    const { renderer, scene } = this.world;
    this.renderer = renderer;
    this.scene = scene;
    this.library = new PartLibrary(this.catalog, CONFIG);
    await this.library.load();
    const icons = this.library.makeIcons(renderer);
    setCastIcons(this.library.makeCastIcons(renderer));
    this.trainIcons = this.library.makeTrainIcons(renderer, this.fleet.trains);
    this.guide = new FacingGuide(renderer, this.library, document.getElementById("facingView"));

    this.rig = new CameraRig(canvas, this.grid, CONFIG.passenger.eyeHeight, scene.fog, () => Math.max(1, this.map.usedTop));
    this.view = new StationView(scene, this.map, this.library, this.sim, CONFIG, this.rig.camera, this.world);
    this.preview = new PlacementPreview(scene, this.map, this.library, maxArea);
    this.guidePlates = new GuidePlates(scene, this.grid, 128);
    this.gridLines = this.world.lines;
    this.ui = new UI(CONFIG, {
      mode: (m) => { this.audio.play("tap"); this.setMode(m, true); },
      book: () => this.openBook(),
      trains: () => this.openTrainsButton(),
      office: () => this.openOffice(),
      drill: () => this.openDrill(),
      coachNext: () => this.coachNext(),
      coachSkip: () => this.skipTutorial(),
      view: (v) => { this.audio.play("tap"); this.setView(v); },
      part: (id) => this.selectPart(id),
      rotate: () => this.rotate(),
      undo: () => this.undo(),
      eye: () => this.enterEye(),
      eyeBack: () => this.leaveEye(),
      mute: () => this.toggleMute(),
      menu: () => this.openMenu(),
      daily: () => this.openDaily(),
      finish: () => this.finishWork(),
      rush: () => this.openRush(),
      group: (g) => this.selectGroup(g),
    });
    this.ui.cast = this.cast;
    this.ui.nameOf = (topic) => { const m = this.metaOf(topic); return [m.icon, m.short ?? m.title]; };
    this.ui.buildMenu(this.catalog, icons);
    this.refreshLocks();
    new PointerInput(canvas, this.rig.camera, {
      hover: (ray) => this.hover(ray),
      press: (ray) => this.press(ray),
      drag: (ray, at) => this.drag(ray, at),
      drop: (ray, at) => this.drop(ray, at),
      tap: (ray, at) => this.tap(ray, at),
      leave: () => this.clearPreview(),
    });
    window.addEventListener("keydown", (e) => {
      if (e.target.closest?.("textarea") || this.ui.modalOpen) return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") { e.preventDefault(); this.undo(); }
      else if (e.ctrlKey || e.metaKey) return;
      else if (e.key === "r" || e.key === "R") this.rotate();
      else if (e.key === "Escape") { this.stopTour(); this.clearPreview(); }
    });

    this.bindEvents();
    this.quality = new AutoQuality(navigator.userAgent, (level) => this.applyQuality(level));
    this.quality.choose(this.settings.quality);
    this.watchContext(canvas);
    this.resize();
    window.addEventListener("resize", () => this.resize());
    this.home();
    this.setMode("look");
    this.setView("all");
    this.selectPart(this.partId, true);
    this.ui.setUndo(false);
    this.ui.setProgress(this.progress);
    this.refreshNight(true);
    this.tutorial.resume();
    this.refreshTutorial();
    window.addEventListener("pagehide", () => this.save());
    document.addEventListener("visibilitychange", () => { this.quality.rest(); this.save(); });

    this.lastFrame = performance.now();
    this.renderer.setAnimationLoop((t) => this.safeFrame(t));
    this.ui.ready("きょうの しごとを はじめる！", () => this.start());
  }

  /** 問題パックを読む。読み終わるまでは、漢字の問題が出る。 */
  async loadStudy() { this.study.add(await loadPacks(loadJson)); }

  // ---- 画質と、画面が消えたとき ----

  applyQuality(level) {
    const q = LEVELS[level];
    this.world.setQuality(q);
    this.view.town.fewCars = q.fewCars;
    this.sim.passengers.limit = q.people ?? CONFIG.passenger.max;
    this.resize();
  }

  /** 機械のつごうで絵が消えたら、時間を止めて保存し、もどるのを待つ。5秒もどらなければ、読み直すボタンを出す。 */
  watchContext(canvas) {
    canvas.addEventListener("webglcontextlost", (e) => {
      e.preventDefault();
      this.lost = true;
      this.clearPreview();
      this.save();
      this.ui.setLost("wait");
      this.lostTimer = setTimeout(() => this.ui.setLost("reload"), 5000);
    });
    canvas.addEventListener("webglcontextrestored", () => {
      clearTimeout(this.lostTimer);
      this.lost = false;
      this.quality.rest();
      this.world.frames = 0;
      this.lastFrame = performance.now();
      this.ui.setLost(null);
    });
  }

  /** 1回のまちがいで、ゲームが止まったままにならないようにする。 */
  safeFrame(t) {
    const gone = () => this.lost || this.renderer.getContext().isContextLost();
    if (gone()) { this.lastFrame = t; return; }
    try { this.frame(t); } catch (e) {
      if (gone()) return; // かいている とちゅうで 絵が消えた
      if ((this.errors = (this.errors ?? 0) + 1) <= 3) console.error(e);
    }
  }

  start() {
    this.quality.rest();
    this.audio.unlock();
    // resume() は少し遅れて効くので、最初の音は動き出してから鳴らす。
    setTimeout(() => this.audio.play("start"), 120);
    this.running = true;
    if (this.daily.report?.news) this.ui.news(this.daily.report.news);
    if (this.checkDate() || this.tutorial.active) return;
    if (this.migrated) {
      this.say("rail_wide", {}, true);
      if (this.migrated.refund) this.ui.toast(`かたづけた ぶんの 🪙${this.migrated.refund} が もどったよ`);
      this.save();
    } else this.say(this.progress.dayDone ? "night" : "greet", { rank: this.progress.rankName }, true);
  }

  bindEvents() {
    const { bus, audio, view } = this;
    bus.on("progress", () => { this.ui.setProgress(this.progress); this.refreshSky(); this.requestSave(); });
    bus.on("train:arriving", () => { audio.play("bell"); if (Math.random() < 0.4) this.say("arrive"); });
    bus.on("train:stopped", () => audio.play("door"));
    bus.on("gate:pass", ({ p, coins }) => { audio.play("gate"); view.popup(`+${coins}🪙`, p.pos); });
    bus.on("thanks", ({ p, coins }) => {
      view.showThanks(p);
      audio.play(coins ? "coin" : "happy");
      if (coins) view.popup(`+${coins}🪙`, p.pos);
    });
    bus.on("worry", ({ kind }) => this.say(`hint_${kind}`));
    bus.on("rank:up", async ({ name }) => {
      this.leaveEye();
      audio.play("rank");
      this.refreshLocks();
      await this.ui.rankUp(name, await this.advisor.comment("rank_up", { rank: name }), UNLOCKS[this.progress.rank]);
      this.home(); // 広がった場所が見えるようにする
      this.say("area_open", {}, true);
    });
    bus.on("town:changed", () => this.view.rebuild());
    bus.on("area:open", () => {
      view.rebuild();
      this.clearPreview();
      this.requestSave();
    });
    bus.on("day:end", () => this.endDay());
    bus.on("quest:new", () => { audio.play("quest"); this.say("quest", {}, true); });
    bus.on("goal:done", () => this.say("goal_done", {}, true));
    bus.on("rush:offer", () => { audio.play("quest"); this.ui.setRush(true); this.say("rush", {}, true); });
    bus.on("smiles:full", () => this.say("smiles_full", {}, true));
    bus.on("shop:soldout", () => this.say("sold_out"));
    bus.on("rush:end", () => this.ui.setRush(false));
    bus.on("tutorial:step", ({ id }) => {
      audio.play(id === "finish" ? "rank" : "happy");
      // 電車や お客さんを見るステップでは、カメラのモードにする。
      if (["train", "quest", "finish"].includes(id) && this.mode !== "look") this.setMode("look");
      this.refreshTutorial();
      this.requestSave();
    });
  }

  // ---- チュートリアル ----

  /** 新しいゲームの駅。ふだんは更地でチュートリアルから。?preset=1 なら、出来上がった駅。 */
  newStation() {
    if (this.usePreset) {
      this.tutorial.skip();
      this.map.loadPreset(this.preset);
    } else {
      this.tutorial.start();
      this.map.loadPlacements([]);
    }
  }

  /** 案内の枠、目じるし、押してほしいボタンを、いまのステップに合わせる。 */
  refreshTutorial() {
    const { tutorial, ui } = this;
    this.builder.allowed = tutorial.allowed;
    ui.setOnly(tutorial.allowed);
    if (!tutorial.active) {
      this.guidePlates.set([]);
      return ui.coach(null);
    }
    const guide = tutorial.guide();
    // つぎに使うパーツは、先にえらんでおく。
    if (guide.part && this.partId !== guide.part && this.picked !== guide.id) {
      this.picked = guide.id;
      this.selectPart(guide.part, true);
    }
    // いま使えないパーツを、えらんだままにしない。
    if (!tutorial.allowed.has(this.partId)) this.selectPart([...tutorial.allowed][0], true);
    this.guidePlates.set(guide.cells);
    const touch = byFinger();
    const text = COACH[guide.id].replace("{cam}", touch ? "2ほんゆびで カメラが うごくよ。" : "みぎドラッグで カメラが うごくよ。").replace("{reward}", CONFIG.tutorial.reward);
    const next = guide.id === "hello" ? "つぎへ" : guide.id === "finish" ? "かんりょう！" : null;
    const target = next ? "#coachNext" : !guide.part ? null : this.mode !== "place" ? '#modes [data-mode="place"]' : `#cards [data-part="${guide.part}"]`;
    ui.coach({ ...guide, text, next }, target);
  }

  coachNext() {
    if (!this.running || this.ui.modalOpen) return;
    const { tutorial } = this;
    if (tutorial.id === "hello") {
      this.audio.play("tap");
      tutorial.next();
      return;
    }
    const reward = tutorial.finish();
    if (!reward) return;
    this.afterTutorial();
    this.audio.play("rank");
    this.ui.toast(`🎉 ごほうび 🪙${reward}！ きょうから えきを あけよう`, "good");
    this.say("greet", { rank: this.progress.rankName }, true);
  }

  /** スキップ：置いた分のコインを返して、出来上がった単線の駅にする。 */
  async skipTutorial() {
    if (!this.running || this.ui.modalOpen) return;
    this.audio.play("tap");
    if (!(await this.ui.confirm("おてほんを とばす？", "できあがった えきから はじめるよ。いま おいた ぶんの コインは もどるよ。", "はい、とばす")) || !this.tutorial.active) return;
    this.progress.adjustCoins([...this.map.placements.values()].reduce((sum, pl) => sum + this.refundOf(pl), 0));
    this.tutorial.skip();
    this.clearPreview();
    this.map.loadPreset(this.small);
    this.builder.clearHistory();
    this.sim.restart();
    this.view.rebuild();
    this.afterTutorial();
    this.say("greet", { rank: this.progress.rankName }, true);
  }

  afterTutorial() {
    this.ui.setUndo(this.builder.canUndo);
    this.resetControls();
    this.ui.setProgress(this.progress);
    this.save();
  }

  // ---- えきちょうしつ・こくごドリル ----

  /** 師匠をタップした。いま おすすめの こうじ・きょうの もくひょう・ドリル。開いている間は時間が止まる。 */
  async openOffice() {
    if (!this.running || this.ui.modalOpen || this.tutorial.active) return;
    this.audio.play("tap");
    const { progress, daily } = this, { nextRank } = progress, { smiles } = CONFIG.limits, sum = (o) => Object.values(o).reduce((a, b) => a + b, 0);
    const advice = await this.advisor.comment(progress.dayDone ? "night" : recommend(this.sim), { rank: progress.rankName });
    const choice = await this.ui.office(advice, {
      next: nextRank && { name: nextRank.name, left: nextRank.min - progress.smiles, from: CONFIG.ranks[progress.rank].min, min: nextRank.min, smiles: progress.smiles },
      gained: sum(progress.gained), limit: sum(smiles), goal: progress.goal, bonus: CONFIG.daily.finishBonus + CONFIG.daily.earlyBonus,
      time: { minutes: daily.minutes, limit: CONFIG.daily.early.minutes, ok: daily.finished ? daily.finished.early : daily.canEarly(new Date()), finished: !!daily.finished },
    });
    if (choice === "drill") await this.openDrill();
    if (choice === "station") await this.openStationCheck();
  }

  /** えきチェック。点をつけて、ランクが上がっていたら かざりを使えるようにする。 */
  checkStation() {
    const station = this.checker.check(this.sim);
    if (station.reached.length) {
      this.audio.play("rank");
      this.refreshLocks();
    }
    this.save();
    return station;
  }

  /** えきちょうしつから、いつでも採点してもらえる。 */
  async openStationCheck() {
    const station = this.checkStation();
    if (!station.reached.length) this.audio.play("happy");
    await this.ui.stationCheck(station, await this.advisor.comment(station.reached.length ? "station_up" : station.diff > 0 ? "station_better" : "station_check", { rank: station.name }));
  }

  /** 出題の単位の、絵と名前。 */
  metaOf(topic) { return QUESTS[topic] ?? this.study.packs.get(topic.slice("study:".length)) ?? QUESTS.study; }

  async openDrill() {
    if (!this.running || this.ui.modalOpen || this.tutorial.active) return;
    this.audio.play("tap");
    this.clearPreview();
    const { drill } = this.sim, { log } = this;
    const rows = drill.topics.map((t) => [t, this.metaOf(t).icon, this.metaOf(t).title === QUESTS.kanji.title ? "かんじ" : this.metaOf(t).title, log.topics.get(t)?.ok ?? 0]);
    const [full, half, few] = CONFIG.limits.coins.map((s) => s.upTo);
    const rate = log.solved < full ? `コインは あと ${full - log.solved}もん たっぷり もらえるよ。` : log.solved < half ? "いまは コインが はんぶん もらえるよ。" : log.solved < few ? "いまは コインが すこし もらえるよ。" : "きょうの コインは おしまい。スタンプは ふえるよ！";
    const picked = await this.ui.drillMenu(rows, { weak: log.weak.length, rate });
    if (!picked || !drill.start(picked.topic)) return;
    this.audio.play("tap");
    const result = await this.ui.drill(() => drill.open(), (value) => {
      const r = this.graded(drill.answer(value));
      if (r.done) this.audio.play("rank");
      return r;
    });
    drill.leave();
    this.save();
    await this.cheerKanji();
    if (result) this.say("rush_clear", {}, true);
  }

  /** もうすぐ 7じ30ぷん、または あそんだ時間が もうすぐ 30ぷん。1日に1回ずつ知らせる。 */
  warnTime() {
    const kind = this.tutorial.active ? null : this.daily.warning(new Date()), key = `${this.daily.date}/${kind}`;
    if (!kind || this.warned === key) return;
    this.warned = key;
    this.say(kind, {}, true);
  }

  async openQuality() {
    await this.ui.quality(this.settings.quality, (mode) => {
      if (!this.settings.setQuality(mode)) return false;
      this.quality.choose(mode);
      this.audio.play("tap");
      this.save();
      return true;
    });
  }

  async openBook() {
    if (!this.running || this.ui.modalOpen) return;
    this.audio.play("tap");
    await this.ui.kanji(this.book);
  }

  async openTrainsButton() {
    if (!this.running || this.ui.modalOpen) return;
    this.audio.play("tap");
    await this.openTrains();
  }

  async openStudy() {
    await this.ui.study(this.settings.subject, (mode) => {
      if (!this.settings.setSubject(mode)) return false;
      this.audio.play("tap");
      this.save();
      return true;
    });
  }

  /** 昇進や検証モードで使えるようになったパーツと階を、ボタンに反映する。 */
  refreshLocks() {
    this.ui.setLocks((n) => this.progress.canUse(n), this.progress.testMode ? Infinity : this.progress.station.best, this.map.openTop(), (part) => this.builder.price(part, part.behavior === "rail" ? part.size[0] : 1));
    this.ui.setProgress(this.progress); // コインが足りるかどうかの色も、そろえる
  }

  /** 師匠のひとこと。同じ助言をくり返しすぎないよう間隔をあける。 */
  async say(event, context = {}, force = false) {
    if (this.tutorial.active) return; // チュートリアル中は、案内の枠だけが話す
    const now = this.sim.time;
    if (!force && (now - this.lastHint < 7 || now - (this.hints[event] ?? -99) < 40)) return;
    this.lastHint = now;
    this.hints[event] = now;
    this.ui.say(await this.advisor.comment(event, { rank: this.progress.rankName, ...context, coins: this.progress.coins }));
  }

  /** 終電が出た。レポートを見せて、夜間工事モードにする。 */
  async endDay() {
    this.dayEnding = true; // レポートが出るまでの間も時間を止める
    this.leaveEye();
    this.refreshNight();
    const { stats, day } = this.progress;
    const event = this.progress.closing?.some((r) => r.profit < 0) ? "shop_red" : stats.smiles >= 12 ? "report_great" : stats.smiles > 0 ? "report_good" : "report_start";
    const comment = await this.advisor.comment(event, { ...stats, day });
    this.save();
    await this.ui.lastTrain(this.dayReport(), comment);
    this.dayEnding = false;
    this.say("night", {}, true);
  }

  /** きょうの えきちょうレポートの中身。えきチェックだけは、夜の工事のぶんも入れて採点しなおす。 */
  dayReport() {
    const { day, stats, closing, helped, goal } = this.progress;
    return { day, stats, shops: closing ?? [], helped, goal, finished: this.daily.finished, study: this.log.report(), minutes: this.daily.minutes, station: this.checkStation() };
  }

  // ---- 接客イベント ----

  /** 「❗」のお客さんの相手をする。開いている間は時間が止まる。 */
  async openQuest(p) {
    const quest = this.sim.service.open(p);
    if (!quest) return;
    this.audio.play("tap");
    this.clearPreview();
    const result = await this.ui.quest(quest, p.type, (value) => this.graded(this.sim.service.answer(p, value)));
    if (!result) return;
    this.save();
    await this.cheerKanji();
    if (result.needsElevator) this.say("need_elevator", {}, true);
  }

  /** 答え合わせの音を鳴らす。漢字の問題に正解していたら、図鑑にスタンプを押す。 */
  graded(result) {
    this.audio.play(result.ok ? "happy" : "no");
    if (!result.ok || !result.char) return result;
    const stamp = this.sim.learn(result.char);
    if (stamp.bonus) this.stampBonus = stamp;
    return { ...result, stamp };
  }

  /** 漢字が 10字あつまるごとの、師匠のお祝い。 */
  async cheerKanji() {
    const stamp = this.stampBonus;
    this.stampBonus = null;
    if (!stamp) return;
    this.audio.play("rank");
    await this.ui.kanjiBonus(stamp, await this.advisor.comment(stamp.count === stamp.total ? "kanji_all" : "kanji_bonus", { count: stamp.count }));
  }

  /** LRT の曲がる向き。外を走っている LRT があれば、いなくなってから sim が変える。 */
  chooseTurn(mode) {
    if (!this.settings.setTurn(mode)) return false;
    this.sim.syncTurn();
    this.audio.play("tap");
    this.save();
    return true;
  }

  /** むずかしさをえらぶ画面。開いたままの問題はないので、つぎに開く問題から変わる。 */
  async openLevel() {
    const all = (level) => Object.keys(CONFIG.quest.coins).map((kind) => baseReward(CONFIG, { kind, level, topic: kind === "study" ? "study:" : kind }));
    await this.ui.level(this.settings.level, this.settings.levels, (lv) => [`＋${Math.min(...all(lv))}〜${Math.max(...all(lv))}`, rewardFor(CONFIG.rush.coins, lv)], (lv) => {
      if (!this.settings.setLevel(lv)) return false;
      this.audio.play("tap");
      this.save();
      return true;
    });
  }

  // ---- おしごとラッシュ ----

  /** 画面のはしの「🔔」をおした。3問が終わるか「あとで」まで、時間は止まる。 */
  async openRush() {
    const { rush } = this.sim;
    if (!this.running || this.ui.modalOpen || !rush.open()) return;
    this.audio.play("tap");
    this.clearPreview();
    const result = await this.ui.rush(() => rush.open(), (value) => {
      const r = this.graded(rush.answer(value));
      if (r.done) this.audio.play("rank");
      return r;
    });
    if (!result) rush.leave();
    this.save();
    await this.cheerKanji();
    if (result) this.say("rush_clear", {}, true);
  }

  // ---- でんしゃを かえる ----

  async openTrains() {
    const { fleet } = this, lines = this.catalog.rails.map((p) => ({
      id: p.id, name: p.short, trains: fleet.of(p.id), current: fleet.current(p.id).id, locked: this.progress.canUse(p.unlock) ? null : CONFIG.ranks[p.unlock].name,
      turn: p.track === "tram" ? { current: this.settings.lrtTurn, choose: (mode) => this.chooseTurn(mode) } : null,
    }));
    let changed = false;
    await this.ui.trains(lines, this.trainIcons, (line, id) => {
      if (!fleet.choose(line, id)) return false;
      this.sim.trains.refresh(); // 走っている電車は、走り去ってから替わる
      this.audio.play("bell");
      this.requestSave();
      return (changed = true);
    });
    if (changed) this.say("train_changed", {}, true);
  }

  // ---- かんしょうモード ----

  async openTour() {
    if (!this.running || this.ui.modalOpen || this.rig.subject) return;
    this.audio.play("tap");
    const kind = await this.ui.tourMenu();
    if (!kind) return;
    this.clearPreview();
    this.viewBeforeTour = this.viewMode;
    this.setView("all");
    this.chased = null;
    this.rig.startTour(kind, () => this.chaseTarget());
    this.ui.setTour(kind === "chase" ? "🚃 でんしゃを おいかけるよ" : "🎥 ぐるっと おまかせカメラ");
  }

  stopTour() {
    if (!this.rig.tour) return;
    this.rig.stopTour();
    this.ui.setTour(null);
    this.setView(this.viewBeforeTour);
  }

  /** おいかける相手。走っている電車、いなければ道路のバスや車。見えなくなるまで、同じ電車を追う。 */
  chaseTarget() {
    const trains = this.sim.trains.trains.filter((t) => this.view.inBoard(t));
    if (!trains.includes(this.chased)) this.chased = trains.find((t) => t.phase === "arriving") ?? trains[0] ?? null;
    const f = this.chased?.f ?? 0, view = this.chased && f < this.map.usedTop ? f : "all";
    if (view !== this.viewMode) this.setView(view); // 上の階の床や柱で、電車がかくれないように
    if (this.chased) {
      const p = this.view.trainPoint(this.chased, 0);
      return { ...p, dx: Math.cos(p.yaw), dz: -Math.sin(p.yaw) };
    }
    const car = this.sim.traffic.cars.find((c) => c.kind === "bus");
    return car ? { x: car.x - this.grid.originX, y: -1, z: car.z - this.grid.originZ, dx: car.dx, dz: car.dz } : null;
  }

  /** 空と灯り。きょうの電車が、あと EVENING 本になったら夕方、終電のあとは夜。 */
  refreshSky(instant = false) {
    const { dayDone, trains, dayTrains } = this.progress;
    this.world.setTime(dayDone ? TIMES.night : trains >= dayTrains - EVENING && !this.tutorial.active ? TIMES.dusk : TIMES.day, instant);
  }

  /** 空の色、ボタン、音を、営業中か夜間工事かに合わせる。 */
  refreshNight(instant = false) {
    this.refreshSky(instant);
    this.ui.setNight(this.progress.dayDone, !!this.daily.finished);
  }

  // ---- 1日の区切り ----

  /** リアルの日付が変わっていたら、次の日の朝にする。朝になったら true。 */
  checkDate() {
    const before = this.daily.date;
    const morning = this.daily.sync(new Date());
    if (morning && !this.tutorial.active) this.startDay(morning);
    else if (before !== this.daily.date) this.save();
    return !!morning && !this.tutorial.active;
  }

  async startDay({ bonus, early }) {
    this.leaveEye();
    this.clearPreview();
    this.sim.openDay();
    if (bonus) this.progress.adjustCoins(bonus);
    this.refreshNight();
    this.save();
    this.audio.play(bonus ? "rank" : "start");
    const { finishBonus, earlyBonus } = CONFIG.daily;
    await this.ui.morning(this.progress.day, bonus ? [["じぶんで おわれた ボーナス！", finishBonus], ...(early ? [["7じはん・30ぷん いないに おわれた！", earlyBonus]] : [])] : [],
      await this.advisor.comment(bonus ? "morning_bonus" : "morning"));
  }

  /** 「きょうの しごとを おわる」。 */
  async finishWork() {
    if (!this.running || !this.progress.dayDone) return;
    const { early } = this.daily.finish(new Date());
    this.save();
    this.refreshNight();
    this.audio.play("happy");
    await this.ui.finished(this.dayReport(), await this.advisor.comment(early ? "finish_early" : "finish"));
  }

  // ---- きょうの ほうこく＆しゅくだい ----

  async openDaily() {
    this.audio.play("tap");
    this.checkDate();
    const { daily } = this;
    const pay = (coins) => {
      if (!coins) return;
      this.progress.adjustCoins(coins);
      this.audio.play("coin");
      this.save();
    };
    await this.ui.daily({ claims: CONFIG.daily.claims, claimed: daily.claimed, report: daily.report, reportCoins: CONFIG.daily.reportCoins, moods: MOODS, max: REPORT_MAX }, {
      claim: (id) => {
        const coins = daily.claim(id);
        pay(coins);
        return coins;
      },
      report: async ({ text, mood }) => {
        const result = await this.judge.judge({ text, mood });
        pay(daily.submit({ mood, ...result }));
        this.newsNext = daily.report.news; // 画面の上に流すのは、閉じてから
        return daily.report;
      },
    });
    if (this.newsNext) this.ui.news(this.newsNext);
    this.newsNext = null;
  }

  // ---- ?debug=1 の検証ボタン ----

  debugNight() {
    if (!this.running || this.ui.modalOpen || this.dayEnding || this.progress.dayDone) return;
    this.progress.skipToNight();
    this.sim.closeDay();
    this.ui.setProgress(this.progress);
  }

  debugNextDay() {
    if (!this.running || this.ui.modalOpen || this.dayEnding) return;
    this.startDay(this.daily.nextDay(new Date()));
  }

  /** 6種のイベントを順番に出して、すぐに開く。「あとで」で閉じると、お客さんの頭の上に「❗」が残る。 */
  debugQuest() {
    if (!this.running || this.ui.modalOpen || this.dayEnding) return;
    if (this.progress.dayDone) return this.ui.toast("よるは おきゃくさんが いないよ");
    const topics = [...QUEST_KINDS, ...this.study.topics()];
    this.questIndex = ((this.questIndex ?? -1) + 1) % topics.length;
    const kind = topics[this.questIndex];
    const p = this.sim.service.start(kind, true);
    if (!p) { this.questIndex--; return this.ui.toast("おきゃくさんが くるまで まってね"); }
    const meta = this.metaOf(kind);
    this.ui.toast(`${meta.icon} ${meta.title}`);
    this.openQuest(p);
  }

  debugRush() {
    if (!this.running || this.ui.modalOpen || this.dayEnding) return;
    if (!this.sim.rush.start()) this.ui.toast(this.progress.dayDone ? "よるは おしごとラッシュが ないよ" : "もう ボタンが でているよ");
  }

  // ---- 操作 ----

  /** byUser は、下のボタンで自分で切りかえたとき。「おく」「けす」に入ったら、カメラの動かしかたを知らせる。 */
  setMode(mode, byUser = false) {
    const entered = byUser && mode !== "look" && this.mode !== mode;
    this.mode = mode;
    this.rig.setMode(mode);
    this.ui.setMode(mode);
    this.clearPreview();
    this.updateGrid();
    if (this.tutorial.active) {
      if (mode === "place") this.tutorial.next(); // ごあいさつの間に「おく」を押したら、そのまま線路のステップへ
      return this.refreshTutorial();
    }
    if (entered) this.ui.toast(byFinger() ? "✌️ 2ほんゆびで カメラを うごかせるよ" : "🖱️ みぎドラッグで カメラを うごかせるよ");
  }

  /** 置く・消すの とちゅうの状態を、ぜんぶ はじめにもどす。駅を入れかえたときに呼ぶ。 */
  resetControls() {
    this.picked = null;
    this.placedCount = 0;
    this.ui.setRush(false);
    this.ui.setGroup("all");
    this.leaveEye();
    this.setMode("look"); // 置きかけのプレビューと ドラッグも消える
    this.setView("all");
    this.rot = 0;
    this.selectPart(START_PART, true);
    this.refreshTutorial();
  }

  setView(view) {
    if (view !== "all" && view > this.map.openTop()) return this.refuse("lockedFloor");
    this.viewMode = view;
    this.view.setView(view);
    this.clearPreview();
    this.ui.setView(view);
    this.updateGrid();
  }

  updateGrid() {
    this.gridLines.visible = this.mode === "place";
    this.gridLines.position.y = this.grid.floorY(this.viewMode === "all" ? this.baseLevel : this.viewMode) + 0.03;
  }

  /** 「ぜんぶ」表示で、何もないところに置くときの階。しんかんせんの線路だけは 3F になる。 */
  get baseLevel() { return this.catalog.get(this.partId).floors?.[0] ?? 0; }

  /** パーツバーの しゅるいを かえる。えらんでいるパーツが見えなくなるなら、はじめの1つを えらぶ。 */
  selectGroup(group) {
    this.ui.setGroup(group);
    const shown = (p) => group === "all" || p.group === group;
    if (shown(this.catalog.get(this.partId))) this.audio.play("tap");
    else this.selectPart(this.catalog.parts.find(shown).id);
  }

  selectPart(id, silent = false) {
    this.partId = id;
    const part = this.catalog.get(id), { rotations, behavior } = part;
    // 電車が走れるのは横向きだけなので、線路はいつも横向きから始める。
    if (behavior === "rail" || !rotations.includes(this.rot)) this.rot = rotations[0];
    this.turned = false;
    this.clearPreview();
    this.ui.setPart(id);
    this.guide.setPart(part.facing ? part : null);
    this.showFacing();
    if (!silent) this.audio.play("tap");
    const { viewMode } = this;
    // いま見ている階に置けないパーツなら、置ける階の表示に切りかえる。
    if (part.floors && viewMode !== "all" && !part.floors.includes(viewMode) && part.floors[0] <= this.map.openTop()) this.setView(part.floors[0]);
    else this.updateGrid();
    const lock = !silent && !this.tutorial.active && this.builder.lockOf(part, part.floors?.[0] ?? 0);
    if (lock === "lockedPart" || lock === "lockedStation") this.ui.toast(this.reasonText(lock));
  }

  rotate() {
    if (this.mode !== "place") return;
    const { rotations } = this.catalog.get(this.partId);
    if (rotations.length < 2) return this.ui.toast("これは まわせないよ");
    // 自動で線路を向いているときは、見えている向きから回す。
    const now = this.ui.facing?.rot ?? this.rot;
    this.rot = rotations[(rotations.indexOf(now) + 1) % rotations.length];
    this.turned = true;
    this.showFacing();
    this.audio.play("tap");
    if (this.stroke) this.showStroke();
    else if (this.target) this.showPreview(this.recenter(this.target));
  }

  /** 「いまの むき」のガイド。rot は、プレビューが自動で決めた向き（なければ、選んでいる向き）。 */
  showFacing(rot = this.rot) {
    const { facing, boarding } = this.catalog.get(this.partId);
    this.ui.setFacing(facing && { rot, axis: facing === "axis", auto: !!boarding && !this.turned });
  }

  // ---- 置く ----

  /** 光線の先の、置く場所。「ぜんぶ」表示では、上の階の床があればそちらを優先する。 */
  locate(ray) {
    const part = this.catalog.get(this.partId);
    let level = this.viewMode === "all" ? this.baseLevel : this.viewMode;
    let p = null;
    if (this.viewMode === "all") {
      for (const f of [...this.grid.levels].reverse()) {
        if (part.floors && !part.floors.includes(f)) continue;
        const h = hitLevel(ray, this.grid.floorY(f));
        const c = h && this.grid.cellAt(h.x, h.z);
        if (c && this.map.floorAt(f, c.x, c.z)) { level = f; p = h; break; }
      }
    }
    p ??= hitLevel(ray, this.grid.floorY(level));
    return p && this.recenter({ wx: p.x, wz: p.z, level, floor: this.map.normalizeFloor(part, level) });
  }

  recenter({ wx, wz, level, floor }) {
    const [w, d] = footprint(this.catalog.get(this.partId), this.rot);
    return {
      wx, wz, level, floor, rot: this.rot,
      x: Math.round(wx + this.grid.originX - w / 2),
      z: Math.round(wz + this.grid.originZ - d / 2),
    };
  }

  planAt(t) { return this.builder.single(this.partId, t.floor, t.x, t.z, t.rot, this.turned); }

  showPreview(t) {
    this.target = t;
    const plan = this.planAt(t); // 線路は、近くの線路にそろった位置になる
    this.preview.show(this.catalog.get(this.partId), { ...t, x: plan.x, z: plan.z, rot: plan.rot }, plan, t.level);
    this.showFacing(plan.rot);
  }

  clearPreview() {
    clearTimeout(this.previewTimer);
    this.target = this.anchor = this.stroke = null;
    this.preview.hide();
    this.view.highlight();
    this.ui.setCost(null);
  }

  get canEdit() { return this.running && !this.rig.subject && !this.rig.tour && this.mode !== "look"; }

  hover(ray) {
    if (!this.canEdit) return;
    clearTimeout(this.previewTimer);
    if (this.mode === "place") {
      const t = this.locate(ray);
      if (t) this.showPreview(t);
    } else {
      const pl = this.view.pick(ray);
      if (pl) this.preview.mark(this.map.part(pl), pl); else this.preview.hide();
    }
  }

  /** 押したところを、なぞる範囲の始点として覚える。まとめて置けないパーツでは使わない。 */
  press(ray) {
    this.hover(ray);
    this.stroke = null;
    if (this.canEdit && this.mode === "erase") {
      this.anchor = this.eraseAnchor(ray);
      return;
    }
    this.anchor = this.canEdit && this.mode === "place" && this.catalog.get(this.partId).drag ? this.target : null;
  }

  /** 消す範囲の始点と階。「ぜんぶ」表示では、そのマスに何かがある、いちばん上の階にする。 */
  eraseAnchor(ray) {
    const levels = this.viewMode === "all" ? [...this.grid.levels].reverse() : [this.viewMode];
    for (const level of [...levels, levels.at(-1)]) {
      const h = hitLevel(ray, this.grid.floorY(level));
      const c = h && this.grid.cellAt(h.x, h.z);
      if (c && (this.map.floorAt(level, c.x, c.z) || this.map.objectAt(level, c.x, c.z))) return { wx: h.x, wz: h.z, level };
    }
    const level = levels.at(-1), h = hitLevel(ray, this.grid.floorY(level));
    return h && { wx: h.x, wz: h.z, level };
  }

  drag(ray, at) {
    const a = this.anchor;
    if (!a) return this.hover(ray);
    // 始点と同じ階の高さで調べるので、途中で上の階に重なっても範囲はとばない。
    const h = hitLevel(ray, this.grid.floorY(a.level));
    if (!h) return;
    const from = this.grid.cellAt(a.wx, a.wz), to = this.grid.cellAt(h.x, h.z);
    if (from.x === to.x && from.z === to.z) {
      this.stroke = null;
      this.ui.setCost(null);
      if (this.mode === "place") return this.showPreview(a);
      this.view.highlight();
      return this.hover(ray);
    }
    this.stroke = { from, to, at };
    if (this.mode === "place") this.showStroke();
    else this.showErase();
  }

  // ---- まとめて消す ----

  planErase() {
    return this.builder.eraseStroke(this.anchor.level, this.stroke.from, this.stroke.to, {
      isProtected: (pl) => this.sim.isRouteRail(pl) || !!(this.map.part(pl).behavior === "rail" && this.sim.eraseBlocker(pl)),
      refundOf: (pl) => this.refundOf(pl),
    });
  }

  showErase() {
    const plan = this.planErase();
    this.preview.showErase(plan);
    this.view.highlight(new Set(plan.targets.map((pl) => pl.id)));
    const text = plan.ok ? `🧽 ${plan.targets.length}こ けす${plan.refund ? `（🪙${plan.refund} もどる）` : ""}` : this.reasonText(plan.reason);
    this.ui.setCost({ ...this.stroke.at, ok: false, text });
  }

  async commitErase(plan) {
    this.clearPreview();
    if (!plan.ok) return this.refuse(plan.reason);
    if (plan.confirm) {
      const back = plan.refund ? `（🪙${plan.refund} もどるよ）` : "";
      if (!(await this.ui.confirm(`${plan.targets.length}こ まとめて けす？`, `えらんだ ところを ぜんぶ けすよ${back}。いいかな？`, "はい、けす"))) return;
      if (plan.targets.some((pl) => this.map.placements.get(pl.id) !== pl)) return; // 確認の間に、駅が変わった
    }
    this.builder.eraseAll(plan);
    this.audio.play("erase");
    this.ui.toast(`🧽 ${plan.targets.length}こ まとめて けしたよ${plan.refund ? `（🪙${plan.refund} もどったよ）` : ""}${plan.kept.length ? "。でんしゃの せんろは のこしたよ" : ""}`);
    this.mapChanged();
  }

  planStroke() { return this.builder.stroke(this.partId, this.anchor.floor, this.stroke.from, this.stroke.to, this.rot, this.turned); }

  showStroke() {
    const plan = this.planStroke();
    this.showFacing(plan.units[0]?.rot ?? plan.rot);
    this.preview.showStroke(this.catalog.get(this.partId), plan, this.anchor.level);
    this.ui.setCost({ ...this.stroke.at, ok: plan.ok, text: plan.ok ? (plan.cost ? `🪙${plan.cost}` : "ただ") : this.reasonText(plan.reason) });
  }

  /** 指をはなした。なぞった範囲にまとめて置く。始点のマスに戻っていたら 1 個だけ置く。 */
  drop(ray, at) {
    if (!this.canEdit) return;
    if (this.mode === "erase") {
      if (this.anchor && this.stroke) this.commitErase(this.planErase());
      else this.tap(ray, at); // 少し指がずれただけなら、1つだけ消す
    } else if (this.anchor) this.commit(this.stroke ? this.planStroke() : this.planAt(this.anchor), at);
    else if (at.touch) this.clearPreview();
  }

  tap(ray, at) {
    if (this.rig.tour) return this.stopTour();
    const asking = this.running && !this.rig.subject && !this.ui.modalOpen && this.view.questAt(at.x, at.y);
    if (asking) return this.openQuest(asking); // どのモードでも、「❗」を先に見る
    if (!this.canEdit) return;
    if (this.mode === "place") {
      const t = this.locate(ray);
      if (!t) return;
      this.showPreview(t);
      this.commit(this.planAt(t), at);
    } else {
      const pl = this.view.pick(ray);
      this.clearPreview();
      if (pl) this.erase(pl);
    }
  }

  /** 計画のとおりに、その場ですぐ置く。 */
  commit(plan, at) {
    const part = this.catalog.get(plan.partId);
    this.anchor = this.stroke = null;
    this.ui.setCost(null);
    if (!plan.ok) {
      // 指ではプレビューが消えないので、赤い枠を少し見せてから消す。
      if (at.touch) this.previewTimer = setTimeout(() => this.clearPreview(), 1200);
      return this.refuse(plan.reason);
    }
    this.clearPreview();
    const before = new Set(this.sim.trains.trains);
    const placed = this.builder.place(plan, (old) => this.refundOf(old));
    this.audio.play("place");
    this.mapChanged();
    this.view.pop(placed);
    const line = this.sim.trains.trains.find((t) => !before.has(t))?.line;
    const cells = plan.cells.filter((c) => c.ok).length;
    this.ui.toast(plan.bulk ? `✅ ${part.name}を ${cells}マス おいたよ！` : `✅ ${part.name}を おいたよ！`, "good");
    if (part.behavior === "rail" && plan.rot % 2) this.say("rail_sideways", {}, true);
    else if (line === "rail_lrt" || line === "rail_shinkansen") this.say(line === "rail_lrt" ? "lrt_ready" : "shinkansen_ready", {}, true);
    else if (placed.some((pl) => !this.sim.isUsable(pl))) this.say(part.link ? `${part.link}_unlinked` : "front_blocked", {}, true);
    else if (++this.placedCount % 6 === 1) this.say("placed");
  }

  /** 直前の 1 回分（まとめて置いた分も 1 回）を取り消す。 */
  undo() {
    if (!this.running || this.rig.subject) return;
    this.clearPreview();
    const last = this.builder.undo();
    if (!last) return this.ui.toast("もどせる ものが ないよ");
    this.audio.play("erase");
    this.ui.toast("↩️ ひとつ まえに もどしたよ");
    this.mapChanged();
  }

  reasonText(reason) {
    const { unlock, stationRank } = this.catalog.get(this.partId);
    if (reason === "lockedStation") return stationRank ? `🔒 えきチェックで「${this.checker.ranks[stationRank].name}」に なると つかえるよ` : "🔒「えきチェック」を うけると つかえるよ";
    if (reason === "lockedPart" && unlock) return `🔒 「${CONFIG.ranks[unlock].name}」に なると つかえるよ`;
    if (reason === "lockedFloor") {
      const floor = CONFIG.floors.find((f) => f.level > this.map.openTop());
      if (floor) return `🔒 ${floor.label}は「${CONFIG.ranks[floor.unlock].name}」に なると つかえるよ`;
    }
    return `❌ ${REASONS[reason] ?? "ここには おけないよ"}`;
  }

  refuse(reason) {
    this.audio.play("no");
    this.ui.toast(this.reasonText(reason), "bad");
  }

  refundOf(pl) { return Math.floor(pl.paid * CONFIG.economy.refundRate); }

  async erase(pl) {
    const part = this.map.part(pl);
    const reason = this.sim.eraseBlocker(pl);
    if (reason) return this.refuse(reason);
    if (this.sim.stopsTrain(pl) && !this.tutorial.active) {
      const only = this.sim.trains.trains.length === 1;
      if (!(await this.ui.confirm("でんしゃが こなくなるよ", `この せんろを けすと、${only ? "えきに" : "この せんろに"} でんしゃが こなくなるよ。けしても いい？`, "はい、けす"))) return;
      if (this.map.placements.get(pl.id) !== pl || this.sim.eraseBlocker(pl)) return this.refuse("trainHere");
    }
    const refund = this.refundOf(pl);
    this.builder.erase(pl, refund);
    this.audio.play("erase");
    this.ui.toast(refund ? `${part.name}を けしたよ（🪙${refund} もどったよ）` : `${part.name}を けしたよ`);
    this.preview.hide();
    this.mapChanged();
  }

  mapChanged() {
    this.sim.mapChanged();
    this.view.rebuild();
    this.ui.setUndo(this.builder.canUndo);
    this.refreshLocks();
    this.refreshTutorial();
    this.requestSave();
  }

  // ---- 乗客の目線 ----

  eyeCandidates() {
    return this.sim.passengers.list.filter((p) => ["enter", "walk", "link", "ev", "wait", "depart"].includes(p.state) && p.scale >= 1);
  }

  enterEye() {
    this.stopTour();
    const list = this.eyeCandidates();
    const walking = list.filter((p) => p.moving);
    const pool = walking.length ? walking : list;
    if (!pool.length) return this.ui.toast("いま あるいている おきゃくさんが いないよ");
    const p = pool[Math.floor(Math.random() * pool.length)];
    this.audio.play("tap");
    if (!this.rig.subject) {
      this.viewBeforeEye = this.viewMode;
      this.setView("all");
    }
    this.gridLines.visible = false;
    this.clearPreview();
    this.rig.enterEye(p);
    this.view.eye = p;
    this.ui.setEye(true);
  }

  /** めせん・かんしょうをやめて、ふつうのカメラにもどす。 */
  leaveEye() {
    this.stopTour();
    if (!this.rig.subject) return;
    this.rig.leaveEye();
    this.view.eye = null;
    this.ui.setEye(false);
    this.setView(this.viewBeforeEye);
  }

  // ---- 保存など ----

  setTestMode(on) {
    this.progress.setTestMode(on);
    this.hud?.setTestMode(on);
    this.refreshLocks();
    if (this.viewMode !== "all" && this.viewMode > this.map.openTop()) this.setView("all");
  }

  toggleMute() {
    this.audio.setMuted(!this.audio.muted);
    this.audio.unlock(); // ボタンの処理の中なので、ここで作れる
    this.ui.setMuted(this.audio.muted);
    this.audio.play("tap");
    this.requestSave();
  }

  async reset() {
    if (!(await this.ui.confirmReset())) return;
    // 直前の駅を 1つだけ残す。建てている途中の駅で、上書きはしない。
    if (!this.tutorial.active) this.store.keepBeforeReset(this.snapshot());
    const testMode = this.progress.testMode;
    this.progress.reset();
    this.progress.setTestMode(testMode);
    this.daily.finished = null; // じこしんこくは、さいしょからに しても 1日1回のまま
    this.grid.resize(this.progress.area);
    this.newStation();
    this.builder.clearHistory();
    this.refreshLocks();
    this.ui.setUndo(false);
    this.hints = {};
    this.sim.restart();
    this.view.rebuild();
    this.resetControls();
    this.home();
    this.ui.setProgress(this.progress);
    this.refreshNight();
    this.save();
    this.say("greet", { rank: this.progress.rankName }, true);
  }

  requestSave() { this.saveTimer ??= setTimeout(() => this.save(), 800); }

  save() {
    clearTimeout(this.saveTimer);
    this.saveTimer = null;
    this.store.save(this.snapshot());
  }

  snapshot() {
    return {
      placements: this.map.serialize(), progress: this.progress.serialize(), muted: this.audio.muted,
      area: [this.grid.width, this.grid.depth], daily: this.daily.serialize(), kanji: this.book.serialize(), trains: this.fleet.serialize(), settings: this.settings.serialize(), tutorial: this.tutorial.serialize(), study: this.log.serialize(),
    };
  }

  // ---- メニューとデータひきつぎ ----

  async openMenu() {
    this.audio.play("tap");
    const choice = await this.ui.menu(this.audio.muted, this.settings.level, QUALITIES.find(([id]) => id === this.settings.quality)[2]);
    if (choice === "home") this.home();
    else if (choice === "tour") await this.openTour();
    else if (choice === "quality") await this.openQuality();
    else if (choice === "kanji") await this.ui.kanji(this.book);
    else if (choice === "trains") await this.openTrains();
    else if (choice === "level") await this.openLevel();
    else if (choice === "study") await this.openStudy();
    else if (choice === "reset") await this.reset();
    else if (choice === "transfer") await this.openTransfer();
  }

  async openTransfer() {
    const backup = this.store.loadBeforeReset();
    const choice = await this.ui.transfer(!!backup);
    if (choice === "restore") return this.restoreBackup(backup);
    if (choice === "export") await this.ui.exportData(encodeSave(this.snapshot()));
    else if (choice === "import") await this.importSave();
  }

  async restoreBackup(data) {
    if (!(await this.ui.confirm("まえの えきに もどす？", "「さいしょから」を える まえの えきに もどすよ。いまの えきは きえるよ。いいかな？", "はい、もどす"))) return;
    if (!this.store.replace(data)) return this.ui.notice("ほぞん できなかったよ", "この ブラウザでは ほぞん できないみたいだ。");
    location.reload();
  }

  async importSave() {
    const text = await this.ui.importData();
    if (text === null) return;
    const data = decodeSave(text);
    if (!data) return this.ui.notice("よみこめなかったよ", "もじが たりないか、ちがっているみたいだ。ぜんぶ コピーできたか たしかめてね。");
    if (!(await this.ui.confirmImport())) return;
    if (!this.store.replace(data)) return this.ui.notice("ほぞん できなかったよ", "この ブラウザでは ほぞん できないみたいだ。");
    location.reload();
  }

  home() {
    this.rig.peekRight = (this.progress.nextArea?.width ?? 0) > this.grid.width;
    this.rig.home();
  }

  resize() {
    const w = window.innerWidth, h = window.innerHeight;
    if (!this.ui || !this.rig) return;
    this.renderer.setSize(w, h, false);
    this.rig.resize(w, h);
    this.view.bubbleScale = Math.max(0.62, Math.min(1, w / h));
    // iPad の縦横を変えたら、駅全体が見える位置に戻す。
    const portrait = h > w;
    if (this.portrait !== undefined && this.portrait !== portrait && !this.rig.subject) this.home();
    this.portrait = portrait;
  }

  frame(t) {
    const dt = Math.min((t - this.lastFrame) / 1000, 0.1);
    const real = (t - this.lastFrame) / 1000;
    this.lastFrame = t;
    if (dt <= 0) return;
    if (this.running) {
      this.quality.tick(real);
      if (document.visibilityState === "visible") this.daily.tick(new Date(), Math.min(real, 1)); // あそんだ時間
    }
    if (this.running && !this.ui.modalOpen && !this.dayEnding) {
      this.sim.update(dt);
      this.checkProblems(dt);
      // 開いたまま日付が変わったら、その場で朝になる。
      this.dateT = (this.dateT ?? 1) - dt;
      if (this.dateT <= 0) { this.dateT = 1; if (!this.checkDate()) this.warnTime(); }
    }
    const p = this.rig.subject;
    if (p && (p.gone || p.state === "leave")) {
      // 見ていた人がいなくなったら、次の人へ。だれもいなければ戻る。
      if (this.eyeCandidates().length) this.enterEye(); else this.leaveEye();
    }
    this.world.update(dt);
    this.view.update(dt, t / 1000);
    this.preview.update(t / 1000);
    this.guidePlates.update(t / 1000);
    this.rig.update(dt);
    if (this.mode === "place" && this.ui.facing) this.guide.update(this.ui.facing.rot, this.rig.view, dt);
    this.hud?.begin();
    this.world.beforeRender();
    this.renderer.render(this.scene, this.rig.camera);
    this.hud?.end();
  }

  checkProblems(dt) {
    if (this.tutorial.active) return;
    this.problemT = (this.problemT ?? 5) - dt;
    if (this.problemT > 0) return;
    this.problemT = 5;
    const [first] = this.sim.problems();
    if (first) this.say(first);
  }
}

/** 読み込んだファイルを、ネットが切れたときのために しまう（sw.js）。手元の開発サーバーでは、?sw=1 のときだけ。 */
function keepFiles(query) {
  if (!("serviceWorker" in navigator) || (location.protocol !== "https:" && query.get("sw") !== "1")) return;
  navigator.serviceWorker.register("./sw.js").then(async () => {
    const { active } = await navigator.serviceWorker.ready;
    const urls = performance.getEntriesByType("resource").map((r) => r.name).filter((u) => !u.startsWith("data:"));
    active.postMessage({ urls: [new URL("./", location.href).href, ...urls] });
  }).catch((e) => console.warn("sw", e));
}

const ui = document.getElementById("startBtn");
try {
  const [catalogJson, preset, small, lines, trainsJson, kanjiJson, cast, stationJson] = await Promise.all(
    ["parts_catalog", "preset_station", "preset_1f", "advisor_lines", "trains_catalog", "kanji_grade1", "characters", "station_check"].map((name) => loadJson(`./data/${name}.json`)));
  const query = new URLSearchParams(location.search);
  const game = new Game({ catalogJson, preset, small, lines, trainsJson, kanjiJson, cast, stationJson, usePreset: query.get("preset") === "1" });
  await game.init();
  const ready = game.loadStudy();
  if (query.get("debug") === "1") {
    game.hud = new DebugHud(game.renderer, game.audio, { testMode: (on) => game.setTestMode(on), night: () => game.debugNight(), nextDay: () => game.debugNextDay(), quest: () => game.debugQuest(), rush: () => game.debugRush() });
    window.game = game;
  }
  await ready;
  keepFiles(query);
} catch (e) {
  console.error(e);
  ui.textContent = "よみこめなかったよ。もういちど ひらいてね";
}
