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
  const boxes = [...document.querySelectorAll("#hud button, #status, #eyeBack")]
    .filter((e) => e.offsetParent !== null && !e.closest("#cards"))
    .map((e) => ({ name: e.id || e.dataset.mode || e.dataset.view || e.className, r: e.getBoundingClientRect() }));
  const out = boxes.filter(({ r }) => r.left < 0 || r.top < 0 || r.right > innerWidth + 1 || r.bottom > innerHeight + 1).map((b) => `はみ出し ${b.name}`);
  for (let i = 0; i < boxes.length; i++) {
    for (let j = i + 1; j < boxes.length; j++) {
      const a = boxes[i].r, b = boxes[j].r;
      if (a.left < b.right - 2 && b.left < a.right - 2 && a.top < b.bottom - 2 && b.top < a.bottom - 2) out.push(`重なり ${boxes[i].name} × ${boxes[j].name}`);
    }
  }
  for (const e of document.querySelectorAll("#modes b, #modes small")) {
    if (e.offsetParent !== null && e.getClientRects()[0].height > parseFloat(getComputedStyle(e).fontSize) * 1.8) out.push(`文字の折り返し ${e.textContent}`);
  }
  return out;
});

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
    check(`HUD は出ない（${query || "指定なし"}）`, await page.evaluate(() => !document.getElementById("debugHud") && !window.game));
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
