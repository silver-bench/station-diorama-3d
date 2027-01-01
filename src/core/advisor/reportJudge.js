// 「きょうの できごと」を読んで、師匠のほめことばと、駅のニュースを作る。通信も API キーも使わない。
//
// 判定の形: async judge({ text, mood }) => { comment, news }
// 将来は同じ形の GeminiReportJudge を作り、createReportJudge(new GeminiReportJudge(...)) と渡す。
// 失敗・時間切れ・形のちがう答えのときは、ここの定型文に戻る。

export const MOODS = [
  { id: "fun", label: "😄 たのしかった" },
  { id: "effort", label: "💪 がんばった" },
  { id: "surprise", label: "😮 びっくりした" },
];
export const REPORT_MAX = 200;

/** words はひらがなと漢字で書く（カタカナはひらがなにして比べる）。上にあるほど優先する。 */
const TOPICS = [
  { id: "sad", words: ["かなし", "けんか", "いやだ", "つらい", "つらか", "ないた", "ないちゃ", "おこられ", "できなかった", "まけた", "悲し", "泣い", "負け"],
    praise: "そうか、そんな ことが あったんだね。はなして くれて ありがとう。きみの みかただよ。", news: "えきの みんなが きみを おうえんして います！ あしたは きっと いいひ！" },
  { id: "math", words: ["さんすう", "算数", "けいさん", "計算", "たしざん", "ひきざん", "かけざん", "九九", "くくを", "くくの"],
    praise: "さんすうを がんばったんだね！ うんちんの けいさんも おまかせだ！", news: "えきに けいさん めいじん あらわる！ きっぷの おつりも ばっちり！" },
  { id: "kanji", words: ["かんじ", "漢字", "かきとり", "もじ", "ひらがな"],
    praise: "じを ていねいに かけるのは、えきの かんばんを つくる ときにも だいじだよ！", news: "えきの かんばんが とても よみやすいと だいひょうばん！" },
  { id: "reading", words: ["おんどく", "音読", "どくしょ", "読書", "ほんを", "えほん", "本を", "絵本"],
    praise: "たくさん よむと、えきの アナウンスも じょうずに なるよ！", news: "えきの アナウンスが すてきな こえだと わだいに！" },
  { id: "climbing", words: ["ぼるだりんぐ", "くらいみんぐ"],
    praise: "ボルダリング！ うえまで あきらめない こころが かっこいいね！", news: "えきに ボルダリングの たつじん とうじょう！ かいだんも すいすい！" },
  { id: "skate", words: ["すけぼ", "すけーと"],
    praise: "スケボーに のれるなんて すごい！ バランスかんかくは でんしゃの うんてんしさん なみだね！", news: "スケボー めいじんが えきに やってきた！ みんなが はくしゅ！" },
  { id: "help", words: ["てつだ", "手伝", "そうじ", "掃除", "かたづけ", "片付", "おさら", "せんたく", "おつかい"],
    praise: "ひとの ために うごけるのは、りっぱな えきちょうの しるしだよ！", news: "おてつだいの おかげで、えきが ぴかぴかに なりました！" },
  { id: "homework", words: ["しゅくだい", "宿題", "べんきょう", "勉強", "どりる"],
    praise: "やることを きちんと やったんだね。さすがだ！", news: "まじめな えきちょうの えきは、でんしゃも じかん ぴったり！" },
  { id: "sports", words: ["うんどう", "運動", "たいいく", "体育", "さっかー", "やきゅう", "野球", "すいえい", "すいみんぐ", "ぷーる", "なわとび", "かけっこ", "てつぼう", "だんす", "たいそう", "ならいごと", "ぴあの"],
    praise: "いっぱい れんしゅう したんだね！ げんきな からだは えきの たからものだ！", news: "げんきいっぱいの えきちょうに、おきゃくさんも にっこり！" },
  { id: "train", words: ["でんしゃ", "電車", "しんかんせん", "新幹線", "きかんしゃ", "せんろ", "えきに"],
    praise: "でんしゃの はなしは わたしも だいすきだ！ きみは ほんものの でんしゃはかせだね！", news: "でんしゃはかせの えきに、ぜんこくから ファンが あつまって います！" },
  { id: "friend", words: ["ともだち", "友だち", "友達", "なかよ", "いっしょに"],
    praise: "ともだちと なかよく できたんだね。えがおが ふえる えきと おなじだ！", news: "なかよしの わが ひろがって、えきは えがおで いっぱい！" },
  { id: "food", words: ["きゅうしょく", "給食", "たべ", "食べ", "おいし", "ごはん", "おやつ"],
    praise: "おいしく たべると げんきが でるね！ えきべんも たべたく なってきたよ！", news: "えきべんが だいにんき！ おいしい においが ホームまで！" },
  { id: "play", words: ["あそん", "あそび", "あそぼ", "遊", "こうえん", "公園", "げーむ", "おにごっこ"],
    praise: "たくさん あそぶのも だいじな しごとだよ！", news: "えきまえに たのしい わらいごえが ひびいて います！" },
  { id: "school", words: ["がっこう", "学校", "せんせい", "先生", "じゅぎょう"],
    praise: "がっこうの はなしを きかせて くれて うれしいよ！", news: "つうがくの みんなも にこにこで えきを つかって います！" },
];

const MOOD_LINES = {
  fun: { lead: "たのしい いちにちで よかった！", news: "きょうの えきは たのしい きもちで いっぱい！" },
  effort: { lead: "よく がんばったね！", news: "がんばる えきちょうに、みんなが エールを おくって います！" },
  surprise: { lead: "おお、それは びっくりだ！", news: "びっくり ニュースに、えきじゅうが おおさわぎ！" },
  none: { lead: "おしえて くれて ありがとう！", news: "きょうも えきは へいわで にこにこです！" },
};
const LONG = 30;

/** くらべやすくする。空白を消し、全角英数をそろえ、カタカナをひらがなにする。 */
const normalize = (text) => String(text ?? "").normalize("NFKC").toLowerCase().replace(/\s+/g, "")
  .replace(/[ァ-ヶ]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0x60));

/** 見つかった話題の id。優先順に並ぶ。 */
export function findTopics(text) {
  const t = normalize(text);
  return TOPICS.filter((topic) => topic.words.some((w) => t.includes(w))).map((topic) => topic.id);
}

/** 同じ入力なら、いつも同じ答えになる。入力した文そのものは、答えに入れない。 */
export function judgeReport({ text = "", mood = "" } = {}) {
  const topics = findTopics(text).map((id) => TOPICS.find((t) => t.id === id));
  const base = MOOD_LINES[mood] ?? MOOD_LINES.none;
  const sad = topics[0]?.id === "sad";
  const lines = sad ? [topics[0].praise] : [base.lead, ...topics.slice(0, 2).map((t) => t.praise)];
  if (!sad && [...normalize(text)].length >= LONG) lines.push("くわしく おはなし できて すばらしい！");
  else if (!sad && !topics.length) lines.push("あしたも おはなしを きかせてね！");
  return { comment: lines.join(" "), news: topics[0]?.news ?? base.news };
}

export function createReportJudge(main = null, timeoutMs = 6000) {
  return {
    async judge(input) {
      if (main) {
        let timer;
        try {
          const timeout = new Promise((_, reject) => { timer = setTimeout(() => reject(new Error("timeout")), timeoutMs); });
          const r = await Promise.race([main.judge(input), timeout]);
          if (typeof r?.comment === "string" && r.comment && typeof r.news === "string" && r.news) return { comment: r.comment.slice(0, 300), news: r.news.slice(0, 300) };
        } catch (e) { console.warn("reportJudge", e); } finally { clearTimeout(timer); }
      }
      return judgeReport(input);
    },
  };
}
