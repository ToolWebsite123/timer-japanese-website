/* ポモドーロタイマー page. Same target-timestamp math as the timer page. */
(function () {
  "use strict";
  const C = window.TimerCore;
  const UI = window.TimerUI;
  const $ = UI.$;

  const PHASE_LABEL = { focus: "集中", short: "短い休憩", long: "長い休憩" };
  const display = $("#display"), sub = $("#subDisplay"), phaseEl = $("#phaseLabel");
  const bar = $("#progressBar");
  const startBtn = $("#startPauseBtn"), skipBtn = $("#skipBtn"),
    resetBtn = $("#resetBtn"), stopBtn = $("#stopAlarmBtn");
  const inFocus = $("#inFocus"), inShort = $("#inShort"),
    inLong = $("#inLong"), inEvery = $("#inEvery"), autoToggle = $("#autoToggle");
  const wakeToggle = $("#wakeLockToggle");
  const hideTimeToggle = $("#hideTimeToggle"), hideCountToggle = $("#hideCountToggle");
  const flashToggle = $("#flashToggle");
  const ambientSelect = $("#ambientSelect"), ambientVolume = $("#ambientVolume");
  const sound = UI.mountSoundControls($("#soundSettings"));
  const notify = UI.mountNotifyToggle($("#notifySettings"));
  UI.persistCheck(hideTimeToggle, "taimeru-pomo-hide-time", false);
  UI.persistCheck(hideCountToggle, "taimeru-pomo-hide-count", false);
  UI.persistCheck(flashToggle, "taimeru-flash", true);
  ambientSelect.value = localStorage.getItem("taimeru-ambient") || "none";
  ambientVolume.value = localStorage.getItem("taimeru-ambient-volume") || 40;
  function syncAmbient() {
    localStorage.setItem("taimeru-ambient", ambientSelect.value);
    localStorage.setItem("taimeru-ambient-volume", ambientVolume.value);
    if (state === "running" && ambientSelect.value !== "none") {
      UI.startAmbient(ambientSelect.value, Number(ambientVolume.value) / 100);
    } else if (ambientSelect.value === "none") {
      UI.stopAmbient();
    } else {
      UI.setAmbientVolume(Number(ambientVolume.value) / 100);
    }
  }
  ambientSelect.addEventListener("change", syncAmbient);
  ambientVolume.addEventListener("input", syncAmbient);

  /* restore settings */
  try {
    const saved = JSON.parse(localStorage.getItem("taimeru-pomodoro") || "{}");
    if (saved.focus) inFocus.value = saved.focus;
    if (saved.short) inShort.value = saved.short;
    if (saved.long) inLong.value = saved.long;
    if (saved.every) inEvery.value = saved.every;
    if (saved.auto != null) autoToggle.checked = saved.auto;
  } catch (e) { /* defaults stand */ }

  let state = "idle"; // idle | running | paused | waiting (phase done, auto off)
  let awayNote = "";
  const RUN_KEY = "taimeru-run-pomodoro";
  function saveRun() {
    UI.saveState(RUN_KEY, {
      state, phase, completedFocus, durationMs, targetTs, pausedRemainingMs,
    });
  }
  let phase = "focus";
  let completedFocus = 0;
  let durationMs = phaseMs(phase);
  let targetTs = 0, pausedRemainingMs = 0;
  let tickTimer = null, finishTimer = null;

  function phaseMs(p) {
    const min = p === "focus" ? inFocus.value : p === "short" ? inShort.value : inLong.value;
    return C.clampInt(min, 1, 180) * 60 * 1000;
  }
  function persist() {
    localStorage.setItem("taimeru-pomodoro", JSON.stringify({
      focus: inFocus.value, short: inShort.value, long: inLong.value,
      every: inEvery.value, auto: autoToggle.checked,
    }));
  }

  function render() {
    const now = Date.now();
    phaseEl.textContent = PHASE_LABEL[phase];
    const hideTime = hideTimeToggle.checked;
    if (state === "running") {
      const rem = Math.max(0, C.remainingMs(targetTs, now));
      display.textContent = hideTime ? `${PHASE_LABEL[phase]}中` : C.formatClock(rem);
      bar.style.width = `${C.progress01(durationMs, targetTs, now) * 100}%`;
      UI.setTitle(hideTime ? PHASE_LABEL[phase]
        : `${PHASE_LABEL[phase]} ${C.formatClock(rem)}`);
    } else if (state === "paused") {
      display.textContent = hideTime ? "一時停止中" : C.formatClock(pausedRemainingMs);
    } else {
      display.textContent = hideTime ? PHASE_LABEL[phase] : C.formatClock(durationMs);
      bar.style.width = state === "waiting" ? "100%" : "0%";
    }
    $("#dots").hidden = hideCountToggle.checked;
    const every = C.clampInt(inEvery.value, 1, 12);
    const filled = completedFocus % every === 0 && completedFocus > 0 && phase !== "focus"
      ? every : completedFocus % every;
    $("#dots").innerHTML = Array.from({ length: every }, (_, i) =>
      `<span class="${i < filled ? "filled" : ""}"></span>`).join("");
    sub.textContent = awayNote ||
      (hideCountToggle.checked ? "" : `完了した集中：${completedFocus} 回`);
  }

  function setButtons() {
    startBtn.textContent =
      state === "running" ? "一時停止" :
      state === "paused" ? "再開" :
      state === "waiting" ? `${PHASE_LABEL[phase]}を開始` : "スタート";
    stopBtn.hidden = state !== "waiting";
  }

  function clearTimers() {
    if (tickTimer) clearInterval(tickTimer);
    if (finishTimer) clearTimeout(finishTimer);
    tickTimer = finishTimer = null;
  }

  function startPhase() {
    UI.stopAlarm(); UI.stopFlashScreen();
    clearTimers();
    durationMs = phaseMs(phase);
    state = "running";
    targetTs = Date.now() + durationMs;
    tickTimer = setInterval(render, 100);
    finishTimer = setTimeout(phaseDone, durationMs);
    if (wakeToggle.checked) UI.requestWakeLock();
    syncAmbient();
    awayNote = "";
    render(); setButtons(); saveRun();
  }

  function pause() {
    pausedRemainingMs = Math.max(0, C.remainingMs(targetTs, Date.now()));
    clearTimers();
    state = "paused";
    UI.stopAmbient();
    UI.releaseWakeLock();
    UI.setTitle(`一時停止 ${C.formatClock(pausedRemainingMs)}`);
    render(); setButtons(); saveRun();
  }

  function resume() {
    state = "running";
    targetTs = Date.now() + pausedRemainingMs;
    tickTimer = setInterval(render, 100);
    finishTimer = setTimeout(phaseDone, pausedRemainingMs);
    if (wakeToggle.checked) UI.requestWakeLock();
    syncAmbient();
    render(); setButtons(); saveRun();
  }

  function phaseDone() {
    if (state !== "running") return;
    clearTimers();
    const next = C.nextPomodoroPhase(phase, completedFocus, inEvery.value);
    phase = next.phase;
    completedFocus = next.completedFocus;
    durationMs = phaseMs(phase);
    UI.stopAmbient();
    const s = sound.get();
    UI.startAlarm(s.sound, s.volume, s.repeat, { fade: s.fade });
    UI.announceFinish(`${PHASE_LABEL[phase]}の時間です`);
    if (flashToggle.checked || s.sound === "none") UI.flashScreen();
    if (notify.get()) UI.notify("ポモドーロ", `${PHASE_LABEL[phase]}の時間です`);
    UI.flashTitle(`${PHASE_LABEL[phase]}の時間です`);
    if (autoToggle.checked) {
      /* keep ringing briefly, then run the next phase */
      state = "waiting";
      render(); setButtons(); saveRun();
      setTimeout(() => { if (state === "waiting") startPhase(); }, 4000);
    } else {
      state = "waiting";
      UI.releaseWakeLock();
      render(); setButtons(); saveRun();
    }
  }

  function skip() {
    UI.stopAlarm(); UI.stopFlashScreen(); UI.stopAmbient();
    clearTimers();
    const next = C.nextPomodoroPhase(phase, completedFocus, inEvery.value);
    phase = next.phase;
    completedFocus = next.completedFocus;
    durationMs = phaseMs(phase);
    state = "idle";
    awayNote = "";
    UI.resetTitle();
    render(); setButtons(); saveRun();
  }

  function reset() {
    UI.stopAlarm(); UI.stopFlashScreen(); UI.stopAmbient();
    clearTimers();
    state = "idle"; phase = "focus"; completedFocus = 0;
    durationMs = phaseMs(phase);
    awayNote = "";
    UI.resetTitle();
    UI.releaseWakeLock();
    render(); setButtons(); saveRun();
  }

  function toggle() {
    if (state === "running") pause();
    else if (state === "paused") resume();
    else startPhase();
  }

  [inFocus, inShort, inLong, inEvery, autoToggle].forEach((el) =>
    el.addEventListener("change", () => {
      persist();
      if (state === "idle" || state === "waiting") {
        durationMs = phaseMs(phase);
        render();
      }
    }));

  startBtn.addEventListener("click", toggle);
  skipBtn.addEventListener("click", skip);
  resetBtn.addEventListener("click", reset);
  stopBtn.addEventListener("click", () => {
    UI.stopAlarm(); UI.stopFlashScreen(); UI.resetTitle(); stopBtn.hidden = true;
  });
  $("#fullscreenBtn").addEventListener("click", () => UI.toggleFullscreen($("#pomoCard")));
  $("#bigBtn").addEventListener("click", (e) => UI.toggleBig($("#pomoCard"), e.currentTarget));
  hideTimeToggle.addEventListener("change", render);
  hideCountToggle.addEventListener("change", render);

  /* ---------- simple ToDo list (this device only) ---------- */
  const todoInput = $("#todoInput"), todoList = $("#todoList"), todoEmpty = $("#todoEmpty");
  let todos = [];
  try { todos = JSON.parse(localStorage.getItem("taimeru-todos") || "[]"); }
  catch (e) { todos = []; }
  function renderTodos() {
    todoEmpty.hidden = todos.length > 0;
    todoList.innerHTML = "";
    todos.forEach((todo, i) => {
      const li = document.createElement("li");
      if (todo.done) li.className = "done";
      const box = document.createElement("input");
      box.type = "checkbox"; box.checked = !!todo.done;
      box.setAttribute("aria-label", "完了にする");
      box.addEventListener("change", () => {
        todos[i].done = box.checked; persistTodos(); renderTodos();
      });
      const span = document.createElement("span");
      span.textContent = todo.text;
      const del = document.createElement("button");
      del.type = "button"; del.className = "icon-btn todo-delete";
      del.textContent = "×"; del.setAttribute("aria-label", "削除");
      del.addEventListener("click", () => {
        todos.splice(i, 1); persistTodos(); renderTodos();
      });
      li.append(box, span, del);
      todoList.appendChild(li);
    });
  }
  function persistTodos() {
    localStorage.setItem("taimeru-todos", JSON.stringify(todos));
  }
  function addTodo() {
    const text = todoInput.value.trim();
    if (!text) return;
    todos.push({ text: text.slice(0, 80), done: false });
    todoInput.value = "";
    persistTodos(); renderTodos();
  }
  $("#todoAddBtn").addEventListener("click", addTodo);
  todoInput.addEventListener("keydown", (e) => { if (e.key === "Enter") addTodo(); });
  renderTodos();
  /* restore running phase after reload */
  (function restoreRun() {
    const savedRun = UI.loadState(RUN_KEY);
    if (!savedRun) return;
    if (["focus", "short", "long"].includes(savedRun.phase)) phase = savedRun.phase;
    completedFocus = Math.max(0, savedRun.completedFocus || 0);
    durationMs = savedRun.durationMs || phaseMs(phase);
    const r = C.restoreCountdown(savedRun, Date.now());
    if (r.status === "running") {
      state = "running";
      targetTs = savedRun.targetTs;
      tickTimer = setInterval(render, 100);
      finishTimer = setTimeout(phaseDone, r.remainingMs);
      UI.announce("ポモドーロを再開しました");
    } else if (r.status === "paused") {
      state = "paused";
      pausedRemainingMs = r.remainingMs;
    } else if (r.status === "finished-away" || savedRun.state === "waiting") {
      /* Phase ended while away: move to the next phase, waiting, no ring. */
      if (r.status === "finished-away") {
        const next = C.nextPomodoroPhase(phase, completedFocus, inEvery.value);
        phase = next.phase;
        completedFocus = next.completedFocus;
        durationMs = phaseMs(phase);
        awayNote = "離れている間にフェーズが終わりました";
      }
      state = "waiting";
    }
  })();
  wakeToggle.addEventListener("change", () => {
    if (wakeToggle.checked && state === "running") UI.requestWakeLock();
    if (!wakeToggle.checked) UI.releaseWakeLock();
  });
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") {
      render();
      if (state === "running" && Date.now() >= targetTs) phaseDone();
      if (state === "running" && wakeToggle.checked) UI.requestWakeLock();
    }
  });
  UI.onShortcut({ " ": toggle, r: reset, f: () => UI.toggleFullscreen($("#pomoCard")) });

  render(); setButtons();
})();
