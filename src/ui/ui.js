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
    $("undoBtn").onclick = () => handlers.undo();
    $("eyeBtn").onclick = () => handlers.eye();
    $("eyeBack").onclick = () => handlers.eyeBack();
    $("menuBtn").onclick = () => handlers.menu();
    $("master").onclick = () => this.say(this.lastWords);
    // iPad のページ拡大を止める。
    document.addEventListener("gesturestart", (e) => e.preventDefault());
    // 文字の入力らんでは、はりつけのメニューを使えるようにする。
    document.addEventListener("contextmenu", (e) => { if (!e.target.closest("textarea")) e.preventDefault(); });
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

  setUndo(can) { $("undoBtn").disabled = !can; }

  /** ドラッグ中の合計コイン。指でかくれないよう、少し上に出す。null なら消す。 */
  setCost(c) {
    const e = $("cost");
    e.hidden = !c;
    if (!c) return;
    e.textContent = c.text;
    e.className = c.ok ? "" : "bad";
    const w = e.offsetWidth / 2 + 6;
    e.style.left = `${Math.max(w, Math.min(innerWidth - w, c.x))}px`;
    e.style.top = `${Math.max(8, c.y - (c.touch ? 84 : 52))}px`;
  }

  setView(view) { for (const b of $("floors").children) b.setAttribute("aria-pressed", b.dataset.view === String(view)); }
  setPart(id) { for (const [k, { b }] of this.parts) b.setAttribute("aria-pressed", k === id); }
  /** おとのボタンは、メニューを開いている間だけある。 */
  setMuted(m) {
    const b = $("muteBtn");
    if (b) b.textContent = m ? "🔇 おと なし" : "🔊 おと あり";
  }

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
    if ($("toast").classList.contains("on")) this.placeToast(); // 師匠の文が長くなると重なるため
    clearTimeout(this.sayTimer);
    this.sayTimer = setTimeout(() => $("master").classList.add("quiet"), 9000);
  }

  /** 画面の上の短いお知らせ。kind は "good"（置けた）か "bad"（置けない）。 */
  toast(text, kind = "") {
    const t = $("toast");
    t.textContent = text;
    t.className = `on ${kind}`;
    this.placeToast();
    clearTimeout(this.toastTimer);
    this.toastTimer = setTimeout(() => t.classList.remove("on"), 1900);
  }

  /** 左右の板と横で重なる（せまい画面）ときは、その下に出す。 */
  placeToast() {
    const t = $("toast");
    t.style.top = "";
    const left = (innerWidth - t.offsetWidth) / 2, right = left + t.offsetWidth;
    let top = parseFloat(getComputedStyle(t).top);
    for (const e of [$("status"), $("master"), ...$("right").querySelectorAll("button")]) {
      const r = e.getBoundingClientRect();
      if (r.width && r.left < right && left < r.right) top = Math.max(top, r.bottom + 10);
    }
    t.style.top = `${top}px`;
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

  // ---- メニューとデータひきつぎ ----

  menu(muted) {
    // 音は、ボタンの処理の中ですぐ切りかえる（iPad Safari では、あとからでは鳴らせない）。メニューは開いたまま。
    const mute = el("button", { type: "button", id: "muteBtn", className: "pill", onclick: () => this.on.mute() });
    const done = this.modal(
      [el("h2", { textContent: "⚙️ メニュー" }), mute],
      [
        { label: "🎥 カメラを なおす", value: "home", style: "wide" },
        { label: "📋 データひきつぎ", value: "transfer", style: "wide" },
        { label: "🌱 さいしょから", value: "reset", style: "wide" },
        { label: "とじる", value: null, style: "plain" },
      ],
    );
    this.setMuted(muted);
    return done;
  }

  transfer() {
    return this.modal(
      [el("h2", { textContent: "データひきつぎ" }), el("p", { textContent: "べつの きかいや ホームがめんの アプリに、えきを うつせるよ。" })],
      [{ label: "📤 かきだす", value: "export" }, { label: "📥 よみこむ", value: "import" }, { label: "とじる", value: null, style: "plain" }],
    );
  }

  exportData(code) {
    const area = el("textarea", { className: "code", value: code, readOnly: true, rows: 5 });
    const note = el("p", { textContent: "この もじを ぜんぶ コピーして、とっておいてね。" });
    const select = () => { area.focus(); area.select(); area.setSelectionRange(0, code.length); };
    const copy = el("button", { type: "button", className: "pill copy", textContent: "📋 コピーする" });
    // iPad Safari では、コピーはタップの処理の中でそのまま呼ぶ。
    copy.onclick = () => {
      const failed = () => { select(); note.textContent = "コピーできなかったよ。わくの なかを ながおしして コピーしてね。"; };
      if (!navigator.clipboard?.writeText) return failed();
      navigator.clipboard.writeText(code).then(() => { note.textContent = "コピーしたよ！"; }, failed);
    };
    return this.modal([el("h2", { textContent: "📤 かきだす" }), note, area, copy], [{ label: "とじる", value: true, style: "plain" }]);
  }

  /** はりつけた文字列を返す。やめたら null。 */
  async importData() {
    const area = el("textarea", { className: "code", rows: 5, placeholder: "ここに はりつけてね", spellcheck: false, autocapitalize: "off", autocomplete: "off" });
    const ok = await this.modal(
      [el("h2", { textContent: "📥 よみこむ" }), area],
      [{ label: "よみこむ", value: true }, { label: "やめる", value: false, style: "plain" }],
    );
    return ok ? area.value : null;
  }

  confirmImport() {
    return this.modal(
      [el("h2", { textContent: "うわがき する？" }), this.talk("いまの えきと コインと えがおは きえて、よみこんだ データに かわるよ。いいかな？")],
      [{ label: "はい、よみこむ", value: true, style: "danger" }, { label: "やめる", value: false, style: "plain" }],
    );
  }

  notice(title, text) {
    return this.modal([el("h2", { textContent: title }), this.talk(text)], [{ label: "わかった", value: true }]);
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
