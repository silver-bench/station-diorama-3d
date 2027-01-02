// 画面の きれいさ（3だんかい）。「じどう」では、機械に合わせて始め、おそければ1だんずつ下げる。

/**
 * ratio：画素の細かさの上限 / shadow：影の画像の大きさ（0 なら太陽の影なし。足もとの丸い影は残る）/ every：影を何フレームごとに描くか
 * people：いちどに駅にいる人数の上限（null なら config のまま）/ fewCars：街の車を半分だけ描く
 */
export const LEVELS = {
  high: { ratio: 2, shadow: 2048, every: 1, people: null, fewCars: false },
  mid: { ratio: 1.25, shadow: 1024, every: 3, people: null, fewCars: false },
  low: { ratio: 1, shadow: 0, every: 1, people: 45, fewCars: true },
};
const ORDER = ["high", "mid", "low"];
const SLOW_FPS = 28, WINDOW = 5;

/** Fire タブレット（Silk ブラウザ）は「ふつう」から。 */
export const firstLevel = (agent = "") => (/\bSilk\/|\bKF[A-Z]{2,}\b/.test(agent) ? "mid" : "high");

export class AutoQuality {
  /** apply(level の名前) は、段が変わるたびに呼ばれる。 */
  constructor(agent, apply) {
    this.agent = agent;
    this.apply = apply;
    this.auto = true;
    this.level = null;
    this.rest();
  }

  /** mode は "auto" か、固定する段の名前。 */
  choose(mode) {
    this.auto = mode === "auto";
    this.set(this.auto ? firstLevel(this.agent) : mode);
  }

  set(level) {
    this.rest();
    if (level === this.level) return;
    this.level = level;
    this.apply(level);
  }

  /** はかり直す（始めたとき、画面にもどったとき）。 */
  rest() { this.frames = this.time = 0; }

  /** 1フレームごとに、前からの秒数を渡す。WINDOW 秒の平均が SLOW_FPS より遅ければ、1だん下げる。下げたら true。 */
  tick(sec) {
    if (!this.auto || this.level === ORDER.at(-1)) return false;
    if (sec > 1) { this.rest(); return false; } // 画面を見ていなかった
    this.frames++;
    this.time += sec;
    if (this.time < WINDOW) return false;
    const slow = this.frames / this.time < SLOW_FPS;
    this.rest();
    if (slow) this.set(ORDER[ORDER.indexOf(this.level) + 1]);
    return slow;
  }
}
