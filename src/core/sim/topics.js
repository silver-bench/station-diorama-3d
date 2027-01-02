// 出題の単位（topic）と教科。メニューの「べんきょうの しかた」で、教科の割合が変わる。

export const SUBJECT_MODES = ["kokugo", "balance", "math"];
export const MATH = ["clock", "change", "count", "stock", "family", "seats"];
export const LIFE = ["lost", "access"]; // どちらの教科でもない、駅のおしごと

/** 教科ごとの topic。国語は、小1の漢字と問題パック。 */
export const isKokugo = (topic) => topic === "kanji" || topic.startsWith("study:");

export function topicsOf(subject, study) {
  if (subject === "math") return MATH;
  if (subject === "life") return LIFE;
  return ["kanji", ...(study?.topics("kokugo") ?? [])];
}

export function shuffled(list, random) {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/** まちがえたあとの正解は、コインを半分にする（5コイン単位）。総当たりで かせげないように。 */
export const reducedReward = (coins) => Math.max(5, Math.floor(coins / 10) * 5);
