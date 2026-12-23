/* Browser E2E: control sweep + layout + screenshots.
   Needs playwright-core + a Chromium build. Run from timer/:
     node tests/e2e.js
   Set PLAYWRIGHT_CORE=/path/to/playwright-core if it is not resolvable. */
"use strict";
const fs = require("fs");
const path = require("path");

let chromium;
try { ({ chromium } = require(process.env.PLAYWRIGHT_CORE || "playwright-core")); }
catch (e) {
  const candidates = [
    "/home/hatch/workspace/koikoto-mikuji/node_modules/playwright-core",
    "/home/hatch/workspace/lingojam-fancy-style-website/node_modules/playwright-core",
  ];
  for (const c of candidates) {
    try { ({ chromium } = require(c)); break; } catch (err) { /* next */ }
  }
  if (!chromium) { console.error("playwright-core not found"); process.exit(2); }
}

const BASE = process.env.TIMER_BASE || "http://localhost:8765";
const SHOTS = path.join(__dirname, "..", "screenshots");
fs.mkdirSync(SHOTS, { recursive: true });

const results = [];
function check(name, ok, detail) {
  results.push({ name, ok: !!ok, detail: detail || "" });
  console.log(`${ok ? "ok" : "FAIL"} - ${name}${detail ? ` (${detail})` : ""}`);
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function newPage(browser, viewport, colorScheme) {
  const ctx = await browser.newContext(
    { viewport, colorScheme: colorScheme || "dark" });
  const page = await ctx.newPage();
  page.on("pageerror", (e) => check(`pageerror: ${e.message}`, false));
  page.on("console", (m) => {
    if (m.type() === "error") check(`console error: ${m.text()}`, false);
  });
  return { ctx, page };
}

async function layoutCheck(page, label) {
  const m = await page.evaluate(() => ({
    scrollW: document.documentElement.scrollWidth,
    clientW: document.documentElement.clientWidth,
    displayW: document.querySelector(".display").getBoundingClientRect().width,
    cardW: document.querySelector(".card").getBoundingClientRect().width,
  }));
  check(`${label}: no horizontal overflow`, m.scrollW <= m.clientW, `scrollW=${m.scrollW} clientW=${m.clientW}`);
  check(`${label}: digits fit inside card`, m.displayW <= m.cardW, `display=${Math.round(m.displayW)} card=${Math.round(m.cardW)}`);
}

(async () => {
  const browser = await chromium.launch({
    executablePath: process.env.CHROME_PATH ||
      "/home/hatch/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome",
    args: ["--no-sandbox", "--autoplay-policy=no-user-gesture-required"],
  });

  /* ---------- screenshots + layout, desktop & mobile ---------- */
  const pages = ["index", "stopwatch", "pomodoro", "routine", "countdown", "alarm",
                 "kitchen", "study", "hiit", "metronome", "breathing", "chess"];
  for (const [label, viewport] of [["desktop", { width: 1280, height: 900 }],
                                   ["mobile", { width: 375, height: 812 }]]) {
    const { ctx, page } = await newPage(browser, viewport);
    for (const p of pages) {
      const resp = await page.goto(`${BASE}/${p}.html`, { waitUntil: "load" });
      check(`${label} ${p}.html HTTP 200`, resp.status() === 200, `status=${resp.status()}`);
      const pal = await page.evaluate(() => ({
        theme: document.documentElement.dataset.theme,
        bg: getComputedStyle(document.body).backgroundColor,
        digit: getComputedStyle(document.querySelector(".display")).color,
        accent: getComputedStyle(document.documentElement)
          .getPropertyValue("--accent").trim(),
      }));
      check(`${label} ${p}: system-dark charcoal/soft-amber`,
        pal.theme === "dark" && pal.bg === "rgb(11, 12, 12)" &&
        pal.digit === "rgb(250, 243, 225)" &&
        pal.accent.toUpperCase() === "#F4AE52", JSON.stringify(pal));
      await layoutCheck(page, `${label} ${p}`);
      await page.screenshot({ path: path.join(SHOTS, `${label}-${p}.png`), fullPage: true });
    }
    await ctx.close();
  }


  /* ---------- system preference first visit + toggle persistence ---------- */
  for (const scheme of ["light", "dark"]) {
    const { ctx, page } = await newPage(browser,
      { width: 375, height: 812 }, scheme);
    await page.goto(`${BASE}/index.html`);
    const t = await page.evaluate(() => ({
      theme: document.documentElement.dataset.theme,
      bg: getComputedStyle(document.body).backgroundColor,
      accent: getComputedStyle(document.documentElement)
        .getPropertyValue("--accent").trim(),
      saved: localStorage.getItem("taimeru-theme"),
    }));
    check(`first visit follows system ${scheme}`,
      t.theme === scheme && t.saved === null, JSON.stringify(t));
    if (scheme === "light") {
      check("light first visit is warm cream + deepened amber",
        t.bg === "rgb(250, 243, 225)" &&
        t.accent.toUpperCase() === "#C77414", JSON.stringify(t));
      await page.screenshot({ path: path.join(SHOTS, "mobile-index-light.png"),
        fullPage: true });
      await layoutCheck(page, "mobile light index");
    }
    /* toggle overrides system and persists across reload */
    await page.click("#themeToggle");
    const flipped = scheme === "light" ? "dark" : "light";
    await page.reload({ waitUntil: "load" });
    check(`toggle choice persists over system ${scheme}`,
      (await page.evaluate(() => document.documentElement.dataset.theme)) === flipped);
    /* accent picker alternatives work in both modes */
    for (const acc of ["sora", "midori", "standard"]) {
      await page.selectOption("#accentSelect", acc);
      const got = await page.evaluate(() =>
        document.documentElement.dataset.accent);
      check(`accent picker ${acc} in ${flipped} mode`, got === acc, got);
    }
    await ctx.close();
  }

  /* ---------- timer controls ---------- */
  {
    const { ctx, page } = await newPage(browser, { width: 1280, height: 900 });
    await page.goto(`${BASE}/index.html?t=90`);
    check("timer ?t=90 restores 01:30", (await page.textContent("#display")) === "01:30");

    await page.click("#presets .chip:first-child"); // 10秒 one-tap start
    await sleep(300);
    check("timer preset starts", (await page.textContent("#startPauseBtn")) === "一時停止");
    check("timer tab title counts down", /00:(10|0\d)/.test(await page.title()), await page.title());
    await page.click("#startPauseBtn"); // pause
    const pausedText = await page.textContent("#display");
    await sleep(600);
    check("timer pause holds", (await page.textContent("#display")) === pausedText, pausedText);
    await page.click("#startPauseBtn"); // resume
    await sleep(300);
    check("timer resume runs", (await page.textContent("#startPauseBtn")) === "一時停止");
    await page.click("#resetBtn");
    check("timer reset to idle", (await page.textContent("#startPauseBtn")) === "スタート");

    /* short custom timer -> finish -> overtime -> stop alarm */
    await page.fill("#inH", "0"); await page.fill("#inM", "0"); await page.fill("#inS", "2");
    await page.click("#startPauseBtn");
    await sleep(2600);
    const disp = await page.textContent("#display");
    check("timer finish shows overtime +", disp.startsWith("+"), disp);
    check("timer stop-alarm button visible", await page.isVisible("#stopAlarmBtn"));
    check("timer title flashes finish", /時間になりました|タイマー/.test(await page.title()), await page.title());
    await page.click("#stopAlarmBtn");
    check("timer stop-alarm hides button", !(await page.isVisible("#stopAlarmBtn")));
    await page.click("#resetBtn");

    /* sound controls + theme + wake lock + share + fullscreen */
    await page.selectOption("#soundSelect", "chime");
    await page.click("#soundPreview");
    await page.fill("#soundVolume", "50");
    await page.uncheck("#soundRepeat");
    check("timer sound controls usable", true);
    await page.check("#wakeLockToggle");
    check("system-dark first visit is dark before toggle",
      (await page.evaluate(() => document.documentElement.dataset.theme)) === "dark");
    await page.click("#themeToggle");
    const theme = await page.evaluate(() => document.documentElement.dataset.theme);
    check("theme toggle switches to light", theme === "light", theme);
    const lightBg = await page.evaluate(() =>
      getComputedStyle(document.body).backgroundColor);
    check("light theme is cream", lightBg === "rgb(250, 243, 225)", lightBg);
    await page.click("#themeToggle");
    check("theme toggle back to charcoal dark",
      (await page.evaluate(() => document.documentElement.dataset.theme)) === "dark");
    await page.click("#shareBtn");
    await sleep(300);
    check("share button shows toast", await page.isVisible(".toast"));
    await page.click("#fullscreenBtn");
    await sleep(400);
    const fsEl = await page.evaluate(() => !!document.fullscreenElement);
    check("fullscreen engages (headless)", fsEl);
    if (fsEl) await page.keyboard.press("Escape");
    /* history chips from earlier runs */
    check("history chips shown", await page.isVisible("#historyChips .chip"));
    /* keyboard shortcut: space starts */
    await page.evaluate(() => document.body.focus());
    await page.keyboard.press(" ");
    await sleep(200);
    check("keyboard Space starts timer", (await page.textContent("#startPauseBtn")) === "一時停止");
    await page.keyboard.press("r");
    check("keyboard R resets", (await page.textContent("#startPauseBtn")) === "スタート");
    await ctx.close();
  }

  /* ---------- stopwatch controls ---------- */
  {
    const { ctx, page } = await newPage(browser, { width: 375, height: 812 });
    await page.goto(`${BASE}/stopwatch.html`);
    await page.click("#startPauseBtn");
    await sleep(700);
    await page.click("#lapBtn");
    await sleep(500);
    await page.click("#lapBtn");
    await sleep(300);
    await page.click("#startPauseBtn"); // pause
    const rows = await page.locator("#lapBody tr").count();
    check("stopwatch 2 laps recorded", rows === 2, `rows=${rows}`);
    const bodyText = await page.textContent("#lapBody");
    check("stopwatch fastest tag shown", bodyText.includes("最速"), bodyText.replace(/\s+/g, " ").slice(0, 80));
    check("stopwatch copy enabled", await page.isEnabled("#copyBtn"));
    await page.click("#resetBtn");
    check("stopwatch reset clears laps", await page.isVisible("#lapEmpty"));
    check("stopwatch display zeroed", (await page.textContent("#display")).startsWith("00:00"));
    await layoutCheck(page, "mobile stopwatch after use");
    await ctx.close();
  }

  /* ---------- pomodoro controls + phase transition (mocked clock) ---------- */
  {
    const { ctx, page } = await newPage(browser, { width: 1280, height: 900 });
    await page.clock.install();
    await page.goto(`${BASE}/pomodoro.html`);
    check("pomodoro default 25:00 focus",
      (await page.textContent("#display")) === "25:00" &&
      (await page.textContent("#phaseLabel")) === "集中");
    await page.fill("#inFocus", "1");
    await page.dispatchEvent("#inFocus", "change");
    check("pomodoro setting applies when idle", (await page.textContent("#display")) === "01:00");
    await page.click("#startPauseBtn");
    await page.clock.fastForward(61_000);
    await sleep(200);
    const phase = await page.textContent("#phaseLabel");
    check("pomodoro focus -> short break", phase === "短い休憩", phase);
    check("pomodoro completed count 1", (await page.textContent("#subDisplay")).includes("1 回"));
    await page.click("#skipBtn");
    check("pomodoro skip -> focus", (await page.textContent("#phaseLabel")) === "集中");
    await page.click("#resetBtn");
    check("pomodoro reset count 0", (await page.textContent("#subDisplay")).includes("0 回"));
    await ctx.close();
  }

  /* ---------- alarm controls + fire (mocked clock) ---------- */
  {
    const { ctx, page } = await newPage(browser, { width: 1280, height: 900 });
    const fixed = new Date(2026, 11, 23, 6, 58, 0);
    await page.clock.install({ time: fixed });
    await page.goto(`${BASE}/alarm.html`);
    await page.fill("#alarmTime", "07:00");
    await page.fill("#alarmLabel", "起床");
    await page.click("#setBtn");
    const phase = await page.textContent("#phaseLabel");
    check("alarm set for 07:00 today", phase.includes("07:00") && !phase.includes("明日"), phase);
    check("alarm cancel visible", await page.isVisible("#cancelBtn"));
    await page.clock.fastForward(121_000);
    await sleep(200);
    check("alarm fires", (await page.textContent("#phaseLabel")) === "アラームの時間です");
    check("alarm stop button visible", await page.isVisible("#stopAlarmBtn"));
    await page.click("#stopAlarmBtn");
    check("alarm stop returns to idle", await page.isVisible("#setBtn"));

    /* past time -> tomorrow */
    await page.fill("#alarmTime", "06:00");
    await page.click("#setBtn");
    const phase2 = await page.textContent("#phaseLabel");
    check("alarm past time set for tomorrow", phase2.includes("明日"), phase2);
    await page.click("#cancelBtn");
    check("alarm cancel returns to idle", await page.isVisible("#setBtn"));
    await ctx.close();
  }


  /* ---------- v2: timer gaps (label/tick/interval/silent/big/theme/multi/custom sound) ---------- */
  {
    const { ctx, page } = await newPage(browser, { width: 1280, height: 900 });
    await ctx.grantPermissions(["notifications"]);
    await page.goto(`${BASE}/index.html`);
    /* accent theme persists */
    await page.selectOption("#accentSelect", "sakura");
    check("accent theme applies",
      (await page.evaluate(() => document.documentElement.dataset.accent)) === "sakura");
    await page.reload();
    check("accent theme persists",
      (await page.evaluate(() => document.documentElement.dataset.accent)) === "sakura");
    /* study/cooking labeled chips */
    const chips = await page.locator("#labeledPresets .labeled-chip").allTextContents();
    check("labeled study/cooking chips", chips.join(" ").includes("勉強 25分") &&
      chips.join(" ").includes("料理 3分"), chips.join(","));
    await page.locator("#labeledPresets .labeled-chip").nth(2).click(); // 料理 3分
    await sleep(200);
    check("cooking chip starts with label",
      (await page.textContent("#phaseLabel")) === "料理" &&
      (await page.inputValue("#timerLabel")) === "料理");
    await page.click("#resetBtn");
    /* label + tick + interval on a 6s timer, beep every 2s */
    await page.fill("#timerLabel", "数学");
    await page.check("#tickToggle");
    await page.check("#intervalToggle");
    await page.fill("#intervalMin", "0");
    await page.fill("#intervalSec", "2");
    await page.dispatchEvent("#intervalSec", "change");
    check("interval note shows next beep plan",
      (await page.textContent("#intervalNext")).includes("2秒ごと"));
    await page.fill("#inH", "0"); await page.fill("#inM", "0"); await page.fill("#inS", "6");
    await page.click("#startPauseBtn");
    await sleep(2600);
    const beeps = await page.evaluate(() =>
      Number(document.querySelector("#intervalNext").dataset.beepCount));
    check("interval beep fired at 2s", beeps >= 1, `beeps=${beeps}`);
    check("interval next-beep countdown visible",
      (await page.textContent("#intervalNext")).includes("次のお知らせまで"));
    const ticks = await page.evaluate(() =>
      Number(document.querySelector("#display").dataset.tickCount || 0));
    check("1-second tick fired", ticks >= 1, `ticks=${ticks}`);
    check("tab title includes label", (await page.title()).includes("数学"), await page.title());
    await sleep(4200); // finish
    check("labeled finish message",
      (await page.textContent("#phaseLabel")).includes("数学"));
    check("visual flash on finish",
      await page.evaluate(() => document.body.classList.contains("flash-finish")));
    await page.click("#stopAlarmBtn");
    check("stop alarm clears flash",
      !(await page.evaluate(() => document.body.classList.contains("flash-finish"))));
    await page.click("#resetBtn");
    await page.uncheck("#tickToggle");
    await page.uncheck("#intervalToggle");
    /* silent office: sound none + obvious state + flash finish */
    await page.selectOption("#soundSelect", "none");
    check("silent state is obvious",
      (await page.textContent("#soundState")).includes("消音"));
    await page.fill("#inS", "2");
    await page.click("#startPauseBtn");
    await sleep(2600);
    check("silent finish flashes screen",
      await page.evaluate(() => document.body.classList.contains("flash-finish")));
    await page.click("#stopAlarmBtn");
    await page.click("#resetBtn");
    await page.selectOption("#soundSelect", "bell");
    /* notification toggle */
    await page.check("#notifyToggle");
    await sleep(300);
    check("notification toggle on + state shown",
      await page.isChecked("#notifyToggle") &&
      (await page.textContent("#notifyState")).length > 0,
      await page.textContent("#notifyState"));
    /* big display mode */
    const before = await page.evaluate(() =>
      parseFloat(getComputedStyle(document.querySelector("#display")).fontSize));
    await page.click("#bigBtn");
    const after = await page.evaluate(() =>
      parseFloat(getComputedStyle(document.querySelector("#display")).fontSize));
    check("big display enlarges digits", after > before, `${before} -> ${after}`);
    await page.click("#bigBtn");
    /* custom sound file (local only) */
    const wav = Buffer.alloc(44 + 8000);
    wav.write("RIFF", 0); wav.writeUInt32LE(36 + 8000, 4); wav.write("WAVEfmt ", 8);
    wav.writeUInt32LE(16, 16); wav.writeUInt16LE(1, 20); wav.writeUInt16LE(1, 22);
    wav.writeUInt32LE(8000, 24); wav.writeUInt32LE(8000, 28);
    wav.writeUInt16LE(1, 32); wav.writeUInt16LE(8, 34);
    wav.write("data", 36); wav.writeUInt32LE(8000, 40);
    wav.fill(128, 44);
    await page.setInputFiles("#customSoundFile",
      { name: "my-sound.wav", mimeType: "audio/wav", buffer: wav });
    await sleep(300);
    check("custom sound selected + named",
      (await page.inputValue("#soundSelect")) === "custom" &&
      (await page.textContent("#soundState")).includes("my-sound.wav"),
      await page.textContent("#soundState"));
    await page.click("#soundPreview");
    await page.selectOption("#soundSelect", "bell");
    /* multiple simultaneous timers */
    check("two multi timers by default",
      (await page.locator(".mini-card").count()) === 2);
    await page.click("#addTimerBtn");
    check("multi timer added", (await page.locator(".mini-card").count()) === 3);
    const mini = page.locator(".mini-card").first();
    await mini.locator(".mini-label").fill("パスタ");
    await mini.locator(".mini-min").fill("0");
    await mini.locator(".mini-sec").fill("2");
    await mini.locator(".mini-start").click();
    await sleep(2600);
    check("multi timer finishes independently",
      (await mini.locator(".mini-status").textContent()).includes("パスタ"));
    await mini.locator(".mini-reset").click();
    await page.locator(".mini-card").last().locator(".mini-remove").click();
    check("multi timer removed", (await page.locator(".mini-card").count()) === 2);
    await layoutCheck(page, "desktop index v2 after use");
    await ctx.close();
  }

  /* ---------- v2: stopwatch multi-lane ---------- */
  {
    const { ctx, page } = await newPage(browser, { width: 375, height: 812 });
    await page.goto(`${BASE}/stopwatch.html`);
    check("two lanes by default", (await page.locator(".lane-card").count()) === 2);
    await page.click("#addLaneBtn");
    check("lane added", (await page.locator(".lane-card").count()) === 3);
    await page.click("#startAllBtn");
    await sleep(700);
    await page.click("#stopAllBtn");
    const laneText = await page.locator(".lane-display").first().textContent();
    check("start-all/stop-all lanes ran", laneText !== "00:00.00", laneText);
    await page.locator(".lane-card").first().locator(".lane-reset").click();
    check("lane reset zeroes",
      (await page.locator(".lane-display").first().textContent()) === "00:00.00");
    for (let i = 0; i < 4; i++) await page.click("#addLaneBtn");
    check("lanes capped at 6", (await page.locator(".lane-card").count()) === 6);
    check("lane cap note shown", (await page.textContent("#laneNote")).includes("最大6"));
    await page.locator(".lane-card").last().locator(".lane-remove").click();
    check("lane removed", (await page.locator(".lane-card").count()) === 5);
    await layoutCheck(page, "mobile stopwatch lanes");
    await ctx.close();
  }

  /* ---------- v2: pomodoro hide/todo/ambient/notify/flash ---------- */
  {
    const { ctx, page } = await newPage(browser, { width: 1280, height: 900 });
    await ctx.grantPermissions(["notifications"]);
    await page.goto(`${BASE}/pomodoro.html`);
    await page.check("#hideTimeToggle");
    check("hide remaining shows phase only",
      (await page.textContent("#display")) === "集中");
    await page.uncheck("#hideTimeToggle");
    check("show remaining again", (await page.textContent("#display")) === "25:00");
    await page.check("#hideCountToggle");
    check("hide counts hides dots + sub",
      !(await page.isVisible("#dots")) &&
      (await page.textContent("#subDisplay")) === "");
    await page.uncheck("#hideCountToggle");
    /* todo list */
    await page.fill("#todoInput", "英単語を30個");
    await page.click("#todoAddBtn");
    await page.fill("#todoInput", "数学の問題集");
    await page.keyboard.press("Enter");
    check("todos added", (await page.locator("#todoList li").count()) === 2);
    await page.locator("#todoList li").first().locator("input[type=checkbox]").check();
    check("todo check marks done",
      await page.locator("#todoList li").first().evaluate((el) => el.classList.contains("done")));
    await page.reload();
    check("todos persist", (await page.locator("#todoList li").count()) === 2);
    await page.locator("#todoList li").last().locator(".todo-delete").click();
    check("todo deleted", (await page.locator("#todoList li").count()) === 1);
    /* ambient + notify + flash toggles */
    await page.selectOption("#ambientSelect", "rain");
    await page.fill("#ambientVolume", "60");
    await page.check("#notifyToggle");
    await page.click("#startPauseBtn");
    await sleep(500);
    check("pomodoro runs with ambient selected",
      (await page.textContent("#startPauseBtn")) === "一時停止");
    await page.click("#startPauseBtn"); // pause stops ambient
    await page.selectOption("#ambientSelect", "none");
    await page.click("#bigBtn");
    check("pomodoro big mode",
      await page.evaluate(() => document.querySelector("#pomoCard").classList.contains("big-mode")));
    await page.click("#bigBtn");
    await layoutCheck(page, "desktop pomodoro v2");
    await ctx.close();
  }

  /* ---------- v2: routine timer ---------- */
  {
    const { ctx, page } = await newPage(browser, { width: 1280, height: 900 });
    await ctx.grantPermissions(["notifications"]);
    await page.goto(`${BASE}/routine.html`);
    check("routine example steps loaded",
      (await page.locator(".step-row").count()) === 3);
    check("routine 60min step shows 60 not 0",
      (await page.locator(".step-row").nth(0).locator(".step-min").inputValue()) === "60");
    check("routine total note",
      (await page.textContent("#totalNote")).includes("合計"));
    /* edit: step1 2s, step2 2s, remove step3, repeat 1 */
    const rows = page.locator(".step-row");
    await rows.nth(0).locator(".step-label").fill("数学");
    await rows.nth(0).locator(".step-min").fill("0");
    await rows.nth(0).locator(".step-sec").fill("2");
    await rows.nth(0).locator(".step-sec").dispatchEvent("change");
    await rows.nth(1).locator(".step-min").fill("0");
    await rows.nth(1).locator(".step-sec").fill("2");
    await rows.nth(1).locator(".step-sec").dispatchEvent("change");
    await rows.nth(2).locator(".step-remove").click();
    check("routine step removed", (await page.locator(".step-row").count()) === 2);
    await page.click("#addStepBtn");
    check("routine step added", (await page.locator(".step-row").count()) === 3);
    await page.locator(".step-row").nth(2).locator(".step-remove").click();
    /* reorder: move second step up, then back down */
    await page.locator(".step-row").nth(1).locator(".step-up").click();
    check("routine reorder up",
      (await page.locator(".step-row").nth(0).locator(".step-label").inputValue()) === "英単語");
    await page.locator(".step-row").nth(0).locator(".step-down").click();
    check("routine reorder down",
      (await page.locator(".step-row").nth(0).locator(".step-label").inputValue()) === "数学");
    await page.fill("#repeatInput", "1");
    await page.dispatchEvent("#repeatInput", "change");
    await page.click("#startPauseBtn");
    await sleep(400);
    check("routine running step 1 highlighted",
      (await page.textContent("#phaseLabel")).includes("数学") &&
      await page.locator(".step-row").nth(0).evaluate((el) => el.classList.contains("current")));
    await page.click("#startPauseBtn"); // pause
    const pausedDisp = await page.textContent("#display");
    await sleep(600);
    check("routine pause holds", (await page.textContent("#display")) === pausedDisp, pausedDisp);
    await page.click("#startPauseBtn"); // resume
    await sleep(2400);
    check("routine switched to step 2",
      (await page.textContent("#phaseLabel")).includes("英単語"),
      await page.textContent("#phaseLabel"));
    await sleep(2600);
    check("routine finished",
      (await page.textContent("#phaseLabel")).includes("終わりました"));
    check("routine stop button visible", await page.isVisible("#stopAlarmBtn"));
    await page.click("#stopAlarmBtn");
    /* persistence */
    await page.reload();
    check("routine steps persist after reload",
      (await page.locator(".step-row").count()) === 2 &&
      (await page.locator(".step-row").nth(0).locator(".step-label").inputValue()) === "数学");
    await page.click("#exampleBtn");
    check("routine example restores 3 steps",
      (await page.locator(".step-row").count()) === 3);
    await layoutCheck(page, "desktop routine");
    await ctx.close();
  }

  /* ---------- v2: countdown to date/time ---------- */
  {
    const { ctx, page } = await newPage(browser, { width: 375, height: 812 });
    await ctx.grantPermissions(["notifications"]);
    const target = new Date(Date.now() + 3_000);
    const iso = target.toISOString();
    await page.goto(`${BASE}/countdown.html?to=${encodeURIComponent(iso)}&label=${encodeURIComponent("試験")}`);
    check("countdown shared link restores + runs",
      (await page.textContent("#phaseLabel")).includes("試験") &&
      (await page.textContent("#display")).includes("日"),
      await page.textContent("#display"));
    await sleep(3600);
    check("countdown reaches target",
      (await page.textContent("#phaseLabel")).includes("日時になりました"));
    await page.click("#stopAlarmBtn");
    await page.click("#startBtn"); // もう一度セット -> idle
    check("countdown back to idle", await page.isVisible("#startBtn"));
    /* quick target chip */
    await page.locator(".quick-target").first().click();
    await sleep(300);
    check("countdown quick target runs", await page.isVisible("#cancelBtn"));
    await page.click("#shareBtn");
    await sleep(300);
    check("countdown share toast", await page.isVisible(".toast"));
    await page.click("#cancelBtn");
    check("countdown cancel idle",
      (await page.textContent("#phaseLabel")).includes("選んでください"));
    await layoutCheck(page, "mobile countdown");
    await ctx.close();
  }

  /* ---------- v2: alarm custom snooze (mocked clock) ---------- */
  {
    const { ctx, page } = await newPage(browser, { width: 1280, height: 900 });
    await ctx.grantPermissions(["notifications"]);
    const fixed = new Date(2026, 11, 23, 6, 58, 0);
    await page.clock.install({ time: fixed });
    await page.goto(`${BASE}/alarm.html`);
    await page.fill("#alarmTime", "07:00");
    await page.click("#setBtn");
    await page.clock.fastForward(121_000);
    await sleep(200);
    check("alarm ringing shows snooze box", await page.isVisible("#snoozeBox"));
    await page.fill("#snoozeMin", "0");
    await page.fill("#snoozeSec", "30");
    await page.click("#snoozeBtn");
    check("custom snooze 30s state",
      (await page.textContent("#phaseLabel")) === "スヌーズ中",
      await page.textContent("#phaseLabel"));
    await page.clock.fastForward(31_000);
    await sleep(200);
    check("snoozed alarm fires again",
      (await page.textContent("#phaseLabel")) === "アラームの時間です");
    await page.locator(".snooze-preset").first().click(); // 5分後
    check("preset snooze works",
      (await page.textContent("#phaseLabel")) === "スヌーズ中");
    await page.click("#cancelBtn");
    check("snooze cancel returns idle", await page.isVisible("#setBtn"));
    await layoutCheck(page, "desktop alarm v2");
    await ctx.close();
  }

  /* ---------- v4: reload restore / alarms / PWA / a11y / share ---------- */
  {
    const { ctx, page } = await newPage(browser, { width: 1280, height: 900 });
    /* timer running state survives reload */
    await page.goto(`${BASE}/index.html`);
    await page.evaluate(() => localStorage.clear());
    await page.reload({ waitUntil: "load" });
    await page.fill("#inM", "5"); await page.fill("#inS", "0");
    await page.fill("#timerLabel", "復元テスト");
    await page.click("#startPauseBtn");
    await sleep(300);
    await page.goto(`${BASE}/index.html`, { waitUntil: "load" });
    check("v4 timer restore running after reload",
      (await page.textContent("#startPauseBtn")) === "一時停止" &&
      (await page.inputValue("#timerLabel")) === "復元テスト",
      await page.textContent("#display"));
    check("v4 aria-live announcer exists",
      await page.evaluate(() => {
        const el = document.querySelector("#srAnnouncer");
        return !!el && el.getAttribute("aria-live") === "polite";
      }));
    check("v4 voice + fade toggles present, voice default off",
      await page.evaluate(() =>
        !!document.querySelector("#voiceToggle") &&
        !document.querySelector("#voiceToggle").checked &&
        !!document.querySelector("#fadeToggle")));
    /* finished while away: honest finished state, no fake ring */
    await page.evaluate(() => {
      const saved = JSON.parse(localStorage.getItem("taimeru-run-timer"));
      saved.targetTs = Date.now() - 5000;
      localStorage.setItem("taimeru-run-timer", JSON.stringify(saved));
    });
    await page.goto(`${BASE}/index.html`, { waitUntil: "load" });
    check("v4 timer finished-away honest state",
      (await page.textContent("#subDisplay")).includes("離れている間に"),
      await page.textContent("#subDisplay"));
    await page.click("#resetBtn");
    /* share link with label/settings */
    await page.goto(`${BASE}/index.html?t=180&label=${encodeURIComponent("数学")}&sound=chime&interval=60&tick=1`,
      { waitUntil: "load" });
    check("v4 timer share label+sound+interval applied",
      (await page.inputValue("#timerLabel")) === "数学" &&
      (await page.inputValue("#soundSelect")) === "chime" &&
      await page.evaluate(() => document.querySelector("#intervalToggle").checked &&
        document.querySelector("#tickToggle").checked));
    /* large text + shortcut help */
    await page.click("#largeTextToggle");
    check("v4 large text toggle",
      await page.evaluate(() =>
        document.documentElement.classList.contains("large-text")));
    await page.click("#largeTextToggle");
    await page.keyboard.press("?");
    check("v4 shortcut help opens", await page.isVisible("#shortcutHelp"));
    await page.keyboard.press("Escape");
    check("v4 shortcut help closes",
      await page.evaluate(() => !document.querySelector("#shortcutHelp")));
    /* PWA manifest + service worker */
    const manifestOk = await page.evaluate(async () => {
      const link = document.querySelector('link[rel="manifest"]');
      if (!link) return false;
      const res = await fetch(link.getAttribute("href"));
      const data = await res.json();
      return res.ok && data.short_name === "タイマー" &&
        data.icons.length >= 3 && data.display === "standalone";
    });
    check("v4 manifest valid", manifestOk);
    await page.evaluate(() => navigator.serviceWorker.ready.then(() => true));
    check("v4 service worker registered",
      await page.evaluate(async () => {
        const reg = await navigator.serviceWorker.getRegistration();
        return !!reg;
      }));
    /* 404 page */
    const resp404 = await page.goto(`${BASE}/404.html`, { waitUntil: "load" });
    check("v4 custom 404 page",
      resp404.status() === 200 &&
      (await page.textContent("h1")).includes("見つかりません"));
    check("v4 404 no horizontal overflow", await page.evaluate(() =>
      document.documentElement.scrollWidth <=
      document.documentElement.clientWidth));
    await page.goto(`${BASE}/index.html`, { waitUntil: "load" });
    await page.screenshot({ path: `${SHOTS}/desktop-index.png` });
    await ctx.close();
  }
  {
    /* multiple alarms + weekday repeat CRUD */
    const { ctx, page } = await newPage(browser, { width: 375, height: 812 });
    const fixed = new Date(2026, 11, 23, 6, 58, 0); // Wed
    await page.clock.install({ time: fixed });
    await page.goto(`${BASE}/alarm.html`);
    await page.evaluate(() => localStorage.clear());
    await page.reload({ waitUntil: "load" });
    await page.fill("#alarmTime", "07:00");
    await page.fill("#alarmLabel", "起床");
    for (const v of ["1", "2", "3", "4", "5"]) {
      await page.check(`.weekday-check[value="${v}"]`);
    }
    await page.click("#setBtn");
    await page.fill("#alarmTime", "21:30");
    await page.fill("#alarmLabel", "薬");
    await page.click("#setBtn");
    check("v4 two alarms listed",
      await page.evaluate(() =>
        document.querySelectorAll(".alarm-row").length === 2));
    check("v4 weekday label shown",
      (await page.textContent("#alarmList")).includes("平日"));
    check("v4 second alarm does not inherit weekdays",
      (await page.textContent("#alarmList")).includes("一回だけ"));
    check("v4 next alarm note",
      (await page.textContent("#nextNote")).includes("07:00"),
      await page.textContent("#nextNote"));
    /* alarms persist after reload */
    await page.reload({ waitUntil: "load" });
    check("v4 alarms persist after reload",
      await page.evaluate(() =>
        document.querySelectorAll(".alarm-row").length === 2));
    /* edit first alarm */
    await page.locator(".alarm-row").first().locator(".alarm-edit").click();
    await page.fill("#alarmTime", "07:15");
    await page.click("#setBtn");
    check("v4 alarm edit saved",
      (await page.textContent("#alarmList")).includes("07:15"));
    /* toggle off + delete */
    await page.locator(".alarm-row").first().locator(".alarm-toggle").uncheck();
    check("v4 alarm toggle off",
      await page.evaluate(() =>
        document.querySelector(".alarm-row").classList.contains("off")));
    await page.locator(".alarm-row").first().locator(".alarm-delete").click();
    check("v4 alarm delete",
      await page.evaluate(() =>
        document.querySelectorAll(".alarm-row").length === 1));
    await layoutCheck(page, "mobile alarm v4");
    await page.screenshot({ path: `${SHOTS}/mobile-alarm.png` });
    await ctx.close();
  }
  {
    /* routine templates + share, pomodoro/stopwatch/countdown restore */
    const { ctx, page } = await newPage(browser, { width: 1280, height: 900 });
    await page.goto(`${BASE}/routine.html`);
    await page.evaluate(() => localStorage.clear());
    await page.reload({ waitUntil: "load" });
    check("v4 routine templates present",
      await page.evaluate(() =>
        document.querySelectorAll(".template-chip").length === 5));
    await page.locator(".template-chip").nth(3).click(); // HIIT
    check("v4 HIIT template loads",
      (await page.textContent("#totalNote")).includes("2ステップ") &&
      (await page.inputValue("#repeatInput")) === "8",
      await page.textContent("#totalNote"));
    const shareUrl = await page.evaluate(() => {
      const code = window.TimerCore.encodeRoutineShare(
        [{ label: "数学", ms: 3600000 }, { label: "休憩", ms: 300000 }], 2);
      return `${location.origin}${location.pathname}?r=${code}`;
    });
    await page.goto(shareUrl, { waitUntil: "load" });
    check("v4 routine share link loads steps",
      (await page.textContent("#totalNote")).includes("2ステップ") &&
      (await page.inputValue("#repeatInput")) === "2",
      await page.textContent("#totalNote"));
    /* routine running restore */
    await page.goto(`${BASE}/routine.html`, { waitUntil: "load" });
    await page.click("#startPauseBtn");
    await sleep(200);
    await page.reload({ waitUntil: "load" });
    check("v4 routine restore running",
      (await page.textContent("#startPauseBtn")) === "一時停止");
    await page.click("#resetBtn");

    await page.goto(`${BASE}/pomodoro.html`);
    await page.evaluate(() => localStorage.removeItem("taimeru-run-pomodoro"));
    await page.reload({ waitUntil: "load" });
    await page.click("#startPauseBtn");
    await sleep(200);
    await page.reload({ waitUntil: "load" });
    check("v4 pomodoro restore running",
      (await page.textContent("#startPauseBtn")) === "一時停止");
    await page.click("#resetBtn");

    await page.goto(`${BASE}/stopwatch.html`);
    await page.evaluate(() => localStorage.removeItem("taimeru-run-stopwatch"));
    await page.reload({ waitUntil: "load" });
    await page.click("#startPauseBtn");
    await sleep(350);
    await page.click("#lapBtn");
    await page.reload({ waitUntil: "load" });
    check("v4 stopwatch restore running + laps",
      (await page.textContent("#startPauseBtn")) === "一時停止" &&
      await page.evaluate(() =>
        document.querySelectorAll("#lapBody tr").length === 1));
    await page.click("#resetBtn");

    await page.goto(`${BASE}/countdown.html`);
    await page.evaluate(() => localStorage.removeItem("taimeru-run-countdown"));
    await page.reload({ waitUntil: "load" });
    await page.locator(".quick-target").first().click();
    await sleep(200);
    await page.goto(`${BASE}/countdown.html`, { waitUntil: "load" });
    check("v4 countdown restore running",
      await page.isVisible("#cancelBtn"),
      await page.textContent("#phaseLabel"));
    await page.click("#cancelBtn");
    await ctx.close();
  }


  /* ---------- v5: unique tools ---------- */
  {
    const { ctx, page } = await newPage(browser, { width: 1280, height: 900 });
    await ctx.grantPermissions(["notifications"]);
    /* kitchen: preset + custom + pause + reload restore */
    await page.goto(`${BASE}/kitchen.html`);
    await page.evaluate(() => localStorage.clear());
    await page.reload({ waitUntil: "load" });
    check("v5 kitchen presets present",
      (await page.locator(".dish-preset").count()) === 8);
    await page.locator(".dish-preset").first().click();
    check("v5 kitchen dish added running",
      (await page.locator(".dish-card").count()) === 1 &&
      (await page.textContent("#phaseLabel")).includes("ゆで卵"));
    await page.fill("#dishName", "味噌汁");
    await page.fill("#dishMin", "0");
    await page.fill("#dishSec", "3");
    await page.click("#addDishBtn");
    check("v5 kitchen custom dish added",
      (await page.locator(".dish-card").count()) === 2);
    await sleep(3400);
    check("v5 kitchen dish finishes with label",
      (await page.locator(".dish-card").nth(1).textContent()).includes("できました"));
    await page.click("#stopAlarmBtn");
    await page.reload({ waitUntil: "load" });
    check("v5 kitchen restore after reload",
      (await page.locator(".dish-card").count()) === 2);
    await page.locator(".dish-card").first().locator(".dish-pause").click();
    check("v5 kitchen pause label",
      (await page.locator(".dish-card").first().locator(".dish-pause").textContent()) === "再開");
    await page.locator(".dish-card").first().locator(".dish-delete").click();
    check("v5 kitchen delete", (await page.locator(".dish-card").count()) === 1);
    await layoutCheck(page, "desktop kitchen");
    await page.screenshot({ path: `${SHOTS}/desktop-kitchen.png` });

    /* study: silent default, preset, hide, log */
    await page.goto(`${BASE}/study.html`);
    await page.evaluate(() => localStorage.clear());
    await page.reload({ waitUntil: "load" });
    check("v5 study silent by default",
      !(await page.isChecked("#soundToggle")));
    await page.fill("#inM", "0"); await page.fill("#inS", "3");
    await page.fill("#subjectInput", "数学");
    await page.click("#startPauseBtn");
    await sleep(400);
    check("v5 study running", (await page.textContent("#startPauseBtn")) === "一時停止");
    await page.check("#hideToggle");
    check("v5 study hide countdown",
      (await page.textContent("#display")) === "集中中");
    await page.uncheck("#hideToggle");
    await sleep(3200);
    check("v5 study finished silent flash",
      (await page.textContent("#phaseLabel")).includes("時間になりました") &&
      await page.evaluate(() => document.body.classList.contains("flash-finish")));
    await page.click("#stopAlarmBtn");
    check("v5 study auto log under 1min skipped",
      (await page.locator(".log-table tbody tr").count()) === 0);
    await page.fill("#logSubject", "英語");
    await page.fill("#logMinutes", "50");
    await page.click("#addLogBtn");
    check("v5 study log added + total",
      (await page.locator(".log-table tbody tr").count()) === 1 &&
      (await page.textContent("#logTotal")).includes("50分"));
    await page.reload({ waitUntil: "load" });
    check("v5 study log persists",
      (await page.locator(".log-table tbody tr").count()) === 1);
    await page.locator(".log-delete").first().click();
    check("v5 study log deleted",
      (await page.locator(".log-table tbody tr").count()) === 0);
    await layoutCheck(page, "desktop study");
    await page.screenshot({ path: `${SHOTS}/desktop-study.png` });

    /* hiit: preset phases */
    await page.goto(`${BASE}/hiit.html`);
    await page.evaluate(() => localStorage.clear());
    await page.reload({ waitUntil: "load" });
    check("v5 hiit presets present",
      (await page.locator(".hiit-preset").count()) === 4);
    await page.fill("#prepareSec", "1");
    await page.fill("#workSec", "2");
    await page.fill("#restSec", "1");
    await page.fill("#rounds", "2");
    await page.fill("#sets", "1");
    await page.click("#startPauseBtn");
    await sleep(400);
    check("v5 hiit prepare phase",
      (await page.textContent("#phaseLabel")) === "準備");
    await sleep(1100);
    check("v5 hiit work phase",
      (await page.textContent("#phaseLabel")) === "運動");
    await page.reload({ waitUntil: "load" });
    check("v5 hiit restore running",
      (await page.textContent("#startPauseBtn")) === "一時停止");
    await sleep(5600); /* total 6s: prepare1+work2+rest1+work2 */
    check("v5 hiit finished",
      (await page.textContent("#phaseLabel")).includes("お疲れさま"));
    await page.click("#stopAlarmBtn");
    await layoutCheck(page, "desktop hiit");
    await page.screenshot({ path: `${SHOTS}/desktop-hiit.png` });
    await ctx.close();
  }
  {
    const { ctx, page } = await newPage(browser, { width: 375, height: 812 });
    /* metronome: start, dots, tap tempo */
    await page.goto(`${BASE}/metronome.html`);
    await page.evaluate(() => localStorage.clear());
    await page.reload({ waitUntil: "load" });
    check("v5 metronome default 120",
      (await page.textContent("#display")) === "120");
    await page.click("#startStopBtn");
    await sleep(700);
    check("v5 metronome running + beat dot",
      (await page.textContent("#startStopBtn")) === "停止" &&
      await page.evaluate(() =>
        document.querySelectorAll(".beat-dot.on,.beat-dot.accent-on").length === 1));
    await page.click("#startStopBtn");
    await page.click("#tapBtn");
    await sleep(500);
    await page.click("#tapBtn");
    check("v5 metronome tap tempo ~120",
      Math.abs(Number(await page.textContent("#display")) - 120) <= 15,
      await page.textContent("#display"));
    await page.fill("#bpmInput", "90");
    await page.dispatchEvent("#bpmInput", "change");
    check("v5 metronome bpm input", (await page.textContent("#display")) === "90");
    await layoutCheck(page, "mobile metronome");
    await page.screenshot({ path: `${SHOTS}/mobile-metronome.png` });

    /* breathing: pattern, run, pause */
    await page.goto(`${BASE}/breathing.html`);
    check("v5 breathing patterns present",
      (await page.locator(".pattern-preset").count()) === 4);
    await page.click("#startPauseBtn");
    await sleep(500);
    check("v5 breathing inhale phase",
      (await page.textContent("#phaseLabel")) === "吸う" &&
      (await page.textContent("#startPauseBtn")) === "一時停止");
    await page.click("#startPauseBtn");
    check("v5 breathing paused",
      (await page.textContent("#phaseLabel")) === "一時停止中");
    await page.locator(".pattern-preset").nth(1).click();
    check("v5 breathing pattern switch resets",
      (await page.textContent("#subDisplay")).includes("4-7-8"));
    await layoutCheck(page, "mobile breathing");
    await page.screenshot({ path: `${SHOTS}/mobile-breathing.png` });

    /* chess: start, switch, pause, byoyomi note */
    await page.goto(`${BASE}/chess.html`);
    await page.evaluate(() => localStorage.clear());
    await page.reload({ waitUntil: "load" });
    await page.click("#startPauseBtn");
    await sleep(1200);
    check("v5 chess sente counting",
      (await page.textContent("#phaseLabel")).includes("先手") &&
      (await page.textContent("#time0")) !== "10:00",
      await page.textContent("#time0"));
    await page.click("#side0");
    check("v5 chess switches to gote",
      (await page.textContent("#phaseLabel")).includes("後手"));
    await page.click("#side0"); /* wrong side tap ignored */
    check("v5 chess wrong-side tap ignored",
      (await page.textContent("#phaseLabel")).includes("後手"));
    await page.reload({ waitUntil: "load" });
    check("v5 chess restore after reload",
      (await page.textContent("#phaseLabel")).includes("後手"));
    await page.click("#startPauseBtn"); /* pause */
    check("v5 chess paused",
      (await page.textContent("#phaseLabel")) === "一時停止中");
    await page.click("#resetBtn");
    check("v5 chess reset",
      (await page.textContent("#time0")) === "10:00");
    await layoutCheck(page, "mobile chess");
    await page.screenshot({ path: `${SHOTS}/mobile-chess.png` });

    /* countdown templates + QR + LINE */
    await page.goto(`${BASE}/countdown.html`);
    await page.evaluate(() => localStorage.clear());
    await page.reload({ waitUntil: "load" });
    check("v5 countdown templates present",
      (await page.locator(".template-target").count()) === 4);
    await page.locator(".template-target").first().click();
    await sleep(300);
    check("v5 countdown template runs with label",
      (await page.textContent("#phaseLabel")).includes("新年") &&
      await page.isVisible("#cancelBtn"));
    const lineHref = await page.getAttribute("#lineShareBtn", "href");
    check("v5 LINE share link built",
      lineHref.startsWith("https://line.me/R/share?text=") &&
      decodeURIComponent(lineHref).includes("countdown"),
      lineHref.slice(0, 80));
    await page.click("#qrBtn");
    await sleep(300);
    check("v5 QR canvas shown with dark modules",
      await page.isVisible("#qrWrap") &&
      await page.evaluate(() => {
        const cv = document.querySelector("#qrCanvas");
        const ctx = cv.getContext("2d");
        const data = ctx.getImageData(0, 0, cv.width, cv.height).data;
        let dark = 0;
        for (let i = 0; i < data.length; i += 4) if (data[i] < 60) dark++;
        return dark > 500;
      }));
    await page.click("#qrBtn");
    check("v5 QR toggles off", !(await page.isVisible("#qrWrap")));
    await page.click("#cancelBtn");
    await layoutCheck(page, "mobile countdown v5");
    await page.screenshot({ path: `${SHOTS}/mobile-countdown.png` });

    /* kitchen + study + hiit mobile screenshots/layout */
    for (const p of ["kitchen", "study", "hiit"]) {
      await page.goto(`${BASE}/${p}.html`);
      await layoutCheck(page, `mobile ${p} v5`);
      await page.screenshot({ path: `${SHOTS}/mobile-${p}.png` });
    }
    /* home tool cards */
    await page.goto(`${BASE}/index.html`);
    check("v5 home tool cards",
      (await page.locator(".tool-card").count()) === 11);
    check("v6 hero illustration + pills",
      (await page.locator(".hero-svg").count()) === 1 &&
      (await page.locator(".hero-pills li").count()) === 4);
    check("v6 tool card icons + feature cards",
      (await page.locator(".tool-ico").count()) === 11 &&
      (await page.locator(".feature").count()) === 4 &&
      (await page.locator(".how-steps li").count()) === 3);
    check("v6 progress ring wrap + footer links",
      (await page.locator(".display-wrap .display").count()) === 1 &&
      (await page.locator(".footer-links a").count()) === 12);
    const ringBox = await page.locator(".display-wrap").boundingBox();
    check("v6 progress ring is a true circle",
      !!ringBox && Math.abs(ringBox.width - ringBox.height) <= 1,
      ringBox ? `${Math.round(ringBox.width)}x${Math.round(ringBox.height)}` : "no box");
    await page.goto(`${BASE}/kitchen.html`);
    check("v6 page hero band",
      (await page.locator(".page-hero-icon").count()) === 1);
    await page.goto(`${BASE}/index.html`);
    await layoutCheck(page, "mobile index v5");
    await ctx.close();
  }


  await browser.close();
  const failed = results.filter((r) => !r.ok);
  console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
  if (failed.length) { console.log("FAILED:", failed.map((f) => f.name).join("; ")); process.exit(1); }
})().catch((e) => { console.error(e); process.exit(1); });
