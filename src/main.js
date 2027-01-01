import { createAdvisor } from "./core/advisor/advisor.js";
import { Builder } from "./core/build.js";
import { CONFIG } from "./core/config.js";
import { AudioPlayer } from "./audio/audio.js";
import { EventBus } from "./core/events.js";
import { SaveStore } from "./core/save.js";
import { decodeSave, encodeSave } from "./core/transfer.js";
import { CameraRig } from "./render/cameraRig.js";
import { PartLibrary } from "./render/partLibrary.js";
import { PlacementPreview, StationView } from "./render/stationView.js";
import { createGridLines, createWorld } from "./render/world.js";
import { Progress } from "./core/sim/progress.js";
import { Simulation } from "./core/sim/simulation.js";
import { DebugHud } from "./ui/debugHud.js";
import { PointerInput, hitLevel } from "./ui/input.js";
import { REASONS } from "./ui/texts.js";
import { UI } from "./ui/ui.js";
import { Catalog } from "./core/world/catalog.js";
import { Grid, footprint } from "./core/world/grid.js";
import { StationMap } from "./core/world/stationMap.js";

async function loadJson(path) {
  const res = await fetch(path);
  if (!res.ok) throw new Error(`${path}: ${res.status}`);
  return res.json();
}

function safeStorage() {
  try { return window.localStorage; } catch { return null; }
}

class Game {
  constructor({ catalogJson, preset, lines }) {
    this.preset = preset;
    this.catalog = new Catalog(catalogJson);
    this.bus = new EventBus();
    this.store = new SaveStore(safeStorage());
    this.audio = new AudioPlayer();
    this.advisor = createAdvisor(lines);
    this.grid = new Grid(CONFIG.map, CONFIG.floors, CONFIG.floorHeight);
    this.map = new StationMap(this.grid, this.catalog);
    this.progress = new Progress(CONFIG, this.bus);
    this.mode = "look";
    this.viewMode = "all";
    this.partId = "vending_machine";
    this.rot = 0;
    this.running = false;
    this.lastHint = -99;
    this.hints = {};
    this.placedCount = 0;
  }

  async init() {
    const saved = this.store.load();
    if (saved) {
      this.map.loadPlacements(saved.placements);
      this.progress.load(saved.progress ?? {});
    } else this.map.loadPreset(this.preset);
    this.audio.setMuted(!!saved?.muted);

    this.sim = new Simulation({ map: this.map, progress: this.progress, bus: this.bus, config: CONFIG });
    this.builder = new Builder({ map: this.map, progress: this.progress });
    const canvas = document.getElementById("view");
    const { renderer, scene } = createWorld(canvas, this.grid);
    this.renderer = renderer;
    this.scene = scene;
    this.library = new PartLibrary(this.catalog, CONFIG);
    await this.library.load();
    const icons = this.library.makeIcons(renderer);

    this.rig = new CameraRig(canvas, this.grid, CONFIG.passenger.eyeHeight, scene.fog);
    this.view = new StationView(scene, this.map, this.library, this.sim, CONFIG, this.rig.camera);
    this.preview = new PlacementPreview(scene, this.map, this.library);
    this.gridLines = createGridLines(scene, this.grid);
    this.ui = new UI(CONFIG, {
      mode: (m) => { this.audio.play("tap"); this.setMode(m); },
      view: (v) => { this.audio.play("tap"); this.setView(v); },
      part: (id) => this.selectPart(id),
      rotate: () => this.rotate(),
      undo: () => this.undo(),
      eye: () => this.enterEye(),
      eyeBack: () => this.leaveEye(),
      mute: () => this.toggleMute(),
      menu: () => this.openMenu(),
    });
    this.ui.buildMenu(this.catalog, icons);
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
      else if (e.key === "Escape") this.clearPreview();
    });

    this.bindEvents();
    this.resize();
    window.addEventListener("resize", () => this.resize());
    this.rig.home();
    this.setMode("look");
    this.setView("all");
    this.selectPart(this.partId, true);
    this.ui.setUndo(false);
    this.ui.setProgress(this.progress);
    window.addEventListener("pagehide", () => this.save());
    document.addEventListener("visibilitychange", () => this.save());

    this.lastFrame = performance.now();
    this.renderer.setAnimationLoop((t) => this.frame(t));
    this.ui.ready("きょうの しごとを はじめる！", () => this.start());
  }

  start() {
    this.audio.unlock();
    // resume() は少し遅れて効くので、最初の音は動き出してから鳴らす。
    setTimeout(() => this.audio.play("start"), 120);
    this.running = true;
    this.say("greet", { rank: this.progress.rankName }, true);
    // レポートの途中で閉じていたら、レポートから再開する。
    if (this.progress.dayDone) this.endDay();
  }

  bindEvents() {
    const { bus, audio, view } = this;
    bus.on("progress", () => { this.ui.setProgress(this.progress); this.requestSave(); });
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
      this.ui.rankUp(name, await this.advisor.comment("rank_up", { rank: name }));
    });
    bus.on("day:end", () => this.endDay());
  }

  /** 師匠のひとこと。同じ助言をくり返しすぎないよう間隔をあける。 */
  async say(event, context = {}, force = false) {
    const now = this.sim.time;
    if (!force && (now - this.lastHint < 7 || now - (this.hints[event] ?? -99) < 40)) return;
    this.lastHint = now;
    this.hints[event] = now;
    this.ui.say(await this.advisor.comment(event, { ...context, coins: this.progress.coins }));
  }

  async endDay() {
    this.dayEnding = true; // レポートが出るまでの間も時間を止める
    this.leaveEye();
    const { stats, day } = this.progress;
    const event = stats.smiles >= 12 ? "report_great" : stats.smiles > 0 ? "report_good" : "report_start";
    const comment = await this.advisor.comment(event, { ...stats, day });
    this.save();
    await this.ui.report(day, stats, comment);
    this.audio.play("start");
    this.progress.nextDay();
    this.dayEnding = false;
    this.save();
  }

  // ---- 操作 ----

  setMode(mode) {
    this.mode = mode;
    this.rig.setMode(mode);
    this.ui.setMode(mode);
    this.clearPreview();
    this.updateGrid();
  }

  setView(view) {
    this.viewMode = view;
    this.view.setView(view);
    this.clearPreview();
    this.ui.setView(view);
    this.updateGrid();
  }

  updateGrid() {
    this.gridLines.visible = this.mode === "place";
    this.gridLines.position.y = this.grid.floorY(this.viewMode === "all" ? 0 : this.viewMode) + 0.03;
  }

  selectPart(id, silent = false) {
    this.partId = id;
    const { rotations, behavior } = this.catalog.get(id);
    // 電車が走れるのは横向きだけなので、線路はいつも横向きから始める。
    if (behavior === "rail" || !rotations.includes(this.rot)) this.rot = rotations[0];
    this.clearPreview();
    this.ui.setPart(id);
    if (!silent) this.audio.play("tap");
  }

  rotate() {
    if (this.mode !== "place") return;
    const { rotations } = this.catalog.get(this.partId);
    if (rotations.length < 2) return this.ui.toast("これは まわせないよ");
    this.rot = rotations[(rotations.indexOf(this.rot) + 1) % rotations.length];
    this.audio.play("tap");
    if (this.stroke) this.showStroke();
    else if (this.target) this.showPreview(this.recenter(this.target));
  }

  // ---- 置く ----

  /** 光線の先の、置く場所。「ぜんぶ」表示では、上の階の床があればそちらを優先する。 */
  locate(ray) {
    const part = this.catalog.get(this.partId);
    let level = this.viewMode === "all" ? 0 : this.viewMode;
    let p = null;
    if (this.viewMode === "all") {
      for (const f of [...this.grid.levels].reverse()) {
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
      x: Math.round(wx + this.grid.width / 2 - w / 2),
      z: Math.round(wz + this.grid.depth / 2 - d / 2),
    };
  }

  planAt(t) { return this.builder.single(this.partId, t.floor, t.x, t.z, t.rot); }

  showPreview(t) {
    this.target = t;
    this.preview.show(this.catalog.get(this.partId), t, this.planAt(t), t.level);
  }

  clearPreview() {
    clearTimeout(this.previewTimer);
    this.target = this.anchor = this.stroke = null;
    this.preview.hide();
    this.ui.setCost(null);
  }

  get canEdit() { return this.running && !this.rig.subject && this.mode !== "look"; }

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
    this.anchor = this.canEdit && this.mode === "place" && this.catalog.get(this.partId).drag ? this.target : null;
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
      return this.showPreview(a);
    }
    this.stroke = { from, to, at };
    this.showStroke();
  }

  planStroke() { return this.builder.stroke(this.partId, this.anchor.floor, this.stroke.from, this.stroke.to, this.rot); }

  showStroke() {
    const plan = this.planStroke();
    this.preview.showStroke(this.catalog.get(this.partId), plan, this.anchor.level);
    this.ui.setCost({ ...this.stroke.at, ok: plan.ok, text: plan.ok ? (plan.cost ? `🪙${plan.cost}` : "ただ") : this.reasonText(plan.reason) });
  }

  /** 指をはなした。なぞった範囲にまとめて置く。始点のマスに戻っていたら 1 個だけ置く。 */
  drop(ray, at) {
    if (!this.canEdit) return;
    if (this.anchor) this.commit(this.stroke ? this.planStroke() : this.planAt(this.anchor), at);
    else if (at.touch) this.clearPreview();
  }

  tap(ray, at) {
    if (!this.canEdit) return;
    if (this.mode === "place") {
      const t = this.locate(ray);
      if (!t) return;
      this.showPreview(t);
      this.commit(this.planAt(t), at);
    } else {
      const pl = this.view.pick(ray);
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
    const placed = this.builder.place(plan, (old) => this.refundOf(old));
    this.audio.play("place");
    this.mapChanged();
    this.view.pop(placed);
    const cells = plan.cells.filter((c) => c.ok).length;
    this.ui.toast(plan.bulk ? `✅ ${part.name}を ${cells}マス おいたよ！` : `✅ ${part.name}を おいたよ！`, "good");
    if (part.behavior === "rail" && plan.rot % 2) this.say("rail_sideways", {}, true);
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

  reasonText(reason) { return `❌ ${REASONS[reason] ?? "ここには おけないよ"}`; }

  refuse(reason) {
    this.audio.play("no");
    this.ui.toast(this.reasonText(reason), "bad");
  }

  refundOf(pl) { return Math.floor(pl.paid * CONFIG.economy.refundRate); }

  erase(pl) {
    const part = this.map.part(pl);
    const reason = this.sim.eraseBlocker(pl);
    if (reason) return this.refuse(reason);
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
    this.requestSave();
  }

  // ---- 乗客の目線 ----

  eyeCandidates() {
    return this.sim.passengers.list.filter((p) => ["walk", "link", "ev", "wait"].includes(p.state) && p.scale >= 1);
  }

  enterEye() {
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

  leaveEye() {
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
    this.map.loadPreset(this.preset);
    this.builder.clearHistory();
    this.ui.setUndo(false);
    const testMode = this.progress.testMode;
    this.progress.reset();
    this.progress.setTestMode(testMode);
    this.hints = {};
    this.sim.restart();
    this.view.rebuild();
    this.setMode("look");
    this.setView("all");
    this.rig.home();
    this.ui.setProgress(this.progress);
    this.save();
    this.say("greet", { rank: this.progress.rankName }, true);
  }

  requestSave() { this.saveTimer ??= setTimeout(() => this.save(), 800); }

  save() {
    clearTimeout(this.saveTimer);
    this.saveTimer = null;
    this.store.save(this.snapshot());
  }

  snapshot() { return { placements: this.map.serialize(), progress: this.progress.serialize(), muted: this.audio.muted }; }

  // ---- メニューとデータひきつぎ ----

  async openMenu() {
    this.audio.play("tap");
    const choice = await this.ui.menu(this.audio.muted);
    if (choice === "home") this.rig.home();
    else if (choice === "reset") await this.reset();
    else if (choice === "transfer") await this.openTransfer();
  }

  async openTransfer() {
    const choice = await this.ui.transfer();
    if (choice === "export") await this.ui.exportData(encodeSave(this.snapshot()));
    else if (choice === "import") await this.importSave();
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

  resize() {
    const w = window.innerWidth, h = window.innerHeight;
    this.renderer.setSize(w, h, false);
    this.rig.resize(w, h);
    this.view.bubbleScale = Math.max(0.62, Math.min(1, w / h));
    // iPad の縦横を変えたら、駅全体が見える位置に戻す。
    const portrait = h > w;
    if (this.portrait !== undefined && this.portrait !== portrait && !this.rig.subject) this.rig.home();
    this.portrait = portrait;
  }

  frame(t) {
    const dt = Math.min((t - this.lastFrame) / 1000, 0.1);
    this.lastFrame = t;
    if (dt <= 0) return;
    if (this.running && !this.ui.modalOpen && !this.dayEnding) {
      this.sim.update(dt);
      this.checkProblems(dt);
    }
    const p = this.rig.subject;
    if (p && (p.gone || p.state === "leave")) {
      // 見ていた人がいなくなったら、次の人へ。だれもいなければ戻る。
      if (this.eyeCandidates().length) this.enterEye(); else this.leaveEye();
    }
    this.view.update(dt, t / 1000);
    this.preview.update(t / 1000);
    this.rig.update(dt);
    this.hud?.begin();
    this.renderer.render(this.scene, this.rig.camera);
    this.hud?.end();
  }

  checkProblems(dt) {
    this.problemT = (this.problemT ?? 5) - dt;
    if (this.problemT > 0) return;
    this.problemT = 5;
    const [first] = this.sim.problems();
    if (first) this.say(first);
  }
}

const ui = document.getElementById("startBtn");
try {
  const [catalogJson, preset, lines] = await Promise.all([
    loadJson("./data/parts_catalog.json"), loadJson("./data/preset_station.json"), loadJson("./data/advisor_lines.json"),
  ]);
  const game = new Game({ catalogJson, preset, lines });
  await game.init();
  if (new URLSearchParams(location.search).get("debug") === "1") {
    game.hud = new DebugHud(game.renderer, game.audio, (on) => game.setTestMode(on));
    window.game = game;
  }
} catch (e) {
  console.error(e);
  ui.textContent = "よみこめなかったよ。もういちど ひらいてね";
}
