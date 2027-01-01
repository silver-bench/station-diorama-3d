// 実行: node --test（ファイルごとに並列で走る）
import test from "node:test";
import assert from "node:assert/strict";
import { CONFIG, setup } from "./helpers.mjs";

test("設備を置くとお悩みが解決し、笑顔とコインが増える", () => {
  const { sim, progress, log, place, run } = setup({ seed: 3 });
  place("elevator_std", 0, 16, 7, 2);
  place("vending_machine", 0, 5, 8);
  place("bench_std", 0, 2, 8);
  place("ticket_machine", 1, 21, 12, 0);
  run(60);
  const coins = progress.coins;
  run(400);
  assert.ok(progress.smiles >= 20, `えがお ${progress.smiles}`);
  assert.ok(progress.rank >= 1);
  assert.ok(progress.coins > coins);
  assert.equal(log.worry.stairs, undefined);
  for (const car of sim.elevators.cars.values()) assert.ok(car.waiting.length < 8);
});

test("困っている車いすの人は、エレベーターを置くと動き出す", () => {
  const config = structuredClone(CONFIG);
  config.passenger.types.normal.weight = 0;
  config.passenger.types.elder.weight = 0;
  config.passenger.types.wheel.weight = 1;
  const { sim, progress, log, place, run } = setup({ config });
  run(25);
  assert.ok(sim.passengers.list.some((p) => p.state === "stuck" && p.bubble === "stairs"));
  assert.equal(progress.smiles, 0);
  place("elevator_std", 0, 16, 7, 2);
  run(40);
  assert.ok(log.thanks > 0 && progress.smiles > 0);
});

test("混雑中に改札を増やすと感謝される", () => {
  const config = structuredClone(CONFIG);
  config.passenger.spawnEvery = 0.35;
  config.passenger.maxBoarders = 60;
  const { log, place, run } = setup({ config, seed: 2 });
  run(32); // 街の歩道から改札まで歩いてくる時間も入れる
  assert.ok(log.worry.crowd > 0);
  const before = log.thanks;
  place("ticket_gate", 1, 17, 9);
  place("ticket_gate", 1, 20, 9);
  run(20);
  assert.ok(log.thanks > before);
});
