/**
 * 師匠（ベテラン総駅長）のコメント。
 *
 * アドバイザーの形: { comment(eventName, context) => Promise<string | null> }
 * 将来は同じ形の GeminiAdvisor を作り、createAdvisor() で
 *   return withFallback(new GeminiAdvisor("https://…中継サーバー…"), scripted);
 * のように差し替える。API キーはブラウザ側に置かないこと（SPEC.md 7章）。
 */
export class ScriptedAdvisor {
  constructor(lines, random = Math.random) {
    this.lines = lines;
    this.random = random;
  }

  async comment(eventName, context = {}) {
    const list = this.lines[eventName];
    if (!list?.length) return null;
    const line = list[Math.floor(this.random() * list.length)];
    return line.replace(/\{(\w+)\}/g, (_, k) => context[k] ?? "");
  }
}

/** main が失敗したり遅かったりしたら、backup のコメントを使う。 */
export function withFallback(main, backup, timeoutMs = 6000) {
  return {
    async comment(eventName, context) {
      try {
        const timeout = new Promise((_, reject) => setTimeout(() => reject(new Error("timeout")), timeoutMs));
        const text = await Promise.race([main.comment(eventName, context), timeout]);
        if (text) return text;
      } catch (e) { console.warn("advisor", e); }
      return backup.comment(eventName, context);
    },
  };
}

export const createAdvisor = (lines) => new ScriptedAdvisor(lines);
