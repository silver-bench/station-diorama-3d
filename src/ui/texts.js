// 画面に出す短い文。小学1年生が読めるよう、ひらがな・カタカナだけで書く。
/** 接客イベント 6 種の見出しと、レポートでの短い名前。 */
export const QUESTS = {
  clock: { icon: "🕒", title: "ホームの じかんあんない", short: "とけい" },
  change: { icon: "💴", title: "きっぷうりばの まどぐち", short: "おつり" },
  kanji: { icon: "🔤", title: "かんばん みちあんない", short: "かんじ" },
  count: { icon: "🚃", title: "のりおり にんずうチェック", short: "にんずう" },
  lost: { icon: "🎒", title: "わすれものセンター", short: "わすれもの" },
  access: { icon: "🛗", title: "みんなの みちあんない", short: "バリアフリー" },
};

export const REASONS = {
  outside: "はみだしてるよ",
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
