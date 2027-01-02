// 駅の中の、まだ何も置いていない地面。歩道と同じ高さの広場にして、ところどころに花だんを作る。見た目だけで、配置データには入れない。
import { rectCells } from "./outside.js";

const key = (x, z) => `${x},${z}`;
const PITCH = [6, 5], BED = { x: 2, z: 2, w: 3, d: 2 }; // 花だんは 6×5 マスごとに 1つ。まわりは 1マス以上、通り道として空ける
const STEP = 7; // 歩道の花だんとベンチの間かく

/** 場所ごとに決まった番号（0〜n-1）。駅が変わっても、同じ場所の花だんは同じ形のまま。 */
const pick = (x, z, n) => (((x * 7 + z * 13) % n) + n) % n;

/**
 * paved：舗装するマス "x,z" / path：出入口から歩道までの道 / low：線路の通る、低いところ（舗装しない） / beds：花だん { x, z, w, d, kind }
 * street：歩道の外がわの花だんとベンチ { x, z, dir（街の側）, kind: "flower" | "bench" }
 */
export function planYard(map, outside, plaza = null) {
  const { grid } = map, paved = new Set(), low = new Set();
  // 線路の行は、とちゅうまでしか敷いていなくても低いまま（線路がのびる場所だとわかるように）。
  for (const pl of map.byBehavior("rail")) {
    if (pl.floor !== 0 || pl.rot % 2) continue;
    for (let d = 0; d < map.part(pl).size[1]; d++) for (let x = 0; x < grid.width; x++) low.add(key(x, pl.z + d));
  }
  for (let z = 0; z < grid.depth; z++) for (let x = 0; x < grid.width; x++) {
    if (!map.floorAt(0, x, z) && !map.isOpening(0, x, z) && !low.has(key(x, z))) paved.add(key(x, z));
  }
  const open = (x, z) => paved.has(key(x, z)) && !outside.paved.has(key(x, z)) && !outside.reserved.has(key(x, z));
  const sky = (x, z) => grid.levels.every((f) => f === 0 || (!map.floorAt(f, x, z) && !(f === 1 && outside.decked.has(key(x, z)))));
  const beds = [];
  for (let j = 0; j * PITCH[1] < grid.depth; j++) for (let i = 0; i * PITCH[0] < grid.width; i++) {
    const r = { x: i * PITCH[0] + BED.x, z: j * PITCH[1] + BED.z, w: BED.w, d: BED.d };
    const around = rectCells({ x: r.x - 1, z: r.z - 1, w: r.w + 2, d: r.d + 2 });
    if (around.every((c) => open(c.x, c.z)) && rectCells(r).every((c) => sky(c.x, c.z))) beds.push({ ...r, kind: pick(i, j, 3) });
  }
  return { paved, path: outside.paved, low, beds, street: streetItems(outside, plaza) };
}

/** 歩道のいちばん外がわ。人は内がわを歩くので、ふちに寄せて置く。外階段・出入口の道・バスのりばの前はあける。 */
function streetItems(outside, plaza) {
  const { grid } = outside, n = outside.cfg.sidewalk, out = [];
  const keep = new Set(outside.descents.flatMap((d) => rectCells(d.landing)).map((c) => key(c.x, c.z)));
  const clear = (x, z) => outside.isSidewalk(x, z) && [outside.reserved, outside.paved, keep].every((s) => !s.has(key(x, z)));
  const add = (x, z, dir, i) => {
    const along = dir % 2 === 0; // 手前と奥の辺は、x の向きにならぶ
    if (![-2, -1, 0, 1, 2].every((k) => clear(x + (along ? k : 0), z + (along ? 0 : k)))) return;
    if (plaza && dir === 0 && Math.abs(x + 0.5 - plaza.busStop.x) < 5) return;
    out.push({ x, z, dir, kind: i % 3 === 1 ? "bench" : "flower" });
  };
  for (let i = 0, x = 2; x < grid.width - 1; x += STEP, i++) { add(x, grid.depth + n - 1, 0, i); add(x, -n, 2, i + 1); }
  for (let i = 0, z = 2; z < grid.depth - 1; z += STEP, i++) { add(grid.width + n - 1, z, 1, i); add(-n, z, 3, i + 1); }
  return out;
}
