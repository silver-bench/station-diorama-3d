// ゲーム全体の定数。数値の調整はここだけで済むようにする。
const FLOOR_HEIGHT = 5;

/** 階の定義。階の番号は level（1F = 0）で、床の高さは level × 5m。unlock は、使えるようになる階級の番号。B1F（-1）は行を足して拡張する。 */
const FLOORS = [
  { label: "1F", level: 0 },
  { label: "2F", level: 1, unlock: 1 },
  { label: "3F", level: 2, unlock: 3 },
].map((f) => ({ ...f, y: f.level * FLOOR_HEIGHT }));

export const CONFIG = {
  floorHeight: FLOOR_HEIGHT,
  railDrop: 1,
  floors: FLOORS,
  /** 最初のマップ。座標の原点はこの大きさで決まり、広がっても動かない（右と手前にだけ広がる）。 */
  map: { width: 24, depth: 16 },

  economy: { startCoins: 300, refundRate: 1, testCoins: 99999 },

  ranks: [
    { min: 0, name: "みならい えきちょう", short: "みならい", area: { width: 24, depth: 16 } },
    { min: 20, name: "えきちょう ほさ", short: "ほさ", area: { width: 32, depth: 16 } },
    { min: 50, name: "ふく えきちょう", short: "ふくえきちょう", area: { width: 32, depth: 24 } },
    { min: 100, name: "えきちょう", short: "えきちょう", area: { width: 36, depth: 24 } },
    { min: 200, name: "うつのみや エリアちょう", short: "エリアちょう", area: { width: 40, depth: 28 } },
  ],

  /**
   * 1日の電車の本数：はじめの路線で base 本、路線系統が1つ増えるごとに +perLine 本、max 本まで。
   * seconds は営業時間の目安。本数で割った間かくで、順番に電車を出す。legacy は、本数の記録がない古いセーブの1日の本数。
   */
  day: { base: 6, perLine: 2, max: 12, seconds: 240, legacy: 4 },

  /**
   * 駅と街のつなぎ目（CONTEXT.md の「外界接続ソケット規格」）。単位は m＝マス。
   * sidewalk: 外周の歩道の幅 / stairsRun: 外階段の水平の長さ / liftSize: 街側エレベーターの一辺 / street: 歩道を歩く最大の長さ（streetMin より短い道は、ほかにあれば使わない）
   */
  outside: { sidewalk: 3, stairsRun: 6, liftSize: 2, street: 9, streetMin: 3 },

  /**
   * 駅のまわりの街（core/world/town.js）。数字は、駅のふちからの距離（m）。
   * 内帯 0〜inner：歩道（外階段・街側エレベーター）/ 中帯 inner〜outer：道路・ロータリー・LRT の併用軌道 / 外帯 outer〜：建物
   * road は道路のはば、car は車の走る線、bay はタクシーのりば、tram は LRT の軌道の中心、curve は LRT の曲がる半径。
   */
  town: { inner: 3, outer: 9, road: [3.9, 8.9], car: 4.95, bay: 7.9, tram: 7.35, curve: 3.5, roadY: -1, reach: 48 },

  /** お店に立ち寄る範囲（正面から歩いて何マスか）。近くを通った人が、カタログの lure の割合で買う。 */
  shop: { radius: 3 },

  /** むずかしさ（Lv.1〜levels）。1問のコインは、Lv.1 の額から Lv.10 の額まで、5コイン単位で少しずつ増える。 */
  quest: {
    levels: 10,
    coins: { study: [20, 70], clock: [25, 80], change: [25, 80], kanji: [20, 70], count: [25, 80], lost: [20, 70], access: [20, 70], stock: [25, 80], family: [25, 80], seats: [25, 80] },
  },

  /**
   * 1日の上限と、問題を たくさん といたときの コインの へりかた。smiles は昇進に数える えがおで、guest（お客さん・お店）と study（べんきょう）に分ける。
   * 合計 30 は、階級のあいだ（20・30・50・100）より大きくならないので、昇進は1日に1回まで。
   * coins は、きょう何問目までか（upTo）と、その間の割合（rate）か決まった額（flat）。「❗」とドリルをいっしょに数える。
   * kokugoLevel：国語は むずかしさで問題があまり変わらないので、報酬はこのレベルまで。
   */
  limits: { smiles: { guest: 10, study: 20 }, coins: [{ upTo: 10, rate: 1 }, { upTo: 20, rate: 0.5 }, { upTo: 40, flat: 5 }], kokugoLevel: 5 },

  /** こくごドリル。1セット size 問。さいごまで とくと smiles。review は、まえに まちがえた問題を先に出す数。 */
  drill: { size: 5, smiles: 2, review: 2 },

  /**
   * 「べんきょうの しかた」ごとの教科の割合（国語 / 算数 / どちらでもない おしごと）。rushMath は こくごメインの、
   * balanceMath は バランスの、ラッシュの3問目が算数になる割合。
   */
  study: { weights: { kokugo: { kokugo: 15, math: 4, life: 1 }, balance: { kokugo: 9, math: 9, life: 2 }, math: { kokugo: 4, math: 15, life: 1 } }, rushMath: 0.3, balanceMath: 0.5 },

  /** チュートリアル。reward は完了のごほうび、edges は「ホームの はし」の必要な数、boarders は はじめての電車に乗る人数、trainWait は電車が来るまでの秒数。 */
  tutorial: { reward: 200, edges: 6, boarders: 4, trainWait: 12 },

  /** 接客イベント。waitFor 秒たつと、お客さんはあきらめずに、そのまま歩き出す。 */
  service: {
    perDay: [2, 3],
    waitFor: 75,
    smiles: 2,
  },

  /** おしごとラッシュ。電車がついたときに 1日 perDay 回、showFor 秒だけボタンが出る。slots の中から1つずつ選んだ3問で、coins は Lv.1 と Lv.10 のクリアボーナス。 */
  rush: { perDay: [2, 3], showFor: 30, slots: [["clock", "seats"], ["change", "family", "stock"], ["kanji"]], coins: [60, 180], smiles: 5 },

  /** かんじ図鑑。every 字あつめるごとに coins がもらえる。 */
  kanji: { every: 10, coins: 100 },

  /** 1日1回の じこしんこく と、しごとを おわった 次の日のボーナス。 */
  daily: {
    claims: [
      { id: "homework", label: "✏️ しゅくだい おわった！", coins: 50 },
      { id: "chores", label: "🧹 おてつだい した！", coins: 30 },
      { id: "sports", label: "🏃 うんどう・ならいごと がんばった！", coins: 30 },
    ],
    reportCoins: 50,
    finishBonus: 100,
    // よる 7じ30ぷん までに、あそんだ時間が 30ぷん いないで おわれたとき。grace は、おわったあとに ながめていても よい秒数。
    earlyBonus: 100,
    early: { time: "19:30", minutes: 30, grace: 120, warn: 5 },
  },

  train: {
    cars: 2,
    carLength: 7,
    doorOffsets: [-2, 2],
    perCar: 5,
    firstWait: 10, // 街から歩いてくる人が、1本目にも間に合うように
    interval: 15, // 同じ線路に、次の電車が来るまで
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
      normal: { weight: 0.745, speed: 2.3, need: "thirst", needRate: 0.4 },
      elder: { weight: 0.19, speed: 1.5, need: "rest", needRate: 0.75 },
      wheel: { weight: 0.065, speed: 1.8, need: null, needRate: 0, noStairs: true },
    },
    ticketRate: 0.35,
    crowdAfter: 3,
    giveUpAfter: 32,
    eyeHeight: 1.5,
  },
};
