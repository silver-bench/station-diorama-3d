// えきチェック：駅の点数・ランク・とくべつな かざりの解放・前の日との差・次の1手。
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Builder } from "../src/core/build.js";
import { StationCheck } from "../src/core/sim/stationCheck.js";
import { Simulation } from "../src/core/sim/simulation.js";
import { decodeSave, encodeSave } from "../src/core/transfer.js";
import { CONFIG, EventBus, Progress, catalog, newBook, newFleet, preset, seeded, setup } from "./helpers.mjs";

const json = (p) => JSON.parse(readFileSync(new URL(p, import.meta.url), "utf8"));
const data = json("../data/station_check.json"), small = json("../data/preset_1f.json"), checker = new StationCheck(data);

/** 駅を作る。adds は [パーツ, 階, x, z, 向き]。 */
function station(layout, adds = [], smiles = 0) {
  const { map } = setup(), bus = new EventBus(), progress = new Progress(CONFIG, bus);
  progress.load({ smiles });
  map.loadPreset(layout);
  map.expandTo(progress.area);
  const sim = new Simulation({ map, progress, bus, config: CONFIG, random: seeded(1), fleet: newFleet(), book: newBook() });
  for (const [id, f, x, z, rot = 0] of adds) {
    const r = map.check(id, f, x, z, rot);
    assert.ok(r.ok, `${id} ${x},${z}: ${r.reason}`);
    map.add(id, f, x, z, rot, 0);
  }
  sim.mapChanged();
  return { map, sim, progress };
}
const axis = (r, id) => r.axes.find((a) => a.id === id).score;
const extra = [["elevator_std", 0, 15, 7, 2], ["vending_machine", 1, 16, 10], ["bench_std", 1, 16, 12], ["bench_std", 0, 2, 8], ["kiosk_shop", 1, 20, 11]];

test("採点の決まり：5つの見かた × 20点。パーツ・ランク・ごほうびの対応がそろっている", () => {
  assert.equal(checker.axes.length, 5);
  const { axes } = checker.rate(station(small).sim);
  for (const a of axes) assert.equal(a.max, 20, a.name);
  assert.equal(data.axes.flatMap((a) => a.rules).length, checker.axes.flatMap((a) => a.rules).length, "知らない test がない");
  assert.equal(data.combos.reduce((n, c) => n + c.points, 0), 20);
  for (const id of [...data.combos.flatMap((c) => [...Object.keys(c.needs ?? {}), ...(c.lines ?? [])]), ...data.axes.flatMap((a) => a.rules.map((r) => r.part).filter(Boolean))]) assert.ok(catalog.get(id), id);
  data.ranks.forEach((r, i) => {
    assert.ok(!i || r.min > data.ranks[i - 1].min);
    assert.equal(checker.rewards(catalog, i).length, 1, `${r.name} の ごほうび`);
  });
});

test("駅を育てるほど、点とランクが上がる。両側の出入口は いちばん大きい", () => {
  const first = checker.rate(station(small).sim), two = checker.rate(station(preset, [], 20).sim), rich = checker.rate(station(preset, extra, 20).sim);
  assert.ok(first.total < 40 && first.rank === 0, String(first.total));
  assert.ok(two.total > first.total && rich.total > two.total + 15, [first.total, two.total, rich.total].join());
  assert.ok(axis(rich, "care") > axis(two, "care"), "エレベーターとベンチ");
  assert.deepEqual(rich.combos.map((c) => c.id), ["everyone"]);
  assert.ok(rich.goods.length === 2 && rich.goods.every((g) => g.length));
  assert.match(rich.hint, /はんたいがわ/);

  // 線路の反対側に、出入口と改札を作る
  const open = { ...preset, fill: preset.fill.filter((r) => !(r.part === "fence_rail" && r.floor === 1 && r.z[0] === 5 && r.x[0] === 14 && r.x[1] === 23)) };
  const floor = [];
  for (let x = 16; x <= 21; x++) for (let z = 0; z <= 4; z++) floor.push(["floor_normal", 1, x, z]);
  const noGate = checker.rate(station(open, [...extra, ...floor, ["station_exit", 1, 18, 1, 2]], 20).sim);
  assert.equal(axis(noGate, "exits"), axis(rich, "exits"), "改札がなくて 乗れない出入口は、数えない");
  const both = checker.rate(station(open, [...extra, ...floor, ["station_exit", 1, 18, 1, 2], ["ticket_gate", 1, 18, 2], ["ticket_gate", 1, 19, 2]], 20).sim);
  assert.equal(axis(both, "exits"), 20);
  assert.ok(both.combos.some((c) => c.id === "smooth"));
  assert.ok(both.rank > rich.rank);
});

test("何もない駅でも こわれず、次の1手は いま できることだけを すすめる", () => {
  const empty = station({ floors: [], fill: [], parts: [], placements: [] });
  const r = checker.rate(empty.sim);
  assert.ok(Number.isFinite(r.total) && r.total < 10 && r.rank === 0 && r.hint, JSON.stringify(r));
  assert.ok(!/とくべつ|エレベーター|LRT|しんかんせん/.test(r.hint), r.hint);
  // 使える線路が全部つながるまで、まだ使えない線路は すすめない
  const { sim, progress } = station(small);
  const hints = new StationCheck({ ...data, axes: [{ id: "a", name: "a", rules: data.axes.find((a) => a.id === "lively").rules.slice(0, 1) }] });
  assert.match(hints.rate(sim).hint, /とうぶ/);
  progress.smiles = 0;
  const special = new StationCheck({ ...data, axes: [{ id: "a", name: "a", rules: data.axes.find((a) => a.id === "style").rules.slice(2) }] });
  assert.equal(special.rate(sim).hint, null, "まだ使えない かざりは すすめない");
  progress.recordStation(0, 0);
  assert.match(special.rate(sim).hint, /かだん/);
});

test("ランクにとどくと かざりが使える。点が下がっても、さいしょからにしても 使えるまま", () => {
  const { sim, progress, map } = station(small), builder = new Builder({ map, progress });
  progress.adjustCoins(9999);
  const reason = (id) => builder.lockOf(catalog.get(id), 0);
  assert.equal(reason("flower_bed"), "lockedStation", "はじめての えきチェックの前");
  const one = checker.check(sim);
  assert.deepEqual([one.reached, one.diff, reason("flower_bed"), reason("led_board")], [[0], null, null, "lockedStation"]);
  assert.deepEqual([one.next.name, one.next.min, one.next.parts.map((p) => p.id)], [data.ranks[1].name, 40, ["led_board"]]);
  assert.deepEqual(checker.check(sim).reached, [], "2回目は お祝いしない");
  assert.deepEqual(progress.recordStation(72, 3).reached, [1, 2, 3]);
  progress.recordStation(10, 0);
  assert.equal(reason("led_board"), null);
  progress.reset();
  assert.deepEqual(progress.station, { best: 3, score: null, day: 0, before: null });
  progress.recordStation(110, 5);
  assert.equal(checker.nextGoal(sim), null);
});

test("前の日との差：同じ日に何度採点しても、くらべる相手は前の日の さいごの点", () => {
  const p = new Progress(CONFIG, new EventBus());
  assert.equal(p.recordStation(38, 0).diff, null);
  assert.equal(p.recordStation(44, 1).diff, null);
  p.nextDay();
  assert.equal(p.recordStation(50, 1).diff, 6);
  assert.equal(p.recordStation(41, 1).diff, -3);
  p.nextDay();
  assert.equal(p.recordStation(41, 1).diff, 0);
});

test("古いセーブは「まだ採点なし」。引きつぎにも残り、こわれた値は捨てる", () => {
  const p = new Progress(CONFIG, new EventBus()), none = { best: -1, score: null, day: 0, before: null };
  p.load({ coins: 10 });
  assert.deepEqual(p.station, none);
  p.recordStation(60, 2);
  const copy = new Progress(CONFIG, new EventBus());
  copy.load(decodeSave(encodeSave({ placements: [], progress: p.serialize() })).progress);
  assert.deepEqual(copy.station, p.station);
  for (const station of [null, 5, "x", { best: "5", score: -3, before: NaN }, []]) {
    copy.load({ station });
    assert.deepEqual(copy.station, none, JSON.stringify(station));
  }
  // あとから きまりが減っても 増えても、読める
  for (const json of [null, {}, { axes: [{ id: "x", name: "x", rules: [{ test: "mirai", points: 5 }] }], combos: 3, ranks: [] }]) assert.equal(new StationCheck(json).rate(station(small).sim).total, 0);
});
