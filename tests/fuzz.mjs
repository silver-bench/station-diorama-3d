import assert from "node:assert/strict";
import { StationMap, catalog, seeded, setup } from "./helpers.mjs";

/** 営業中の駅をでたらめに編集しながら動かす。 */
export function fuzz(from, to) {
  for (let seed = from; seed <= to; seed++) {
    const { map, sim, run } = setup({ seed });
    const rnd = seeded(seed * 77);
    const pick = (n) => Math.floor(rnd() * n);
    for (let i = 0; i < 150; i++) {
      if (rnd() < 0.55) {
        const part = catalog.parts[pick(catalog.parts.length)];
        const f = map.normalizeFloor(part, pick(2));
        const rot = part.rotations[pick(part.rotations.length)];
        map.add(part.id, f, pick(24), pick(16), rot, 0);
      } else {
        const list = [...map.placements.values()];
        const pl = list[pick(list.length)];
        if (pl && !map.removeBlocker(pl) && map.part(pl).behavior !== "rail") map.remove(pl.id);
      }
      sim.mapChanged();
      run(1);
    }
    // 編集でできる駅は、読み直しても1つも欠けない。
    const copy = new StationMap(map.grid, catalog);
    copy.loadPlacements(JSON.parse(JSON.stringify(map.serialize())));
    assert.deepEqual(copy.serialize(), map.serialize(), `seed ${seed}`);
  }
}
