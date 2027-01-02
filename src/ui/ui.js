import { timeText } from "../core/sim/quests.js";
import { QUALITIES, SUBJECTS } from "./texts.js";
import { el, setText } from "./dom.js";
import { kanjiBook, kanjiStamp } from "./kanjiCard.js";
import { questBody } from "./questCard.js";
import { reportBody } from "./reportCard.js";
import { castFace, drillPicker, goalList } from "./officeCard.js";
import { stationBody } from "./stationCard.js";
import { levelPicker } from "./levelCard.js";
import { trainPicker } from "./trainCard.js";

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
    $("rushBtn").onclick = () => handlers.rush();
    $("drillBtn").onclick = () => handlers.drill();
    $("lost").querySelector("button").onclick = () => location.reload();
    $("bookBtn").onclick = () => handlers.book();
    $("trainBtn").onclick = () => handlers.trains();
    $("coachNext").onclick = () => handlers.coachNext();
    $("coachSkip").onclick = () => handlers.coachSkip();
    for (const b of $("groups").children) b.onclick = () => handlers.group(b.dataset.group);
    $("master").onclick = () => handlers.office();
    // iPad のページ拡大を止める。
    document.addEventListener("gesturestart", (e) => e.preventDefault());
    // 文字の入力らんでは、はりつけのメニューを使えるようにする。
    document.addEventListener("contextmenu", (e) => { if (!e.target.closest("textarea")) e.preventDefault(); });
  }

  buildMenu(catalog, icons) {
    this.catalog = catalog;
    this.icons = icons;
    $("cards").replaceChildren(...catalog.parts.map((part) => {
      const b = el("button", { type: "button", className: "part", onclick: () => this.on.part(part.id) },
        el("img", { src: icons.get(part.id), alt: "" }), el("b", { textContent: part.name }),
        el("span"),
        ...(part.upkeep ? [el("small", { textContent: `おみせの おかね ${part.upkeep}` })] : []));
      b.dataset.part = part.id;
      this.parts.set(part.id, { b, cost: part.cost, part });
      return b;
    }));
    this.setGroup("all");
  }

  /** パーツバーの しゅるい（"all" / "rail" / "build" / "special"）。 */
  setGroup(group) {
    this.group = group;
    for (const b of $("groups").children) b.setAttribute("aria-pressed", b.dataset.group === group);
    this.showParts();
    $("cards").scrollLeft = 0;
  }

  /** しゅるいと、チュートリアルで使えるパーツ（only）に合わせて、カードを出し入れする。 */
  showParts() {
    for (const [id, { b, part }] of this.parts) b.hidden = this.only ? !this.only.has(id) : this.group !== "all" && part.group !== this.group;
  }

  setOnly(only) {
    this.only = only;
    this.showParts();
  }

  /**
   * チュートリアルの案内。coach は { no, total, text, next（ボタンの文字。なければ出さない） }。null で終わり。
   * target は、つぎに押してほしいボタンの CSS セレクタ（なければ null）。
   */
  coach(coach, target = null) {
    for (const e of document.querySelectorAll(".guide")) e.classList.remove("guide");
    document.body.classList.toggle("tutorial", !!coach);
    $("coach").hidden = !coach;
    if (!coach) return;
    $("coachStep").textContent = `${coach.no}/${coach.total}`;
    setText($("coachText"), coach.text);
    $("coachNext").hidden = !coach.next;
    $("coachNext").textContent = coach.next ?? "";
    const e = target && document.querySelector(target);
    if (!e) return;
    e.classList.add("guide");
    if (e.closest("#cards")) e.scrollIntoView({ block: "nearest", inline: "center" });
  }

  /** まだ使えないパーツと階に、かぎをつける。canUse は、パーツを使えるか（駅のランクは見ない）、stationRank は いまの駅のランク。openTop は、開いているいちばん上の階。 */
  /** priceOf は、いま 1 個置くときの値段（前に消したものを置き直すときは、安くなる）。 */
  setLocks(canUse, stationRank, openTop, priceOf) {
    for (const entry of this.parts.values()) {
      const { b, part } = entry, cost = (entry.cost = priceOf(part));
      const locked = !canUse(part.unlock);
      b.classList.toggle("locked", locked);
      const secret = (part.stationRank ?? -1) > stationRank; // えきチェックの ごほうび。影絵で見せる
      b.classList.toggle("secret", secret);
      const high = !locked && (part.span ?? 1) - 1 > openTop; // 上の階まで つづくパーツ（かいだん など）は、その階が使えるようになってから
      if (high) b.classList.add("locked");
      const at = high ? this.config.floors.find((f) => f.level > openTop).unlock : part.unlock;
      setText(b.querySelector("span"), secret ? "🔒 ランク" : locked || high ? `🔒 ${this.config.ranks[at].short}` : cost ? `🪙${cost}` : "ただ");
    }
    for (const b of $("floors").children) b.classList.toggle("locked", Number(b.dataset.view) > openTop);
  }

  // ---- 表示の更新 ----

  setMode(mode) {
    for (const b of document.querySelectorAll("#modes button")) b.setAttribute("aria-pressed", b.dataset.mode === mode);
    $("build").hidden = mode !== "place";
    $("quick").hidden = mode === "place";
  }

  setUndo(can) { $("undoBtn").disabled = !can; }

  /**
   * かいてんボタンの上の「いまの むき」。パーツの絵は render/facingGuide.js が描く。facing は { rot, axis, auto } か、向きのないパーツなら null。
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

  /** ドラッグ中の合計コイン。指でかくれないよう、少し上に出す。null なら消す。 */
  setCost(c) {
    const e = $("cost");
    e.hidden = !c;
    if (!c) return;
    setText(e, c.text);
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

  /** ながめるモード。title があれば、ほかの部品をかくして、しばらく名前と戻りかたを出す。null で終わり。 */
  setTour(title) {
    $("hud").hidden = !!title;
    const e = $("tourHint");
    clearTimeout(this.tourTimer);
    e.hidden = !title;
    if (!title) return;
    e.firstElementChild.textContent = title;
    e.classList.remove("quiet");
    this.tourTimer = setTimeout(() => e.classList.add("quiet"), 5000);
  }

  tourMenu() {
    return this.modal(
      [el("h2", { textContent: "🎬 ながめる" }), el("p", { textContent: "きみの えきと まちを、えいがみたいに ながめよう。" })],
      [{ label: "🎥 ぐるっと おまかせ", value: "orbit", style: "wide" }, { label: "🚃 でんしゃを おいかける", value: "chase", style: "wide" }, { label: "とじる", value: null, style: "plain" }],
    );
  }

  /** おしごとラッシュのボタン。ゲームを止めず、画面のはしに出すだけ。 */
  setRush(on) {
    $("rushBtn").hidden = !on;
    this.placeRush();
  }

  /** ラッシュのボタンが、長い師匠のことばと重なるときは、その下へ。 */
  placeRush() {
    const b = $("rushBtn");
    b.style.top = "";
    if (b.hidden) return;
    const m = $("master").getBoundingClientRect(), base = b.offsetParent?.getBoundingClientRect().top ?? 0, top = base + b.offsetTop;
    // 横から出てくる途中でも正しく測れるように、offset を使う
    if (m.height && m.right > b.offsetLeft && m.bottom + 6 > top && m.top < top + b.offsetHeight) b.style.top = `${m.bottom + 8 - base}px`;
  }

  setProgress(p) {
    this.number("coins", p.coins);
    this.number("smiles", p.smiles);
    $("rankName").textContent = p.rankName;
    const from = this.config.ranks[p.rank].min, next = p.nextRank;
    $("bar").firstElementChild.style.width = `${next ? ((p.smiles - from) / (next.min - from)) * 100 : 100}%`;
    setText($("coachCoins"), `🪙${p.coins}`);
    $("nextText").textContent = next ? `あと ${next.min - p.smiles}えがおで しょうしん！` : "さいこうの えきちょう！";
    $("day").textContent = `${p.day}にちめ${p.dayDone ? " 🌙" : ""}`;
    $("trainDots").dataset.text = `🚃${p.trains}/${p.dayTrains}`; // せまい画面では、数字だけを出す
    $("trainDots").replaceChildren(...Array.from({ length: p.dayTrains }, (_, i) => el("span", { textContent: "🚃", className: i < p.trains ? "" : "off" })));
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
    $("masterText").replaceChildren(el("span", { textContent: text })); // 3行まで。つづきは えきちょうしつで
    $("master").classList.remove("quiet"); // つぎのことばが来るまで、出したままにする
    this.placeRush();
    if ($("toast").classList.contains("on")) this.placeToast(); // 師匠の文が長くなると重なるため
  }

  /** 画面の上の短いお知らせ。kind は "good"（置けた）か "bad"（置けない）。 */
  toast(text, kind = "") {
    const t = $("toast");
    setText(t, text);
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
    for (const e of [$("news"), $("status"), $("master"), $("coach"), $("rushBtn"), ...$("right").querySelectorAll("button")]) {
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
    // onclick があるボタンは、カードを閉じずに中身だけを変える。
    const row = el("div", { className: "buttons" }, ...m.buttons.map(({ label, value, style = "", onclick }) => el("button", {
      type: "button", textContent: label, className: style,
      onclick: onclick ?? (() => { this.modals.shift(); this.showModal(); m.resolve(value); }),
    })));
    $("card").replaceChildren(...m.body, row);
    $("card").scrollTop = 0;
    row.lastElementChild.focus({ preventScroll: true });
  }

  /** 師匠のことば。face（文字か、部品の配列）を渡すと、その人のことばになる。name は、ふきだしの上の名前。 */
  talk(text, face = null, name = null) {
    return el("div", { className: "talk" }, el("span", { className: "face" }, ...(face ? [face].flat() : castFace("socho") ?? [])),
      el("div", {}, ...(name ? [el("small", { className: "who", textContent: name })] : []), el("p", { textContent: text })));
  }

  /** 問題のカードに渡す、共通の道具。 */
  tools(answer, solved) { return { answer, solved, cast: this.cast, talk: (...a) => this.talk(...a) }; }

  /** 絵が消えたときのお知らせ。"wait"（なおるのを待つ）/ "reload"（読み直すボタン）/ null（なおった）。 */
  setLost(state) {
    const e = $("lost");
    e.hidden = !state;
    e.querySelector("p").textContent = state === "reload" ? "ボタンを おしてね。えきは ほぞん して あるよ。" : "すこし まってね。えきは ほぞん して あるよ。";
    e.querySelector("button").hidden = state !== "reload";
  }

  // ---- えきちょうしつ・こくごドリル ----

  /** 師匠の部屋。advice は おすすめ、goals は goalList() の中身。"drill" か null を返す。 */
  office(advice, goals) {
    const again = this.lastWords && this.lastWords !== advice ? el("p", { className: "again", textContent: `さっきの はなし：「${this.lastWords}」`, hidden: true }) : null;
    const buttons = [{ label: "✏️ こくごドリル", value: "drill", style: "wide" }, { label: "🏅 えきチェック", value: "station", style: "wide" }];
    if (again) buttons.push({ label: "🔁 もういちど きく", style: "wide", onclick: () => { again.hidden = !again.hidden; again.scrollIntoView({ block: "nearest" }); } });
    return this.modal([el("h2", { textContent: "🚉 えきちょうしつ" }), this.talk(advice, null, "そうえきちょう"), ...(again ? [again] : []), el("h3", { textContent: "きょうの もくひょう" }), goalList(goals)],
      [...buttons, { label: "とじる", value: null, style: "plain" }]);
  }

  /** そうえきちょうが、いまの駅に点をつける。 */
  stationCheck(station, comment) {
    return this.modal([el("h2", { textContent: "🏅 えきチェック" }), stationBody(station, this.catalog, this.icons), this.talk(comment, null, "そうえきちょう")],
      [{ label: "よし、もっと よくしよう！", value: true }]);
  }

  /** 単元をえらぶ。topic（おまかせは null）を入れた { topic } か、とじたら null を返す。 */
  drillMenu(rows, info) {
    const done = this.modal([], [{ label: "とじる", value: null, style: "plain" }]), m = this.modals.at(-1);
    m.body = drillPicker(rows, info, (topic) => { this.modals.shift(); this.showModal(); m.resolve({ topic }); });
    if (this.modals[0] === m) this.showModal();
    return done;
  }

  // ---- 接客イベント ----

  /** 正解したら、同じカードを「ありがとう」に変える。「あとで」なら null、正解なら答え合わせの結果を返す。 */
  quest(quest, type, answer) {
    const done = this.modal([], [{ label: "あとで", value: null, style: "plain" }]);
    const m = this.modals.at(-1);
    const solved = (result) => {
      m.body = [
        el("div", { className: "big", textContent: "😊🎉" }), el("h2", { textContent: "せいかい！ ありがとう！" }),
        this.reward(result.coins, result.smiles),
        ...(result.reduced ? [el("p", { className: "retry", textContent: "1かいで せいかいすると、コインが もっと もらえるよ！" })] : []),
        ...(result.stamp ? [kanjiStamp(result.stamp)] : []),
        ...(result.needsElevator ? [this.talk("この えきには まだ エレベーターが ないんだ。エレベーターを おいて あげよう！ つぎの もくひょうに したよ。")] : []),
      ];
      m.buttons = [{ label: "どういたしまして！", value: result }];
      this.showModal();
    };
    m.body = questBody(quest, type, this.tools(answer, solved));
    if (this.modals[0] === m) this.showModal();
    return done;
  }

  /** おしごとラッシュ。 */
  rush(next, answer) { return this.series({ icon: "🔔", title: "おしごとラッシュ", clear: "ラッシュ クリア！" }, next, answer); }

  /** こくごドリル。とちゅうの正解でも、コインを見せる。 */
  drill(next, answer) { return this.series({ icon: "✏️", title: "こくごドリル", clear: "ドリル クリア！", each: true }, next, answer); }

  /**
   * 1枚のカードの中で、問題をつづけて出す。next() はいまの問題 { quest, no, total }、answer(value) は答え合わせ。
   * 全部できたら結果を、「あとで」なら null を返す。
   */
  series({ icon, title, clear, each }, next, answer) {
    const later = { label: "あとで", value: null, style: "plain" };
    const done = this.modal([], [later]);
    const m = this.modals.at(-1);
    const steps = (no, total) => el("div", { className: "rushSteps" }, el("b", { textContent: `${icon} ${title} ${no}／${total}` }),
      ...Array.from({ length: total }, (_, i) => el("i", { className: i < no - 1 ? "done" : i === no - 1 ? "now" : "" })));
    const draw = () => { if (this.modals[0] === m) this.showModal(); };
    const ask = () => {
      const { quest, no, total } = next();
      m.body = [steps(no, total), ...questBody(quest, "normal", this.tools(answer, (r) => solved(r, no, total)))];
      m.buttons = [later];
      draw();
    };
    const solved = (result, no, total) => {
      const stamp = result.stamp ? [kanjiStamp(result.stamp)] : [];
      if (result.done) {
        m.body = [el("div", { className: "big", textContent: "🎊🏅🎊" }), el("h2", { textContent: clear }), el("p", { className: "strong", textContent: `${total}もん ぜんぶ できたね！${each ? `　1かいで せいかい ${result.first}もん` : ""}` }),
          this.reward(each ? result.total : result.coins, result.smiles), ...stamp];
        m.buttons = [{ label: "やったー！", value: result }];
        return draw();
      }
      m.body = [steps(no + 1, total), el("div", { className: "big", textContent: "⭕" }), el("h2", { textContent: "せいかい！" }), ...(each && result.coins ? [el("p", { className: "reward", textContent: `🪙＋${result.coins}` })] : []), ...stamp];
      m.buttons = [later, { label: "つぎの もんだいへ", onclick: ask }];
      draw();
    };
    ask();
    return done;
  }

  /** もらった コインと えがお。1日の上限で えがおが増えなかったら、そう伝える。 */
  reward(coins, smiles) { return el("p", { className: "reward" }, `🪙＋${coins}`, ...(smiles ? [`　😊＋${smiles}`] : [el("small", { textContent: "きょうの えがおは もう いっぱい！" })])); }

  // ---- かんじずかん・でんしゃを かえる ----

  kanji(book) { return this.modal(kanjiBook(book), [{ label: "とじる", value: null, style: "plain" }]); }

  /** 10字あつまったお祝い。 */
  kanjiBonus({ count, total, bonus }, comment) {
    return this.modal(
      [el("div", { className: "big", textContent: count === total ? "🏆📖🏆" : "🎉📖🎉" }), el("h2", { textContent: `かんじ ${count}じ たっせい！` }),
        el("p", { className: "reward", textContent: `🪙＋${bonus}` }), this.talk(comment)],
      [{ label: "やったー！", value: true }],
    );
  }

  trains(lines, icons, choose) { return this.modal(trainPicker(lines, icons, choose), [{ label: "とじる", value: null, style: "plain" }]); }

  level(current, levels, reward, choose) { return this.modal(levelPicker(current, levels, reward, choose), [{ label: "とじる", value: null, style: "plain" }]); }

  /** 2かい たしかめる。2かいめは、ボタンの ならびを逆にして、つづけて押しても進まないようにする。 */
  async confirmReset() {
    const first = await this.confirm("さいしょから はじめる？", "いまの えきと コインと えがおが、ぜんぶ さいしょに もどるよ。（かんじずかんは のこるよ）いいかな？", "はい、もどす");
    if (!first) return false;
    return this.modal(
      [el("h2", { textContent: "ほんとうに もどす？" }), this.talk("さいしょに もどすと、なにも ない ばしょから はじまるよ。まえの えきは、「データを うつす」から 1つだけ もどせるよ。")],
      [{ label: "やめる", value: false, style: "plain" }, { label: "ほんとうに もどす", value: true, style: "danger" }],
    );
  }

  /** 「はい / やめる」。 */
  confirm(title, text, yes) {
    return this.modal([el("h2", { textContent: title }), this.talk(text)], [{ label: yes, value: true, style: "danger" }, { label: "やめる", value: false, style: "plain" }]);
  }

  /** べんきょうの しかた。choose(id) で切りかえる。 */
  study(current, choose) { return this.pick("📚 べんきょうの しかた", SUBJECTS, "subject", current, choose); }

  /** がめんの きれいさ。 */
  quality(current, choose) { return this.pick("🖼️ がめんの きれいさ", QUALITIES, "quality", current, choose); }

  /** いくつかの中から、1つを えらぶ画面。rows は [id, 絵, 名前, 説明]。 */
  pick(title, rows, key, current, choose) {
    const buttons = rows.map(([id, icon, name, text]) => {
      const b = el("button", { type: "button" }, el("i", { textContent: icon }), el("b", { textContent: name }), el("small", { textContent: text }));
      b.dataset[key] = id;
      b.setAttribute("aria-pressed", id === current);
      b.onclick = () => {
        if (!choose(id)) return;
        for (const o of buttons) o.setAttribute("aria-pressed", o === b);
      };
      return b;
    });
    return this.modal([el("h2", { textContent: title }), el("div", { className: "subjects" }, ...buttons)], [{ label: "とじる", value: null, style: "plain" }]);
  }

  // ---- メニューとデータひきつぎ ----

  menu(muted, level, quality) {
    // 音は、ボタンの処理の中ですぐ切りかえる（iPad Safari では、あとからでは鳴らせない）。メニューは開いたまま。
    const mute = el("button", { type: "button", id: "muteBtn", className: "pill", onclick: () => this.on.mute() });
    const done = this.modal(
      [el("h2", { textContent: "⚙️ メニュー" }), mute],
      [
        { label: "📖 かんじずかん", value: "kanji", style: "wide" },
        { label: `🎓 むずかしさ（Lv.${level}）`, value: "level", style: "wide" },
        { label: "📚 べんきょうの しかた", value: "study", style: "wide" },
        { label: "🚃 でんしゃを かえる", value: "trains", style: "wide" },
        { label: "🎬 ながめる", value: "tour", style: "wide" },
        { label: `🖼️ がめんの きれいさ（${quality}）`, value: "quality", style: "wide" },
        { label: "🎥 カメラを なおす", value: "home", style: "wide" },
        { label: "📋 データを うつす", value: "transfer", style: "wide" },
        { label: "🌱 さいしょから", value: "reset", style: "wide" },
        { label: "とじる", value: null, style: "plain" },
      ],
    );
    this.setMuted(muted);
    return done;
  }

  transfer(hasBackup) {
    return this.modal(
      [el("h2", { textContent: "データを うつす" }), el("p", { textContent: "べつの きかいや ホームがめんの アプリに、えきを うつせるよ。" })],
      [{ label: "📤 かきだす", value: "export" }, { label: "📥 よみこむ", value: "import" },
        ...(hasBackup ? [{ label: "↩️ さいしょからの まえに もどす", value: "restore", style: "wide" }] : []),
        { label: "とじる", value: null, style: "plain" }],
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

  /** news は、新しくできるようになったこと。 */
  rankUp(name, comment, news = []) {
    return this.modal(
      [el("div", { className: "big" }, "🎉", el("span", { className: "me" }, ...(castFace("player") ?? [])), "🎉"), el("h2", { textContent: `「${name}」に しょうしん！` }),
        el("p", { className: "strong", textContent: "🚧 こうじが おわって、えきが ひろがったよ！" }),
        ...(news.length ? [el("ul", { className: "unlocks" }, ...news.map((text) => el("li", { textContent: text })))] : []), this.talk(comment)],
      [{ label: "やったー！", value: true }],
    );
  }

  /** 終電のお知らせと、きょうの えきちょうレポート。 */
  lastTrain(report, comment) {
    return this.modal(
      [el("h2", { textContent: "🌙 しゅうでん が でたよ！" }), el("p", { className: "strong", textContent: "きょうの えいぎょうは おしまい" }),
        reportBody(report, this.catalog, this.nameOf, this.icons), this.talk(comment)],
      [{ label: "🔨 よるの こうじへ", value: true }],
    );
  }

  /** 「きょうの しごとを おわる」。レポートに、おしまいスタンプがつく。 */
  finished(report, comment) {
    const [h, m] = report.finished.time.split(":").map(Number);
    return this.modal(
      [el("h2", { textContent: "🌙 きょうも おつかれさま！" }), el("p", { className: "strong", textContent: `${h >= 17 ? "よる " : h >= 12 ? "ごご " : "ごぜん "}${timeText({ h: h > 12 ? h - 12 : h, m })}に じぶんで おわれたよ！` }),
        ...(report.finished.early ? [el("p", { className: "early", textContent: `🌟 7じ 30ぷん までに、30ぷん いないで おわれたね！ あしたの あさ ${this.config.daily.finishBonus + this.config.daily.earlyBonus}コイン！` })] : []),
        reportBody(report, this.catalog, this.nameOf, this.icons), this.talk(comment)],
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
        setText(b.lastChild, done ? "✅" : `+${coins}🪙`);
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
