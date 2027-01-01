import test from "node:test";
import assert from "node:assert/strict";
import { AudioPlayer } from "../src/audio/audio.js";

/** ブラウザの代わり。作られた AudioContext を数える。 */
function fakeEnv({ resumes = true } = {}) {
  const contexts = [], listeners = {}, timers = [];
  const on = (type, fn) => (listeners[type] ??= []).push(fn);
  const node = () => ({ connect: (n) => n, start() {}, stop() {}, gain: { setValueAtTime() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {} }, frequency: {} });
  class AudioContext {
    constructor() { this.state = "suspended"; this.currentTime = 0; this.on = []; this.oscillators = 0; contexts.push(this); }
    set(state) { this.state = state; for (const fn of this.on) fn(); }
    addEventListener(_, fn) { this.on.push(fn); }
    async resume() { if (resumes) this.set("running"); }
    async suspend() { this.set("suspended"); }
    async close() { this.set("closed"); }
    createGain() { return node(); }
    createOscillator() { this.oscillators++; return node(); }
    createBufferSource() { return node(); }
    createBuffer() { return {}; }
  }
  const audios = [];
  const document = {
    hidden: false, addEventListener: on,
    createElement: () => { const a = { attrs: {}, setAttribute(k, v) { this.attrs[k] = v; }, async play() {}, pause() {} }; audios.push(a); return a; },
  };
  const env = { AudioContext, document, addEventListener: on, navigator: { audioSession: { type: "auto" } }, setTimeout: (fn) => timers.push(fn) };
  const fire = (type) => { for (const fn of listeners[type] ?? []) fn(); };
  return { env, contexts, audios, fire, runTimers: () => timers.splice(0).forEach((fn) => fn()) };
}

test("操作するまで、また「おと なし」のときは AudioContext を作らない", () => {
  const f = fakeEnv(), audio = new AudioPlayer(f.env);
  f.fire("click"); // セーブを読む前のタップ
  audio.setMuted(false);
  f.fire("pageshow");
  f.fire("visibilitychange");
  assert.equal(f.contexts.length, 0);
  audio.setMuted(true);
  for (const type of ["pointerup", "touchend", "click", "keydown"]) f.fire(type);
  audio.unlock();
  audio.play("tap");
  assert.equal(f.contexts.length, 0);
  assert.equal(f.audios.length, 0);
  assert.equal(f.env.navigator.audioSession.type, "auto");
});

test("「おと あり」の操作で作り、消音モード対策をする。「おと なし」で閉じる", () => {
  const f = fakeEnv(), audio = new AudioPlayer(f.env);
  audio.setMuted(false);
  f.fire("click");
  f.fire("click");
  assert.equal(f.contexts.length, 1);
  assert.equal(f.env.navigator.audioSession.type, "playback");
  assert.equal(f.audios.length, 1);
  assert.equal(f.audios[0].attrs.playsinline, "");
  assert.match(f.audios[0].src, /^data:audio\/wav;base64,UklGR/);
  audio.play("tap");
  assert.equal(f.contexts[0].oscillators, 1);
  audio.setMuted(true);
  assert.equal(f.contexts[0].state, "closed");
  assert.equal(f.env.navigator.audioSession.type, "auto");
});

test("interrupted / suspended は自動で、closed は次の操作で作り直して復帰する", () => {
  const f = fakeEnv(), audio = new AudioPlayer(f.env);
  audio.setMuted(false);
  f.fire("click");
  f.contexts[0].set("interrupted");
  assert.equal(f.contexts[0].state, "running");
  f.env.document.hidden = true;
  f.fire("visibilitychange");
  assert.equal(f.contexts[0].state, "suspended");
  f.env.document.hidden = false;
  f.fire("visibilitychange");
  assert.equal(f.contexts[0].state, "running");
  f.contexts[0].set("closed");
  f.fire("click");
  assert.equal(f.contexts.length, 2);
  assert.equal(audio.state, "running");
});

test("起きないときは、次の操作で作り直す", () => {
  const f = fakeEnv({ resumes: false }), audio = new AudioPlayer(f.env);
  audio.setMuted(false);
  f.fire("click");
  f.runTimers();
  f.fire("click");
  assert.equal(f.contexts.length, 2);
});
