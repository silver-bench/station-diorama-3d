// 実行: node --test（ファイルごとに並列で走る）
import test from "node:test";
import assert from "node:assert/strict";
import { setup } from "./helpers.mjs";

test("プリセット駅が長時間とまらずに動く", () => {
  for (let seed = 1; seed <= 6; seed++) {
    const { sim, progress, log, run } = setup({ seed, autoDay: false });
    for (let day = 0; day < 6; day++) {
      let guard = 0;
      while (!progress.dayDone && guard++ < 80) run(5);
      assert.ok(progress.dayDone, "1日が終わらない");
      assert.equal(progress.stats.alighted, 60);
      if (day) assert.ok(progress.stats.boarded >= 12, `seed ${seed} day ${day}: のった人が少ない (${progress.stats.boarded})`);
      assert.equal(sim.passengers.list.length, 0, "夜は、だれもいない");
      sim.openDay();
    }
    assert.equal(log.dayEnd, 6);
    assert.ok(log.gate > 100);
    assert.ok(log.worry.stairs > 0 && log.worry.thirst > 0 && log.worry.rest > 0, JSON.stringify(log.worry));
    assert.equal(log.worry.noroute, undefined);
    run(100);
    assert.ok(sim.passengers.list.length > 0 && sim.passengers.list.length < 60, `人がたまっている ${sim.passengers.list.length}`);
    for (const p of sim.passengers.list) assert.ok(p.holdT < 40, "改札でとまっている");
  }
});
