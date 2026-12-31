const $ = (id) => document.getElementById(id);

/** 要素を作る小さな関数。文字は textContent で入れるので、外部の文章も安全に出せる。 */
function el(tag, props = {}, ...kids) {
  const e = Object.assign(document.createElement(tag), props);
  e.append(...kids);
  return e;
}

/** 画面の部品。操作は handlers に伝えるだけで、ゲームの状態は持たない。 */
export class UI {
  constructor(config, handlers) {
    this.config = config;
    this.on = handlers;
    this.modals = [];
    this.parts = new Map();

    for (const b of document.querySelectorAll("#modes button")) b.onclick = () => handlers.mode(b.dataset.mode);
    const views = [...config.floors.map((f) => [f.level, f.label]), ["all", "ぜんぶ"]];
    for (const [view, label] of views) {
      const b = el("button", { type: "button", textContent: label, onclick: () => handlers.view(view) });
      b.dataset.view = view;
      $("floors").append(b);
    }
    $("rotateBtn").onclick = () => handlers.rotate();
    $("eyeBtn").onclick = () => handlers.eye();
    $("eyeBack").onclick = () => handlers.eyeBack();
    $("homeBtn").onclick = () => handlers.home();
    $("muteBtn").onclick = () => handlers.mute();
    $("resetBtn").onclick = () => handlers.reset();
    $("master").onclick = () => this.say(this.lastWords);
    // iPad のページ拡大を止める。
    document.addEventListener("gesturestart", (e) => e.preventDefault());
    document.addEventListener("contextmenu", (e) => e.preventDefault());
  }

  buildMenu(catalog, icons) {
    $("cards").replaceChildren(...catalog.parts.map((part) => {
      const b = el("button", { type: "button", className: "part", onclick: () => this.on.part(part.id) },
        el("img", { src: icons.get(part.id), alt: "" }), el("b", { textContent: part.name }),
        el("span", { textContent: part.cost ? `🪙${part.cost}` : "ただ" }));
      this.parts.set(part.id, { b, cost: part.cost });
      return b;
    }));
  }

  // ---- 表示の更新 ----

  setMode(mode) {
    for (const b of document.querySelectorAll("#modes button")) b.setAttribute("aria-pressed", b.dataset.mode === mode);
    $("build").hidden = mode !== "place";
  }

  setView(view) { for (const b of $("floors").children) b.setAttribute("aria-pressed", b.dataset.view === String(view)); }
  setPart(id) { for (const [k, { b }] of this.parts) b.setAttribute("aria-pressed", k === id); }
  setMuted(m) { $("muteBtn").textContent = m ? "🔇 おと なし" : "🔊 おと"; }

  setEye(on) {
    $("hud").hidden = on;
    $("eyeBack").hidden = !on;
  }

  setProgress(p) {
    this.number("coins", p.coins);
    this.number("smiles", p.smiles);
    $("rank").textContent = p.rankName;
    const from = this.config.ranks[p.rank].min, next = p.nextRank;
    $("bar").firstElementChild.style.width = `${next ? ((p.smiles - from) / (next.min - from)) * 100 : 100}%`;
    $("nextText").textContent = next ? `あと ${next.min - p.smiles}えがおで しょうしん！` : "さいこうの えきちょう！";
    $("day").textContent = `${p.day}にちめ`;
    $("trainDots").replaceChildren(...Array.from({ length: this.config.day.trainsPerDay }, (_, i) => el("span", { textContent: "🚃", className: i < p.trains ? "" : "off" })));
    for (const { b, cost } of this.parts.values()) b.classList.toggle("poor", cost > p.coins);
  }

  number(id, value) {
    const e = $(id);
    if (e.textContent === String(value)) return;
    e.textContent = value;
    e.classList.remove("pop");
    void e.offsetWidth;
    e.classList.add("pop");
  }

  say(text) {
    if (!text) return;
    this.lastWords = text;
    $("masterText").textContent = text;
    $("master").classList.remove("quiet");
    clearTimeout(this.sayTimer);
    this.sayTimer = setTimeout(() => $("master").classList.add("quiet"), 9000);
  }

  toast(text) {
    $("toast").textContent = text;
    $("toast").classList.add("on");
    clearTimeout(this.toastTimer);
    this.toastTimer = setTimeout(() => $("toast").classList.remove("on"), 1900);
  }

  // ---- スタート画面 ----

  ready(label, onStart) {
    const b = $("startBtn");
    b.textContent = label;
    b.disabled = false;
    b.onclick = () => {
      b.onclick = null;
      $("start").hidden = true;
      $("hud").hidden = false;
      onStart();
    };
  }

  fail(message) { $("startBtn").textContent = message; }

  // ---- 大きなお知らせ ----

  get modalOpen() { return this.modals.length > 0; }

  /** ボタンの value を返す。重なったら順番に出す。 */
  modal(body, buttons) {
    return new Promise((resolve) => {
      this.modals.push({ body, buttons, resolve });
      if (this.modals.length === 1) this.showModal();
    });
  }

  showModal() {
    const m = this.modals[0];
    $("modal").hidden = !m;
    if (!m) return;
    const row = el("div", { className: "buttons" }, ...m.buttons.map(({ label, value, style = "" }) => el("button", {
      type: "button", textContent: label, className: style,
      onclick: () => { this.modals.shift(); this.showModal(); m.resolve(value); },
    })));
    $("card").replaceChildren(...m.body, row);
    row.lastElementChild.focus({ preventScroll: true });
  }

  talk(text) {
    return el("div", { className: "talk" }, el("span", { className: "face" }, "👴", el("i", { textContent: "🧢" })), el("p", { textContent: text }));
  }

  confirmReset() {
    return this.modal(
      [el("h2", { textContent: "さいしょから はじめる？" }), this.talk("いまの えきと コインと えがおが、ぜんぶ さいしょに もどるよ。いいかな？")],
      [{ label: "はい、もどす", value: true, style: "danger" }, { label: "やめる", value: false, style: "plain" }],
    );
  }

  rankUp(name, comment) {
    return this.modal(
      [el("div", { className: "big", textContent: "🎉🎖️🎉" }), el("h2", { textContent: `「${name}」に しょうしん！` }), this.talk(comment)],
      [{ label: "やったー！", value: true }],
    );
  }

  report(day, stats, comment) {
    const row = (name, value) => el("tr", {}, el("td", { textContent: name }), el("td", { textContent: value }));
    return this.modal(
      [
        el("h2", { textContent: `${day}にちめの えきレポート` }),
        el("table", {}, row("🚃 のった ひと", `${stats.boarded}にん`), row("🚶 おりた ひと", `${stats.alighted}にん`), row("😊 えがお", `${stats.smiles}こ`), row("🪙 かせいだ コイン", `${stats.coins}まい`)),
        this.talk(comment),
      ],
      [{ label: "つぎの ひへ ▶", value: true }],
    );
  }
}
