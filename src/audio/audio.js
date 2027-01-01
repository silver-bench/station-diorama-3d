// 効果音。音声ファイルは使わず Web Audio API で合成する。
const N = { C5: 523.25, D5: 587.33, E5: 659.25, G5: 783.99, A5: 880, C6: 1046.5, E6: 1318.5, G6: 1568 };

const SOUNDS = {
  start: [[N.C5, 0, 0.3], [N.E5, 0.12, 0.3], [N.G5, 0.24, 0.3], [N.C6, 0.36, 0.7]],
  bell: [[N.G5, 0, 0.55], [N.E5, 0.28, 0.55], [N.A5, 0.56, 0.55], [N.G5, 0.84, 0.55], [N.C6, 1.12, 1.1]],
  door: [[N.E6, 0, 0.35], [N.C6, 0.22, 0.45], [N.E6, 0.6, 0.35], [N.C6, 0.82, 0.45]],
  gate: [[2093, 0, 0.09, "square", 0.05]],
  coin: [[987.77, 0, 0.09, "square", 0.06], [1318.5, 0.08, 0.28, "square", 0.06]],
  happy: [[N.G5, 0, 0.16, "triangle"], [N.C6, 0.1, 0.16, "triangle"], [N.E6, 0.2, 0.35, "triangle"]],
  quest: [[N.E6, 0, 0.14, "triangle"], [N.E6, 0.18, 0.14, "triangle"], [N.G6, 0.36, 0.4, "triangle"]],
  place: [[330, 0, 0.09, "triangle", 0.3], [494, 0.06, 0.16, "triangle", 0.25]],
  erase: [[420, 0, 0.1, "triangle", 0.25], [280, 0.08, 0.18, "triangle", 0.25]],
  tap: [[720, 0, 0.06, "sine", 0.14]],
  no: [[233, 0, 0.13, "triangle", 0.25], [196, 0.14, 0.2, "triangle", 0.25]],
  rank: [[N.C5, 0, 0.2], [N.C5, 0.16, 0.2], [N.G5, 0.32, 0.3], [N.E5, 0.56, 0.2], [N.G5, 0.72, 0.2], [N.C6, 0.88, 1.2], [N.E6, 0.88, 1.2], [N.G6, 0.88, 1.2]],
};
const GAP = { gate: 0.12, coin: 0.2, happy: 0.25 };
const RESUME_WAIT = 500;

/** iPad の消音モードをゆるめるための、ごく短い無音の WAV（8kHz・8bit・モノラル）。 */
function silentWav() {
  const samples = 80;
  const u32 = (n) => String.fromCharCode(n & 255, (n >> 8) & 255, (n >> 16) & 255, (n >> 24) & 255);
  const u16 = (n) => u32(n).slice(0, 2);
  const wav = `RIFF${u32(36 + samples)}WAVEfmt ${u32(16)}${u16(1)}${u16(1)}${u32(8000)}${u32(8000)}${u16(1)}${u16(8)}data${u32(samples)}${"\x80".repeat(samples)}`;
  return `data:audio/wav;base64,${btoa(wav)}`;
}

/**
 * AudioContext は、「おと あり」でユーザーが操作したときの処理の中でだけ作る。
 * 「おと なし」のあいだは作らず、持っていれば閉じる。
 */
export class AudioPlayer {
  constructor(env = globalThis) {
    this.env = env;
    this.ctx = null;
    this.silent = null;
    this.muted = true; // セーブを読むまでは鳴らさない
    this.broken = false;
    this.last = {};
    const doc = env.document;
    // ボタンの処理より先に受けとる。どのタップでも、止まった音を起こせる。
    for (const type of ["pointerup", "touchend", "click", "keydown"]) doc.addEventListener(type, () => this.unlock(), true);
    doc.addEventListener("visibilitychange", () => (doc.hidden ? this.sleep() : this.wake()));
    env.addEventListener("pageshow", () => this.wake());
  }

  get state() { return this.muted ? "off" : this.ctx?.state ?? "none"; }

  setMuted(muted) {
    this.muted = muted;
    if (muted) this.release();
  }

  /** かならずユーザー操作の処理の中から呼ぶ（iPad Safari の制限）。 */
  unlock() {
    if (this.muted) return;
    try {
      if (this.ctx && (this.broken || this.ctx.state === "closed")) this.release();
      if (!this.ctx) this.create();
      const ctx = this.ctx;
      if (!ctx || ctx.state === "running") return;
      this.resume();
      // タップしても起きないときは、次のタップで作り直す。
      this.env.setTimeout(() => { if (ctx === this.ctx && ctx.state !== "running" && !this.env.document.hidden) this.broken = true; }, RESUME_WAIT);
    } catch { this.broken = true; }
  }

  create() {
    const AC = this.env.AudioContext ?? this.env.webkitAudioContext;
    if (!AC) return;
    this.setSession("playback");
    const ctx = (this.ctx = new AC());
    this.master = ctx.createGain();
    this.master.gain.value = 0.6;
    this.master.connect(ctx.destination);
    ctx.addEventListener("statechange", () => this.onState(ctx));
    const src = ctx.createBufferSource();
    src.buffer = ctx.createBuffer(1, 1, 22050);
    src.connect(this.master);
    src.start();
    this.playSilent();
  }

  playSilent() {
    try {
      this.silent = this.env.document.createElement("audio");
      this.silent.setAttribute("playsinline", "");
      this.silent.src = silentWav();
      this.silent.play()?.catch(() => {});
    } catch { /* 無音の再生ができなくても、効果音は鳴らせる */ }
  }

  setSession(type) {
    try {
      const session = this.env.navigator?.audioSession;
      if (session) session.type = type;
    } catch { /* 対応していないブラウザ */ }
  }

  /** suspended / interrupted / closed からの復帰。 */
  onState(ctx) {
    if (ctx !== this.ctx) return;
    if (ctx.state === "closed") this.broken = true;
    else if (ctx.state !== "running") this.wake();
  }

  wake() {
    if (this.muted || !this.ctx || this.env.document.hidden) return;
    if (this.ctx.state === "closed") this.broken = true;
    else if (this.ctx.state !== "running") this.resume();
  }

  sleep() {
    try { this.ctx?.suspend().catch(() => {}); } catch { /* 閉じたあと */ }
  }

  resume() {
    const ctx = this.ctx;
    const failed = () => { if (ctx === this.ctx) this.broken = true; };
    try { ctx.resume().catch(failed); } catch { failed(); }
  }

  release() {
    const { ctx, silent } = this;
    this.ctx = this.silent = null;
    this.broken = false;
    this.last = {};
    if (!ctx) return;
    try { silent?.pause(); } catch { /* 再生していない */ }
    try { ctx.close().catch(() => {}); } catch { /* もう閉じている */ }
    this.setSession("auto");
  }

  play(name) {
    if (this.muted || this.ctx?.state !== "running") return;
    try {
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
    } catch { /* 音が出せなくても、ゲームは続ける */ }
  }
}
