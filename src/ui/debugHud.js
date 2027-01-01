/** ?debug=1 のときだけ出す診断表示。描画回数は影の分もふくめて数える。 */
export class DebugHud {
  constructor(renderer, audio, { testMode, night, nextDay, quest, rush }) {
    this.renderer = renderer;
    this.audio = audio;
    renderer.info.autoReset = false;
    this.el = Object.assign(document.createElement("div"), { id: "debugHud" });
    this.text = document.createElement("pre");
    this.button = Object.assign(document.createElement("button"), { id: "testBtn", type: "button", onclick: () => testMode(!this.testMode) });
    const button = (id, textContent, onclick) => Object.assign(document.createElement("button"), { id, type: "button", textContent, onclick });
    this.el.append(this.text, this.button, button("nightBtn", "🌙 よるにする", night), button("nextDayBtn", "⏩ つぎのひへ", nextDay), button("questBtn", "❗ イベント発生", quest), button("rushHudBtn", "🔔 ラッシュ発生", rush));
    document.body.append(this.el);
    this.setTestMode(false);
    this.frames = 0;
    this.since = performance.now();
  }

  setTestMode(on) {
    this.testMode = on;
    this.button.textContent = `検証モード（コイン最大） ${on ? "ON" : "OFF"}`;
    this.button.setAttribute("aria-pressed", on);
  }

  /** 描画の直前に呼ぶ。 */
  begin() { this.renderer.info.reset(); }

  /** 描画の直後に呼ぶ。0.5秒ごとに書きかえる。 */
  end(now = performance.now()) {
    this.frames++;
    const span = now - this.since;
    if (span < 500) return;
    const standalone = navigator.standalone === true || matchMedia("(display-mode: standalone)").matches;
    this.stats = {
      fps: Math.round((this.frames * 1000) / span),
      calls: this.renderer.info.render.calls,
      triangles: this.renderer.info.render.triangles,
      audio: this.audio.state,
    };
    this.text.textContent = [
      `FPS ${this.stats.fps}`,
      `draw ${this.stats.calls}`,
      `tri ${this.stats.triangles}`,
      `audio ${this.stats.audio}`,
      `screen ${innerWidth}x${innerHeight} @${devicePixelRatio}`,
      `standalone ${standalone ? "yes" : "no"}`,
    ].join("\n");
    this.frames = 0;
    this.since = now;
  }
}
