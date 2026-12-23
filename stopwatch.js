/* ストップウォッチ page. Elapsed time is always now - startTs + banked,
   so background throttling cannot make it drift. */
(function () {
  "use strict";
  const C = window.TimerCore;
  const UI = window.TimerUI;
  const $ = UI.$;

  const display = $("#display"), sub = $("#subDisplay"), phase = $("#phaseLabel");
  const startBtn = $("#startPauseBtn"), lapBtn = $("#lapBtn"),
    resetBtn = $("#resetBtn"), copyBtn = $("#copyBtn");
  const wakeToggle = $("#wakeLockToggle");

  let state = "idle"; // idle | running | paused
  let startTs = 0, bankedMs = 0, tickTimer = null;
  let laps = []; // cumulative ms

  const elapsed = () => bankedMs + (state === "running" ? Date.now() - startTs : 0);
  const RUN_KEY = "taimeru-run-stopwatch";
  function saveRun() {
    UI.saveState(RUN_KEY, {
      state, startTs, bankedMs, laps,
      lanes: lanes.map((l) => ({
        label: l.labelEl ? l.labelEl.value : "",
        running: l.running, bankedMs: l.bankedMs, startTs: l.startTs,
      })),
    });
  }

  function render() {
    const ms = elapsed();
    const full = C.formatStopwatch(ms);
    const dot = full.lastIndexOf(".");
    display.innerHTML = `${full.slice(0, dot)}<span class="cs">${full.slice(dot)}</span>`;
    if (state === "running") UI.setTitle(C.formatClock(ms, { ceil: false }));
  }

  function setButtons() {
    startBtn.textContent = state === "running" ? "一時停止" : state === "paused" ? "再開" : "スタート";
    lapBtn.disabled = state !== "running";
    copyBtn.disabled = laps.length === 0;
    phase.textContent = state === "running" ? "計測中" : state === "paused" ? "一時停止中" : "";
    sub.textContent = laps.length ? `ラップ ${laps.length} 件` : "";
  }

  function start() {
    state = "running";
    startTs = Date.now();
    tickTimer = setInterval(render, 31);
    if (wakeToggle.checked) UI.requestWakeLock();
    render(); setButtons(); saveRun();
  }
  function pause() {
    bankedMs = elapsed();
    state = "paused";
    clearInterval(tickTimer);
    UI.releaseWakeLock();
    UI.setTitle(`一時停止 ${C.formatClock(bankedMs, { ceil: false })}`);
    render(); setButtons(); saveRun();
  }
  function reset() {
    state = "idle";
    bankedMs = 0; laps = [];
    clearInterval(tickTimer);
    UI.releaseWakeLock();
    UI.resetTitle();
    renderLaps(); render(); setButtons(); saveRun();
  }
  function toggle() { state === "running" ? pause() : start(); }

  function lap() {
    if (state !== "running") return;
    laps.push(elapsed());
    renderLaps(); setButtons(); saveRun();
    UI.announce(`ラップ${laps.length} ${C.formatStopwatch(laps[laps.length - 1])}`);
  }

  function renderLaps() {
    const table = $("#lapTable"), body = $("#lapBody"), empty = $("#lapEmpty");
    empty.hidden = laps.length > 0;
    table.hidden = laps.length === 0;
    const { splits, fastest, slowest } = C.lapStats(laps);
    body.innerHTML = "";
    // newest first, like most stopwatches
    for (let i = laps.length - 1; i >= 0; i--) {
      const tr = document.createElement("tr");
      if (i === fastest) tr.className = "fastest";
      if (i === slowest) tr.className = "slowest";
      const tag = i === fastest ? '<span class="tag tag-fast">最速</span>'
        : i === slowest ? '<span class="tag tag-slow">最遅</span>' : "";
      tr.innerHTML = `<td>${i + 1}${tag}</td>
        <td>${C.formatStopwatch(splits[i])}</td>
        <td>${C.formatStopwatch(laps[i])}</td>`;
      body.appendChild(tr);
    }
  }

  startBtn.addEventListener("click", toggle);
  lapBtn.addEventListener("click", lap);
  resetBtn.addEventListener("click", reset);
  copyBtn.addEventListener("click", async () => {
    const { splits } = C.lapStats(laps);
    const lines = laps.map((total, i) =>
      `ラップ${i + 1}\t区間 ${C.formatStopwatch(splits[i])}\t合計 ${C.formatStopwatch(total)}`);
    try {
      await navigator.clipboard.writeText(lines.join("\n"));
      toast("記録をコピーしました");
    } catch (e) { toast("コピーできませんでした"); }
  });
  $("#fullscreenBtn").addEventListener("click", () => UI.toggleFullscreen($("#swCard")));
  $("#bigBtn").addEventListener("click", (e) => UI.toggleBig($("#swCard"), e.currentTarget));

  /* ---------- multi-lane stopwatches (up to 6, independent) ---------- */
  const MAX_LANES = 6;
  const laneGrid = $("#laneGrid"), laneNote = $("#laneNote");
  const lanes = [];
  let laneSeq = 0;
  function addLane(savedLane) {
    if (lanes.length >= MAX_LANES) {
      laneNote.textContent = `最大${MAX_LANES}レーンまでです`;
      return;
    }
    laneSeq += 1;
    const card = document.createElement("div");
    card.className = "mini-card lane-card";
    card.innerHTML = `
      <div class="mini-row">
        <input type="text" class="text-input lane-label" maxlength="30"
          value="レーン${laneSeq}" aria-label="レーンの名前">
        <button type="button" class="icon-btn lane-remove" aria-label="このレーンを削除">×</button>
      </div>
      <div class="display lane-display" role="timer">00:00.00</div>
      <div class="mini-row">
        <button type="button" class="btn btn-primary btn-small lane-start">スタート</button>
        <button type="button" class="btn btn-small lane-reset">リセット</button>
      </div>`;
    laneGrid.appendChild(card);
    const lane = {
      card, running: false, bankedMs: 0, startTs: 0,
      display: $(".lane-display", card), startBtn: $(".lane-start", card),
      labelEl: $(".lane-label", card),
    };
    if (savedLane) {
      if (savedLane.label) lane.labelEl.value = savedLane.label;
      lane.bankedMs = Math.max(0, savedLane.bankedMs || 0);
      lane.running = !!savedLane.running;
      lane.startTs = savedLane.startTs || Date.now();
    }
    lane.labelEl.addEventListener("change", saveRun);
    lanes.push(lane);
    laneNote.textContent = `${lanes.length}レーン`;
    lane.render = () => {
      lane.display.textContent = C.formatStopwatch(
        C.laneElapsedMs(lane.bankedMs, lane.startTs, lane.running, Date.now()));
      lane.startBtn.textContent = lane.running ? "停止" :
        lane.bankedMs > 0 ? "再開" : "スタート";
    };
    lane.start = () => {
      if (lane.running) return;
      lane.running = true; lane.startTs = Date.now(); lane.render(); saveRun();
    };
    lane.stop = () => {
      if (!lane.running) return;
      lane.bankedMs = C.laneElapsedMs(lane.bankedMs, lane.startTs, true, Date.now());
      lane.running = false; lane.render(); saveRun();
    };
    lane.resetLane = () => {
      lane.running = false; lane.bankedMs = 0; lane.render(); saveRun();
    };
    lane.startBtn.addEventListener("click", () =>
      lane.running ? lane.stop() : lane.start());
    $(".lane-reset", card).addEventListener("click", lane.resetLane);
    $(".lane-remove", card).addEventListener("click", () => {
      lanes.splice(lanes.indexOf(lane), 1);
      card.remove();
      laneNote.textContent = lanes.length ? `${lanes.length}レーン` : "";
      saveRun();
    });
    lane.render();
  }
  $("#addLaneBtn").addEventListener("click", () => { addLane(); saveRun(); });
  $("#startAllBtn").addEventListener("click", () => lanes.forEach((l) => l.start()));
  $("#stopAllBtn").addEventListener("click", () => lanes.forEach((l) => l.stop()));
  $("#resetAllBtn").addEventListener("click", () => lanes.forEach((l) => l.resetLane()));
  setInterval(() => lanes.forEach((l) => { if (l.running) l.render(); }), 31);
  /* restore main stopwatch + lanes after reload */
  const savedRun = UI.loadState(RUN_KEY);
  if (savedRun && Array.isArray(savedRun.lanes) && savedRun.lanes.length) {
    savedRun.lanes.slice(0, MAX_LANES).forEach((l) => addLane(l));
  } else {
    addLane(); addLane();
  }
  if (savedRun) {
    bankedMs = Math.max(0, savedRun.bankedMs || 0);
    laps = Array.isArray(savedRun.laps)
      ? savedRun.laps.filter((x) => Number.isFinite(x) && x >= 0).slice(0, 500)
      : [];
    if (savedRun.state === "running") {
      state = "running";
      startTs = savedRun.startTs || Date.now();
      tickTimer = setInterval(render, 31);
      UI.announce("ストップウォッチを再開しました");
    } else if (savedRun.state === "paused") {
      state = "paused";
    }
    renderLaps();
  }
  wakeToggle.addEventListener("change", () => {
    if (wakeToggle.checked && state === "running") UI.requestWakeLock();
    if (!wakeToggle.checked) UI.releaseWakeLock();
  });
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") {
      render();
      if (state === "running" && wakeToggle.checked) UI.requestWakeLock();
    }
  });
  UI.onShortcut({ " ": toggle, l: lap, r: reset, f: () => UI.toggleFullscreen($("#swCard")) });

  function toast(msg) {
    const t = document.createElement("div");
    t.className = "toast"; t.textContent = msg;
    document.body.appendChild(t);
    setTimeout(() => t.remove(), 2600);
  }

  render(); setButtons();
})();
