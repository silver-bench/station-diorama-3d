// おみせの経営。売上は買ってもらうたびにコインになり、じゅんびひ（維持費）は終電のあとにまとめて払う。

/** 読み直しても変わらない、お店の名札。配置の id は読み直すと変わるので使わない。 */
export const shopKey = (pl) => `${pl.part},${pl.floor},${pl.x},${pl.z}`;

/** じゅんびひのあるお店ごとの { part, no, floor, sales, upkeep, profit }。no は同じお店が2つ以上あるときの番号（1つなら 0）。 */
export function shopRows(map, sales) {
  const shops = [...map.placements.values()].filter((pl) => map.part(pl).upkeep > 0);
  const count = new Map(), seen = new Map();
  for (const { part } of shops) count.set(part, (count.get(part) ?? 0) + 1);
  return shops.map((pl) => {
    const no = (seen.get(pl.part) ?? 0) + 1;
    seen.set(pl.part, no);
    const sold = sales.get(shopKey(pl)) ?? 0, { upkeep } = map.part(pl);
    return { part: pl.part, no: count.get(pl.part) > 1 ? no : 0, floor: pl.floor, sales: sold, upkeep, profit: sold - upkeep };
  });
}

/**
 * 立ち寄りやすい範囲。お店の正面のマスから歩いて radius マスまでに、どのお店があるかの表を作る。
 * お客さんの通り道がこの範囲にかかるほど、売上がのびる。壁やさくの向こう側は入らない。
 */
export function shopReach(map, nav, radius) {
  const reach = new Map();
  for (const pl of map.placements.values()) {
    const part = map.part(pl);
    if (!part.effect?.lure) continue;
    let ring = nav.frontOf(pl).filter((c) => map.isWalkable(pl.floor, c.x, c.z));
    const seen = new Set();
    for (let d = 0; d <= radius && ring.length; d++) {
      const next = [];
      for (const c of ring) {
        const i = map.grid.index(pl.floor, c.x, c.z);
        if (seen.has(i)) continue;
        seen.add(i);
        if (!reach.has(i)) reach.set(i, []);
        reach.get(i).push(pl);
        next.push(...nav.neighbors(pl.floor, c.x, c.z));
      }
      ring = next;
    }
  }
  return reach;
}
