import { timeText } from "../core/sim/quests.js";
import { el } from "./dom.js";
import { questBody } from "./questCard.js";
import { reportBody } from "./reportCard.js";

const $ = (id) => document.getElementById(id);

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
    $("dailyBtn").onclick = () => handlers.daily();
    $("finishBtn").onclick = () => handlers.finish();
    $("master").onclick = () => this.say(this.lastWords);
    // iPad のページ拡大を止める。
    document.addEventListener("gesturestart", (e) => e.preventDefault());
    // 文字の入力らんでは、はりつけのメニューを使えるようにする。
    document.addEventListener("contextmenu", (e) => { if (!e.target.closest("textarea")) e.preventDefault(); });
  }

  buildMenu(catalog, icons) {
    this.catalog = catalog;
    $("cards").replaceChildren(...catalog.parts.map((part) => {
      const b = el("button", { type: "button", className: "part", onclick: () => this.on.part(part.id) },
        el("img", { src: icons.get(part.id), alt: "" }), el("b", { textContent: part.name }),
        el("span", { textContent: part.cost ? `🪙${part.cost}` : "ただ" }),
        ...(part.upkeep ? [el("small", { textContent: `じゅんびひ ${part.upkeep}` })] : []));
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

  /**
   * かいてんボタンの上の「いまの むき」。facing は { rot, axis, auto } か、向きのないパーツなら null。
   * axis は、たてか よこかだけのパーツ（線路）。auto は、線路のほうへ自動で向くとき。
   */
  setFacing(facing) {
    this.facing = facing;
    const e = $("facing");
    e.hidden = !facing;
    if (!facing) return;
    e.classList.toggle("axis", facing.axis);
    e.classList.toggle("auto", facing.auto);
    e.dataset.rot = facing.rot;
  }

  /** 矢印を、いまのカメラから見た向きへ回す。まわり道をせずに、近いほうへ回る。 */
  turnFacing({ yaw, tilt }, dt) {
    if (!this.facing) return;
    // rot は上から見て左回りに 90 度ずつで、0 が手前（+Z）。画面では、上が 0 度で右回り。
    const to = Math.PI - this.facing.rot * (Math.PI / 2) + yaw;
    this.angle ??= to;
    const diff = Math.atan2(Math.sin(to - this.angle), Math.cos(to - this.angle));
    this.angle += diff * Math.min(1, dt * 11);
    const lean = Math.min(tilt, 0.8);
    const css = `perspective(260px) rotateX(${lean.toFixed(3)}rad) rotateZ(${this.angle.toFixed(3)}rad)`;
    if (css !== this.facingCss) $("facing").querySelector("svg").style.transform = this.facingCss = css;
  }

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

  /** 夜間工事モードの見た目と、「しごとを おわる」ボタン。 */
  setNight(on, finished) {
    document.body.classList.toggle("night", on);
    document.querySelector('meta[name="theme-color"]').content = on ? "#25386b" : "#bfe6f7";
    $("finishBtn").hidden = !on;
    $("finishBtn").textContent = finished ? "🌙 きょうは おわり。また あした！" : "🌙 きょうの しごとを おわる";
    $("finishBtn").classList.toggle("done", finished);
  }

  /** 画面のいちばん上に「きょうの ニュース」を 2 回流す。その間だけ、ほかの部品を少し下げる。 */
  news(text) {
    const e = $("news"), line = e.querySelector("span > i");
    clearTimeout(this.newsTimer);
    line.textContent = text;
    e.hidden = false;
    document.body.classList.add("news");
    line.style.animation = "none";
    const seconds = (e.offsetWidth + line.offsetWidth) / 90;
    line.style.animation = `news ${seconds}s linear 2`;
    this.newsTimer = setTimeout(() => {
      e.hidden = true;
      document.body.classList.remove("news");
    }, seconds * 2000);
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
    $("day").textContent = `${p.day}にちめ${p.dayDone ? " 🌙" : ""}`;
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
    for (const e of [$("news"), $("status"), $("master"), ...$("right").querySelectorAll("button")]) {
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
    $("card").scrollTop = 0;
    row.lastElementChild.focus({ preventScroll: true });
  }

  /** 師匠のことば。face を渡すと、お客さんのことばになる。 */
  talk(text, face = null) {
    return el("div", { className: "talk" }, el("span", { className: "face" }, ...(face ? [face] : ["👴", el("i", { textContent: "🧢" })])), el("p", { textContent: text }));
  }

  // ---- 接客イベント ----

  /** 正解したら、同じカードを「ありがとう」に変える。「あとで」なら null、正解なら答え合わせの結果を返す。 */
  quest(quest, type, answer) {
    const done = this.modal([], [{ label: "あとで", value: null, style: "plain" }]);
    const m = this.modals.at(-1);
    const solved = (result) => {
      m.body = [
        el("div", { className: "big", textContent: "😊🎉" }), el("h2", { textContent: "せいかい！ ありがとう！" }),
        el("p", { className: "reward", textContent: `🪙＋${result.coins}　😊＋${result.smiles}` }),
        ...(result.needsElevator ? [this.talk("この えきには まだ エレベーターが ないんだ。エレベーターを おいて あげよう！ つぎの もくひょうに したよ。")] : []),
      ];
      m.buttons = [{ label: "どういたしまして！", value: result }];
      this.showModal();
    };
    m.body = questBody(quest, type, { answer, solved, talk: (text, face) => this.talk(text, face) });
    if (this.modals[0] === m) this.showModal();
    return done;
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
      [el("div", { className: "big", textContent: "🎉🎖️🎉" }), el("h2", { textContent: `「${name}」に しょうしん！` }),
        el("p", { className: "strong", textContent: "🚧 こうじが おわって、えきが ひろがったよ！" }), this.talk(comment)],
      [{ label: "やったー！", value: true }],
    );
  }

  /** 終電のお知らせと、きょうの えきちょうレポート。 */
  lastTrain(report, comment) {
    return this.modal(
      [el("h2", { textContent: "🌙 しゅうでん が でたよ！" }), el("p", { className: "strong", textContent: "きょうの えいぎょうは おしまい" }),
        reportBody(report, this.catalog), this.talk(comment)],
      [{ label: "🔨 よるの こうじへ", value: true }],
    );
  }

  /** 「きょうの しごとを おわる」。レポートに、おしまいスタンプがつく。 */
  finished(report, comment) {
    const [h, m] = report.finished.time.split(":").map(Number);
    return this.modal(
      [el("h2", { textContent: "🌙 きょうも おつかれさま！" }), el("p", { className: "strong", textContent: `${timeText({ h, m })}に じぶんで おわれたよ！` }),
        reportBody(report, this.catalog), this.talk(comment)],
      [{ label: "おやすみなさい", value: true }],
    );
  }

  /** rows は [なまえ, コイン] のボーナス。 */
  morning(day, rows, comment) {
    return this.modal(
      [el("div", { className: "big", textContent: "☀️" }), el("h2", { textContent: "あさに なったよ！" }),
        el("p", { className: "strong", textContent: `${day}にちめの はじまり` }),
        ...(rows.length ? [el("table", {}, ...rows.map(([name, coins]) => el("tr", {}, el("td", { textContent: name }), el("td", { textContent: `+${coins}🪙` }))))] : []),
        this.talk(comment)],
      [{ label: "えきを あける！", value: true }],
    );
  }

  // ---- きょうの ほうこく＆しゅくだい ----

  /** on.claim(id) はもらえたコインを、on.report({ text, mood }) は師匠の答え { comment, news } を返す。 */
  daily({ claims, claimed, report, reportCoins, moods, max }, on) {
    const list = el("div", { className: "claims" }, ...claims.map(({ id, label, coins }) => {
      const b = el("button", { type: "button" }, el("span", { textContent: label }), el("b"));
      b.dataset.claim = id;
      const draw = (done) => {
        b.disabled = done;
        b.lastChild.textContent = done ? "✅" : `+${coins}🪙`;
      };
      b.onclick = () => { if (on.claim(id)) draw(true); };
      draw(claimed.has(id));
      return b;
    }));

    const story = el("div", { className: "story" });
    const answer = ({ comment, news }) => story.replaceChildren(this.talk(comment), el("p", { className: "newsline", textContent: `🗞️ ${news}` }), el("small", { textContent: "つぎの ほうこくは また あした！" }));
    const form = () => {
      let mood = "";
      const area = el("textarea", { rows: 2, maxLength: max, placeholder: "きょう あった ことを ひとこと どうぞ" });
      const faces = moods.map(({ id, label }) => {
        const b = el("button", { type: "button", textContent: label });
        b.dataset.mood = id;
        b.onclick = () => {
          mood = mood === id ? "" : id;
          for (const f of faces) f.setAttribute("aria-pressed", f.dataset.mood === mood);
        };
        b.setAttribute("aria-pressed", false);
        return b;
      });
      const send = el("button", { type: "button", id: "sendReport", textContent: `📣 ほうこくする（+${reportCoins}🪙）` });
      send.onclick = async () => {
        const text = area.value.trim();
        if (!text && !mood) {
          area.placeholder = "ひとこと かくか、きもちを えらんでね";
          return;
        }
        send.disabled = true; // 2回おしても 1回だけ
        answer(await on.report({ text, mood }));
        story.scrollIntoView({ block: "nearest" });
      };
      story.replaceChildren(el("h3", { textContent: "きょうの できごと" }), area, el("div", { className: "moods" }, ...faces), send);
    };
    if (report) answer(report);
    else form();
    return this.modal([el("h2", { textContent: "📝 きょうの ほうこく" }), list, story], [{ label: "とじる", value: null, style: "plain" }]);
  }
}
