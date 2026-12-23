/* 呼吸タイマー: animated circle guides inhale/hold/exhale phases.
   Silent by default; reduced-motion keeps the circle still and only
   the label/count change. */
(function () {
  "use strict";
  const C = window.TimerCore;
  const UI = window.TimerUI;
  const $ = UI.$;

  const display = $("#display"), sub = $("#subDisplay"), phaseEl = $("#phaseLabel");
  const circle = $("#breathCircle"), countEl = $("#breathCount");
  const startBtn = $("#startPauseBtn");
  const minutesInput = $("#minutesInput");
  const soundToggle = $("#soundToggle"), wakeToggle = $("#wakeLockToggle");
  UI.persistCheck(soundToggle, "taimeru-breath-sound", false);
  const reducedMotion = window.matchMedia &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  let patternId = localStorage.getItem("taimeru-breath-pattern") || "box";
  if (!C.BREATH_PATTERNS[patternId]) patternId = "box";
  let state = "idle"; /* idle | running | paused | finished */
  let startTs = 0, pausedElapsedMs = 0, lastPhaseKey = "";

  function totalMs() {
    return C.clampInt(minutesInput.value, 1, 120) * 60000;
  }
  function elapsed() {
    if (state === "running") return Date.now() - startTs;
    if (state === "paused") return pausedElapsedMs;
    if (state === "finished") return totalMs();
    return 0;
  }
  function circleScale(pos) {
    if (reducedMotion) return 0.9;
    const p = pos.phaseProgress01;
    if (pos.label === "吸う") return 0.72 + 0.34 * p;
    if (pos.label === "吐く") return 1.06 - 0.34 * p;
    return pos.phaseIndex === 1 ? 1.06 : 0.72; /* hold after inhale/exhale */
  }

  function render() {
    const el = elapsed();
    if (state === "running" && el >= totalMs()) { finish(); return; }
    const pos = C.breathingPosition(patternId, el);
    if (state === "running") {
      const key = `${pos.cycle}-${pos.phaseIndex}`;
      if (key !== lastPhaseKey) {
        lastPhaseKey = key;
        UI.announce(pos.label);
      }
      phaseEl.textContent = pos.label;
      countEl.textContent = String(Math.ceil(pos.phaseRemainingMs / 1000));
      circle.style.transform = `scale(${circleScale(pos).toFixed(3)})`;
      sub.textContent = `${pos.cycle}回目／${C.BREATH_PATTERNS[patternId].label}`;
      UI.setTitle(`呼吸 ${pos.label}`);
    } else if (state === "paused") {
      phaseEl.textContent = "一時停止中";
      countEl.textContent = String(Math.ceil(pos.phaseRemainingMs / 1000));
    } else if (state === "finished") {
      phaseEl.textContent = "お疲れさまでした";
      countEl.textContent = "✓";
      circle.style.transform = "scale(0.9)";
      sub.textContent = `${pos.cycle}回呼吸しました`;
    } else {
      phaseEl.textContent = "パターンを選んでください";
      countEl.textContent = String(C.BREATH_PATTERNS[patternId].phases[0][1]);
      circle.style.transform = "scale(0.72)";
      sub.textContent = C.BREATH_PATTERNS[patternId].label;
    }
    display.textContent = C.formatClock(el, { ceil: false });
    startBtn.textContent = state === "running" ? "一時停止"
      : state === "paused" ? "再開" : "スタート";
    $("#breathCard").classList.toggle("finished-card", state === "finished");
  }

  function start() {
    if (state === "paused") {
      startTs = Date.now() - pausedElapsedMs;
    } else {
      startTs = Date.now();
      lastPhaseKey = "";
    }
    state = "running";
    UI.stopAlarm(); UI.stopFlashScreen();
    if (wakeToggle.checked) UI.requestWakeLock();
    render();
  }
  function pause() {
    pausedElapsedMs = elapsed();
    state = "paused";
    UI.releaseWakeLock();
    render();
  }
  function reset() {
    state = "idle"; lastPhaseKey = "";
    UI.stopAlarm(); UI.stopFlashScreen(); UI.resetTitle();
    UI.releaseWakeLock();
    render();
  }
  function finish() {
    if (state !== "running") return;
    state = "finished";
    if (soundToggle.checked) UI.preview("soft", 0.6);
    UI.announceFinish("呼吸の時間が終わりました");
    UI.flashTitle("呼吸 終了");
    UI.releaseWakeLock();
    render();
  }

  startBtn.addEventListener("click", () => {
    if (state === "running") pause();
    else if (state === "finished") { reset(); start(); }
    else start();
  });
  $("#resetBtn").addEventListener("click", reset);
  const wrap = $("#patternPresets");
  Object.entries(C.BREATH_PATTERNS).forEach(([id, pattern]) => {
    const btn = document.createElement("button");
    btn.type = "button"; btn.className = "chip pattern-preset";
    btn.dataset.pattern = id;
    btn.textContent = pattern.label;
    btn.addEventListener("click", () => {
      patternId = id;
      localStorage.setItem("taimeru-breath-pattern", id);
      reset();
    });
    wrap.appendChild(btn);
  });
  minutesInput.addEventListener("change", () => {
    if (state === "idle") render();
  });
  $("#fullscreenBtn").addEventListener("click", () =>
    UI.toggleFullscreen($("#breathCard")));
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
    f: () => UI.toggleFullscreen($("#breathCard")),
  });

  render();
  setInterval(render, 100);
})();
