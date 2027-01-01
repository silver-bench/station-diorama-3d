/** ?debug=1 のときだけ出す診断表示。描画回数は影の分もふくめて数える。 */
export class DebugHud {
  constructor(renderer, audio) {
    this.renderer = renderer;
    this.audio = audio;
    renderer.info.autoReset = false;
    this.el = Object.assign(document.createElement("pre"), { id: "debugHud" });
    document.body.append(this.el);
    this.frames = 0;
    this.since = performance.now();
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
    this.el.textContent = [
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
