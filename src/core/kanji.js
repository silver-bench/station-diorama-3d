// 小1かんじ図鑑。字のデータは data/kanji_grade1.json。問題に正解した字を覚え、まだの字から先に出題する。

export class KanjiBook {
  constructor(json, config) {
    this.cfg = config.kanji;
    this.cats = json?.cats ?? [];
    this.list = json?.kanji ?? [];
    this.byChar = new Map(this.list.map((k) => [k.c, k]));
    this.got = new Set();
  }

  get count() { return this.got.size; }
  get total() { return this.list.length; }

  /** 次に出す字。まだの字があれば、その中から選ぶ。avoid は、つづけて同じ字を出さないため。 */
  next(random = Math.random, avoid = null) {
    const fresh = this.list.filter((k) => !this.got.has(k.c));
    const pool = fresh.length ? fresh : this.list;
    const other = pool.filter((k) => k.c !== avoid);
    const from = other.length ? other : pool;
    return from[Math.floor(random() * from.length)];
  }

  /** 正解した字を図鑑に入れる。{ char, isNew, count, total, bonus } を返す。bonus は、every 字ごとのお祝いのコイン。 */
  collect(char) {
    const isNew = this.byChar.has(char) && !this.got.has(char);
    if (isNew) this.got.add(char);
    return { char, isNew, count: this.count, total: this.total, bonus: isNew && this.count % this.cfg.every === 0 ? this.cfg.coins : 0 };
  }

  serialize() { return [...this.got].join(""); }

  /** 80字にない字、重なった字、文字列でない値は捨てる。古いセーブ（undefined）なら 0 字から始まる。 */
  load(text) {
    this.got = new Set(typeof text === "string" ? [...text.slice(0, 1000)].filter((c) => this.byChar.has(c)) : []);
  }
}
