// ゲーム全体の定数。数値の調整はここだけで済むようにする。
const FLOOR_HEIGHT = 5;

/** 階の定義。階の番号は level（1F = 0）で、床の高さは level × 5m。B1F（-1）や 3F（2）は行を足して拡張する。 */
const FLOORS = [
  { label: "1F", level: 0 },
  { label: "2F", level: 1 },
].map((f) => ({ ...f, y: f.level * FLOOR_HEIGHT }));

export const CONFIG = {
  floorHeight: FLOOR_HEIGHT,
  railDrop: 1,
  floors: FLOORS,
  /** 最初のマップ。座標の原点はこの大きさで決まり、広がっても動かない（右と手前にだけ広がる）。 */
  map: { width: 24, depth: 16 },

  economy: { startCoins: 300, refundRate: 1, testCoins: 99999 },

  ranks: [
    { min: 0, name: "みならい えきちょう", area: { width: 24, depth: 16 } },
    { min: 20, name: "えきいん", area: { width: 32, depth: 16 } },
    { min: 50, name: "じょやく", area: { width: 32, depth: 24 } },
    { min: 100, name: "えきちょう", area: { width: 36, depth: 24 } },
    { min: 200, name: "うつのみや エリアちょう", area: { width: 40, depth: 28 } },
  ],

  day: { trainsPerDay: 4 },

  /** 1日1回の じこしんこく と、しごとを おわった 次の日のボーナス。 */
  daily: {
    claims: [
      { id: "homework", label: "✏️ しゅくだい おわった！", coins: 50 },
      { id: "chores", label: "🧹 おてつだい した！", coins: 30 },
      { id: "sports", label: "🏃 うんどう・ならいごと がんばった！", coins: 30 },
    ],
    reportCoins: 50,
    finishBonus: 100,
    earlyBonus: 50,
    earlyHour: 20,
  },

  train: {
    cars: 2,
    carLength: 7,
    doorOffsets: [-2, 2],
    perCar: 5,
    firstWait: 3,
    interval: 15,
    arriveTime: 6,
    departTime: 6,
    doorTime: 0.9,
    dwell: 11,
    maxDwell: 16,
    alightEvery: 0.6,
    boardAfter: 2.6,
    farX: 48,
  },

  elevator: { capacity: 4, speed: 2.6, openTime: 1.6 },

  passenger: {
    max: 70,
    spawnEvery: 2.7,
    openingRush: 5,
    maxBoarders: 26,
    types: {
      normal: { weight: 0.68, speed: 2.3, need: "thirst", needRate: 0.4 },
      elder: { weight: 0.19, speed: 1.5, need: "rest", needRate: 0.75 },
      wheel: { weight: 0.13, speed: 1.8, need: null, needRate: 0, noStairs: true },
    },
    ticketRate: 0.35,
    crowdAfter: 3,
    giveUpAfter: 32,
    eyeHeight: 1.5,
  },
};
