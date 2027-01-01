// テスト共通の準備。
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { CONFIG } from "../src/core/config.js";
import { EventBus } from "../src/core/events.js";
import { Fleet } from "../src/core/fleet.js";
import { KanjiBook } from "../src/core/kanji.js";
import { Progress } from "../src/core/sim/progress.js";
import { Simulation } from "../src/core/sim/simulation.js";
import { Catalog } from "../src/core/world/catalog.js";
import { Grid } from "../src/core/world/grid.js";
import { rectCells } from "../src/core/world/outside.js";
import { StationMap } from "../src/core/world/stationMap.js";

export { CONFIG, EventBus, Progress, StationMap };

const json = (p) => JSON.parse(readFileSync(new URL(p, import.meta.url), "utf8"));
export const catalog = new Catalog(json("../data/parts_catalog.json"));
export const preset = json("../data/preset_station.json");
export const kanjiJson = json("../data/kanji_grade1.json");
export const trainsJson = json("../data/trains_catalog.json");
export const newFleet = () => new Fleet(trainsJson, catalog.rails.map((p) => p.id), CONFIG.train);
export const newBook = () => new KanjiBook(kanjiJson, CONFIG);

export function seeded(seed) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function setup({ seed = 1, config = CONFIG, autoDay = true } = {}) {
  const map = new StationMap(new Grid(config.map, config.floors, config.floorHeight), catalog);
  map.loadPreset(preset);
  const bus = new EventBus();
  const progress = new Progress(config, bus);
  const sim = new Simulation({ map, progress, bus, config, random: seeded(seed), fleet: newFleet(), book: newBook() });
  const log = { thanks: 0, worry: {}, gate: 0, dayEnd: 0 };
  bus.on("thanks", () => log.thanks++);
  bus.on("gate:pass", () => log.gate++);
  bus.on("worry", (e) => (log.worry[e.kind] = (log.worry[e.kind] ?? 0) + 1));
  // 長く動かすテストでは、1日が終わったらすぐ次の日を始める。
  bus.on("day:end", () => { log.dayEnd++; if (autoDay) sim.openDay(); });
  const place = (id, f, x, z, rot = 0) => {
    const r = map.check(id, f, x, z, rot);
    assert.ok(r.ok, `${id} を置けない: ${r.reason}`);
    const pl = map.add(id, f, x, z, rot, 0);
    sim.mapChanged();
    return pl;
  };
  /** 乗客が床か、リンクの上にいることを毎回たしかめながら進める。 */
  const run = (sec) => {
    for (let t = 0; t < sec; t += 0.05) {
      sim.update(0.05);
      for (const p of sim.passengers.list) {
        assert.ok(Number.isFinite(p.pos.x + p.pos.y + p.pos.z + p.heading));
        if (["walk", "wait", "stuck", "use"].includes(p.state)) {
          const c = map.grid.cellAt(p.pos.x, p.pos.z);
          assert.ok(map.isFloor(p.cell.f, c.x, c.z), `${p.state} の人が床の外にいる (${c.x},${c.z})`);
          assert.ok(!map.objectAt(p.cell.f, c.x, c.z) || map.isWalkable(p.cell.f, c.x, c.z), `${p.state} の人が物にめりこんでいる: ${JSON.stringify({ c, cell: p.cell, pos: p.pos, i: p.i, path: p.path.slice(0, 3).map((s) => [s.f, s.x, s.z, s.link?.kind]), obj: map.objectAt(p.cell.f, c.x, c.z) })}`);
        }
      }
    }
  };
  return { map, bus, progress, sim, log, place, run };
}

export const step = (from, goals, sim, opts) => sim.nav.findPath(from, goals, opts);

/** デッキ・外階段・街側エレベーターが、線路・床・物にめりこまず、歩道に着いていること。どの駅でも成り立つ。 */
export function assertOutside(map, sim) {
  const o = sim.outside, { grid } = map, tag = (c) => `(${c.x},${c.z})`;
  for (const d of o.descents) {
    for (const c of rectCells(d.rect)) {
      if (!grid.inBounds(c.x, c.z)) { assert.ok(o.isSidewalk(c.x, c.z), `${d.kind} が歩道の外 ${tag(c)}`); continue; }
      for (const f of grid.levels.filter((v) => v <= d.f)) assert.ok(!map.floorAt(f, c.x, c.z) && !map.objectAt(f, c.x, c.z), `${d.kind} が ${f}階のものにめりこむ ${tag(c)}`);
      assert.ok(!o.deck.has(`${c.x},${c.z}`), `${d.kind} とデッキがかさなる ${tag(c)}`);
    }
    for (const c of rectCells(d.landing)) assert.ok(o.isSidewalk(c.x, c.z) && !o.reserved.has(`${c.x},${c.z}`), `${d.kind} の着地が歩道ではない ${tag(c)}`);
  }
  assert.equal(o.reserved.size, o.descents.reduce((n, d) => n + d.rect.w * d.rect.d, 0), "外階段どうしがかさなる");
  for (const c of o.deck.values()) assert.ok(!map.floorAt(c.f, c.x, c.z) && !map.objectAt(c.f, c.x, c.z), `デッキが 2F のものとかさなる ${tag(c)}`);
  for (const p of o.pillars()) assert.ok(grid.inBounds(p.x, p.z) ? !map.floorAt(0, p.x, p.z) && !map.objectAt(0, p.x, p.z) : o.isSidewalk(p.x, p.z), `柱が 1F のものにめりこむ ${tag(p)}`);
}
