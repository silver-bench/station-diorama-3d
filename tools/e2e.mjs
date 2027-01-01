// 3つの画面サイズで実際に遊んで確かめる。 使い方: npm run e2e
// ブラウザは PC に入っている Edge を使う（BROWSER_CHANNEL=chrome で変更できる）。
import { spawn } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const PORT = 8931;
const BASE = `http://localhost:${PORT}/`;
const shots = new URL("../tmp_shots/", import.meta.url);
const shot = (page, name) => page.screenshot({ path: fileURLToPath(new URL(`${name}.png`, shots)) });
const VIEWPORTS = [
  { name: "pc", viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 },
  { name: "iphone", viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, hasTouch: true, isMobile: true },
  { name: "ipad", viewport: { width: 1024, height: 768 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true },
];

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

async function open(options, query = "?debug=1") {
  const context = await browser.newContext(options);
  await context.addInitScript(countAudio);
  const page = await context.newPage();
  page.on("pageerror", (e) => report.jsErrors.push(`${options.name}: ${e.message}`));
  page.on("console", (m) => { if (m.type() === "error") report.jsErrors.push(`${options.name}: ${m.text()}`); });
  page.on("response", (r) => { if (r.status() >= 400) report.httpErrors.push(`${options.name}: ${r.status()} ${r.url()}`); });
  page.on("requestfailed", (r) => { if (!r.url().startsWith("data:")) report.httpErrors.push(`${options.name}: failed ${r.url()}`); });
  await page.goto(BASE + query);
  await page.waitForSelector("#startBtn:not([disabled])", { timeout: 60000 });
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
const layoutProblems = (page) => page.evaluate(() => {
  const boxes = [...document.querySelectorAll("#hud button, #status, #master, #eyeBack, #draft, #toast.on, #testBtn")]
    .filter((e) => e.getClientRects().length && !e.closest("#cards"))
    .map((e) => ({ e, name: e.id || e.dataset.mode || e.dataset.view || e.dataset.move || e.className, r: e.getBoundingClientRect() }));
  const out = boxes.filter(({ r }) => r.left < 0 || r.top < 0 || r.right > innerWidth + 1 || r.bottom > innerHeight + 1).map((b) => `はみ出し ${b.name}`);
  for (let i = 0; i < boxes.length; i++) {
    for (let j = i + 1; j < boxes.length; j++) {
      if (boxes[i].e.contains(boxes[j].e) || boxes[j].e.contains(boxes[i].e)) continue;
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
async function tapCell(page, options, x, z) {
  await page.evaluate(([x, z]) => {
    const { grid, rig } = window.game;
    const offset = rig.camera.position.clone().sub(rig.controls.target);
    rig.controls.target.set(grid.worldX(x), 0, grid.worldZ(z) + 3); // 少し手前を見ると、マスは画面の中央より上に出る
    rig.camera.position.copy(rig.controls.target).add(offset);
    rig.controls.update();
  }, [x, z]);
  await page.waitForTimeout(250);
  const p = await screenOf(page, x, z);
  if (!p) throw new Error(`${options.name}: マス (${x},${z}) が画面に出ていません`);
  if (options.hasTouch) await page.touchscreen.tap(p.x, p.y);
  else await page.mouse.click(p.x, p.y);
  await page.waitForTimeout(150);
}

const stateOf = (page) => page.evaluate(() => {
  const g = window.game, s = g.builder.status();
  return {
    coins: g.progress.coins,
    count: g.map.placements.size,
    draft: s && { ok: s.ok, reason: s.reason, x: s.x, z: s.z, rot: s.rot, cells: s.cells.length },
    panel: !document.getElementById("draft").hidden,
    cards: !document.getElementById("build").hidden,
    message: document.getElementById("draftMsg").textContent,
    toast: document.querySelector("#toast.on")?.textContent ?? "",
    busy: g.sim.trains.busy,
  };
});

/** 仮置き → 調整 → 確定 を実際のタップで通す。 */
async function draftFlow(page, options, result) {
  const { name } = options;
  const part = (label) => press(page, options, `#cards .part:has-text("${label}")`);
  const button = (id) => press(page, options, id);
  await press(page, options, '#modes [data-mode="place"]');

  // コインを正確に比べる間は、乗客の支払いが入らないように時間を止める
  const running = (on) => page.evaluate((on) => { window.game.dayEnding = !on; }, on);
  await running(false);

  // 仮置きのスクショは、プレイヤーが見るとおり診断HUDを隠して撮る
  const hud = (on) => page.evaluate((on) => { document.getElementById("debugHud").style.visibility = on ? "" : "hidden"; }, on);
  await hud(false);

  // 線路：左はしにはみ出す場所をタップする
  await part("せんろ");
  const start = await stateOf(page);
  await tapCell(page, options, 0, 12);
  let s = await stateOf(page);
  check(`${name}: タップは仮置き（コインも駅も変わらない）`, s.panel && !s.cards && s.coins === start.coins && s.count === start.count, JSON.stringify(s));
  check(`${name}: はみ出す線路は中のマスだけ光る`, s.draft.ok && s.draft.x < 0 && s.draft.cells < 4, JSON.stringify(s.draft));
  await page.waitForTimeout(400);
  await shot(page, `${name}-8-draft`);
  result.layout.push(...(await layoutProblems(page)));

  const from = s.draft;
  await button('#arrows [data-move="up"]');
  await button('#arrows [data-move="right"]');
  s = await stateOf(page);
  check(`${name}: 矢印で1マスずつ動く`, s.draft.z === from.z - 1 && s.draft.x === from.x + 1, JSON.stringify([from, s.draft]));
  await button('#arrows [data-move="down"]');
  await button('#arrows [data-move="left"]');
  check(`${name}: 線路は回せない`, await page.isDisabled("#draftRotate"));

  await button("#draftOk");
  await page.waitForTimeout(220);
  await shot(page, `${name}-9-placed`);
  s = await stateOf(page);
  check(`${name}: 確定でトーストが出て置かれる`, s.toast.includes("おいたよ") && !s.panel && s.cards && s.count === start.count + 1 && s.coins < start.coins, JSON.stringify(s));
  result.layout.push(...(await layoutProblems(page)));

  await tapCell(page, options, 0, 12);
  s = await stateOf(page);
  check(`${name}: 置けないときは理由が出る`, !s.draft.ok && s.message.includes("もう せんろが あるよ") && s.toast.includes("❌"), JSON.stringify(s));
  await page.waitForTimeout(300);
  await shot(page, `${name}-10-refused`);
  result.layout.push(...(await layoutProblems(page)));
  await button("#draftCancel");
  await hud(true);
  s = await stateOf(page);
  check(`${name}: やめると閉じる`, !s.panel && s.cards && !s.draft);

  // 電車がいる間に置く
  await running(true);
  await part("えきめいひょう");
  await page.waitForFunction(() => window.game.sim.trains.busy, null, { timeout: 60000 });
  const before = await stateOf(page);
  await tapCell(page, options, 7, 8);
  await button("#draftOk");
  s = await stateOf(page);
  check(`${name}: 電車がいる間も置ける`, before.busy && s.count === before.count + 1, JSON.stringify([before.busy, s.count - before.count, s.toast]));

  // 回して置く
  await part("ベンチ");
  await tapCell(page, options, 17, 12);
  await button("#draftRotate");
  s = await stateOf(page);
  check(`${name}: かいてんで90度回る`, s.draft.rot === 1, JSON.stringify(s.draft));
  await button("#draftCancel");

  // 検証モード
  await running(false);
  const real = (await stateOf(page)).coins;
  await button("#testBtn");
  await part("じはんき");
  await tapCell(page, options, 15, 8);
  await button("#draftOk");
  s = await stateOf(page);
  check(`${name}: 検証モードはコインが減らない`, s.coins === 99999 && (await page.textContent("#coins")) === "99999", JSON.stringify(s));
  await page.waitForTimeout(300);
  await shot(page, `${name}-11-testmode`);
  result.layout.push(...(await layoutProblems(page)));
  await button("#testBtn");
  check(`${name}: 検証モードを切ると元の持ち数`, (await stateOf(page)).coins === real, String(real));
  await running(true);
  await press(page, options, '#modes [data-mode="look"]');
}

try {
  for (const options of VIEWPORTS) {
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

    await press(page, options, '#floors [data-view="0"]');
    result.floor1 = await measure(page, 2);
    await shot(page, `${name}-3-1f`);
    await press(page, options, '#floors [data-view="all"]');
    await press(page, options, '#modes [data-mode="place"]');
    await page.waitForTimeout(500);
    await shot(page, `${name}-4-place`);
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

    await draftFlow(page, options, result);

    // データひきつぎ：書き出し → さいしょから → 読み込み → 元に戻る
    await press(page, options, "#menuBtn");
    await press(page, options, '#card button:has-text("かきだす")');
    const code = await page.inputValue("#card textarea");
    await shot(page, `${name}-6-export`);
    await press(page, options, '#card button:has-text("とじる")');
    const marker = await page.evaluate(() => {
      window.game.progress.adjustCoins(4321);
      window.game.save();
      return window.game.progress.coins;
    });
    const before = await page.evaluate((c) => JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(c.slice(8)), (x) => x.charCodeAt(0)))).progress.coins, code);
    await press(page, options, "#menuBtn");
    await press(page, options, '#card button:has-text("よみこむ")');
    await page.fill("#card textarea", code);
    await press(page, options, '#card .buttons button:has-text("よみこむ")');
    await shot(page, `${name}-7-confirm`);
    await Promise.all([page.waitForEvent("load"), press(page, options, '#card button:has-text("はい、よみこむ")')]);
    await page.waitForSelector("#startBtn:not([disabled])", { timeout: 60000 });
    const after = await page.evaluate(() => window.game.progress.coins);
    check(`${name}: 読み込んだデータが自動保存で上書きされない`, after === before && after !== marker, `書き出し時 ${before} / 変更後 ${marker} / 読み込み後 ${after}`);

    // 「おと なし」で開きなおすと AudioContext を作らない
    await press(page, options, "#startBtn");
    await press(page, options, "#muteBtn");
    check(`${name}: 「おと なし」で閉じる`, await page.evaluate(() => window.game.audio.ctx === null && window.game.audio.state === "off"));
    await page.waitForTimeout(1200);
    await page.reload();
    await page.waitForSelector("#startBtn:not([disabled])", { timeout: 60000 });
    await press(page, options, "#startBtn");
    await press(page, options, '#modes [data-mode="place"]');
    await page.waitForTimeout(500);
    check(`${name}: 「おと なし」では AudioContext を作らない`, (await page.evaluate(() => window.audioContexts)) === 0);
    await context.close();
  }

  for (const query of ["?debug=0", ""]) {
    const { context, page } = await open(VIEWPORTS[0], query);
    check(`HUD は出ない（${query || "指定なし"}）`, await page.evaluate(() => !document.getElementById("debugHud") && !document.getElementById("testBtn") && !window.game));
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
} finally {
  await browser.close();
  server.kill();
}

for (const [name, v] of Object.entries(report.viewports)) check(`${name}: ボタンのはみ出し・重なりなし`, !v.layout.length, [...new Set(v.layout)].join(" / "));
check("JSエラー 0件", !report.jsErrors.length, report.jsErrors.join(" / "));
check("HTTPエラー 0件", !report.httpErrors.length, report.httpErrors.join(" / "));
await writeFile(new URL("report.json", shots), JSON.stringify(report, null, 2));
console.log(JSON.stringify(report, null, 2));
process.exitCode = report.checks.every((c) => c.ok) ? 0 : 1;
