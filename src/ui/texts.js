// 画面に出す短い文。小学1年生が読めるよう、ひらがな・カタカナだけで書く。
/** 接客イベント 9 種の見出しと、レポートでの短い名前。 */
export const QUESTS = {
  clock: { icon: "🕒", title: "ホームの じかんあんない", short: "とけい" },
  change: { icon: "💴", title: "きっぷうりばの まどぐち", short: "おつり" },
  kanji: { icon: "🔤", title: "かんばん みちあんない", short: "かんじ" },
  count: { icon: "🧍", title: "のりおり にんずうチェック", short: "にんずう" },
  lost: { icon: "🎒", title: "わすれものセンター", short: "わすれもの" },
  access: { icon: "🛗", title: "みんなの みちあんない", short: "バリアフリー" },
  stock: { icon: "📦", title: "ばいてんの しいれチェック", short: "しいれ" },
  family: { icon: "🎫", title: "かぞくの きっぷ", short: "かぞくきっぷ" },
  seats: { icon: "🚃", title: "ホームの しゃりょうチェック", short: "しゃりょう" },
};

/** 昇進したときに、新しくできるようになること（階級の番号ごと）。 */
export const UNLOCKS = {
  1: ["🚌 えきまえに どうろと ロータリーが できたよ"],
  2: ["🚋 LRTの せんろが つかえるよ。まちの どうろを はしるよ"],
  3: ["🏢 3Fが つかえるよ", "🚄 しんかんせんの せんろが つかえるよ"],
  4: ["🌆 うつのみやが おおきな まちに なったよ"],
};

export const REASONS = {
  outside: "はみだしてるよ",
  lockedPart: "しょうしんすると つかえるよ",
  lockedFloor: "3Fは「えきちょう」に なると つかえるよ",
  wrongFloor: "この かいには おけないよ",
  needFloor: "さきに ゆかを おいてね",
  occupied: "ここは ぶつかってるよ",
  opening: "かいだんや エレベーターの あなだよ",
  floorInWay: "ゆかに ぶつかってるよ。さきに けしてね",
  railInWay: "せんろに ぶつかってるよ",
  railFull: "もう せんろが あるよ",
  same: "もう おなじ ものが あるよ",
  noCoins: "コインが たりないよ",
  hasObject: "うえに のっている ものを さきに けしてね",
  routeRail: "でんしゃの とおる せんろは まとめて けせないよ",
  nothing: "けす ものが ないよ",
  trainHere: "でんしゃが いるから ちょっと まってね",
};
