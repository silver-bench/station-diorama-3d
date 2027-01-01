import assert from "node:assert/strict";
import { StationMap, assertOutside, catalog, seeded, setup } from "./helpers.mjs";

/** 営業中の駅をでたらめに編集しながら動かす。 */
export function fuzz(from, to) {
  for (let seed = from; seed <= to; seed++) {
    const { map, sim, run } = setup({ seed });
    const rnd = seeded(seed * 77);
    const pick = (n) => Math.floor(rnd() * n);
    for (let i = 0; i < 150; i++) {
      if (rnd() < 0.55) {
        const part = catalog.parts[pick(catalog.parts.length)];
        if (part.behavior === "rail" && rnd() < 0.5) {
          const x = pick(map.grid.width + 3) - 3, z = pick(map.grid.depth);
          const r = pick(2);
          for (const s of map.plan(part.id, 0, x, z, r).segments) map.add(part.id, 0, s.x, s.z, r, 0, s.len);
          sim.mapChanged();
        }
        const f = map.normalizeFloor(part, pick(2));
        const rot = part.rotations[pick(part.rotations.length)];
        map.add(part.id, f, pick(map.grid.width), pick(map.grid.depth), rot, 0);
      } else {
        const list = [...map.placements.values()];
        const pl = list[pick(list.length)];
        if (pl && !map.removeBlocker(pl) && map.part(pl).behavior !== "rail") map.remove(pl.id);
      }
      sim.mapChanged();
      assertOutside(map, sim);
      run(1);
    }
    // 編集でできる駅は、読み直しても1つも欠けない。
    const copy = new StationMap(map.grid, catalog);
    copy.loadPlacements(JSON.parse(JSON.stringify(map.serialize())));
    assert.deepEqual(copy.serialize(), map.serialize(), `seed ${seed}`);
  }
}
