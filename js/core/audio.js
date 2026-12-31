// 効果音。音声ファイルは使わず Web Audio API で合成する。
const N = { C5: 523.25, D5: 587.33, E5: 659.25, G5: 783.99, A5: 880, C6: 1046.5, E6: 1318.5, G6: 1568 };

const SOUNDS = {
  start: [[N.C5, 0, 0.3], [N.E5, 0.12, 0.3], [N.G5, 0.24, 0.3], [N.C6, 0.36, 0.7]],
  bell: [[N.G5, 0, 0.55], [N.E5, 0.28, 0.55], [N.A5, 0.56, 0.55], [N.G5, 0.84, 0.55], [N.C6, 1.12, 1.1]],
  door: [[N.E6, 0, 0.35], [N.C6, 0.22, 0.45], [N.E6, 0.6, 0.35], [N.C6, 0.82, 0.45]],
  gate: [[2093, 0, 0.09, "square", 0.05]],
  coin: [[987.77, 0, 0.09, "square", 0.06], [1318.5, 0.08, 0.28, "square", 0.06]],
  happy: [[N.G5, 0, 0.16, "triangle"], [N.C6, 0.1, 0.16, "triangle"], [N.E6, 0.2, 0.35, "triangle"]],
  place: [[330, 0, 0.09, "triangle", 0.3], [494, 0.06, 0.16, "triangle", 0.25]],
  erase: [[420, 0, 0.1, "triangle", 0.25], [280, 0.08, 0.18, "triangle", 0.25]],
  tap: [[720, 0, 0.06, "sine", 0.14]],
  no: [[233, 0, 0.13, "triangle", 0.25], [196, 0.14, 0.2, "triangle", 0.25]],
  rank: [[N.C5, 0, 0.2], [N.C5, 0.16, 0.2], [N.G5, 0.32, 0.3], [N.E5, 0.56, 0.2], [N.G5, 0.72, 0.2], [N.C6, 0.88, 1.2], [N.E6, 0.88, 1.2], [N.G6, 0.88, 1.2]],
};
const GAP = { gate: 0.12, coin: 0.2, happy: 0.25 };

export class AudioPlayer {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this.last = {};
    document.addEventListener("visibilitychange", () => {
      if (!this.ctx) return;
      if (document.hidden) this.ctx.suspend(); else this.resume();
    });
    // iPad では、ほかのアプリの音などで止まることがある。次のタップで再開する。
    document.addEventListener("pointerup", () => this.resume());
  }

  /** かならずタップの処理の中から呼ぶ（iPad Safari の制限）。 */
  unlock() {
    if (!this.ctx) {
      const AC = window.AudioContext ?? window.webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.master.gain.value = 0.6;
      this.master.connect(this.ctx.destination);
      const src = this.ctx.createBufferSource();
      src.buffer = this.ctx.createBuffer(1, 1, 22050);
      src.connect(this.master);
      src.start();
    }
    this.resume();
  }

  resume() {
    if (this.ctx && this.ctx.state !== "running") this.ctx.resume().catch(() => {});
  }

  play(name) {
    if (!this.ctx || this.muted || this.ctx.state !== "running") return;
    const now = this.ctx.currentTime;
    if (now - (this.last[name] ?? -9) < (GAP[name] ?? 0.03)) return;
    this.last[name] = now;
    for (const [freq, at, len, type = "sine", vol = 0.22] of SOUNDS[name]) {
      const osc = this.ctx.createOscillator(), g = this.ctx.createGain();
      osc.type = type;
      osc.frequency.value = freq;
      g.gain.setValueAtTime(0, now + at);
      g.gain.linearRampToValueAtTime(vol, now + at + 0.012);
      g.gain.exponentialRampToValueAtTime(0.0008, now + at + len);
      osc.connect(g).connect(this.master);
      osc.start(now + at);
      osc.stop(now + at + len + 0.02);
    }
  }
}
