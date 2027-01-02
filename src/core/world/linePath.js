// 電車の通り道。ふつうの線路はまっすぐ。LRT は、駅を出ると道路の高さへおりて、外周の道路の併用軌道へ曲がる。
// 座標はマスの番号と同じ単位（駅の左上が 0,0）で、x は右へ進む道のり。

/** えらべる、LRT の曲がる向き。auto は tramTurn が決める。 */
export const LRT_TURNS = { auto: null, front: 1, back: -1, straight: 0 };

/**
 * LRT が外周の道路をどちらへ曲がるか。1：手前 / -1：奥 / 0：まっすぐ。mode（LRT_TURNS のどれか）が auto でなければ、そのとおりにする。
 * auto では、ほかの線路をまたがない側を選ぶ（電車どうしがぶつからないように）。両側に線路があれば、まっすぐ進む。
 */
export function tramTurn(rows, z, mode = "auto") {
  if (LRT_TURNS[mode] !== null && LRT_TURNS[mode] !== undefined) return LRT_TURNS[mode];
  const other = rows.filter((r) => r.f === 0 && r.z !== z);
  if (!other.some((r) => r.z > z)) return 1;
  return other.some((r) => r.z < z) ? 0 : -1;
}

/** ふみきりでの、道路の上がりぐあい（0：道路の高さ / 1：レールの高さ）。d は線路の中心からの距離。車も LRT も、これに合わせて上がる。 */
export const crossingRise = (d) => Math.max(0, Math.min(1, (3 - Math.abs(d)) / 1.45));

/**
 * 道のり x のところの { x, z, y, dx, dz }。y は駅の中での高さからの差、(dx, dz) は進む向き。
 * over は、道路の上で横切る線路の中心の z の一覧（core/world/town.js が決める）。そこでは、レールの高さまで上がる。
 */
export function tramPoint(x, { width, z, turn, town, over = [] }) {
  const right = x > width / 2, out = right ? x - width : -x; // 駅のふちからの道のり
  const c = z + 0.5, { tram, curve } = town, start = tram - curve, side = right ? 1 : -1;
  const edge = right ? width : 0;
  const y = -0.3 * smooth((out - 0.2) / (start - 0.4));
  if (!turn || out <= start) return { x, z: c, y, dx: 1, dz: 0 };
  const arc = (Math.PI / 2) * curve, s = out - start;
  const a = Math.min(s, arc) / curve, rest = Math.max(0, s - arc);
  const at = c + turn * ((1 - Math.cos(a)) * curve + rest), rise = Math.max(0, ...over.map((o) => crossingRise(at - o)));
  return {
    x: edge + side * (start + Math.sin(a) * curve), z: at, y: y + rise * (LIFT - y),
    dx: Math.cos(a), dz: side * turn * Math.sin(a), // 左側では道路から駅へ、右側では駅から道路へ進む
  };
}

const LIFT = 0.03; // 横切る線路のレールより、ほんの少し上
const smooth = (k) => { const t = Math.max(0, Math.min(1, k)); return t * t * (3 - 2 * t); };
