/* HIIT・インターバルタイマー: prepare -> work/rest rounds x sets.
   Position is computed from the start timestamp (core.hiitPosition),
   so backgrounding and reload cannot drift. */
(function () {
  "use strict";
  const C = window.TimerCore;
  const UI = window.TimerUI;
  const $ = UI.$;

  const PRESETS = [
    ["タバタ 20/10×8", { prepareSec: 10, workSec: 20, restSec: 10, rounds: 8, sets: 1, setRestSec: 60 }],
    ["30/30×10", { prepareSec: 10, workSec: 30, restSec: 30, rounds: 10, sets: 1, setRestSec: 60 }],
    ["40/20×8", { prepareSec: 10, workSec: 40, restSec: 20, rounds: 8, sets: 1, setRestSec: 60 }],
    ["筋トレ 45/15×6×3", { prepareSec: 10, workSec: 45, restSec: 15, rounds: 6, sets: 3, setRestSec: 90 }],
  ];
  const PHASE_JA = {
    prepare: "準備", work: "運動", rest: "休憩", setRest: "セット間休憩", done: "終了",
  };
  const RUN_KEY = "taimeru-run-hiit";
  const display = $("#display"), sub = $("#subDisplay"), phaseEl = $("#phaseLabel");
  const bar = $("#progressBar");
  const startBtn = $("#startPauseBtn"), stopBtn = $("#stopAlarmBtn");
  const flashToggle = $("#flashToggle"), wakeToggle = $("#wakeLockToggle");
  const sound = UI.mountSoundControls($("#soundSettings"));
  const notify = UI.mountNotifyToggle($("#notifySettings"));
  UI.persistCheck(flashToggle, "taimeru-flash", true);

  const fields = {
    prepareSec: $("#prepareSec"), workSec: $("#workSec"), restSec: $("#restSec"),
    rounds: $("#rounds"), sets: $("#sets"), setRestSec: $("#setRestSec"),
  };
  function readCfg() {
    const cfg = {};
    Object.entries(fields).forEach(([k, el]) => { cfg[k] = el.value; });
    return C.sanitizeHiit(cfg);
  }
  function writeCfg(cfg) {
    Object.entries(fields).forEach(([k, el]) => { el.value = cfg[k]; });
  }

  let state = "idle"; /* idle | running | paused | finished */
  let cfg = readCfg(), startTs = 0, pausedElapsedMs = 0;
  let lastPhaseKey = "", awayNote = "";

  function saveRun() {
    UI.saveState(RUN_KEY, { state, cfg, startTs, pausedElapsedMs });
  }
  function elapsed() {
    if (state === "running") return Date.now() - startTs;
    if (state === "paused") return pausedElapsedMs;
    if (state === "finished") return C.hiitTotalMs(cfg);
    return 0;
  }

  function render() {
    const pos = C.hiitPosition(cfg, elapsed());
    if (state === "running" && pos.done) { finish(); return; }
    const phaseKey = `${pos.phase}-${pos.set}-${pos.round}`;
    if (state === "running" && phaseKey !== lastPhaseKey) {
      if (lastPhaseKey) {
        const s = sound.get();
        UI.gentleBeep(s.volume);
        UI.announceFinish(PHASE_JA[pos.phase] +
          (pos.phase === "work" ? ` ${pos.round}ラウンド目` : ""));
      }
      lastPhaseKey = phaseKey;
    }
    phaseEl.textContent = state === "idle" ? "準備"
      : state === "finished" ? (awayNote || "お疲れさまでした")
      : PHASE_JA[pos.phase];
    display.textContent = state === "idle"
      ? C.formatClock(cfg.prepareSec * 1000 || cfg.workSec * 1000)
      : C.formatClock(pos.segmentRemainingMs);
    display.classList.toggle("warning", state === "running" && pos.phase === "work");
    display.classList.remove("overtime");
    sub.textContent = state === "idle" ? "" :
      `${pos.set}セット目・${pos.round}/${cfg.rounds}ラウンド／残り合計 ${C.formatClock(pos.totalRemainingMs)}`;
    bar.style.width = `${pos.totalMs ? (1 - pos.totalRemainingMs / pos.totalMs) * 100 : 0}%`;
    $("#totalNote").textContent =
      `合計 ${C.durationLabel(C.hiitTotalMs(cfg))}（運動${cfg.workSec}秒・休憩${cfg.restSec}秒 × ${cfg.rounds}ラウンド × ${cfg.sets}セット）`;
    startBtn.textContent = state === "running" ? "一時停止"
      : state === "paused" ? "再開" : "スタート";
    stopBtn.hidden = state !== "finished";
    $("#hiitCard").classList.toggle("finished-card", state === "finished");
    if (state === "running") {
      UI.setTitle(`${PHASE_JA[pos.phase]} ${C.formatClock(pos.segmentRemainingMs)}`);
    }
  }

  function start() {
    if (state === "paused") {
      startTs = Date.now() - pausedElapsedMs;
      state = "running";
    } else {
      cfg = readCfg();
      startTs = Date.now();
      state = "running";
      lastPhaseKey = ""; awayNote = "";
    }
    UI.stopAlarm(); UI.stopFlashScreen();
    if (wakeToggle.checked) UI.requestWakeLock();
    saveRun(); render();
  }
  function pause() {
    pausedElapsedMs = elapsed();
    state = "paused";
    UI.releaseWakeLock();
    saveRun(); render();
  }
  function reset() {
    state = "idle"; lastPhaseKey = ""; awayNote = "";
    cfg = readCfg();
    UI.stopAlarm(); UI.stopFlashScreen(); UI.resetTitle();
    UI.releaseWakeLock(); UI.clearState(RUN_KEY);
    render();
  }
  function finish() {
    if (state !== "running") return;
    state = "finished";
    const s = sound.get();
    UI.startAlarm(s.sound, s.volume, s.repeat, { fade: s.fade });
    if (flashToggle.checked || s.sound === "none") UI.flashScreen();
    UI.announceFinish("トレーニングが終わりました。お疲れさまでした");
    if (notify.get()) UI.notify("HIITタイマー", "トレーニングが終わりました");
    UI.flashTitle("HIIT終了");
    UI.releaseWakeLock();
    saveRun(); render();
  }

  startBtn.addEventListener("click", () => {
    if (state === "running") pause();
    else if (state === "finished") { reset(); start(); }
    else start();
  });
  $("#resetBtn").addEventListener("click", reset);
  stopBtn.addEventListener("click", () => {
    UI.stopAlarm(); UI.stopFlashScreen(); UI.resetTitle(); stopBtn.hidden = true;
  });
  const presetWrap = $("#hiitPresets");
  PRESETS.forEach(([label, preset]) => {
    const btn = document.createElement("button");
    btn.type = "button"; btn.className = "chip hiit-preset";
    btn.textContent = label;
    btn.addEventListener("click", () => {
      writeCfg(preset);
      state = "idle";
      start();
    });
    presetWrap.appendChild(btn);
  });
  Object.values(fields).forEach((el) => el.addEventListener("change", () => {
    if (state === "idle") { cfg = readCfg(); render(); }
  }));
  $("#fullscreenBtn").addEventListener("click", () =>
    UI.toggleFullscreen($("#hiitCard")));
  $("#bigBtn").addEventListener("click", (e) =>
    UI.toggleBig($("#hiitCard"), e.currentTarget));
  wakeToggle.addEventListener("change", () => {
    if (wakeToggle.checked && state === "running") UI.requestWakeLock();
    if (!wakeToggle.checked) UI.releaseWakeLock();
  });
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") render();
  });
  UI.onShortcut({
    " ": () => startBtn.click(),
    r: reset,
    f: () => UI.toggleFullscreen($("#hiitCard")),
  });

  const saved = UI.loadState(RUN_KEY);
  if (saved && saved.state && saved.state !== "idle") {
    cfg = C.sanitizeHiit(saved.cfg);
    writeCfg(cfg);
    startTs = Number(saved.startTs) || Date.now();
    pausedElapsedMs = Number(saved.pausedElapsedMs) || 0;
    if (saved.state === "running" &&
        C.hiitPosition(cfg, Date.now() - startTs).done) {
      state = "finished";
      awayNote = "離れている間に終わりました";
    } else {
      state = saved.state;
      if (state === "running") UI.announce("HIITタイマーを再開しました");
    }
  }
  render();
  setInterval(render, 200);
})();
