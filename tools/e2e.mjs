// 5つの画面サイズで実際に遊んで確かめる。 使い方: npm run e2e（全部） / npm run e2e -- iphone-day（下の ALL から選ぶ）
// 画面は pc・iphone・ipad・fire（Fire HD 10 横）・firev（同 縦）。何もつけなければ配置・削除・音・ひきつぎ、-day は報告・夜・次の日・昇進・広い駅、-new は図鑑・ラッシュ・車両・むずかしさ、-lines は4つの路線・LRTの向き・3F・かんしょう、-check は えきチェックと とくべつな かざり、-tut は更地のチュートリアル・確認ダイアログ・国語の問題、-drill は えきちょうしつ・ドリル・じかんの ボーナス・画質・絵が消えたとき、-look は昼・1F・2F・3F・夕方・夜の定点撮影と、夕方の描画回数、fps は速さだけを1画面ずつ測る。
// 1つずつ別々に起動すれば、同時に走らせられる（ポートとレポートは分かれる）。ただし FPS は低めに出るので、fps だけは単独で走らせる。
// ブラウザは PC に入っている Edge を使う（BROWSER_CHANNEL=chrome で変更できる）。
import { spawn } from "node:child_process";
import { mkdir, rm, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const ALL = [...["", "-day", "-new", "-lines", "-tut", "-drill", "-check", "-look"].flatMap((flow) => ["pc", "iphone", "ipad", "fire", "firev"].map((v) => v + flow)), "common", "fps"];
const only = process.argv.slice(2);
if (only.some((n) => !ALL.includes(n))) throw new Error(`使えるのは ${ALL.join(" / ")}`);
const wants = (name) => !only.length || only.includes(name);
const PORT = 8931 + (only.length ? 1 + ALL.indexOf(only[0]) : 0);
const BASE = `http://localhost:${PORT}/`;
const shots = new URL("../tmp_shots/", import.meta.url);
const shot = (page, name) => page.screenshot({ path: fileURLToPath(new URL(`${name}.png`, shots)) });
const SILK = "Mozilla/5.0 (Linux; Android 11; KFTUWI) AppleWebKit/537.36 (KHTML, like Gecko) Silk/120.1.1 like Chrome/120.0.0.0 Safari/537.36";
const VIEWPORTS = [
  { name: "pc", viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 },
  { name: "iphone", viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, hasTouch: true, isMobile: true },
  { name: "ipad", viewport: { width: 1024, height: 768 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true },
  { name: "fire", viewport: { width: 1280, height: 740 }, deviceScaleFactor: 1.5, hasTouch: true, isMobile: true, userAgent: SILK },
  { name: "firev", viewport: { width: 800, height: 1220 }, deviceScaleFactor: 1.5, hasTouch: true, isMobile: true, userAgent: SILK },
];

const reportFile = new URL(`report${only.map((n) => `-${n}`).join("")}.json`, shots);
await rm(reportFile, { force: true }); // 途中で落ちたときに、前の結果を今の結果と見まちがえないように
const server = spawn(process.execPath, [fileURLToPath(new URL("serve.mjs", import.meta.url))], { env: { ...process.env, PORT: String(PORT) }, stdio: "pipe" });
await new Promise((resolve, reject) => { server.stdout.once("data", resolve); server.once("exit", () => reject(new Error("サーバーを起動できません"))); });
await mkdir(shots, { recursive: true });
const browser = await chromium.launch({
  channel: process.env.BROWSER_CHANNEL || "msedge",
  args: ["--use-angle=d3d11", "--enable-gpu", "--ignore-gpu-blocklist"],
});

const report = { viewports: {}, checks: [], jsErrors: [], httpErrors: [] };
const check = (name, ok, detail = "") => report.checks.push({ name, ok: !!ok, detail });

/** AudioContext が何回作られたかを数える。 */
const countAudio = () => {
  window.audioContexts = 0;
  window.AudioContext = class extends window.AudioContext { constructor() { super(); window.audioContexts++; } };
};

// ふだんの検証は、出来上がった駅（preset=1）から。更地のチュートリアルは -tut で通す。
async function open(options, query = "?debug=1&preset=1") {
  const context = await browser.newContext(options);
  await context.addInitScript(countAudio);
  const page = await context.newPage();
  page.on("pageerror", (e) => report.jsErrors.push(`${options.name}: ${e.message}`));
  page.on("console", (m) => { if (m.type() === "error") report.jsErrors.push(`${options.name}: ${m.text()}`); });
  page.on("response", (r) => { if (r.status() >= 400) report.httpErrors.push(`${options.name}: ${r.status()} ${r.url()}`); });
  page.on("requestfailed", (r) => { if (!r.url().startsWith("data:")) report.httpErrors.push(`${options.name}: failed ${r.url()}`); });
  await page.goto(BASE + query);
  await page.waitForSelector("#startBtn:not([disabled])", { timeout: 60000 });
  await page.waitForFunction(() => !window.game || window.game.study.packs.size >= 10, null, { timeout: 20000 }); // 問題パックは、画面が出てから読む
  return { context, page };
}

const press = (page, options, selector) => (options.hasTouch ? page.tap(selector) : page.click(selector));

/** 数秒間の FPS と描画回数。 */
async function measure(page, seconds = 5) {
  await page.waitForTimeout(1200);
  const samples = [];
  for (let i = 0; i < seconds * 2; i++) {
    await page.waitForTimeout(500);
    samples.push(await page.evaluate(() => window.game.hud.stats));
  }
  const avg = (k) => Math.round(samples.reduce((s, x) => s + x[k], 0) / samples.length);
  return { fps: avg("fps"), fpsMin: Math.min(...samples.map((s) => s.fps)), calls: avg("calls"), callsMax: Math.max(...samples.map((s) => s.calls)), triangles: avg("triangles") };
}

/** 画面の外にはみ出した、または重なったボタン。 */
const layoutProblems = (page) => page.evaluate(async () => {
  await Promise.all(document.getElementById("rushBtn").getAnimations().map((a) => a.finished.catch(() => {}))); // 横から出てくる途中では測らない
  const boxes = [...document.querySelectorAll("#hud button, #coach .talkbox, #coach button, #facing, #status, #master, #eyeBack, #toast.on, #debugHud, #news")]
    .filter((e) => e.getClientRects().length && getComputedStyle(e).visibility !== "hidden" && !e.closest("#cards"))
    .map((e) => ({ e, name: e.id || e.dataset.mode || e.dataset.view || e.className, r: e.getBoundingClientRect() }));
  const out = boxes.filter(({ r }) => r.left < 0 || r.top < 0 || r.right > innerWidth + 1 || r.bottom > innerHeight + 1).map((b) => `はみ出し ${b.name}`);
  for (let i = 0; i < boxes.length; i++) {
    for (let j = i + 1; j < boxes.length; j++) {
      if (boxes[i].e.contains(boxes[j].e) || boxes[j].e.contains(boxes[i].e)) continue;
      if (boxes[i].name === "toast" && boxes[j].name === "debugHud" || boxes[i].name === "debugHud" && boxes[j].name === "toast") continue; // 検証用の表示と、すぐ消えるお知らせ
      const a = boxes[i].r, b = boxes[j].r;
      if (a.left < b.right - 2 && b.left < a.right - 2 && a.top < b.bottom - 2 && b.top < a.bottom - 2) out.push(`重なり ${boxes[i].name} × ${boxes[j].name}`);
    }
  }
  for (const e of document.querySelectorAll("#modes b, #modes small")) {
    if (e.offsetParent !== null && e.getClientRects()[0].height > parseFloat(getComputedStyle(e).fontSize) * 1.8) out.push(`文字の折り返し ${e.textContent}`);
  }
  return out;
});

/** マス (x, z) の中心が画面のどこに見えるか。ほかの部品に隠れていたら null。 */
const screenOf = (page, x, z, f = 0) => page.evaluate(([x, z, f]) => {
  const { grid, rig } = window.game;
  const v = rig.controls.target.clone().set(grid.worldX(x), grid.floorY(f), grid.worldZ(z)).project(rig.camera);
  const p = { x: ((v.x + 1) / 2) * innerWidth, y: ((1 - v.y) / 2) * innerHeight };
  return document.elementFromPoint(p.x, p.y)?.id === "view" ? p : null;
}, [x, z, f]);

/** カメラを平行移動して、そのマスを画面の中ほどに出す（せまい画面では端が外にあるため）。 */
async function lookAt(page, x, z) {
  await page.evaluate(([x, z]) => {
    const { grid, rig } = window.game;
    const offset = rig.camera.position.clone().sub(rig.controls.target);
    rig.controls.target.set(grid.worldX(x), 0, grid.worldZ(z) + 3); // 少し手前を見ると、マスは画面の中央より上に出る
    rig.camera.position.copy(rig.controls.target).add(offset);
    rig.controls.update();
  }, [x, z]);
  await page.waitForTimeout(250);
}

async function pointAt(page, options, x, z) {
  const p = await screenOf(page, x, z);
  if (!p) throw new Error(`${options.name}: マス (${x},${z}) が画面に出ていません`);
  return p;
}

async function tapCell(page, options, x, z) {
  await lookAt(page, x, z);
  const p = await pointAt(page, options, x, z);
  if (options.hasTouch) await page.touchscreen.tap(p.x, p.y);
  else await page.mouse.click(p.x, p.y);
  await page.waitForTimeout(150);
}

/** 指（PC はマウス）で from から to までなぞる。during は、はなす前に呼ぶ。 */
async function dragCells(page, options, from, to, during) {
  await lookAt(page, (from[0] + to[0]) / 2, (from[1] + to[1]) / 2);
  const a = await pointAt(page, options, ...from), b = await pointAt(page, options, ...to);
  const steps = Array.from({ length: 8 }, (_, i) => ({ x: a.x + ((b.x - a.x) * (i + 1)) / 8, y: a.y + ((b.y - a.y) * (i + 1)) / 8 }));
  if (options.hasTouch) {
    const cdp = await page.context().newCDPSession(page);
    const send = (type, touchPoints) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints });
    await send("touchStart", [a]);
    for (const p of steps) { await send("touchMove", [p]); await page.waitForTimeout(20); }
    await page.waitForTimeout(200);
    await during?.();
    await send("touchEnd", []);
    await cdp.detach();
  } else {
    await page.mouse.move(a.x, a.y);
    await page.mouse.down();
    for (const p of steps) { await page.mouse.move(p.x, p.y); await page.waitForTimeout(20); }
    await page.waitForTimeout(200);
    await during?.();
    await page.mouse.up();
  }
  await page.waitForTimeout(150);
}

const stateOf = (page) => page.evaluate(() => {
  const g = window.game, { preview } = g;
  return {
    coins: g.progress.coins,
    count: g.map.placements.size,
    rows: g.map.serialize().map(String).sort().join("|"),
    preview: preview.root.visible,
    plates: preview.root.visible ? preview.fill.count : 0,
    cost: document.getElementById("cost").hidden ? "" : document.getElementById("cost").textContent,
    toast: document.querySelector("#toast.on")?.textContent ?? "",
    busy: g.sim.trains.busy,
    badges: [...g.view.people.values()].filter((v) => v.bubble).length,
  };
});

/** 1アクション配置・一括配置・もどす を、実際のタップとドラッグで通す。 */
async function buildFlow(page, options, result) {
  const { name } = options;
  const part = (label) => press(page, options, `#cards .part:has-text("${label}")`);
  await press(page, options, '#modes [data-mode="place"]');

  // コインを正確に比べる間は、乗客の支払いが入らないように時間を止める
  const running = (on) => page.evaluate((on) => { window.game.dayEnding = !on; }, on);
  // スクショは、プレイヤーが見るとおり診断HUDを隠して撮る
  const hud = (on) => page.evaluate((on) => { document.getElementById("debugHud").style.visibility = on ? "" : "hidden"; }, on);
  const undo = async () => { await press(page, options, "#undoBtn"); await page.waitForTimeout(100); return stateOf(page); };
  await running(false);
  await hud(false);

  // 1アクション配置
  await part("ベンチ");
  const start = await stateOf(page);
  await press(page, options, "#rotateBtn");
  if (!options.hasTouch) {
    await lookAt(page, 4, 12);
    const p = await pointAt(page, options, 4, 7);
    await page.mouse.move(p.x, p.y);
    await page.waitForTimeout(150);
    const h = await stateOf(page);
    check(`${name}: マウスを乗せるとプレビューだけ出る`, h.preview && h.rows === start.rows, String(h.plates));
  }
  await tapCell(page, options, 17, 7);
  await shot(page, `${name}-8-placed`);
  let s = await stateOf(page);
  const bench = await page.evaluate(() => [...window.game.map.placements.values()].at(-1));
  check(`${name}: 1回のタップで、回した向きのまま置かれる`, s.count === start.count + 1 && s.coins === start.coins - 120 && bench.part === "bench_std" && bench.rot === 1, JSON.stringify(bench));
  check(`${name}: 置けたらトーストが出て、プレビューは消える`, s.toast.includes("おいたよ") && !s.preview, s.toast);
  result.layout.push(...(await layoutProblems(page)));
  const one = s;
  await tapCell(page, options, 17, 7);
  s = await stateOf(page);
  check(`${name}: 置けないときは理由が出て、何も変わらない`, s.toast.includes("ぶつかってるよ") && s.rows === one.rows && s.coins === one.coins, s.toast);
  await shot(page, `${name}-9-refused`);
  s = await undo();
  check(`${name}: もどすで1個の配置が戻る`, s.rows === start.rows && s.coins === start.coins && (await page.isDisabled("#undoBtn")));

  // 四角の一括配置
  await part("ホームの");
  let mid;
  await dragCells(page, options, [6, 11], [11, 13], async () => { mid = await stateOf(page); await shot(page, `${name}-10-rect`); });
  s = await stateOf(page);
  check(`${name}: なぞっている間は枠と合計だけ出る`, mid.plates === 18 && mid.cost === "🪙180" && mid.rows === start.rows, JSON.stringify([mid.plates, mid.cost]));
  check(`${name}: はなすと四角にしきつめる`, s.count === start.count + 18 && s.coins === start.coins - 180 && !s.cost && !s.preview, JSON.stringify([s.count - start.count, s.coins, s.toast]));
  s = await undo();
  check(`${name}: 四角の一括配置は1回のもどすで戻る`, s.rows === start.rows && s.coins === start.coins);

  // 1列の一括配置。とちゅうの線路はとばす
  await part("JRの");
  await tapCell(page, options, 9, 12);
  const rail = await stateOf(page);
  check(`${name}: 線路もタップなら1個だけ置かれる`, rail.count === start.count + 1 && rail.coins === start.coins - 10);
  await dragCells(page, options, [5, 12], [14, 13], async () => { mid = await stateOf(page); await shot(page, `${name}-11-line`); });
  s = await stateOf(page);
  const row = await page.evaluate(() => [10, 11, 12, 13, 14].map((z) => Array.from({ length: 24 }, (_, x) => (window.game.map.floorAt(0, x, z) ? 1 : 0)).join("")).join("/"));
  const full = "000001111111111000000000", none = "0".repeat(24);
  check(`${name}: 幅3マスの線路が1列につながる（ある線路はとばす）`, mid.plates === 30 && row === [none, full, full, full, none].join("/") && s.coins === rail.coins - 15, JSON.stringify([mid.plates, mid.cost, row]));
  result.layout.push(...(await layoutProblems(page)));
  s = await undo();
  check(`${name}: 1列の一括配置は1回のもどすで戻る`, s.rows === rail.rows && s.coins === rail.coins);
  await undo();

  await part("てすり");
  await dragCells(page, options, [5, 6], [5, 8]);
  s = await stateOf(page);
  check(`${name}: さくがたて1列に置かれる`, s.count === start.count + 3 && s.coins === start.coins - 30, JSON.stringify([s.count - start.count, s.toast]));
  await undo();

  if (options.hasTouch) {
    // なぞっている途中で2本目の指が触れたら、置かずに取りやめる
    await part("きほんの");
    await lookAt(page, 8, 12);
    const a = await pointAt(page, options, 6, 11), b = await pointAt(page, options, 10, 13);
    const cdp = await page.context().newCDPSession(page);
    const send = (type, touchPoints) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints });
    await send("touchStart", [{ ...a, id: 0 }]);
    await send("touchMove", [{ ...b, id: 0 }]);
    await send("touchStart", [{ ...b, id: 0 }, { x: b.x, y: b.y + 90, id: 1 }]);
    await send("touchMove", [{ ...b, id: 0 }, { x: b.x + 5, y: b.y + 120, id: 1 }]);
    await send("touchEnd", []);
    await cdp.detach();
    await page.waitForTimeout(200);
    s = await stateOf(page);
    check(`${name}: 2本指にすると一括配置を取りやめる`, s.rows === start.rows && !s.preview && !s.cost);
    await page.evaluate(() => window.game.home());
  }

  // 消したものも戻せる
  await press(page, options, '#modes [data-mode="erase"]');
  await page.evaluate(() => { const g = window.game; g.erase(g.map.objectAt(0, 4, 8)); });
  check(`${name}: けしたパーツも、もどすで戻る`, (await stateOf(page)).count === start.count - 1 && (await undo()).rows === start.rows);
  await press(page, options, '#modes [data-mode="place"]');

  // 電車がいる間に置く
  await running(true);
  await part("えきめいひょう");
  await page.waitForFunction(() => window.game.sim.trains.busy, null, { timeout: 60000 });
  const before = await stateOf(page);
  await tapCell(page, options, 7, 8);
  s = await stateOf(page);
  check(`${name}: 電車がいる間も置ける`, before.busy && s.count === before.count + 1, JSON.stringify([before.busy, s.count - before.count, s.toast]));

  // 検証モード
  await running(false);
  const real = (await stateOf(page)).coins;
  await hud(true);
  await press(page, options, "#testBtn");
  await hud(false);
  await part("じはんき");
  await tapCell(page, options, 15, 8);
  s = await stateOf(page);
  check(`${name}: 検証モードはコインが減らない`, s.coins === 99999 && (await page.textContent("#coins")) === "99999", s.toast);
  result.layout.push(...(await layoutProblems(page)));
  await hud(true);
  await press(page, options, "#testBtn");
  check(`${name}: 検証モードを切ると元の持ち数`, (await stateOf(page)).coins === real, String(real));
  await running(true);
  await press(page, options, '#modes [data-mode="look"]');
}

const hideHud = (page, hidden) => page.evaluate((h) => { document.getElementById("debugHud").style.visibility = h ? "hidden" : ""; }, hidden);
const modalButton = (page, options, label) => press(page, options, `#card .buttons button:has-text("${label}")`);

/** 大きなお知らせが画面に収まり、横にはみ出していないか。 */
const cardProblems = (page) => page.evaluate(() => {
  const card = document.getElementById("card"), c = card.getBoundingClientRect(), out = [];
  if (c.left < 0 || c.top < 0 || c.right > innerWidth || c.bottom > innerHeight) out.push("カードが画面の外");
  if (card.scrollWidth > card.clientWidth + 1) out.push("カードの横はみ出し");
  for (const e of card.querySelectorAll("button, textarea, p, h2, h3")) {
    if (!e.getClientRects().length) continue;
    const r = e.getBoundingClientRect();
    if (r.left < c.left || r.right > c.right || e.scrollWidth > e.clientWidth + 1) out.push(`はみ出し ${e.textContent.slice(0, 12)}`);
  }
  return out;
});

/** 正面の矢印、「いまの むき」、ホームの はし の自動の向き合わせ、デッキと外階段。 */
async function facingFlow(page, options, result) {
  const { name } = options;
  const part = (label) => press(page, options, `#cards .part:has-text("${label}")`);
  const guide = () => page.evaluate(() => {
    const e = document.getElementById("facing"), g = window.game, r = e.getBoundingClientRect(), b = document.getElementById("rotateBtn").getBoundingClientRect();
    if (e.hidden) return null;
    // 画面に見える「正面」の向きと、矢印の向きのずれ
    const t = g.rig.controls.target, rot = Number(e.dataset.rot), d = [[0, 1], [1, 0], [0, -1], [-1, 0]][rot];
    const p = t.clone().project(g.rig.camera), q = t.clone().add({ x: d[0] * 0.5, y: 0, z: d[1] * 0.5 }).project(g.rig.camera);
    const c = g.guide.camera, u = t.clone().set(0, 0, 0), look = (w) => w.applyMatrix4(c.matrixWorldInverse), o = look(u.clone()), k = look(u.clone().set(Math.sin(g.guide.angle), 0, Math.cos(g.guide.angle)));
    c.updateMatrixWorld();
    const ink = document.getElementById("facingView").getContext("2d").getImageData(0, 0, 224, 224).data.filter((a, i) => i % 4 === 3 && a > 200).length / 224 ** 2;
    // 駅のカメラで見た正面の向きと、ミニ3Dの中での正面の向き（どちらも画面の上での角度）
    const real = Math.atan2((q.x - p.x) * innerWidth, (q.y - p.y) * innerHeight), diff = Math.atan2(k.x - o.x, k.y - o.y) - real;
    return { rot, ink, auto: e.classList.contains("auto"), text: e.innerText, off: Math.abs(Math.atan2(Math.sin(diff), Math.cos(diff))), above: r.bottom <= b.top && b.top - r.bottom < 20 };
  });
  await page.evaluate(() => { const g = window.game; g.home(); g.dayEnding = true; for (let x = 4; x < 12; x += 4) g.map.add("rail_jr", 0, x, 11, 0, 0); g.progress.adjustCoins(1000); g.mapChanged(); });
  await press(page, options, '#modes [data-mode="place"]');
  await hideHud(page, true);
  await part("きほんの");
  check(`${name}: 向きのない床では「いまの むき」を出さない`, (await guide()) === null);
  await part("じはんき");
  await page.waitForTimeout(700);
  const seen = [];
  for (let i = 0; i < 4; i++) {
    const g = await guide();
    seen.push(g.rot);
    check(`${name}: 「いまの むき」が、かいてんボタンの上で、見たままの向きを指す（${g.rot}）`, g.text.includes("いまの むき") && g.above && g.off < 0.45 && g.ink > 0.15, JSON.stringify(g));
    if (i === 1) await shot(page, `${name}-40-guide`);
    await press(page, options, "#rotateBtn");
    await page.waitForTimeout(700);
  }
  check(`${name}: かいてんを押すたびに、ちがう向きになる`, new Set(seen).size === 4, seen.join());
  result.layout.push(...(await layoutProblems(page)));
  if (!options.hasTouch) {
    await lookAt(page, 5, 8);
    for (const [label, x, z, kind] of [["じはんき", 5, 7, "feet"], ["ホームの", 6, 10, "edge"], ["じどうかいさつ", 5, 8, "both"], ["かいだん", 9, 7, "up"]]) {
      await part(label);
      const p = await pointAt(page, options, x, z);
      await page.mouse.move(p.x, p.y);
      await page.waitForTimeout(300);
      const mark = await page.evaluate(() => [window.game.preview.marks.kind, window.game.preview.marks.list.length]);
      check(`${name}: ${label}のプレビューに、床の目じるし（${kind}）`, mark[0] === kind && mark[1] >= 1, mark.join());
      await shot(page, `${name}-41-mark-${kind}`);
    }
  }
  // 線路の両がわを、まとめて置く
  await part("ホームの");
  check(`${name}: ホームの はし は「じどう」`, (await guide()).auto);
  let arrows = 0;
  await dragCells(page, options, [4, 10], [11, 14], async () => { arrows = await page.evaluate(() => window.game.preview.marks.list.length); await shot(page, `${name}-42-edge-auto`); });
  const rots = () => page.evaluate(() => [10, 14].map((z) => Array.from({ length: 8 }, (_, i) => window.game.map.floorAt(0, 4 + i, z)?.rot).join("")).join("/"));
  check(`${name}: まとめて置いた ホームの はし が、どちらも線路を向く`, arrows === 16 && (await rots()) === "00000000/22222222", `${arrows} ${await rots()}`);
  await press(page, options, "#undoBtn");
  await press(page, options, "#rotateBtn");
  const turned = await guide();
  await tapCell(page, options, 6, 10);
  const manual = await page.evaluate(() => window.game.map.floorAt(0, 6, 10).rot);
  check(`${name}: かいてんを押したあとは、その向きのまま置く`, !turned.auto && manual === turned.rot, JSON.stringify([turned, manual]));
  await press(page, options, "#undoBtn");

  // デッキと外階段を近くから。人が歩道から上がってくる
  await press(page, options, '#modes [data-mode="look"]');
  await page.evaluate(() => {
    const g = window.game, c = g.rig.controls, far = innerWidth < innerHeight ? 1.7 : 1;
    c.target.set(4, 1.5, 8);
    g.rig.camera.position.set(4 - 11 * far, 1.5 + 8 * far, 8 + 15 * far);
    c.update();
    g.dayEnding = false;
  });
  const states = () => page.evaluate(() => window.game.sim.passengers.list.filter((p) => p.way).map((p) => p.pos.y));
  const ys = [];
  for (let i = 0; i < 24; i++) { ys.push(...(await states())); await page.waitForTimeout(250); }
  check(`${name}: 歩道・外階段・デッキのどこにも、歩いている人がいる`, ys.some((y) => y < 0.01) && ys.some((y) => y > 0.5 && y < 4.5) && ys.some((y) => y > 4.99), String(ys.length));
  await shot(page, `${name}-43-deck`);
  await page.evaluate(() => { window.game.home(); });
  await hideHud(page, false);
}

/** けすモードのドラッグ一括削除。 */
async function eraseFlow(page, options) {
  const { name } = options;
  await page.evaluate(() => { window.game.dayEnding = true; });
  await press(page, options, '#modes [data-mode="erase"]');
  await hideHud(page, true);
  const start = await stateOf(page);
  let mid;
  const marked = () => page.evaluate(() => window.game.view.marked.size);
  await dragCells(page, options, [3, 3], [8, 7], async () => { mid = { ...(await stateOf(page)), marked: await marked() }; await shot(page, `${name}-13-erase`); });
  await modalButton(page, options, "はい、けす"); // 4個以上は確認する
  await page.waitForTimeout(150);
  let s = await stateOf(page);
  check(`${name}: なぞっている間は赤くなるだけで消えない`, mid.marked >= 12 && mid.rows === start.rows && mid.cost.includes("けす"), JSON.stringify([mid.marked, mid.cost]));
  check(`${name}: はなすとまとめて消え、電車の線路は残る`, s.count === start.count - mid.marked && !s.preview && (await marked()) === 0 && (await page.evaluate(() => window.game.sim.trains.trains.length)) === 1, `${s.count - start.count} / ${s.toast}`);
  await shot(page, `${name}-14-erased`);
  await press(page, options, "#undoBtn");
  await page.waitForTimeout(100);
  s = await stateOf(page);
  check(`${name}: 一括削除は1回のもどすで全部戻る`, s.rows === start.rows && s.coins === start.coins);
  await tapCell(page, options, 15, 6);
  check(`${name}: タップの削除は1つだけ`, (await stateOf(page)).count === start.count - 1);
  await press(page, options, "#undoBtn");
  if (options.hasTouch) {
    await lookAt(page, 6, 7);
    const a = await pointAt(page, options, 3, 6), b = await pointAt(page, options, 8, 8);
    const cdp = await page.context().newCDPSession(page);
    const send = (type, touchPoints) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints });
    await send("touchStart", [{ ...a, id: 0 }]);
    await send("touchMove", [{ ...b, id: 0 }]);
    const on = await marked();
    await send("touchStart", [{ ...b, id: 0 }, { x: b.x, y: b.y + 90, id: 1 }]);
    await send("touchEnd", []);
    await cdp.detach();
    await page.waitForTimeout(150);
    s = await stateOf(page);
    check(`${name}: 2本指にすると一括削除を取りやめる`, on > 0 && s.rows === start.rows && !s.preview && (await marked()) === 0);
  }
  await page.evaluate(() => { window.game.home(); window.game.dayEnding = false; });
  await press(page, options, '#modes [data-mode="look"]');
}

/** 電車がホームやほかの部品にめりこんでいないか。車体とドアの端から、線路の幅（中心から 1.5m）までのすき間を返す。 */
const trainGap = (page) => page.evaluate(async () => {
  const { Box3 } = await import("three"), g = window.game;
  let half = 0;
  for (const t of g.sim.trains.trains) {
    const { root } = [...g.view.trains.values()].find((v) => v.spec === t.spec);
    root.traverse((o) => o.isInstancedMesh && o.computeBoundingBox());
    const box = new Box3().setFromObject(root), z = g.grid.worldZ(t.z);
    half = Math.max(half, box.max.z - z, z - box.min.z);
  }
  return 1.5 - half;
});

/** 接客イベント6種を、検証ボタンと「❗」のタップで通す。お店も置いて、レポートに出るようにする。 */
async function questFlow(page, options, result) {
  const { name } = options, cards = [];
  const card = async (file) => { await page.waitForTimeout(400); await shot(page, `${name}-${file}`); cards.push(...(await cardProblems(page))); };
  const coins = () => page.evaluate(() => window.game.progress.coins);
  await page.evaluate(() => {
    const g = window.game, add = (...a) => g.map.add(...a, 0);
    const kiosk = add("kiosk_shop", 0, 1, 7, 2);
    add("soba_shop", 0, 16, 7, 0);
    add("vending_machine", 1, 20, 12, 0);
    g.mapChanged();
    g.sim.service.plan = []; // 途中で自然に出る「❗」と混ざらないように
    g.progress.sell(`kiosk_shop,0,${kiosk.x},${kiosk.z}`, 80);
  });
  await page.waitForFunction(() => window.game.sim.passengers.list.filter((p) => p.scale >= 1 && p.state === "walk").length > 2, null, { timeout: 20000 });
  for (const kind of ["clock", "change", "kanji", "count", "lost", "access", "stock", "family", "seats"]) {
    await hideHud(page, false);
    await page.waitForFunction(() => window.game.sim.passengers.list.some((p) => p.scale >= 1 && p.type !== "wheel" && ["walk", "wait"].includes(p.state)), null, { timeout: 20000 });
    await press(page, options, "#questBtn");
    await page.waitForSelector("#card h2");
    await hideHud(page, true);
    await card(`30-quest-${kind}`);
    const quest = await page.evaluate(() => window.game.sim.service.waiting.find((p) => p.quest.data)?.quest.data);
    const before = await coins();
    const give = async (amount) => {
      for (const c of [500, 100, 50, 10]) for (; amount >= c; amount -= c) await press(page, options, `.supply [data-coin="${c}"]`);
    };
    // まず、まちがえてみる
    if (quest.input === "coins") { await give(quest.answer); await give(10); await press(page, options, "#giveCoins"); }
    else await press(page, options, `[data-option="${(quest.answer + 1) % quest.options.length}"]`);
    const hint = await page.isVisible("#card .hint");
    await card(`31-hint-${kind}`);
    check(`${name}: ${kind} まちがえてもヒントだけで、コインは減らない`, quest.kind === kind && hint && (await coins()) === before);
    if (quest.input === "coins") { await press(page, options, ".tray .c10"); await press(page, options, "#giveCoins"); }
    else await press(page, options, `[data-option="${quest.answer}"]`);
    await page.waitForSelector("#card .reward");
    const gained = (await coins()) - before;
    // 3択は、まちがえたあとの正解だと半分になる
    const [low, high] = quest.input === "coins" ? [20, 25] : [10, 15];
    check(`${name}: ${kind} 正解でコインがもらえる（3択は まちがえたあと半分）`, gained >= low && gained <= high, String(gained));
    if (kind === "clock" || kind === "access") await card(`32-solved-${kind}`);
    await modalButton(page, options, "どういたしまして");
  }
  check(`${name}: エレベーターがなければ目標に記録`, (await page.evaluate(() => window.game.progress.goal)) === "elevator");

  // 「❗」そのものをタップして開く。「あとで」なら残る
  await page.evaluate(() => { const g = window.game; g.home(); g.dayEnding = true; });
  const at = await page.evaluate(async () => {
    const g = window.game;
    let found = null;
    for (let i = 0; i < 100 && !found; i++) {
      for (const q of g.sim.service.waiting) g.sim.passengers.endAsk(q);
      g.sim.update(0.1);
      g.sim.service.start("lost");
      await new Promise((r) => setTimeout(r, 50));
      const v = [...g.view.people.values()].find((v) => v.kind === "quest");
      if (!v) continue;
      const q = v.bubble.position.clone().project(g.rig.camera);
      const p = { x: ((q.x + 1) / 2) * innerWidth, y: ((1 - q.y) / 2) * innerHeight - 12 };
      if (document.elementFromPoint(p.x, p.y)?.id === "view") found = p;
    }
    return found;
  });
  await shot(page, `${name}-33-badge`);
  const tapAt = (p) => (options.hasTouch ? page.touchscreen.tap(p.x, p.y) : page.mouse.click(p.x, p.y));
  check(`${name}: 「❗」が出ただけでは開かない`, at && !(await page.evaluate(() => window.game.ui.modalOpen)));
  await tapAt(at);
  await page.waitForTimeout(200);
  check(`${name}: 「❗」をタップすると開く`, (await page.textContent("#card h2")).includes("わすれもの"));
  await modalButton(page, options, "あとで");
  check(`${name}: 「あとで」なら「❗」が残る`, (await page.evaluate(() => window.game.sim.service.waiting.length)) === 1);
  await page.evaluate(() => { const g = window.game; for (const q of g.sim.service.waiting) g.sim.passengers.endAsk(q); g.dayEnding = false; });
  await hideHud(page, false);
  result.questCards = [...new Set(cards)];
  check(`${name}: 接客カードのはみ出しなし`, !cards.length, result.questCards.join(" / "));
}

/** 図鑑・ラッシュ・パーツの しゅるい・かぎ・車両の切りかえ。 */
async function learnFlow(page, options, result) {
  const { name } = options, cards = [];
  const card = async (file) => { await page.waitForTimeout(400); await shot(page, `${name}-${file}`); cards.push(...(await cardProblems(page)).map((p) => `${file} ${p}`)); };
  const info = () => page.evaluate(() => { const g = window.game; return { coins: g.progress.coins, smiles: g.progress.smiles, count: g.book.count, rushes: g.progress.rushes, offer: !document.getElementById("rushBtn").hidden, modal: g.ui.modalOpen }; });
  const menu = async (label) => { await press(page, options, "#menuBtn"); await page.waitForTimeout(300); await press(page, options, `#card button:has-text("${label}")`); };
  const answer = async (wrong = false) => {
    const q = await page.evaluate(() => window.game.sim.rush.open().quest);
    if (q.input === "coins") { let n = q.answer; for (const c of [500, 100, 50, 10]) for (; n >= c; n -= c) await press(page, options, `.supply [data-coin="${c}"]`); await press(page, options, "#giveCoins"); }
    else await press(page, options, `[data-option="${wrong ? (q.answer + 1) % q.options.length : q.answer}"]`);
    return q;
  };
  // ラッシュの出題順は「さんすう メイン」で確かめる（こくご メインの中身は -tut と単体テスト）
  await page.evaluate(() => window.game.settings.setSubject("math"));
  // お客さんの支払いがまざらないように、駅の時間だけ止める
  await page.evaluate(() => { const g = window.game; for (const c of "山川田日月火水木金") g.sim.learn(c); g.progress.rushes = 0; g.dayEnding = true; g.sim.rush.start(); });
  await hideHud(page, true);
  await page.waitForTimeout(600);
  const start = await info();
  check(`${name}: ラッシュは画面のはしのボタンだけ。勝手に開かない`, start.offer && !start.modal);
  result.layout.push(...(await layoutProblems(page)));
  await shot(page, `${name}-50-rush-button`);
  await page.evaluate(() => { window.game.dayEnding = false; });
  await press(page, options, "#rushBtn");
  await page.evaluate(() => { window.game.dayEnding = true; });
  const kinds = [];
  for (let i = 0; i < 3; i++) {
    await card(`51-rush-${i + 1}`);
    if (i === 0) { await answer(true); check(`${name}: ラッシュで まちがえても、ヒントだけ`, await page.isVisible("#card .hint")); }
    kinds.push((await answer()).kind);
    await page.waitForTimeout(300);
    if (i < 2) await modalButton(page, options, "つぎの もんだいへ");
  }
  await card("52-rush-clear");
  let now = await info();
  check(`${name}: 時計か人数 → お金か仕入れ → 漢字の3問で、えがお+5（まちがえたので +30コイン。10字めの +100 も入る）`, /^(clock|seats),(change|family|stock),kanji$/.test(kinds.join()) && now.coins === start.coins + 130 && now.smiles === start.smiles + 5 && now.count === 10, JSON.stringify([kinds, start, now]));
  await modalButton(page, options, "やったー");
  await page.waitForSelector('#card:has-text("10じ")');
  await card("53-kanji-bonus");
  await modalButton(page, options, "やったー");
  check(`${name}: クリアすると、ラッシュのボタンは消える`, !(await info()).offer);

  // とちゅうで「あとで」
  await page.evaluate(() => { const g = window.game; g.dayEnding = false; g.sim.rush.start(); });
  await press(page, options, "#rushBtn");
  await page.evaluate(() => { window.game.dayEnding = true; });
  const left = await info();
  await answer();
  await page.waitForTimeout(300);
  await modalButton(page, options, "あとで");
  await page.waitForTimeout(200);
  now = await info();
  check(`${name}: とちゅうで「あとで」なら、ごほうびなしで駅にもどる`, !now.modal && now.coins === left.coins && now.smiles === left.smiles && (await page.evaluate(() => window.game.running)), JSON.stringify([left, now]));

  // 図鑑
  await menu("かんじずかん");
  await card("54-kanji-book");
  check(`${name}: 図鑑は80字。あつめた10字だけ色がつく`, (await page.locator(".kanjiGrid button").count()) === 80 && (await page.locator(".kanjiGrid .got").count()) === 10);
  await press(page, options, '.kanjiGrid button:has-text("山")');
  const known = await page.textContent(".kanjiDetail");
  await card("55-kanji-detail");
  await press(page, options, ".kanjiGrid button:not(.got) >> nth=-1");
  const unknown = await page.textContent(".kanjiDetail");
  check(`${name}: あつめた字は読みと例文、まだの字はないしょ`, known.includes("やま") && unknown.includes("まだ") && !unknown.includes("やま"), `${known} / ${unknown}`);
  await modalButton(page, options, "とじる");

  // 車両の切りかえ
  await menu("でんしゃを かえる");
  await card("56-trains");
  check(`${name}: 4つの路線の車両がならび、まだの路線は えらべない`, (await page.locator(".trainList section").count()) === 4 && (await page.locator(".trainList button").count()) === 10 && (await page.locator(".trainList button:disabled").count()) === 4);
  const other = await page.evaluate(() => { const { fleet } = window.game, now = fleet.current("rail_jr").id; return fleet.of("rail_jr").find((t) => t.id !== now); });
  await press(page, options, `.trainList button:has-text("${other.name}")`);
  await page.waitForTimeout(200);
  await modalButton(page, options, "とじる");
  await page.evaluate(() => { const g = window.game; g.dayEnding = false; g.sim.trains.gap = 0; });
  // 前の電車がホームにいると、次が来るのは 40秒あと。あいた時間だけ、とばす
  await page.waitForFunction((id) => { const s = window.game.sim.trains; if (!s.busy) { s.gap = 0; for (const t of s.trains) t.wait = 0; } return s.trains.some((t) => t.line === "rail_jr" && t.phase === "stopped" && t.spec.id === id); }, other.id, { timeout: 40000 }).catch(async () => {
    throw new Error("えらんだ電車が来ない " + await page.evaluate(() => { const g = window.game, { trains, progress: p } = g.sim; return JSON.stringify({ want: g.fleet.current("rail_jr").id, modal: g.ui.modalOpen, running: g.running, dayEnding: g.dayEnding, day: [p.trains, p.dayTrains, p.dayDone], gap: trains.gap, trains: trains.trains.map((t) => [t.line, t.phase, t.wait, t.spec.id]) }); }));
  });
  await shot(page, `${name}-57-train-changed`);
  check(`${name}: えらんだ電車が駅に来る`, await page.evaluate((id) => [...window.game.view.trains.values()].some((v) => v.spec.id === id), other.id), other.id);

  // むずかしさ
  await menu("むずかしさ");
  await press(page, options, '[data-level="10"]');
  await card("59-level");
  const level = await page.evaluate(() => [document.querySelectorAll(".levels button").length, document.querySelector('.levels [aria-pressed="true"]').dataset.level, JSON.parse(localStorage.getItem("station-diorama-3d/save")).settings.level, document.querySelector(".levelInfo").textContent]);
  check(`${name}: むずかしさ Lv.1〜10 をえらぶと、すぐに保存される`, level[0] === 10 && level[1] === "10" && level[2] === 10 && level[3].includes("＋40〜80") && level[3].includes("＋180"), JSON.stringify(level));
  await modalButton(page, options, "とじる");
  for (const kind of ["stock", "family", "seats", "clock", "count", "change", "lost"]) {
    const before = await page.evaluate((kind) => { const g = window.game, p = g.sim.service.start(kind, true); g.dayEnding = false; g.openQuest(p); return g.progress.coins; }, kind);
    await page.waitForSelector("#card .lv");
    await card(`59-lv10-${kind}`);
    const q = await page.evaluate(() => window.game.sim.service.waiting.find((p) => p.quest.data).quest.data);
    if (q.input === "coins") { let n = q.answer; for (const c of [500, 100, 50, 10]) for (; n >= c; n -= c) await press(page, options, `.supply [data-coin="${c}"]`); await press(page, options, "#giveCoins"); }
    else await press(page, options, `[data-option="${q.answer}"]`);
    await page.waitForSelector("#card .reward");
    const gained = (await page.evaluate(() => window.game.progress.coins)) - before;
    check(`${name}: Lv.10 の ${kind} は、とけると 70〜80コイン`, q.level === 10 && gained >= 70 && gained <= 80, String(gained));
    await modalButton(page, options, "どういたしまして");
  }
  await page.evaluate(() => window.game.settings.setLevel(1));

  // パーツの しゅるい と かぎ
  await press(page, options, '#modes [data-mode="place"]');
  const shown = () => page.evaluate(() => [...document.querySelectorAll("#cards .part")].filter((b) => !b.hidden).length);
  const counts = [];
  for (const g of ["rail", "build", "special", "all"]) { await press(page, options, `#groups [data-group="${g}"]`); await page.waitForTimeout(150); counts.push(await shown()); if (g === "rail") { await page.waitForTimeout(400); await shot(page, `${name}-58-group-rail`); } }
  check(`${name}: 「せんろ」「たてもの」「とくべつ」「ぜんぶ」で、ならぶパーツがかわる`, counts.join() === "5,13,6,24", counts.join());
  result.layout.push(...(await layoutProblems(page)));
  await press(page, options, '#cards .part:has-text("LRTの")');
  const before = (await stateOf(page)).rows;
  await tapCell(page, options, 9, 12);
  let s = await stateOf(page);
  check(`${name}: まだの線路は、わけを言って置かない`, s.rows === before && s.toast.includes("ふく えきちょう"), s.toast);
  await press(page, options, '#floors [data-view="2"]');
  s = await stateOf(page);
  check(`${name}: まだの 3F は、わけを言って切りかえない`, s.toast.includes("3F") && (await page.evaluate(() => window.game.viewMode)) === "all", s.toast);
  await press(page, options, '#modes [data-mode="look"]');

  // ひきつぎで、図鑑と車両ももどる
  const code = await exportCode(page, options);
  await page.evaluate(() => { const g = window.game; g.fleet.choose("rail_jr", g.fleet.of("rail_jr")[0].id); for (const c of "一二三四五六七八") g.sim.learn(c); g.save(); });
  await importCode(page, options, code);
  const back = await page.evaluate(() => [window.game.book.count, window.game.fleet.current("rail_jr").id]);
  check(`${name}: ひきつぎで、図鑑とえらんだ車両ももどる`, back[0] >= 10 && back[0] < 18 && back[1] === other.id, back.join());
  await press(page, options, "#startBtn");
  result.newCards = [...new Set(cards)];
  check(`${name}: 新しいカードのはみ出しなし`, !cards.length, result.newCards.join(" / "));
}

/** 検証モードで、4つの路線・3F・階の切りかえ・かんしょう・夜景。 */
async function linesFlow(page, options, result) {
  const { name } = options;
  await hideHud(page, false);
  await press(page, options, "#testBtn");
  await hideHud(page, true);
  await page.evaluate(() => { const { progress } = window.game; progress.addSmiles(200 - progress.smiles); });
  await page.waitForSelector("#card .unlocks");
  await page.waitForTimeout(400);
  await shot(page, `${name}-60-unlocks`);
  await modalButton(page, options, "やったー");
  await page.waitForFunction(() => window.game.grid.width === 40); // お知らせを閉じたあとに広がる
  await fillStation(page);
  // 4つの路線のどれにも電車が来る（待つあいだは1日の本数を数えない。4本そろうと終電になるため）
  await page.evaluate(() => { window.cameBy = new Set(); window.game.progress.trains = 0; window.game.progress.countTrain = () => {}; });
  await page.waitForFunction(() => {
    const g = window.game, { trains } = g.sim.trains;
    for (const t of trains) if (t.phase === "stopped") window.cameBy.add(t.line);
    return window.cameBy.size === 4 && trains.filter((t) => t.phase === "stopped").length >= 2;
  }, null, { timeout: 45000 }).catch(async () => {
    await shot(page, `${name}-stuck`);
    throw new Error("電車がそろわない " + await page.evaluate(() => { const g = window.game; return JSON.stringify([[...window.cameBy], g.ui.modalOpen, g.running, g.dayEnding, g.progress.trains, g.progress.testMode, g.sim.trains.trains.map((t) => [t.line, t.phase, t.wait])]); }));
  });
  check(`${name}: JR・とうぶ・LRT・しんかんせんの、どの線路にも電車が来る`, true);
  await page.evaluate(() => { delete window.game.progress.countTrain; });
  const gap = await trainGap(page);
  check(`${name}: 4つの路線の電車が、どれも線路の幅に収まる`, gap > 0.01 && gap < 0.2, gap.toFixed(3));
  await page.evaluate(() => { window.game.home(); window.game.dayEnding = true; });
  await page.waitForTimeout(600);
  await shot(page, `${name}-61-lines`);
  result.big = await measure(page, 2);
  checkCalls(name, result, "big");

  // LRT の曲がる向き：えらぶと、線路・ふみきり・建物よけがいっしょに変わる
  const turns = {};
  await page.evaluate(() => { const g = window.game; g.sim.trains.trains = []; g.sim.mapChanged(); g.view.rebuild(); });
  for (const mode of ["front", "back", "straight", "auto"]) {
    await press(page, options, "#menuBtn");
    await page.waitForTimeout(300);
    await press(page, options, '#card button:has-text("でんしゃを かえる")');
    await page.locator(`[data-turn="${mode}"]`).scrollIntoViewIfNeeded();
    await press(page, options, `[data-turn="${mode}"]`);
    await page.waitForTimeout(300);
    if (mode === "front") { await shot(page, `${name}-66-turn-card`); result.turnCard = await cardProblems(page); }
    await modalButton(page, options, "とじる");
    turns[mode] = await page.evaluate(() => { const g = window.game; return [g.sim.town.trams[0].turn, g.view.town.key === g.sim.town.key, JSON.parse(localStorage.getItem("station-diorama-3d/save")).settings.lrtTurn]; });
    await lookAtTown(page);
    await shot(page, `${name}-67-turn-${mode}`);
    await page.evaluate(() => window.game.home());
  }
  check(`${name}: LRT の4つの向きが、街の絵に反映され、保存される`, JSON.stringify(turns) === JSON.stringify({ front: [1, true, "front"], back: [-1, true, "back"], straight: [0, true, "straight"], auto: [1, true, "auto"] }), JSON.stringify(turns));
  check(`${name}: LRT の向きの画面がはみ出さない`, !result.turnCard.length, result.turnCard.join(" / "));
  // あと少しでつながる 3F の線路
  const hint = await page.evaluate(async () => {
    const g = window.game, pl = [...g.map.placements.values()].find((p) => p.part === "rail_shinkansen" && p.x === 16);
    g.map.remove(pl.id); g.mapChanged(); g.problemT = 0; g.lastHint = -99; g.hints = {}; g.checkProblems(0.1);
    await new Promise((r) => setTimeout(r, 200));
    return [g.sim.problems()[0], g.map.brokenRows()[0].marks, document.getElementById("masterText").textContent];
  });
  await page.waitForTimeout(400);
  await shot(page, `${name}-68-gap`);
  check(`${name}: 1F に電車がいても、とぎれた 3F の線路を教える`, hint[0] === "rail_gap" && hint[1].join() === "16,19" && hint[2].includes("つながるよ"), JSON.stringify(hint));
  await page.evaluate(() => { const g = window.game; g.map.add("rail_shinkansen", 2, 16, 9, 0, 0); g.mapChanged(); });

  // 階の切りかえ：上の階は見えず、タップは えらんだ階だけに当たる
  const seen = {};
  for (const v of ["0", "1", "2", "all"]) {
    await press(page, options, `#floors [data-view="${v}"]`);
    await page.waitForTimeout(300);
    await shot(page, `${name}-62-floor-${v}`);
    seen[v] = await page.evaluate(async () => {
      const { Raycaster, Vector2 } = await import("three"), g = window.game, hits = new Set(), ray = new Raycaster();
      for (let i = 1; i < 16; i++) for (let j = 1; j < 16; j++) {
        ray.setFromCamera(new Vector2(i / 8 - 1, j / 8 - 1), g.rig.camera);
        const pl = g.view.pick(ray);
        if (pl && g.map.part(pl).behavior !== "vertical") hits.add(pl.floor); // 階段とエレベーターは、2つの階にまたがる
      }
      return { shown: [0, 1, 2].filter((f) => g.view.levels.get(f).visible), hits: [...hits].sort() };
    });
  }
  const top = (v) => Math.max(...seen[v].shown);
  check(`${name}: 1F では 2F・3F が、2F では 3F が見えない`, top(0) === 0 && top(1) === 1 && top(2) === 2 && top("all") === 2, JSON.stringify(seen));
  check(`${name}: タップは、えらんだ階だけに当たる`, ["0", "1", "2"].every((v) => seen[v].hits.join() === v) && seen.all.hits.includes(2), JSON.stringify(seen));
  await press(page, options, '#modes [data-mode="place"]');
  await press(page, options, '#cards .part:has-text("しんかんせんの")');
  await page.waitForTimeout(200);
  await press(page, options, '#floors [data-view="0"]');
  await press(page, options, '#cards .part:has-text("JRの")');
  await press(page, options, '#cards .part:has-text("しんかんせんの")');
  check(`${name}: しんかんせんの線路をえらぶと、3F の表示になる`, (await page.evaluate(() => window.game.viewMode)) === 2);
  result.layout.push(...(await layoutProblems(page)));
  await press(page, options, '#floors [data-view="all"]');
  await press(page, options, '#modes [data-mode="look"]');

  // かんしょう：カメラが動きつづけ、タップでもとの見え方へ
  await page.evaluate(() => { window.game.dayEnding = false; });
  const eye = () => page.evaluate(() => window.game.rig.camera.position.toArray());
  const far = (a, b) => Math.hypot(...a.map((v, i) => v - b[i]));
  for (const [kind, label] of [["orbit", "ぐるっと"], ["chase", "おいかける"]]) {
    await page.evaluate(() => window.game.home());
    const from = await eye();
    await press(page, options, "#menuBtn");
    await page.waitForTimeout(300);
    await press(page, options, '#card button:has-text("ながめる")');
    await page.waitForTimeout(300);
    if (kind === "orbit") await shot(page, `${name}-63-tour-menu`);
    await press(page, options, `#card button:has-text("${label}")`);
    await page.waitForTimeout(1500);
    const a = await eye();
    await page.waitForTimeout(2500);
    const b = await eye(), on = await page.evaluate(() => window.game.rig.tour?.kind), hidden = !(await page.isVisible("#modes"));
    await shot(page, `${name}-64-${kind}`);
    if (options.hasTouch) await page.touchscreen.tap(190, 300); else await page.mouse.click(190, 300);
    await page.waitForTimeout(300);
    const back = await eye();
    check(`${name}: かんしょう（${kind}）はカメラが動き、タップでもどる`, on === kind && hidden && far(a, from) > 1 && far(a, b) > 0.3 && far(back, from) < 0.5 && (await page.isVisible("#modes")) && !(await page.evaluate(() => window.game.rig.tour)), JSON.stringify([far(a, from), far(a, b), far(back, from)].map((v) => +v.toFixed(2))));
  }
  // 夜景
  await hideHud(page, false);
  await press(page, options, "#nightBtn");
  await page.waitForSelector("#card h2");
  await hideHud(page, true);
  await modalButton(page, options, "こうじへ");
  await page.waitForTimeout(2000);
  await shot(page, `${name}-65-night-city`);
  result.bigNight = await measure(page, 2);
  checkCalls(name, result, "bigNight");
}

/** 更地のチュートリアルを、実際の操作で最後まで。そのあと、確認ダイアログ・国語の問題・さいしょから・スキップ。 */
async function tutorialFlow(page, options, result) {
  const { name } = options, cards = [];
  const card = async (file) => { await page.waitForTimeout(400); await shot(page, `${name}-${file}`); cards.push(...(await cardProblems(page)).map((p) => `${file} ${p}`)); };
  const screen = async (file) => { await page.waitForTimeout(500); await shot(page, `${name}-${file}`); result.layout.push(...(await layoutProblems(page)).map((p) => `${file} ${p}`)); };
  const step = () => page.evaluate(() => (window.game.tutorial.active ? window.game.tutorial.id : "done"));
  const waitStep = (id, timeout = 20000) => page.waitForFunction((id) => (window.game.tutorial.active ? window.game.tutorial.id : "done") === id, id, { timeout });
  const coins = () => page.evaluate(() => window.game.progress.coins);
  await hideHud(page, true);
  await page.waitForTimeout(5000);
  const first = await page.evaluate(() => { const g = window.game; return { count: g.map.placements.size, trains: g.progress.trains, people: g.sim.passengers.list.length, coach: !document.getElementById("coach").hidden, no: document.getElementById("coachStep").textContent }; });
  check(`${name}: 新しいゲームは更地で、電車もお客さんも来ない`, first.count === 0 && first.trains === 0 && first.people === 0 && first.coach && first.no === "1/7", JSON.stringify(first));
  await screen("70-tut-hello");
  // 案内の枠は小さく、まん中の盤面をふさがない
  const frame = async (where) => { const r = await page.evaluate(() => { const b = document.querySelector("#coach .talkbox").getBoundingClientRect(); return { left: b.left, right: b.right, bottom: b.bottom, h: b.height, w: innerWidth }; }); frames.push(`${where} ${Math.round(r.h)}`); if (r.h > (r.w <= 480 ? 96 : 120) || (r.w > 1000 && r.right > r.w / 2)) frames.bad = true; };
  const frames = [];
  await frame("hello");
  await press(page, options, "#coachNext");
  await waitStep("rail");
  check(`${name}: つぎに押す「おく」が光る`, await page.evaluate(() => document.querySelector('#modes [data-mode="place"]').classList.contains("guide")));
  await screen("71-tut-rail-look");
  await press(page, options, '#modes [data-mode="place"]');
  await screen("72-tut-rail");
  await frame("rail");
  const turnAt = () => page.evaluate(() => Math.round(innerWidth - document.getElementById("rotateBtn").getBoundingClientRect().right));
  const alone = await turnAt();
  check(`${name}: パーツが1個だけでも、かいてんボタンは右はし`, alone <= 14, String(alone));
  await dragCells(page, options, [0, 7], [23, 7]);
  await waitStep("edge");
  await screen("73-tut-edge");
  await dragCells(page, options, [7, 9], [16, 9]);
  await waitStep("station");
  check(`${name}: ホームの はし は、自分で線路を向く`, await page.evaluate(() => window.game.map.floorAt(0, 8, 9)?.rot === 2));
  await screen("74-tut-floor");
  await dragCells(page, options, [7, 10], [16, 13]);
  await screen("75-tut-gate");
  await tapCell(page, options, 11, 11);
  await screen("76-tut-exit");
  await tapCell(page, options, 13, 13);
  await waitStep("train");
  await page.evaluate(() => window.game.home());
  await screen("77-tut-train");
  await waitStep("quest", 60000);
  const rode = await page.evaluate(() => window.game.progress.trains);
  check(`${name}: 練習の電車が出て、1日の本数は進まない`, rode === 0, String(rode));
  await page.waitForFunction(() => window.game.sim.service.waiting.length && [...window.game.view.people.values()].some((v) => v.kind === "quest"), null, { timeout: 20000 });
  await screen("78-tut-quest");
  let at = null;
  for (let i = 0; i < 60 && !at; i++) {
    at = await page.evaluate(() => {
      const g = window.game, v = [...g.view.people.values()].find((v) => v.kind === "quest");
      if (!v) return null;
      const q = v.bubble.position.clone().project(g.rig.camera);
      const p = { x: ((q.x + 1) / 2) * innerWidth, y: ((1 - q.y) / 2) * innerHeight - 12 };
      return document.elementFromPoint(p.x, p.y)?.id === "view" ? p : null;
    });
    if (!at) await page.waitForTimeout(250);
  }
  check(`${name}: 「❗」が、案内の枠に隠れない`, !!at);
  if (at) await (options.hasTouch ? page.touchscreen.tap(at.x, at.y) : page.mouse.click(at.x, at.y));
  else await page.evaluate(() => window.game.openQuest(window.game.sim.service.waiting[0]));
  await card("79-tut-question");
  const quest = await page.evaluate(() => window.game.sim.service.waiting.find((p) => p.quest.data)?.quest.data);
  check(`${name}: 練習の問題は、国語の絵の3択`, quest?.template === "picture_choice", quest?.topic);
  await press(page, options, `[data-option="${quest.answer}"]`);
  await page.waitForSelector("#card .reward");
  await modalButton(page, options, "どういたしまして");
  await waitStep("finish");
  await screen("80-tut-finish");
  await frame("finish");
  check(`${name}: 案内の枠は小さく、盤面のまん中をあける`, !frames.bad, frames.join(" / "));
  const before = await coins();
  await press(page, options, "#coachNext");
  await waitStep("done");
  check(`${name}: 完了で、ごほうび 200コイン。案内の枠は消える`, (await coins()) === before + 200 && !(await page.isVisible("#coach")) && (await page.isVisible("#master")), `${before} → ${await coins()}`);
  await page.waitForTimeout(2500);
  await screen("81-tut-done");
  await press(page, options, "#master");
  await card("81b-office");
  const advice = await page.textContent("#card .talk p");
  await modalButton(page, options, "とじる");
  await page.waitForTimeout(10000);
  check(`${name}: 師匠をタップすると えきちょうしつ。おすすめを聞ける。ふきだしは9秒たっても残る`, advice.length > 5 && (await page.textContent("#masterText")).length > 5 && (await page.evaluate(() => !document.getElementById("master").classList.contains("quiet"))), advice);
  await screen("82-advice");

  // けすときの確認
  await press(page, options, '#modes [data-mode="erase"]');
  await page.waitForTimeout(200);
  check(`${name}: 「けす」に入ると、2本指（PC は右ドラッグ）の案内`, (await page.textContent("#toast")).includes(options.hasTouch ? "2ほんゆび" : "みぎドラッグ"), await page.textContent("#toast"));
  const count = (await stateOf(page)).count;
  await dragCells(page, options, [7, 12], [10, 12]);
  await card("83-erase-confirm");
  check(`${name}: 4個以上まとめて けすときは、確認する`, (await page.textContent("#card")).includes("まとめて けす"), await page.textContent("#card h2"));
  await modalButton(page, options, "やめる");
  await page.waitForTimeout(200);
  check(`${name}: 「やめる」なら消えない`, (await stateOf(page)).count === count);
  await page.evaluate(() => { const g = window.game; g.sim.trains.gap = 99; for (const t of g.sim.trains.trains) { t.phase = "away"; t.t = t.wait = 0; } g.sim.passengers.clear(); g.erase([...g.map.placements.values()].find((p) => p.part === "rail_jr")); });
  await card("84-rail-confirm");
  check(`${name}: 単線の線路を けすときは「でんしゃが こなくなるよ」`, (await page.textContent("#card")).includes("でんしゃが こなくなるよ"), await page.textContent("#card"));
  await modalButton(page, options, "やめる");
  await page.waitForTimeout(200);
  check(`${name}: 「やめる」なら線路は残る`, (await stateOf(page)).count === count);
  await press(page, options, '#modes [data-mode="look"]');

  // 下の ずかん / でんしゃ
  await screen("85-quick");
  await press(page, options, "#bookBtn");
  await card("86-book");
  await modalButton(page, options, "とじる");
  await press(page, options, "#trainBtn");
  await card("87-trains");
  await modalButton(page, options, "とじる");

  // 国語の全ジャンル（とちゅうで コインが へらないように、きょうの数は もどしておく）
  const packs = await page.evaluate(() => [...window.game.study.packs.keys()]);
  check(`${name}: 問題パックは10ジャンル`, packs.length === 10, packs.join());
  for (const id of packs) {
    const coinsBefore = await page.evaluate((id) => { const g = window.game; g.log.solved = 0; g.progress.smiles = 0; /* 昇進のお祝いが まざらないように */ g.settings.setLevel(id === "g1_notices" ? 7 : 1); const p = g.sim.service.start(`study:${id}`, true); g.openQuest(p); return g.progress.coins; }, id);
    await page.waitForSelector("#card .options");
    await card(`88-${id}`);
    const q = await page.evaluate(() => window.game.sim.service.waiting.find((p) => p.quest.data).quest.data);
    await answerStudy(page, options, q, false);
    await card(`89-${id}-hint`);
    await answerStudy(page, options, q);
    await page.waitForSelector("#card .reward");
    const gained = (await coins()) - coinsBefore;
    const full = await page.evaluate(() => window.game.settings.level);
    check(`${name}: ${id} は まちがえたあとは、報酬が少なめ`, gained > 0 && gained <= (full >= 7 ? 40 : 15), `Lv.${full} +${gained}`);
    await modalButton(page, options, "どういたしまして");
  }
  await page.evaluate(() => window.game.settings.setLevel(1));

  // べんきょうの しかた
  await press(page, options, "#menuBtn");
  await page.waitForTimeout(300);
  await card("90-menu");
  await press(page, options, '#card button:has-text("べんきょうの しかた")');
  await press(page, options, '[data-subject="math"]');
  await card("91-subject");
  check(`${name}: 「さんすう メイン」をえらぶと保存される`, await page.evaluate(() => JSON.parse(localStorage.getItem("station-diorama-3d/save")).settings.subject === "math"));
  await modalButton(page, options, "とじる");

  // 自販機をえらんで プレビューを出したまま、さいしょから（2段階）→ スキップ → 直前の駅に もどす
  await press(page, options, '#modes [data-mode="place"]');
  await page.evaluate(() => { const g = window.game; g.selectGroup("build"); g.selectPart("vending_machine"); g.rotate(); });
  await tapCell(page, options, 0, 0);
  check(`${name}: パーツがならんでいても、かいてんボタンの場所は同じ`, (await turnAt()) === alone, `${alone} → ${await turnAt()}`);
  const restart = async () => {
    await press(page, options, "#menuBtn");
    await page.waitForTimeout(300);
    await press(page, options, '#card button:has-text("さいしょから")');
    await card("92-reset-1");
    await modalButton(page, options, "はい、もどす");
    await card("93-reset-2");
    await modalButton(page, options, "ほんとうに もどす");
    await waitStep("hello");
  };
  await restart();
  await screen("94-reset-hello");
  // 「つぎへ」を押さずに「おく」を押しても、パーツバーが空にならず、そのまま線路を敷ける
  const bar = () => page.evaluate(() => { const g = window.game; return { mode: g.mode, step: g.tutorial.id, part: g.partId, cards: [...document.querySelectorAll("#cards .part")].filter((e) => e.getClientRects().length).map((e) => e.dataset.part).join(), preview: !!g.target, stroke: !!g.stroke }; });
  const clean = await bar();
  check(`${name}: 「さいしょから」で、モード・パーツ・プレビューが はじめにもどる`, clean.mode === "look" && clean.step === "hello" && clean.part === "rail_jr" && !clean.preview && !clean.stroke, JSON.stringify(clean));
  await press(page, options, '#modes [data-mode="place"]');
  const go = await bar();
  check(`${name}: 1ばんめの案内で「おく」を押すと、線路のステップへ進む`, go.step === "rail" && go.part === "rail_jr" && go.cards === "rail_jr", JSON.stringify(go));
  await dragCells(page, options, [0, 7], [23, 7]);
  await waitStep("edge");
  await screen("94b-reset-rail");
  // そのまま、さいごの「かんりょう！」まで通せる
  await dragCells(page, options, [7, 9], [16, 9]);
  await waitStep("station");
  await dragCells(page, options, [7, 10], [16, 13]);
  await tapCell(page, options, 11, 11);
  await tapCell(page, options, 13, 13);
  await waitStep("train");
  await waitStep("quest", 60000);
  await page.waitForFunction(() => window.game.sim.service.waiting.length, null, { timeout: 20000 });
  await page.evaluate(() => { window.game.openQuest(window.game.sim.service.waiting[0]); });
  await page.waitForSelector("[data-option]");
  const ask = await page.evaluate(() => window.game.sim.service.waiting.find((p) => p.quest.data).quest.data.answer);
  await press(page, options, `[data-option="${ask}"]`);
  await page.waitForSelector("#card .reward");
  await modalButton(page, options, "どういたしまして");
  await waitStep("finish");
  await press(page, options, "#coachNext");
  await waitStep("done");
  const end = await bar();
  check(`${name}: 「さいしょから」→「おく」から、チュートリアルを さいごまで通せる`, end.mode === "look" && !(await page.isVisible("#coach")) && (await page.evaluate(() => window.game.sim.trains.trains.length)) === 1, JSON.stringify(end));
  await page.waitForTimeout(600);
  const old = await page.evaluate(() => window.game.map.placements.size);
  await restart();
  await press(page, options, "#coachNext");
  await waitStep("rail");
  await press(page, options, "#coachSkip");
  await card("95-skip");
  await modalButton(page, options, "はい、とばす");
  await waitStep("done");
  await page.waitForTimeout(800);
  check(`${name}: スキップすると、出来上がった単線の駅になる`, await page.evaluate(() => window.game.sim.trains.trains.length === 1 && window.game.map.placements.size > 20));
  await screen("96-skipped");
  await press(page, options, "#menuBtn");
  await page.waitForTimeout(300);
  await press(page, options, '#card button:has-text("データを うつす")');
  await card("97-transfer");
  await press(page, options, '#card button:has-text("まえに もどす")');
  await Promise.all([page.waitForEvent("load"), modalButton(page, options, "はい、もどす")]);
  await page.waitForSelector("#startBtn:not([disabled])", { timeout: 60000 });
  check(`${name}: 「さいしょから」の前の駅に、もどせる`, (await page.evaluate(() => [window.game.map.placements.size, window.game.tutorial.active])).join() === `${old},false`);
  result.tutCards = [...new Set(cards)];
  check(`${name}: チュートリアルと新しいカードのはみ出しなし`, !cards.length, result.tutCards.join(" / "));
}

/** 国語の問題に答える。ならべかえは、ことばを順に押す。 */
async function answerStudy(page, options, q, ok = true) {
  if (q.input !== "order") return press(page, options, `[data-option="${ok ? q.answer : (q.answer + 1) % q.options.length}"]`);
  while (await page.locator(".order .line button").count()) await press(page, options, ".order .line button >> nth=0");
  for (const w of ok ? q.answer[0] : q.words) await press(page, options, `.order .options [data-word="${w}"]`);
  await press(page, options, "#checkOrder");
}

/** えきチェック：えきちょうしつで採点 → ランクの ごほうびが解放 → 置く → 前の日との差 → レポート → さいしょからでも解放は残る。 */
async function stationFlow(page, options, result) {
  const { name } = options;
  const snap = async (n) => { await page.waitForTimeout(350); await shot(page, `${name}-${n}`); const over = await cardProblems(page); result.layout.push(...over); };
  const station = () => page.evaluate(() => ({ ...window.game.progress.station }));
  const lock = (id) => page.evaluate((id) => { const b = window.game.ui.parts.get(id).b; return { secret: b.classList.contains("secret"), text: b.querySelector("span").textContent }; }, id);
  await hideHud(page, true);
  await page.evaluate(() => { window.game.dayEnding = true; window.game.progress.adjustCoins(20000); });
  await press(page, options, '#modes [data-mode="place"]');
  await press(page, options, '#groups [data-group="special"]');
  await snap("100-special-locked");
  check(`${name}: とくべつな かざりは、はじめは影絵`, (await lock("flower_bed")).secret && (await page.locator("#cards .part:visible").count()) === 6);
  result.layout.push(...(await layoutProblems(page)));
  await press(page, options, '#cards [data-part="fountain"]');
  check(`${name}: かぎの理由に、とどくランクの名前が出る`, (await stateOf(page)).toast.includes("おおみやえき クラス"), (await stateOf(page)).toast);

  const openCheck = async () => { await press(page, options, "#master"); await press(page, options, '#card button:has-text("えきチェック")'); await page.waitForSelector("#card .score"); };
  await press(page, options, "#master");
  await snap("101-office");
  await press(page, options, '#card button:has-text("えきチェック")');
  await page.waitForSelector("#card .score");
  await snap("102-check");
  const first = await station(), text = (await page.textContent("#card")).replace(/\s+/g, " ");
  check(`${name}: えきチェックで、点・ランク・5つの星・ヒント・つぎの ごほうびが出る`, first.score >= 40 && first.best >= 1 && (await page.locator("#card .axes li").count()) === 5 && /てん.*🚉.*⭕.*💡.*あと \d+てんで/.test(text), text);
  check(`${name}: とどいたランクの かざりが使えるようになる`, text.includes("かだん") && !(await lock("flower_bed")).secret && !(await lock("led_board")).secret && (await lock("gold_sign")).secret);
  await modalButton(page, options, "よし");

  // 解放された かざりを置く
  await press(page, options, '#cards [data-part="flower_bed"]');
  const before = await stateOf(page);
  await tapCell(page, options, 17, 7);
  await page.waitForTimeout(900);
  const placed = await stateOf(page);
  check(`${name}: かだんを置ける`, placed.count === before.count + 1 && placed.coins === before.coins - 80, placed.toast);
  await openCheck();
  const again = await station();
  check(`${name}: かだんを置くと点が上がり、ごほうびの お祝いは 1回だけ`, again.score > first.score && !(await page.isVisible("#card .gift")), `${first.score} → ${again.score}`);
  await modalButton(page, options, "よし");

  // つぎの日：前の日との差が出る。終電のレポートにも出る
  await page.evaluate(() => { const g = window.game; g.progress.nextDay(); g.progress.recordStation(0, 0); g.progress.station.before = 10; g.progress.skipToNight(); g.sim.closeDay(); });
  await page.waitForSelector("#card .report .score");
  const report = (await page.textContent("#card .report")).replace(/\s+/g, " ");
  check(`${name}: レポートに、えきチェックの点と 前の日との差`, /えきチェック.*てん.*まえの ひより \d+てん アップ.*きょうの べんきょう/.test(report), report.slice(0, 260));
  await snap("103-report");
  await modalButton(page, options, "こうじへ");

  // 6種をならべて見た目をたしかめる。小物は階ごとに 1 回で描く
  await page.evaluate(() => {
    const g = window.game; g.progress.recordStation(110, 5); g.refreshLocks(); g.home(); g.setMode("look");
    for (let x = 1; x < 15; x++) for (let z = 10; z < 16; z++) if (!g.map.floorAt(0, x, z)) g.map.add("floor_normal", 0, x, z, 0, 0);
    for (const [id, x, z] of [["flower_bed", 1, 13], ["led_board", 3, 10], ["clock_tower", 6, 10], ["gyoza_statue", 4, 12], ["fountain", 7, 12], ["gold_sign", 11, 12]]) g.map.add(id, 0, x, z, 0, 0);
    g.mapChanged();
    const { rig, grid } = g, x = 7 - grid.originX, z = 12 - grid.originZ;
    rig.controls.target.set(x, 1, z); rig.camera.position.set(x - 3, 8, z + 14); rig.controls.update();
  });
  await page.waitForTimeout(700);
  await shot(page, `${name}-104-specials`);
  const props = await page.evaluate(() => { const p = window.game.view.props.get(0); return p && { kinds: p.meshes.length, merged: p.merged.visible, rest: p.meshes.some((m) => m.visible) }; });
  check(`${name}: 小物とかざりは、1F で 1 回の描画にまとまる`, props?.kinds >= 7 && props.merged && !props.rest, JSON.stringify(props));
  const target = await page.evaluate(() => { const g = window.game, pl = [...g.map.placements.values()].find((p) => p.part === "fountain"); g.view.highlight(new Set([pl.id])); const on = [g.view.props.get(0).merged.visible]; g.view.highlight(); on.push(g.view.props.get(0).merged.visible); return on.join(); });
  check(`${name}: 一括で消すときは、かざりも赤くなり、もとにもどる`, target === "false,true", target);

  // さいしょから にしても、解放は残る
  await page.evaluate(() => { const g = window.game; g.progress.reset(); g.refreshLocks(); });
  const kept = await station();
  check(`${name}: さいしょからにしても、とどいたランクは残る`, kept.best === 5 && kept.score === null && !(await lock("gold_sign")).secret, JSON.stringify(kept));
}

/** えきちょうしつ → こくごドリル → レポート → じかんないに おわって朝のボーナス → 画質 → 絵が消えて もどる。 */
async function drillFlow(page, options, result) {
  const { name } = options, cards = [];
  const card = async (file) => { await page.waitForTimeout(350); await shot(page, `${name}-${file}`); cards.push(...(await cardProblems(page)).map((p) => `${file} ${p}`)); };
  const info = () => page.evaluate(() => { const { progress, log, daily } = window.game; return { coins: progress.coins, smiles: progress.smiles, solved: log.solved, weak: log.weak.length, played: daily.played }; });
  await hideHud(page, true);
  await page.evaluate(() => { const g = window.game; g.sim.service.plan = []; g.dayEnding = true; });
  check(`${name}: 画質は、Fire なら「ふつう」、ほかは「きれい」から`, (await page.evaluate(() => window.game.quality.level)) === (name.startsWith("fire") ? "mid" : "high"));
  await page.evaluate(() => window.game.say("play_soon", {}, true));
  await page.waitForTimeout(300);
  result.layout.push(...(await layoutProblems(page)));
  await shot(page, `${name}-100-look`);

  // 駅をタップして画面が開いたとき、同じタップが、開いた画面のボタンまで届かない
  if (options.hasTouch) {
    await page.evaluate(() => {
      window.leaked = 0;
      document.getElementById("view").addEventListener("pointerup", () => {
        const b = document.body.appendChild(Object.assign(document.createElement("button"), { id: "leakTest", onclick: () => window.leaked++ }));
        b.style.cssText = "position:fixed;inset:0;z-index:99;opacity:0";
      }, { once: true });
    });
    await page.touchscreen.tap(options.viewport.width / 2, options.viewport.height * 0.6);
    await page.waitForTimeout(500);
    check(`${name}: 駅のタップが、開いた画面のボタンを押さない`, await page.evaluate(() => { const b = document.getElementById("leakTest"), ok = !!b && window.leaked === 0; b?.remove(); return ok; }));
  }

  // えきちょうしつ
  await press(page, options, "#master");
  await card("101-office");
  check(`${name}: えきちょうしつに、おすすめ・もくひょう・あそんだ じかん`, /しょうしん.*きょうの えがお.*あそんだ じかん/s.test(await page.textContent("#card")), await page.textContent("#card"));
  await modalButton(page, options, "もういちど きく");
  check(`${name}: 「もういちど きく」で、さっきの はなしが出る`, (await page.textContent(".again")).includes("30ぷん"));
  await card("102-again");
  await modalButton(page, options, "こくごドリル");
  await card("103-drill-menu");
  check(`${name}: ドリルは おまかせ＋かんじ＋10ジャンル`, (await page.locator(".drills button").count()) === 12);

  // 1セット（1問めは、1回まちがえる）。まちがえた問題は、つぎのセットで先に出る
  const before = await info();
  await press(page, options, '[data-topic="study:g1_word_order"]');
  let paid = 0;
  for (let i = 0; i < 5; i++) {
    const q = await page.evaluate(() => window.game.sim.drill.open().quest);
    if (i === 0) { await card("104-order"); await answerStudy(page, options, q, false); await card("105-order-hint"); }
    await answerStudy(page, options, q);
    await page.waitForTimeout(200);
    if (i === 1) await card("106-drill-ok");
    if (i < 4) await modalButton(page, options, "つぎの もんだいへ");
  }
  await card("107-drill-clear");
  const after = await info();
  paid = after.coins - before.coins;
  check(`${name}: 1セット5問で、コインと えがお+2`, after.solved === before.solved + 5 && paid >= 50 && paid <= 150 && after.smiles === before.smiles + 2 && after.weak === 1, JSON.stringify([before, after]));
  await modalButton(page, options, "やったー");
  await page.waitForTimeout(300);
  await press(page, options, "#drillBtn");
  await press(page, options, '[data-topic="mix"]');
  check(`${name}: まちがえた問題が、つぎのドリルで先に出る`, await page.evaluate(() => window.game.sim.drill.open().quest.review === true));
  await card("108-review");
  await modalButton(page, options, "あとで");

  // 上限とコインの減衰
  const capped = await page.evaluate(() => { const g = window.game, l = g.log; g.progress.gain("guest", 99); g.progress.gain("study", 99); l.solved = 45; return [Object.values(g.progress.gained).join(), l.pay(40)]; });
  check(`${name}: えがおは 1日30で いっぱい、41問めからは コイン0`, capped.join("/") === "10,20/0", capped.join("/"));
  await page.waitForTimeout(600);
  while (await page.evaluate(() => window.game.ui.modalOpen)) { await card("109-rankup"); await press(page, options, "#card .buttons button >> nth=-1"); await page.waitForTimeout(400); }
  await press(page, options, "#drillBtn");
  await card("110-drill-menu-full");
  await modalButton(page, options, "とじる");

  // よる 6じ、20ぷん あそんだところで おわる → つぎの日に +200
  await page.clock.setFixedTime(new Date(2027, 0, 9, 18, 0));
  await page.evaluate(() => { const g = window.game; g.daily.date = "2027-01-09"; g.daily.played = 20 * 60; g.dayEnding = false; g.debugNight(); });
  await page.waitForSelector("#card .report");
  await card("111-report");
  const text = await page.textContent("#card .report");
  check(`${name}: レポートに、こくごの正解数・1かいで せいかい・あした ふくしゅう`, /きょうの こくご 5もん・1かいで せいかい 4もん/.test(text) && text.includes("あした もういちど") && text.includes("20ぷん"), text);
  await modalButton(page, options, "こうじへ");
  await press(page, options, "#drillBtn"); // 夜でも できる
  check(`${name}: 夜でも ドリルができる`, await page.isVisible(".drills"));
  await modalButton(page, options, "とじる");
  await press(page, options, "#finishBtn");
  await card("112-finished");
  check(`${name}: 7じ30ぷん・30ぷん いないなら、ほめて ボーナスを知らせる`, (await page.textContent("#card .early")).includes("200"));
  await modalButton(page, options, "おやすみ");
  const night = await info();
  await page.clock.setFixedTime(new Date(2027, 0, 10, 8, 0));
  await page.evaluate(() => window.game.checkDate());
  await page.waitForSelector("#card table");
  await card("113-morning");
  check(`${name}: つぎの日の朝に +200`, (await info()).coins === night.coins + 200 && (await info()).played < 30, JSON.stringify([night, await info()]));
  await modalButton(page, options, "えきを あける");
  await page.evaluate(() => { const g = window.game; g.daily.played = 26 * 60; g.dayEnding = false; });
  await page.waitForFunction(() => document.getElementById("masterText").textContent.includes("そろそろ 30ぷん"), null, { timeout: 8000 }).catch(() => {});
  check(`${name}: 25ふん あそんだら、そろそろと知らせる`, (await page.textContent("#masterText")).includes("そろそろ 30ぷん"), await page.textContent("#masterText"));
  await page.waitForTimeout(300);
  result.layout.push(...(await layoutProblems(page)));

  // 画質
  await press(page, options, "#menuBtn");
  await page.waitForTimeout(300);
  await card("114-menu");
  await press(page, options, '#card button:has-text("がめんの きれいさ")');
  await card("115-quality");
  const sizes = {};
  for (const q of ["high", "mid", "low"]) {
    await press(page, options, `[data-quality="${q}"]`);
    await page.waitForTimeout(500);
    sizes[q] = await page.evaluate(() => { const g = window.game; return [g.quality.level, g.renderer.domElement.width, g.world.sun.castShadow, g.settings.quality]; });
  }
  check(`${name}: 画質3だんかい。「かるい」は影なし`, ["high", "mid", "low"].every((q) => sizes[q][0] === q && sizes[q][3] === q) && sizes.mid[2] && !sizes.low[2] && sizes.high[1] >= sizes.mid[1] && sizes.mid[1] >= sizes.low[1], JSON.stringify(sizes));
  await modalButton(page, options, "とじる");
  await page.waitForTimeout(500);
  await shot(page, `${name}-116-low`);
  const slow = await page.evaluate(() => { const { quality: q } = window.game; q.choose("auto"); q.set("high"); const seen = []; for (let i = 0; i < 400; i++) if (q.tick(0.05)) seen.push(q.level); for (let i = 0; i < 400; i++) q.tick(0.016); return seen.join(); });
  check(`${name}: 「じどう」は、おそいと1だんずつ下がり、はやければ そのまま`, slow === "mid,low", slow);
  await page.evaluate(() => { const g = window.game; g.settings.setQuality("auto"); g.quality.choose("auto"); });

  // 絵が消えたとき（3回くり返しても、もどる）
  const clock = () => page.evaluate(() => window.game.sim.time);
  for (let i = 0; i < 3; i++) {
    await page.evaluate(() => { window.gone ??= window.game.renderer.getContext().getExtension("WEBGL_lose_context"); window.gone.loseContext(); });
    await page.waitForSelector("#lost", { timeout: 5000 });
    const a = await clock();
    await page.waitForTimeout(i ? 300 : 5300);
    if (!i) { await shot(page, `${name}-117-lost`); check(`${name}: 絵が消えたら時間が止まり、5秒で読み直すボタン`, (await clock()) === a && (await page.isVisible("#lost button"))); }
    await page.evaluate(() => window.gone.restoreContext());
    await page.waitForSelector("#lost", { state: "hidden", timeout: 5000 });
    await page.waitForTimeout(700);
    check(`${name}: 絵が もどって、ゲームがつづく（${i + 1}かいめ）`, (await clock()) > a && !(await page.evaluate(() => window.game.renderer.getContext().isContextLost())), `${a} → ${await clock()}`);
  }
  await shot(page, `${name}-118-restored`);
  check(`${name}: 1フレームも失敗していない`, !(await page.evaluate(() => window.game.errors)));
  result.drillCards = [...new Set(cards)];
  check(`${name}: ドリルと えきちょうしつの はみ出しなし`, !cards.length, result.drillCards.join(" / "));
}

/** 幅1マスの線路だったころのセーブを開く。電車がホームにめりこまず、来つづけること。 */
async function migrateFlow() {
  const options = VIEWPORTS[0], { context, page } = await open(options);
  await press(page, options, "#startBtn");
  await page.evaluate(() => {
    const g = window.game, data = { version: 1, ...g.snapshot() };
    data.placements = data.placements.map((r) => (r[0] === "rail_jr" ? ["rail_straight", r[1], r[2], 4, 0, 10] : r));
    for (let x = 1; x <= 20; x++) data.placements.push(["platform_edge", 0, x, 3, 0, 10]); // 線路の両側にホーム
    g.store.locked = true;
    localStorage.setItem("station-diorama-3d/save", JSON.stringify(data));
  });
  await Promise.all([page.waitForEvent("load"), page.reload()]);
  await page.waitForSelector("#startBtn:not([disabled])", { timeout: 60000 });
  await press(page, options, "#startBtn");
  await page.waitForFunction(() => window.game.sim.trains.trains[0]?.phase === "stopped", null, { timeout: 30000 });
  await page.waitForTimeout(1500);
  const r = await page.evaluate(() => {
    const g = window.game, t = g.sim.trains.trains;
    return { line: t[0].line, trains: t.length, doors: t[0].doors.length, edges: [...g.map.placements.values()].filter((p) => p.part === "platform_edge").length, saved: JSON.parse(localStorage.getItem("station-diorama-3d/save")).version, backup: !!localStorage.getItem("station-diorama-3d/save-v1") };
  });
  check("古いセーブ: 線路が幅3マスの JR になり、両側のホームも残る", r.line === "rail_jr" && r.trains === 1 && r.doors === 8 && r.edges === 40 && r.saved === 2 && r.backup, JSON.stringify(r));
  await hideHud(page, true);
  await shot(page, "common-migrated");
  await context.close();
}

/** しゅくだい・報告 → 夜間工事 → しごとを おわる → 次の日のボーナス。 */
async function dayFlow(page, options, result) {
  const { name } = options;
  const coins = () => page.evaluate(() => window.game.progress.coins);
  const cards = [];
  const card = async (file) => { await page.waitForTimeout(400); await shot(page, `${name}-${file}`); cards.push(...(await cardProblems(page))); };
  await page.evaluate(() => { window.game.dayEnding = true; });
  await hideHud(page, true);

  let c = await coins();
  await press(page, options, "#dailyBtn");
  await card("15-daily");
  for (const id of ["homework", "chores", "sports"]) await press(page, options, `[data-claim="${id}"]`);
  check(`${name}: じこしんこくで 50+30+30`, (await coins()) === c + 110 && (await page.isDisabled('[data-claim="homework"]')));
  await press(page, options, "#sendReport"); // 何も書かなければ送らない
  check(`${name}: からの報告は送らない`, (await coins()) === c + 110 && (await page.isVisible("#sendReport")));
  await page.fill(".story textarea", "さんすうと ボルダリングを がんばったよ");
  await press(page, options, '[data-mood="effort"]');
  await card("16-daily-filled");
  await press(page, options, "#sendReport");
  await page.waitForSelector(".newsline");
  await card("17-daily-done");
  check(`${name}: できごとの報告で +50、話題に合うほめことば`, (await coins()) === c + 160 && (await page.textContent(".story")).includes("さんすう"));
  await modalButton(page, options, "とじる");
  await page.waitForTimeout(2500);
  check(`${name}: きょうの ニュースが流れる`, await page.isVisible("#news"), await page.textContent("#news"));
  result.layout.push(...(await layoutProblems(page)));
  await shot(page, `${name}-18-news`);
  await press(page, options, "#dailyBtn");
  check(`${name}: 2回目はもらえない`, (await page.locator(".claims button:disabled").count()) === 3 && !(await page.isVisible("#sendReport")));
  await modalButton(page, options, "とじる");

  // 夜にする（検証ボタン）
  await page.evaluate(() => { window.game.dayEnding = false; });
  await hideHud(page, false);
  await press(page, options, "#nightBtn");
  await page.waitForSelector("#card h2");
  await hideHud(page, true);
  await card("19-last-train");
  check(`${name}: 終電のお知らせ`, (await page.textContent("#card")).includes("しゅうでん が でたよ") && (await page.textContent("#card")).includes("きょうの えいぎょうは おしまい"));
  const text = (await page.textContent("#card .report")).replace(/\s+/g, " ");
  check(`${name}: レポートに、お店ごとの収支が出る`, /ばいてん.*うりあげ \d+ − おみせの おかね 30 ＝ [＋−]\d+/.test(text) && /えきそば.*おみせの おかね 50/.test(text) && /じはんき.*おみせの おかね 10/.test(text), text);
  check(`${name}: レポートに、たすけた9種と目標が出る`, ["とけい", "おつり", "かんじ", "にんずう", "わすれもの", "バリアフリー", "しいれ", "かぞくきっぷ", "しゃりょう"].every((w) => text.includes(`${w}：1かい`)) && text.includes("つぎの もくひょう"));
  check(`${name}: スタンプはまだない`, !(await page.isVisible("#card .stamp.on")));
  await page.evaluate(() => { const c = document.getElementById("card"); c.scrollTop = c.scrollHeight; });
  await card("19b-last-train-bottom");
  await modalButton(page, options, "こうじへ");
  await page.waitForTimeout(2200);
  await shot(page, `${name}-20-night`);
  result.night = await measure(page, 2);
  result.layout.push(...(await layoutProblems(page)));
  await page.evaluate(() => window.game.progress.adjustCoins(200)); // ベンチを買えるように
  c = await coins();
  await press(page, options, '#modes [data-mode="place"]');
  await press(page, options, '#cards .part:has-text("ベンチ")');
  await tapCell(page, options, 17, 7);
  await shot(page, `${name}-21-night-place`);
  result.layout.push(...(await layoutProblems(page)));
  const s = await stateOf(page);
  check(`${name}: 夜も置けて、電車も収入もない`, s.coins === c - 120 && !s.busy && (await page.evaluate(() => window.game.sim.passengers.list.length)) === 0, JSON.stringify([c, s.coins, s.toast]));
  await press(page, options, '#modes [data-mode="look"]');
  await page.evaluate(() => { const g = window.game; g.home(); g.setView(1); });
  await page.waitForTimeout(300);
  await shot(page, `${name}-22-night-2f`);
  await page.evaluate(() => window.game.setView("all"));

  await press(page, options, "#finishBtn");
  await card("23-finished");
  check(`${name}: 「おわる」でレポートにスタンプがつく`, (await page.isVisible("#card .stamp.on")) && (await page.textContent("#card .report")).includes("とけい：1かい"));
  await modalButton(page, options, "おやすみ");
  const early = await page.evaluate(() => window.game.daily.finished.early);
  c = await coins();

  // 同じ日に開き直しても、夜のまま
  await Promise.all([page.waitForEvent("load"), page.reload()]);
  await page.waitForSelector("#startBtn:not([disabled])", { timeout: 60000 });
  await press(page, options, "#startBtn");
  await page.waitForTimeout(500);
  check(`${name}: 同じ日に開き直しても夜のまま`, await page.evaluate(() => window.game.progress.dayDone && !!window.game.daily.finished && document.body.classList.contains("night")));
  // 保存した日付をきのうにして開き直す＝リアルで次の日になったのと同じ
  await page.evaluate(() => {
    const g = window.game, d = new Date();
    g.save();
    g.store.locked = true; // 閉じるときの自動保存で、書きかえた日付が消えないように
    const key = "station-diorama-3d/save", data = JSON.parse(localStorage.getItem(key));
    d.setDate(d.getDate() - 1);
    data.daily.date = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
    localStorage.setItem(key, JSON.stringify(data));
  });
  await Promise.all([page.waitForEvent("load"), page.reload()]);
  await page.waitForSelector("#startBtn:not([disabled])", { timeout: 60000 });
  await hideHud(page, true);
  await press(page, options, "#startBtn");
  await page.waitForSelector("#card h2");
  await card("24-morning");
  check(`${name}: 日付が変わると朝になり、ボーナスが出る`, (await coins()) === c + (early ? 200 : 100) && (await page.textContent("#card")).includes("じぶんで おわれた ボーナス"), `${c} → ${await coins()}`);
  await modalButton(page, options, "えきを あける");
  check(`${name}: 次の日は、しんこくがまたできる`, await page.evaluate(() => !window.game.progress.dayDone && !window.game.daily.claimed.size && !window.game.daily.report));
  // 検証ボタンの「つぎのひへ」
  await hideHud(page, false);
  const day = await page.evaluate(() => window.game.progress.day);
  await press(page, options, "#nextDayBtn");
  await page.waitForSelector("#card h2");
  await modalButton(page, options, "えきを あける");
  check(`${name}: 検証の「つぎのひへ」で次の日になる`, (await page.evaluate(() => window.game.progress.day)) === day + 1);
  result.cards = [...new Set(cards)];
  check(`${name}: お知らせのはみ出しなし`, !cards.length, result.cards.join(" / "));
}

/** 昇進での拡張と、いちばん広い駅を全種類のパーツでうめたときの重さ。 */
async function areaFlow(page, options, result) {
  const { name } = options;
  await hideHud(page, true);
  const promote = async (smiles, file) => {
    await page.evaluate((n) => { const { progress } = window.game; progress.addSmiles(n - progress.smiles); }, smiles);
    await page.waitForSelector("#card h2");
    if (file) { await page.waitForTimeout(400); await shot(page, `${name}-25-rankup`); }
    await modalButton(page, options, "やったー");
    await page.waitForTimeout(600);
  };
  await page.evaluate(() => { window.game.home(); });
  await page.waitForTimeout(300);
  const at = () => page.evaluate(() => { const g = window.game, pl = [...g.map.placements.values()].find((p) => p.part === "ticket_gate"); return JSON.stringify([g.grid.worldX(pl.x), g.grid.worldZ(pl.z)]); });
  const size = () => page.evaluate(() => `${window.game.grid.width}x${window.game.grid.depth}`);
  const before = await at();
  await promote(20, true);
  await shot(page, `${name}-26-area32x16`);
  check(`${name}: えきちょう ほさで 32x16`, (await size()) === "32x16" && (await at()) === before);
  await promote(50);
  await shot(page, `${name}-27-area32x24`);
  await promote(200);
  check(`${name}: さいごは 40x28。駅は動かず、電車も来る`, (await size()) === "40x28" && (await at()) === before && (await page.evaluate(() => window.game.sim.trains.trains.length)) === 1, await size());
  await shot(page, `${name}-28-area40x28`);
  result.wide = await measure(page, 3);

  await fillStation(page);
  await page.waitForTimeout(4000);
  await shot(page, `${name}-29-big`);
  result.big = await measure(page, 8);
  for (const key of ["wide", "big"]) checkCalls(name, result, key);
  await hideHud(page, false);
}

/** 駅の左手前のかどと、LRT が曲がるところを見る。 */
const lookAtTown = async (page) => {
  await page.evaluate(() => { const { rig, grid } = window.game, x = -grid.originX, z = grid.depth - grid.originZ; rig.controls.target.set(x + 2, 0, z - 8); rig.camera.position.set(x - 20, 24, z + 16); rig.controls.update(); });
  await page.waitForTimeout(350);
};

/** 描画の回数。はじめの駅は 60、いちばん大きな駅と街は 98 まで。 */
const checkCalls = (name, result, key, max = key === "big" || key === "bigNight" ? 98 : 60) => check(`${name}: ドローコール ${max} 以下（${key}）`, result[key].callsMax <= max, `平均 ${result[key].calls} / 最大 ${result[key].callsMax}`);

/** 全種類のパーツを 3つの階に置いた、4つの路線の大きな駅（40x28 に広がってから使う）。 */
async function fillStation(page) {
  await page.evaluate(() => {
    const g = window.game, add = (id, f, x, z, rot = 0) => g.map.add(id, f, x, z, rot, 0);
    for (const [id, z] of [["rail_tobu", 11], ["rail_lrt", 19]]) {
      for (let x = 0; x < 40; x += 4) add(id, 0, x, z);
      for (let x = 1; x < 39; x++) { add("platform_edge", 0, x, z + 3, 2); for (let d = 4; d < 7; d++) add("floor_normal", 0, x, z + d); }
    }
    for (let x = 24; x < 40; x++) for (let z = 5; z < 27; z++) add("floor_normal", 1, x, z);
    for (let x = 0; x < 24; x++) for (let z = 15; z < 27; z++) add("floor_normal", 1, x, z);
    add("elevator_std", 0, 16, 7, 2); add("elevator_std", 0, 30, 15, 0); add("elevator_std", 0, 30, 23, 0); add("stairs_std", 0, 8, 15, 1);
    // 3F：しんかんせん
    for (let x = 0; x < 40; x += 4) add("rail_shinkansen", 2, x, 9);
    for (let x = 2; x < 38; x++) { add("platform_edge", 2, x, 12, 2); for (let z = 13; z < 18; z++) add("floor_normal", 2, x, z); add("fence_rail", 2, x, 17); }
    add("stairs_std", 1, 24, 13, 1);
    for (const [f, z] of [[0, 15], [0, 23], [1, 22], [1, 11], [2, 15]]) for (let x = 24; x < 38; x += 3) {
      add(["vending_machine", "ticket_machine", "station_sign", "bench_std", "vending_machine"][(x / 3) % 5 | 0], f, x, z);
    }
    for (let x = 24; x < 40; x++) add("fence_rail", 1, x, 26);
    for (const x of [26, 27, 28]) add("ticket_gate", 1, x, 18);
    add("station_exit", 1, 32, 25);
    for (const z of [25, 26]) for (const x of [10, 11]) add("floor_normal", 0, x, z);
    add("station_exit", 0, 10, 26);
    for (const [id, x] of [["flower_bed", 2], ["led_board", 5], ["clock_tower", 8], ["gyoza_statue", 10], ["fountain", 13], ["gold_sign", 17]]) for (const d of [0, 1]) if (!d || id === "flower_bed") add(id, 0, x, 23 + d * 2); // えきチェックの ごほうび 全種類
    add("kiosk_shop", 1, 34, 20); add("soba_shop", 0, 4, 16, 2); add("soba_shop", 1, 4, 20); add("kiosk_shop", 0, 20, 24, 2); add("kiosk_shop", 2, 8, 15);
    g.mapChanged();
    g.sim.update(0.01);
    Object.assign(g.sim.trains, { gap: 0, headway: () => 0 }); // 4本がいっしょに来る、いちばん重い場面
  });
}

/** 見た目の定点撮影。イメージ図と見くらべるための、同じ場所・同じ向きの絵。夕方は 電車も人も灯りもあり、いちばん重いので、描画の回数もたしかめる。 */
async function lookFlow(page, options, result) {
  const { name } = options;
  const view = async (file, target, offset, floor = "all") => {
    await page.evaluate(([t, o, f]) => { const g = window.game, c = g.rig.controls; g.setView(f); c.maxDistance = 400; c.target.set(...t); g.rig.camera.position.set(t[0] + o[0], t[1] + o[1], t[2] + o[2]); c.update(); }, [target, offset, floor]);
    await page.waitForTimeout(500);
    await shot(page, `${name}-look-${file}`);
  };
  const wide = options.viewport.width < options.viewport.height ? 2 : 1;
  const bare = (on) => page.evaluate((on) => { document.getElementById("hud").style.visibility = document.getElementById("debugHud").style.visibility = on ? "hidden" : ""; }, on);
  await bare(true);
  await view("0-small", [0, 0, -2], [-32 * wide, 42 * wide, 50 * wide]);
  await bare(false);
  await page.evaluate(() => window.game.progress.addSmiles(200));
  await page.waitForSelector("#card h2");
  await modalButton(page, options, "やったー");
  await page.waitForFunction(() => window.game.grid.width === 40);
  await fillStation(page);
  await page.evaluate(() => { const g = window.game; g.quality.choose("mid"); g.progress.countTrain = () => {}; });
  await page.waitForFunction(() => window.game.sim.trains.trains.filter((t) => t.phase === "stopped").length >= 3, null, { timeout: 45000 });
  await page.evaluate(() => { window.game.dayEnding = true; }); // 電車が止まったところで、時間を止める
  await bare(true);
  await view("1-day", [8, 2, 4], [-46 * wide, 50 * wide, 64 * wide]);
  await view("2-1f", [-6, 1, 4], [-9, 9, 16], 0);
  await view("3-2f", [18, 6, 15], [-11, 11, 19]);
  await view("4-3f", [2, 11, 2], [-22, 8, 15]);
  const cast = await page.evaluate(() => { const g = window.game; return g.view.castSpots({ street: [] }).map((p) => ({ id: p.id, f: p.f, at: [p.x, p.y + 1, p.z], ry: p.ry })); });
  check(`${name}: 絵本の4人が、駅に立っている`, ["socho", "player", "ume", "kiriko"].every((id) => cast.some((p) => p.id === id)), cast.map((p) => p.id).join());
  for (const id of ["socho", "ume", "kiriko"]) { const p = cast.find((c) => c.id === id); if (p) await view(`7-${id}`, p.at, [Math.sin(p.ry + 0.4) * 5, 2.2, Math.cos(p.ry + 0.4) * 5], p.f); }
  const sky = (k) => page.evaluate((k) => window.game.world.setTime(k, true), k);
  await page.evaluate(() => { const g = window.game; g.progress.trains = g.progress.dayTrains - 2; g.refreshSky(true); });
  check(`${name}: のこりの電車が 2本になると、夕方になる`, await page.evaluate(() => { const { world } = window.game; return world.time === 1 && world.night > 0.4 && world.night < 1; }));
  await view("5-dusk", [8, 2, 4], [-46 * wide, 50 * wide, 64 * wide]);
  await view("5b-dusk-near", [4, 2, 14], [-14, 15, 26]);
  await sky(2);
  await view("6-night", [8, 2, 4], [-46 * wide, 50 * wide, 64 * wide]);
  await view("6b-night-near", [4, 2, 14], [-14, 15, 26]);
  await sky(1);
  await bare(false);
  await page.evaluate(() => { const g = window.game; g.home(); g.dayEnding = false; });
  for (const q of ["high", "low"]) {
    await page.evaluate((q) => window.game.quality.choose(q), q);
    result[`dusk-${q}`] = await measure(page, 3);
    checkCalls(name, result, `dusk-${q}`, q === "low" ? 70 : 98);
    check(`${name}: 夕方のいちばん大きな駅で、三角形は 26万以下（${q}）`, result[`dusk-${q}`].triangles <= 260000, String(result[`dusk-${q}`].triangles));
  }
}

/** 書き出した文字列を読み込む。上書き確認のあと、ページが読み直される。 */
async function importCode(page, options, code) {
  await press(page, options, "#menuBtn");
  await press(page, options, '#card button:has-text("データを うつす")');
  await press(page, options, '#card button:has-text("よみこむ")');
  await page.fill("#card textarea", code);
  await press(page, options, '#card .buttons button:has-text("よみこむ")');
  await shot(page, `${options.name}-7-confirm`);
  await Promise.all([page.waitForEvent("load"), press(page, options, '#card button:has-text("はい、よみこむ")')]);
  await page.waitForSelector("#startBtn:not([disabled])", { timeout: 60000 });
}

async function exportCode(page, options) {
  await press(page, options, "#menuBtn");
  await press(page, options, '#card button:has-text("データを うつす")');
  await press(page, options, '#card button:has-text("かきだす")');
  const code = await page.inputValue("#card textarea");
  await shot(page, `${options.name}-6-export`);
  await press(page, options, '#card button:has-text("とじる")');
  return code;
}

/** 上と下の部品にはさまれた、駅が見える帯の高さの割合。 */
const openRatio = (page) => page.evaluate(() => {
  const rects = (q) => [...document.querySelectorAll(q)].map((e) => e.getBoundingClientRect()).filter((r) => r.height);
  const top = Math.max(...rects("#status, #master, #right button").map((r) => r.bottom));
  return (Math.min(...rects("#bottom button").map((r) => r.top)) - top) / innerHeight;
});

try {
  for (const options of VIEWPORTS.filter((v) => wants(v.name))) {
    const { name } = options;
    const { context, page } = await open(options);
    const result = (report.viewports[name] = {});
    result.gpu = await page.evaluate(() => {
      const gl = window.game.renderer.getContext(), info = gl.getExtension("WEBGL_debug_renderer_info");
      return info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : "unknown";
    });
    check(`${name}: 開始前は AudioContext がない`, (await page.evaluate(() => window.audioContexts)) === 0);
    await shot(page, `${name}-1-start`);
    await press(page, options, "#startBtn");
    await page.waitForTimeout(6000);
    check(`${name}: 開始の操作で音が動く`, await page.evaluate(() => window.audioContexts === 1 && window.game.audio.state === "running"));
    result.all = await measure(page);
    checkCalls(name, result, "all");
    const gap = await trainGap(page);
    check(`${name}: 電車は線路の幅に収まり、ホームにめりこまない`, gap > 0.01 && gap < 0.2, gap.toFixed(3));
    const outside = await page.evaluate(() => {
      const { grid, rig } = window.game;
      const cells = [[0, 0], [grid.width - 1, 0], [0, grid.depth - 1], [grid.width - 1, grid.depth - 1]];
      return cells.filter(([x, z]) => {
        const v = rig.controls.target.clone().set(grid.worldX(x), 0, grid.worldZ(z)).project(rig.camera);
        return Math.abs(v.x) > 1 || Math.abs(v.y) > 1;
      });
    });
    // 縦画面は、最初からマップの四すみが入る。横画面はこれまでの近さのまま。
    if (options.viewport.width < options.viewport.height) check(`${name}: マップの四すみが画面に入る`, !outside.length, JSON.stringify(outside));
    await shot(page, `${name}-2-play`);
    result.layout = await layoutProblems(page);
    check(`${name}: みるモードではパーツバーが出ない`, !(await page.isVisible("#build")));
    result.openLook = await openRatio(page);
    // お悩みの人がたくさんいるときも、バッジは4個まで
    result.badgesMax = 0;
    await page.waitForFunction(() => [...window.game.view.people.values()].some((v) => v.bubble), null, { timeout: 30000 }); // 街から歩いてくる人を待つ
    for (let i = 0; i < 20; i++) {
      result.badgesMax = Math.max(result.badgesMax, (await stateOf(page)).badges);
      await page.waitForTimeout(300);
    }
    check(`${name}: 吹き出しは4個まで`, result.badgesMax > 0 && result.badgesMax <= 4, String(result.badgesMax));
    await page.evaluate(() => { document.getElementById("debugHud").style.visibility = "hidden"; });
    await shot(page, `${name}-2b-worry`);
    await page.evaluate(() => { document.getElementById("debugHud").style.visibility = ""; });

    await press(page, options, '#floors [data-view="0"]');
    result.floor1 = await measure(page, 2);
    await shot(page, `${name}-3-1f`);
    await press(page, options, '#floors [data-view="all"]');
    await press(page, options, '#modes [data-mode="place"]');
    await page.waitForTimeout(500);
    await shot(page, `${name}-4-place`);
    result.openPlace = await openRatio(page);
    if (name === "iphone") check("iphone: おくモードでも画面の半分以上が駅", result.openPlace >= 0.5, result.openPlace.toFixed(2));
    result.layout.push(...(await layoutProblems(page)));
    await press(page, options, '#modes [data-mode="look"]');
    await press(page, options, "#eyeBtn");
    await page.waitForTimeout(1500);
    await shot(page, `${name}-5-eye`);
    if (await page.isVisible("#eyeBack")) {
      // 1行なら高さは最小の 68px のまま。
      if ((await page.locator("#eyeBack").evaluate((e) => e.scrollHeight)) > 72) result.layout.push("文字の折り返し もとに もどす");
      await press(page, options, "#eyeBack");
    }

    await buildFlow(page, options, result);
    await eraseFlow(page, options);
    await facingFlow(page, options, result);

    // データを うつす：書き出し → さいしょから → 読み込み → 元に戻る
    const code = await exportCode(page, options);
    const marker = await page.evaluate(() => {
      window.game.progress.adjustCoins(4321);
      window.game.save();
      return window.game.progress.coins;
    });
    const before = await page.evaluate((c) => JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(c.slice(8)), (x) => x.charCodeAt(0)))).progress.coins, code);
    await importCode(page, options, code);
    const after = await page.evaluate(() => window.game.progress.coins);
    check(`${name}: 読み込んだデータが自動保存で上書きされない`, after === before && after !== marker, `書き出し時 ${before} / 変更後 ${marker} / 読み込み後 ${after}`);

    // 「おと なし」で開きなおすと AudioContext を作らない
    await press(page, options, "#startBtn");
    await press(page, options, "#menuBtn");
    await page.waitForTimeout(400); // 開く動きが終わるまで
    await shot(page, `${name}-12-menu`);
    await press(page, options, "#muteBtn");
    check(`${name}: 「おと なし」で閉じる`, await page.evaluate(() => window.game.audio.ctx === null && window.game.audio.state === "off"));
    await press(page, options, "#muteBtn");
    check(`${name}: メニューの「おと」で、その場でまた鳴る`, await page.evaluate(() => window.game.audio.ctx !== null));
    await press(page, options, "#muteBtn");
    await press(page, options, '#card button:has-text("とじる")');
    await page.waitForTimeout(1200);
    await page.reload();
    await page.waitForSelector("#startBtn:not([disabled])", { timeout: 60000 });
    await press(page, options, "#startBtn");
    await press(page, options, '#modes [data-mode="place"]');
    await page.waitForTimeout(500);
    check(`${name}: 「おと なし」では AudioContext を作らない`, (await page.evaluate(() => window.audioContexts)) === 0);
    await context.close();
  }

  for (const options of VIEWPORTS.filter((v) => wants(`${v.name}-day`))) {
    const { context, page } = await open(options);
    const result = (report.viewports[`${options.name}-day`] = { layout: [] });
    await press(page, options, "#startBtn");
    await page.waitForTimeout(500);
    await questFlow(page, options, result);
    await dayFlow(page, options, result);
    await areaFlow(page, options, result);
    const code = await exportCode(page, options), rows = (await stateOf(page)).rows;
    await importCode(page, options, code);
    check(`${options.name}: 広がった駅も、ひきつぎで同じ広さに戻る`, (await page.evaluate(() => window.game.grid.width === 40 && window.game.map.railRows().length === 4)) && (await stateOf(page)).rows === rows);
    await context.close();
  }

  for (const options of VIEWPORTS.filter((v) => wants(`${v.name}-new`))) {
    const { context, page } = await open(options);
    const result = (report.viewports[`${options.name}-new`] = { layout: [] });
    await press(page, options, "#startBtn");
    await page.waitForTimeout(500);
    await learnFlow(page, options, result);
    await context.close();
  }

  for (const options of VIEWPORTS.filter((v) => wants(`${v.name}-lines`))) {
    const { context, page } = await open(options);
    const result = (report.viewports[`${options.name}-lines`] = { layout: [] });
    await press(page, options, "#startBtn");
    await page.waitForTimeout(500);
    await linesFlow(page, options, result);
    await context.close();
  }

  for (const options of VIEWPORTS.filter((v) => wants(`${v.name}-tut`))) {
    const { context, page } = await open(options, "?debug=1");
    const result = (report.viewports[`${options.name}-tut`] = { layout: [] });
    await press(page, options, "#startBtn");
    await tutorialFlow(page, options, result);
    await context.close();
  }

  for (const options of VIEWPORTS.filter((v) => wants(`${v.name}-drill`))) {
    const { context, page } = await open(options);
    const result = (report.viewports[`${options.name}-drill`] = { layout: [] });
    await press(page, options, "#startBtn");
    await page.waitForTimeout(2500);
    await drillFlow(page, options, result);
    await context.close();
  }

  for (const options of VIEWPORTS.filter((v) => wants(`${v.name}-check`))) {
    const { context, page } = await open(options);
    const result = (report.viewports[`${options.name}-check`] = { layout: [] });
    await press(page, options, "#startBtn");
    await page.waitForTimeout(2500);
    await stationFlow(page, options, result);
    await context.close();
  }

  for (const options of VIEWPORTS.filter((v) => wants(`${v.name}-look`))) {
    const { context, page } = await open(options);
    const result = (report.viewports[`${options.name}-look`] = { layout: [] });
    await press(page, options, "#startBtn");
    await page.waitForTimeout(1500);
    await lookFlow(page, options, result);
    await context.close();
  }

  for (const options of wants("fps") ? VIEWPORTS : []) {
    const { context, page } = await open(options);
    const result = (report.viewports[`${options.name}-fps`] = { layout: [] });
    await press(page, options, "#startBtn");
    await page.waitForTimeout(5000);
    result.all = await measure(page, 3);
    await page.evaluate(() => window.game.progress.addSmiles(200));
    await page.waitForSelector("#card h2");
    await modalButton(page, options, "やったー");
    await page.waitForFunction(() => window.game.grid.width === 40);
    await fillStation(page);
    await page.waitForTimeout(3000);
    result.big = await measure(page, 4);
    check(`${options.name}: 単独で 60fps 以上`, result.all.fps >= 58 && result.big.fps >= 58, `ふつう ${result.all.fps} / 大きな駅 ${result.big.fps}`);
    await page.evaluate(() => window.game.quality.choose("low"));
    result.low = await measure(page, 2);
    check(`${options.name}: 「かるい」は、いちばん大きな駅でも 70 コール以下`, result.low.callsMax <= 70, `最大 ${result.low.callsMax} / ${result.low.fps}fps`);
    await context.close();
  }

  for (const query of wants("common") ? ["?debug=0", ""] : []) {
    const { context, page } = await open(VIEWPORTS[0], query);
    check(`HUD は出ない（${query || "指定なし"}）`, await page.evaluate(() => !document.getElementById("debugHud") && !document.getElementById("testBtn") && !window.game));
    await context.close();
  }

  if (wants("common")) {
    await migrateFlow();
    // いちど開けば、ネットが切れても開ける（sw.js）
    {
      const { context, page } = await open(VIEWPORTS[0], "?debug=1&preset=1&sw=1");
      await page.waitForFunction(async () => { const c = await caches.open("station-diorama-3d-v1"); return (await c.keys()).length >= 60 && !!(await c.match(new URL("./", location.href).href)); }, null, { timeout: 30000, polling: 500 });
      await page.waitForTimeout(1000);
      const errors = [report.jsErrors.length, report.httpErrors.length];
      await context.setOffline(true);
      await page.reload();
      const ok = await page.waitForSelector("#startBtn:not([disabled])", { timeout: 20000 }).then(() => page.waitForFunction(() => window.game.study.packs.size === 10, null, { timeout: 10000 })).then(() => true, () => false);
      check("いちど開けば、ネットが切れても遊べる", ok, await page.textContent("#startBtn"));
      report.jsErrors.length = errors[0]; report.httpErrors.length = errors[1]; // つながらない間の通信エラーは、ここでは数えない
      await context.close();
    }
    const { context, page } = await open(VIEWPORTS[0]);
    const icons = await page.evaluate(async () => {
      const manifest = await (await fetch("./manifest.webmanifest")).json();
      const urls = [...manifest.icons.map((i) => i.src), document.querySelector('link[rel="apple-touch-icon"]').getAttribute("href")];
      return Promise.all(urls.map(async (u) => (await fetch(u)).status));
    });
    check("manifest とアイコンが読める", icons.every((s) => s === 200), icons.join(","));
    await context.close();
  }
} catch (e) {
  check("とちゅうで止まらない", false, e.stack);
} finally {
  await browser.close();
  server.kill();
}

for (const [name, v] of Object.entries(report.viewports)) check(`${name}: ボタンのはみ出し・重なりなし`, !v.layout?.length, [...new Set(v.layout)].join(" / "));
check("JSエラー 0件", !report.jsErrors.length, report.jsErrors.join(" / "));
check("HTTPエラー 0件", !report.httpErrors.length, report.httpErrors.join(" / "));
await writeFile(reportFile, JSON.stringify(report, null, 2));
console.log(JSON.stringify(report, null, 2));
process.exitCode = report.checks.every((c) => c.ok) ? 0 : 1;
