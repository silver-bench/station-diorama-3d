// 2F・3F を支える柱。見た目だけのもので、配置データには入れない。人の通り道・線路・外階段には立てない。

const SPAN = 16; // 梁がまたげる、線路の中心からのマス数

/** 柱の一覧 { f, x, z, y0, y1 } と、3F の線路を受ける門の形の梁 { f, x, z0, z1, y（上の面）, h（太さ）, knees（柱とのつなぎ目 { z, dir }） }。x と z はマスの番号と同じ単位。 */
export function planSupports(map, outside) {
  const { grid } = map, posts = [], beams = [];
  const key = (x, z) => `${x},${z}`;
  const used = (f, x, z) => map.floorAt(f, x, z) || map.objectAt(f, x, z);

  for (const f of grid.levels.filter((v) => v === 1)) {
    for (let z = 0; z < grid.depth; z++) for (let x = 0; x < grid.width; x++) {
      if (!map.isFloor(f, x, z) || used(f - 1, x, z) || outside.paved.has(key(x, z))) continue;
      const corner = (dx, dz) => !map.isFloor(f, x + dx, z) && !map.isFloor(f, x, z + dz);
      if (corner(-1, -1) || corner(1, -1) || corner(-1, 1) || corner(1, 1) || (x % 4 === 2 && z % 4 === 0)) posts.push({ f, x: x + 0.5, z: z + 0.5, y0: -1, y1: grid.floorY(f) - 0.15 });
    }
  }

  /** マスの角 (x, z) に立てる柱の、足もとの高さ。まわりの 4マスがじゃまなら null。 */
  const foot = (f, x, z) => {
    const around = [[x - 1, z - 1], [x, z - 1], [x - 1, z], [x, z]];
    for (let g = f - 1; g >= grid.base; g--) {
      const clear = around.every(([a, b]) => map.valid(g, a, b) && !used(g, a, b) && !(g === 1 && outside.decked.has(key(a, b))) && !(g === 0 && (outside.paved.has(key(a, b)) || outside.reserved.has(key(a, b)))));
      if (clear) continue;
      return around.every(([a, b]) => map.isWalkable(g, a, b) && !map.objectAt(g, a, b)) ? grid.floorY(g) : null;
    }
    return -1;
  };
  for (const f of grid.levels.filter((v) => v > 1)) {
    for (let z = 1; z < grid.depth; z++) for (let x = 1; x < grid.width; x++) {
      if (x % 6 !== 2 || z % 4 !== 1) continue;
      if (![[x - 1, z - 1], [x, z - 1], [x - 1, z], [x, z]].every(([a, b]) => map.isFloor(f, a, b))) continue;
      const y0 = foot(f, x, z);
      if (y0 !== null) posts.push({ f, x, z, y0, y1: grid.floorY(f) - 0.15 });
    }
    // 線路の下：まん中の左右で、立てられるいちばん近いところをさがし、梁でつなぐ。1F に線路が何本もならんでいたら、全部をまたぐ。
    // とちゅうまで敷いた線路も、敷いたところは支える。
    const rows = [...map.railRows(), ...map.brokenRows()].filter((o) => o.f === f);
    for (const r of rows) for (let mid = 5; mid < grid.width - 1; mid += 6) {
      if (r.cells?.includes(mid)) continue;
      const at = (x) => ({ x, ends: [-1, 1].map((dir) => {
        for (let d = 0; d < SPAN; d++) {
          const z = dir < 0 ? r.z - d : r.z + 1 + d, y0 = z > 0 && z < grid.depth ? foot(f, x, z) : null;
          if (y0 !== null) return { z, y0, dir: -dir };
        }
        return null;
      }).filter(Boolean) });
      // 両がわに立てられる場所を、少し横にずらしてでもさがす。なければ、片がわだけで支える。
      const spots = [0, 1, -1, 2, -2].map((k) => mid + k).filter((x) => x > 0 && x < grid.width).map(at), { x, ends } = spots.find((s) => s.ends.length === 2) ?? spots.find((s) => s.ends.length) ?? spots[0];
      if (!ends.length) continue;
      const y = grid.floorY(f) - 1.25, z0 = Math.min(r.z - 0.8, ...ends.map((e) => e.z)), z1 = Math.max(r.z + 1.8, ...ends.map((e) => e.z));
      for (const e of ends) posts.push({ f, x, z: e.z, y0: e.y0, y1: y });
      beams.push({ f, x, z0, z1, y, h: Math.min(0.7, 0.3 + (z1 - z0) * 0.035), knees: ends.map(({ z, dir }) => ({ z, dir })) });
    }
  }
  return { posts, beams };
}
