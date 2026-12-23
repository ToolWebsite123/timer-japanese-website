/* ルーチンタイマー: labeled steps with unequal durations, repeat count,
   gentle sound at each switch. Position is derived from elapsed time via
   core.routinePosition, so backgrounding cannot drift. Steps persist. */
(function () {
  "use strict";
  const C = window.TimerCore;
  const UI = window.TimerUI;
  const $ = UI.$;

  const display = $("#display"), sub = $("#subDisplay"), phaseEl = $("#phaseLabel");
  const bar = $("#progressBar");
  const startBtn = $("#startPauseBtn"), resetBtn = $("#resetBtn"), stopBtn = $("#stopAlarmBtn");
  const repeatInput = $("#repeatInput"), totalNote = $("#totalNote");
  const stepList = $("#stepList"), stepNote = $("#stepNote");
  const wakeToggle = $("#wakeLockToggle"), flashToggle = $("#flashToggle");
  const sound = UI.mountSoundControls($("#soundSettings"));
  const notify = UI.mountNotifyToggle($("#notifySettings"));
  UI.persistCheck(flashToggle, "taimeru-flash", true);

  const EXAMPLE = [
    { label: "数学", ms: 60 * 60 * 1000 },
    { label: "英単語", ms: 30 * 60 * 1000 },
    { label: "休憩", ms: 5 * 60 * 1000 },
  ];
  let steps = loadSteps();
  let state = "idle"; // idle | running | paused | finished
  let startedAt = 0;      // epoch when current run segment began
  let bankedElapsed = 0;  // elapsed before current segment (pause-aware)
  let tickTimer = null, lastStepKey = "";
  let awayNote = "";
  const RUN_KEY = "taimeru-run-routine";
  function saveRun() {
    UI.saveState(RUN_KEY, {
      state, bankedElapsed, startedAt, repeat: repeat(),
    });
  }

  function loadSteps() {
    try {
      const saved = JSON.parse(localStorage.getItem("taimeru-routine") || "null");
      if (saved && Array.isArray(saved.steps) && saved.steps.length) {
        if (saved.repeat) repeatInput.value = saved.repeat;
        return C.sanitizeSteps(saved.steps);
      }
    } catch (e) { /* example below */ }
    return EXAMPLE.slice();
  }
  function persist() {
    localStorage.setItem("taimeru-routine", JSON.stringify({
      steps, repeat: repeatInput.value,
    }));
  }
  const repeat = () => C.clampInt(repeatInput.value, 1, 99);
  const elapsed = () => bankedElapsed +
    (state === "running" ? Date.now() - startedAt : 0);

  function renderSteps() {
    stepList.innerHTML = "";
    steps.forEach((step, i) => {
      const m = Math.floor(step.ms / 60000); // total minutes (60分 stays 60)
      const s = Math.round((step.ms % 60000) / 1000);
      const row = document.createElement("div");
      row.className = "step-row";
      row.dataset.index = String(i);
      row.innerHTML = `
        <span class="step-num">${i + 1}</span>
        <input type="text" class="text-input step-label" maxlength="40"
          value="" aria-label="ステップ${i + 1}の名前">
        <label>分 <input type="number" class="num-input step-min" min="0" max="999" value="${m}" inputmode="numeric"></label>
        <label>秒 <input type="number" class="num-input step-sec" min="0" max="999" value="${s}" inputmode="numeric"></label>
        <button type="button" class="icon-btn step-up" aria-label="上へ移動" ${i === 0 ? "disabled" : ""}>↑</button>
        <button type="button" class="icon-btn step-down" aria-label="下へ移動" ${i === steps.length - 1 ? "disabled" : ""}>↓</button>
        <button type="button" class="icon-btn step-remove" aria-label="このステップを削除">×</button>`;
      $(".step-label", row).value = step.label;
      stepList.appendChild(row);

      const sync = () => {
        steps[i] = {
          label: $(".step-label", row).value.trim() || `ステップ${i + 1}`,
          ms: Math.max(1000, C.hmsToMs(0, $(".step-min", row).value, $(".step-sec", row).value)),
        };
        persist(); renderTotal();
        if (state === "idle" || state === "finished") render();
      };
      [".step-label", ".step-min", ".step-sec"].forEach((sel) =>
        $(sel, row).addEventListener("change", sync));
      $(".step-up", row).addEventListener("click", () => move(i, -1));
      $(".step-down", row).addEventListener("click", () => move(i, 1));
      $(".step-remove", row).addEventListener("click", () => {
        if (steps.length <= 1) { stepNote.textContent = "ステップは1つ以上必要です"; return; }
        steps.splice(i, 1);
        persist(); renderSteps(); renderTotal(); render();
      });
    });
    highlightCurrent();
  }
  function move(i, dir) {
    const j = i + dir;
    if (j < 0 || j >= steps.length) return;
    [steps[i], steps[j]] = [steps[j], steps[i]];
    persist(); renderSteps(); render();
  }
  function renderTotal() {
    const total = C.routineTotalMs(steps) * repeat();
    totalNote.textContent =
      `${steps.length}ステップ × ${repeat()}回 ＝ 合計 ${C.durationLabel(total)}`;
  }
  function highlightCurrent() {
    const pos = C.routinePosition(steps, elapsed(), repeat());
    Array.from(stepList.children).forEach((row, i) => {
      row.classList.toggle("current",
        (state === "running" || state === "paused") && !pos.done && i === pos.stepIndex);
      row.classList.toggle("done-step", state === "finished");
    });
    return pos;
  }

  function render() {
    const pos = highlightCurrent();
    if (state === "finished" || (state !== "idle" && pos.done)) {
      display.textContent = "00:00";
      phaseEl.textContent = "ルーチンが終わりました";
      sub.textContent = awayNote || `合計 ${C.durationLabel(pos.totalMs)} 完了`;
      bar.style.width = "100%";
    } else if (state === "running" || state === "paused") {
      const step = steps[pos.stepIndex];
      display.textContent = C.formatClock(pos.stepRemainingMs);
      phaseEl.textContent = `${step.label}（${pos.stepIndex + 1}/${steps.length}・${pos.cycle}回目）`;
      sub.textContent =
        `全体の残り ${C.formatClock(pos.totalRemainingMs)}` +
        (state === "paused" ? "・一時停止中" : "");
      bar.style.width = `${Math.min(100, elapsed() / pos.totalMs * 100)}%`;
      if (state === "running") {
        UI.setTitle(`${step.label} ${C.formatClock(pos.stepRemainingMs)}`);
      }
    } else {
      const first = steps[0];
      display.textContent = C.formatClock(first ? first.ms : 0);
      phaseEl.textContent = first ? `最初は「${first.label}」` : "準備ができたらスタート";
      sub.textContent = `合計 ${C.durationLabel(C.routineTotalMs(steps) * repeat())}`;
      bar.style.width = "0%";
    }
    startBtn.textContent =
      state === "running" ? "一時停止" :
      state === "paused" ? "再開" :
      state === "finished" ? "もう一度" : "スタート";
    stopBtn.hidden = state !== "finished";
    $("#routineCard").classList.toggle("finished-card", state === "finished");
  }

  function onTick() {
    const pos = C.routinePosition(steps, elapsed(), repeat());
    if (state === "running" && pos.done) { finish(); return; }
    const key = `${pos.cycle}-${pos.stepIndex}`;
    if (state === "running" && lastStepKey && key !== lastStepKey) {
      /* step switch: gentle sound + optional flash/notify */
      const s = sound.get();
      if (s.sound !== "none") UI.gentleBeep(Math.max(s.volume, 0.3));
      if (flashToggle.checked) UI.flashScreen();
      setTimeout(() => UI.stopFlashScreen(), 1200);
      UI.announceFinish(`次は「${steps[pos.stepIndex].label}」です`);
      if (notify.get()) UI.notify("ルーチン", `次は「${steps[pos.stepIndex].label}」です`);
    }
    lastStepKey = key;
    render();
  }
  function start() {
    UI.stopAlarm(); UI.stopFlashScreen();
    bankedElapsed = 0;
    startedAt = Date.now();
    state = "running";
    lastStepKey = "";
    clearInterval(tickTimer);
    tickTimer = setInterval(onTick, 100);
    if (wakeToggle.checked) UI.requestWakeLock();
    awayNote = "";
    render(); saveRun();
  }
  function pause() {
    bankedElapsed = elapsed();
    state = "paused";
    clearInterval(tickTimer);
    UI.releaseWakeLock();
    render(); saveRun();
  }
  function resume() {
    startedAt = Date.now();
    state = "running";
    lastStepKey = "";
    tickTimer = setInterval(onTick, 100);
    if (wakeToggle.checked) UI.requestWakeLock();
    render(); saveRun();
  }
  function finish() {
    state = "finished";
    clearInterval(tickTimer);
    const s = sound.get();
    UI.startAlarm(s.sound, s.volume, s.repeat, { fade: s.fade });
    if (flashToggle.checked || s.sound === "none") UI.flashScreen();
    UI.announceFinish("ルーチンが終わりました");
    if (notify.get()) UI.notify("ルーチン", "ルーチンが終わりました");
    UI.flashTitle("ルーチン終了");
    UI.releaseWakeLock();
    render(); saveRun();
  }
  function reset() {
    UI.stopAlarm(); UI.stopFlashScreen();
    clearInterval(tickTimer);
    state = "idle"; bankedElapsed = 0; lastStepKey = "";
    awayNote = "";
    UI.resetTitle();
    UI.releaseWakeLock();
    render(); saveRun();
  }
  function toggle() {
    if (state === "running") pause();
    else if (state === "paused") resume();
    else start();
  }

  startBtn.addEventListener("click", toggle);
  resetBtn.addEventListener("click", reset);
  stopBtn.addEventListener("click", () => {
    UI.stopAlarm(); UI.stopFlashScreen(); UI.resetTitle(); stopBtn.hidden = true;
  });
  $("#addStepBtn").addEventListener("click", () => {
    if (steps.length >= 30) { stepNote.textContent = "ステップは最大30個までです"; return; }
    steps.push({ label: `ステップ${steps.length + 1}`, ms: 5 * 60 * 1000 });
    stepNote.textContent = "";
    persist(); renderSteps(); renderTotal(); render();
  });
  $("#exampleBtn").addEventListener("click", () => {
    steps = EXAMPLE.slice();
    persist(); renderSteps(); renderTotal(); render();
  });
  repeatInput.addEventListener("change", () => { persist(); renderTotal(); render(); });
  $("#fullscreenBtn").addEventListener("click", () => UI.toggleFullscreen($("#routineCard")));
  $("#bigBtn").addEventListener("click", (e) => UI.toggleBig($("#routineCard"), e.currentTarget));
  wakeToggle.addEventListener("change", () => {
    if (wakeToggle.checked && state === "running") UI.requestWakeLock();
    if (!wakeToggle.checked) UI.releaseWakeLock();
  });
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible" && state === "running") {
      onTick();
      if (wakeToggle.checked) UI.requestWakeLock();
    }
  });
  UI.onShortcut({ " ": toggle, r: reset, f: () => UI.toggleFullscreen($("#routineCard")) });

  /* ---------- templates + share link ---------- */
  const TEMPLATES = [
    { name: "勉強 50分＋休憩10分", repeat: 3, steps: [
      { label: "勉強", ms: 50 * 60000 }, { label: "休憩", ms: 10 * 60000 }] },
    { name: "教科ローテーション", repeat: 1, steps: [
      { label: "数学", ms: 60 * 60000 }, { label: "英単語", ms: 30 * 60000 },
      { label: "休憩", ms: 5 * 60000 }, { label: "国語", ms: 45 * 60000 }] },
    { name: "料理", repeat: 1, steps: [
      { label: "下ごしらえ", ms: 10 * 60000 }, { label: "煮込む", ms: 20 * 60000 },
      { label: "味見・仕上げ", ms: 5 * 60000 }] },
    { name: "運動 HIIT", repeat: 8, steps: [
      { label: "運動", ms: 40 * 1000 }, { label: "休憩", ms: 20 * 1000 }] },
    { name: "朝の準備", repeat: 1, steps: [
      { label: "起床・洗顔", ms: 10 * 60000 }, { label: "朝食", ms: 15 * 60000 },
      { label: "身支度", ms: 10 * 60000 }, { label: "出発前チェック", ms: 5 * 60000 }] },
  ];
  const templateWrap = $("#templateWrap");
  if (templateWrap) {
    TEMPLATES.forEach((tpl) => {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "chip template-chip";
      b.textContent = tpl.name;
      b.addEventListener("click", () => {
        steps = C.sanitizeSteps(tpl.steps);
        repeatInput.value = tpl.repeat;
        persist(); renderSteps(); renderTotal(); render();
        UI.toast(`「${tpl.name}」を読み込みました`);
        UI.announce(`テンプレート「${tpl.name}」を読み込みました`);
      });
      templateWrap.appendChild(b);
    });
  }
  const shareBtn = $("#routineShareBtn");
  if (shareBtn) {
    shareBtn.addEventListener("click", async () => {
      const code = C.encodeRoutineShare(steps, repeat());
      const url = `${location.origin}${location.pathname}?r=${code}`;
      try {
        await navigator.clipboard.writeText(url);
        UI.toast("リンクをコピーしました");
      } catch (e) { UI.toast(url); }
    });
  }
  /* Shared routine (?r=) wins over saved steps. */
  const sharedRoutine = C.decodeRoutineShare(
    new URLSearchParams(location.search).get("r"));
  if (sharedRoutine) {
    steps = sharedRoutine.steps;
    repeatInput.value = sharedRoutine.repeat;
    persist();
  }
  renderSteps(); renderTotal();
  /* restore running routine after reload */
  (function restoreRun() {
    if (sharedRoutine) { render(); return; }
    const savedRun = UI.loadState(RUN_KEY);
    if (!savedRun) { render(); return; }
    bankedElapsed = Math.max(0, savedRun.bankedElapsed || 0);
    if (savedRun.state === "running") {
      startedAt = savedRun.startedAt || Date.now();
      state = "running";
      const pos = C.routinePosition(steps, elapsed(), repeat());
      if (pos.done) {
        state = "finished";
        awayNote = "離れている間にルーチンが終わりました";
      } else {
        lastStepKey = `${pos.cycle}-${pos.stepIndex}`;
        tickTimer = setInterval(onTick, 100);
        UI.announce("ルーチンを再開しました");
      }
    } else if (savedRun.state === "paused") {
      state = "paused";
    } else if (savedRun.state === "finished") {
      state = "finished";
    }
    render();
  })();
})();
