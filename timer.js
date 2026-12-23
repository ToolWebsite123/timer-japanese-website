/* タイマー page. Countdown uses a target timestamp, so background-tab
   throttling cannot make it drift. v2 adds: label/message, 1-second tick,
   interval beep, visual-flash finish, notifications, study/cooking chips,
   big-display mode and independent multi-timers. */
(function () {
  "use strict";
  const C = window.TimerCore;
  const UI = window.TimerUI;
  const $ = UI.$;

  const PRESETS = [10, 30, 60, 180, 300, 600, 900, 1500, 2700, 3600];
  const LABELED = [
    { label: "勉強", sec: 25 * 60 }, { label: "勉強", sec: 50 * 60 },
    { label: "料理", sec: 3 * 60 }, { label: "料理", sec: 5 * 60 },
    { label: "料理", sec: 10 * 60 },
  ];
  const display = $("#display"), sub = $("#subDisplay"), phase = $("#phaseLabel");
  const bar = $("#progressBar"), barWrap = $("#progressWrap");
  const startBtn = $("#startPauseBtn"), resetBtn = $("#resetBtn"), stopBtn = $("#stopAlarmBtn");
  const inH = $("#inH"), inM = $("#inM"), inS = $("#inS");
  const labelInput = $("#timerLabel");
  const wakeToggle = $("#wakeLockToggle");
  const tickToggle = $("#tickToggle"), flashToggle = $("#flashToggle");
  const intervalToggle = $("#intervalToggle"),
    intervalMin = $("#intervalMin"), intervalSec = $("#intervalSec"),
    intervalNext = $("#intervalNext");
  const sound = UI.mountSoundControls($("#soundSettings"));
  const notify = UI.mountNotifyToggle($("#notifySettings"));
  UI.persistCheck(tickToggle, "taimeru-tick", false);
  UI.persistCheck(flashToggle, "taimeru-flash", true);
  UI.persistCheck(intervalToggle, "taimeru-interval-on", false);
  try {
    const savedInterval = JSON.parse(localStorage.getItem("taimeru-interval") || "{}");
    if (savedInterval.min != null) intervalMin.value = savedInterval.min;
    if (savedInterval.sec != null) intervalSec.value = savedInterval.sec;
  } catch (e) { /* defaults stand */ }

  let state = "idle";
  let durationMs = 5 * 60 * 1000;
  let targetTs = 0;
  let pausedRemainingMs = 0;
  let tickTimer = null, finishTimer = null;
  let lastTickSecond = -1, intervalBeepsDone = 0;
  let awayNote = ""; // set when restored after the end time passed
  const RUN_KEY = "taimeru-run-timer";
  function saveAll() {
    UI.saveState(RUN_KEY, {
      state, durationMs, targetTs, pausedRemainingMs,
      label: label(), intervalBeepsDone,
      minis: minis.map((m) => ({
        label: m.labelEl.value, state: m.state, durationMs: m.durationMs,
        targetTs: m.targetTs, pausedRemainingMs: m.pausedRemainingMs,
      })),
    });
  }

  const label = () => labelInput.value.trim();
  const intervalMs = () => C.hmsToMs(0, intervalMin.value, intervalSec.value);
  function elapsedMs() {
    if (state === "running") return durationMs - Math.max(0, targetTs - Date.now());
    if (state === "paused") return durationMs - pausedRemainingMs;
    if (state === "finished") return durationMs;
    return 0;
  }
  function readInputs() { return C.hmsToMs(inH.value, inM.value, inS.value); }
  function writeInputs(ms) {
    const { h, m, s } = C.msToHms(ms);
    inH.value = h; inM.value = m; inS.value = s;
  }

  function renderInterval() {
    if (!intervalToggle.checked) {
      intervalNext.textContent = "";
      intervalNext.dataset.beepCount = "0";
      return;
    }
    const iv = intervalMs();
    if (!iv) { intervalNext.textContent = "間隔を1秒以上にしてください"; return; }
    if (state === "running" || state === "paused") {
      const st = C.intervalState(elapsedMs(), iv);
      const nextAt = elapsedMs() + st.nextInMs;
      intervalNext.textContent = nextAt < durationMs
        ? `次のお知らせまで ${C.formatClock(st.nextInMs)}（${intervalBeepsDone}回済み）`
        : `途中の音はもうありません（${intervalBeepsDone}回済み）`;
    } else {
      intervalNext.textContent = `${C.durationLabel(iv)}ごとに小さく鳴らします`;
    }
    intervalNext.dataset.beepCount = String(intervalBeepsDone);
  }

  function render() {
    const now = Date.now();
    if (state === "running") {
      const rem = C.remainingMs(targetTs, now);
      display.textContent = C.formatClock(Math.max(0, rem));
      display.classList.remove("overtime");
      bar.style.width = `${C.progress01(durationMs, targetTs, now) * 100}%`;
      UI.setTitle(`${label() ? label() + " " : ""}${C.formatClock(Math.max(0, rem))}`);
      const secLeft = Math.ceil(Math.max(0, rem) / 1000);
      if (tickToggle.checked && secLeft !== lastTickSecond && secLeft > 0) {
        if (lastTickSecond !== -1) {
          UI.tick(Math.max(sound.get().volume, 0.3));
          display.dataset.tickCount = String(Number(display.dataset.tickCount || 0) + 1);
        }
        lastTickSecond = secLeft;
      }
      if (intervalToggle.checked && intervalMs() > 0) {
        const due = C.intervalState(elapsedMs(), intervalMs()).count;
        const maxBeeps = Math.floor((durationMs - 1) / intervalMs());
        const target = Math.min(due, maxBeeps);
        if (target > intervalBeepsDone) {
          intervalBeepsDone = target;
          UI.gentleBeep(Math.max(sound.get().volume, 0.3));
        }
      }
    } else if (state === "finished") {
      display.textContent = `+${C.formatClock(now - targetTs, { ceil: false })}`;
      display.classList.add("overtime");
      bar.style.width = "100%";
    } else if (state === "paused") {
      display.textContent = C.formatClock(pausedRemainingMs);
      display.classList.remove("overtime");
    } else {
      display.textContent = C.formatClock(durationMs);
      display.classList.remove("overtime");
      bar.style.width = "0%";
    }
    renderInterval();
  }

  function setButtons() {
    startBtn.textContent =
      state === "running" ? "一時停止" :
      state === "paused" ? "再開" :
      state === "finished" ? "もう一度" : "スタート";
    stopBtn.hidden = state !== "finished";
    phase.textContent =
      state === "running" ? (label() || "計測中") :
      state === "paused" ? "一時停止中" :
      state === "finished" ? (label() ? `「${label()}」の時間になりました` : "時間になりました") : "";
    sub.textContent = state === "finished"
      ? (awayNote || `${C.durationLabel(durationMs)}のタイマーが終了しました`)
      : state === "idle" ? `${C.durationLabel(durationMs)}にセットされています` : "";
    barWrap.classList.toggle("done", state === "finished");
    $("#timerCard").classList.toggle("finished-card", state === "finished");
  }

  function clearTimers() {
    if (tickTimer) clearInterval(tickTimer);
    if (finishTimer) clearTimeout(finishTimer);
    tickTimer = finishTimer = null;
  }
  function start(ms) {
    if (ms != null) durationMs = ms;
    if (durationMs <= 0) { durationMs = 60 * 1000; writeInputs(durationMs); }
    UI.stopAlarm(); UI.stopFlashScreen();
    clearTimers();
    state = "running";
    targetTs = Date.now() + durationMs;
    lastTickSecond = -1; intervalBeepsDone = 0;
    display.dataset.tickCount = "0";
    saveHistory(durationMs);
    awayNote = "";
    history.replaceState(null, "", `?${shareQuery()}`);
    tickTimer = setInterval(render, 100);
    finishTimer = setTimeout(finish, durationMs);
    if (wakeToggle.checked) UI.requestWakeLock();
    render(); setButtons(); saveAll();
  }
  function shareQuery() {
    const s = sound.get();
    return C.buildTimerShareQuery({
      seconds: Math.round(durationMs / 1000),
      label: label(),
      sound: s.sound === "custom" ? null : s.sound,
      intervalSec: intervalToggle.checked ? Math.round(intervalMs() / 1000) : 0,
      tick: tickToggle.checked,
      flash: flashToggle.checked,
    });
  }
  function pause() {
    pausedRemainingMs = Math.max(0, C.remainingMs(targetTs, Date.now()));
    clearTimers();
    state = "paused";
    UI.releaseWakeLock();
    UI.setTitle(`一時停止 ${C.formatClock(pausedRemainingMs)}`);
    render(); setButtons(); saveAll();
  }
  function resume() {
    state = "running";
    targetTs = Date.now() + pausedRemainingMs;
    lastTickSecond = -1;
    tickTimer = setInterval(render, 100);
    finishTimer = setTimeout(finish, pausedRemainingMs);
    if (wakeToggle.checked) UI.requestWakeLock();
    render(); setButtons(); saveAll();
  }
  function finish() {
    if (state !== "running") return;
    state = "finished";
    if (tickTimer) clearInterval(tickTimer);
    tickTimer = setInterval(render, 250);
    const s = sound.get();
    UI.startAlarm(s.sound, s.volume, s.repeat, { fade: s.fade });
    if (flashToggle.checked || s.sound === "none") UI.flashScreen();
    UI.announceFinish(label() ? `「${label()}」の時間になりました` : "時間になりました");
    if (notify.get()) UI.notify(label() || "タイマー", "時間になりました");
    UI.flashTitle(label() ? `${label()}：時間になりました` : "時間になりました");
    UI.releaseWakeLock();
    render(); setButtons(); saveAll();
  }
  function reset() {
    UI.stopAlarm(); UI.stopFlashScreen();
    clearTimers();
    state = "idle";
    intervalBeepsDone = 0;
    awayNote = "";
    UI.resetTitle();
    UI.releaseWakeLock();
    render(); setButtons(); saveAll();
  }
  function toggle() {
    if (state === "running") pause();
    else if (state === "paused") resume();
    else if (state === "finished") start(durationMs);
    else start(readInputs());
  }

  const presetWrap = $("#presets");
  PRESETS.forEach((sec) => {
    const b = document.createElement("button");
    b.type = "button"; b.className = "chip";
    b.textContent = C.durationLabel(sec * 1000);
    b.addEventListener("click", () => { writeInputs(sec * 1000); start(sec * 1000); });
    presetWrap.appendChild(b);
  });
  const labeledWrap = $("#labeledPresets");
  LABELED.forEach(({ label: name, sec }) => {
    const b = document.createElement("button");
    b.type = "button"; b.className = "chip labeled-chip";
    b.textContent = `${name} ${C.durationLabel(sec * 1000)}`;
    b.addEventListener("click", () => {
      labelInput.value = name;
      writeInputs(sec * 1000); start(sec * 1000);
    });
    labeledWrap.appendChild(b);
  });

  function loadHistory() {
    try { return JSON.parse(localStorage.getItem("taimeru-history") || "[]"); }
    catch (e) { return []; }
  }
  function saveHistory(ms) {
    const list = [ms, ...loadHistory().filter((x) => x !== ms)].slice(0, 6);
    localStorage.setItem("taimeru-history", JSON.stringify(list));
    renderHistory();
  }
  function renderHistory() {
    const list = loadHistory();
    $("#historyWrap").hidden = list.length === 0;
    const wrap = $("#historyChips");
    wrap.innerHTML = "";
    list.forEach((ms) => {
      const b = document.createElement("button");
      b.type = "button"; b.className = "chip";
      b.textContent = C.durationLabel(ms);
      b.addEventListener("click", () => { writeInputs(ms); start(ms); });
      wrap.appendChild(b);
    });
  }

  [inH, inM, inS].forEach((el) => el.addEventListener("input", () => {
    if (state === "idle" || state === "finished") {
      if (state === "finished") reset();
      durationMs = readInputs();
      render(); setButtons();
    }
  }));
  labelInput.addEventListener("input", () => { if (state !== "idle") setButtons(); });
  [intervalMin, intervalSec].forEach((el) => el.addEventListener("change", () => {
    localStorage.setItem("taimeru-interval", JSON.stringify({
      min: intervalMin.value, sec: intervalSec.value,
    }));
    renderInterval();
  }));
  intervalToggle.addEventListener("change", renderInterval);

  startBtn.addEventListener("click", toggle);
  resetBtn.addEventListener("click", reset);
  stopBtn.addEventListener("click", () => {
    UI.stopAlarm(); UI.stopFlashScreen(); UI.resetTitle(); stopBtn.hidden = true;
  });
  $("#fullscreenBtn").addEventListener("click", () => UI.toggleFullscreen($("#timerCard")));
  $("#bigBtn").addEventListener("click", (e) => UI.toggleBig($("#timerCard"), e.currentTarget));
  $("#shareBtn").addEventListener("click", async () => {
    if (state === "idle") durationMs = readInputs();
    const url = `${location.origin}${location.pathname}?${shareQuery()}`;
    try {
      await navigator.clipboard.writeText(url);
      UI.toast("リンクをコピーしました");
    } catch (e) { UI.toast(url); }
  });
  wakeToggle.addEventListener("change", () => {
    if (wakeToggle.checked && state === "running") UI.requestWakeLock();
    if (!wakeToggle.checked) UI.releaseWakeLock();
  });
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") {
      render();
      if (state === "running" && Date.now() >= targetTs) finish();
      if (state === "running" && wakeToggle.checked) UI.requestWakeLock();
    }
  });
  UI.onShortcut({ " ": toggle, r: reset, f: () => UI.toggleFullscreen($("#timerCard")) });

  /* ---------- multiple simultaneous timers ---------- */
  const MAX_MULTI = 6;
  const multiGrid = $("#multiGrid"), multiNote = $("#multiNote");
  const minis = [];
  let miniSeq = 0;
  function addMini(savedMini) {
    if (minis.length >= MAX_MULTI) {
      multiNote.textContent = `最大${MAX_MULTI}つまでです`;
      return;
    }
    miniSeq += 1;
    const card = document.createElement("div");
    card.className = "mini-card";
    card.innerHTML = `
      <div class="mini-row">
        <input type="text" class="text-input mini-label" maxlength="30"
          placeholder="名前（例：パスタ）" value="" aria-label="タイマーの名前">
        <button type="button" class="icon-btn mini-remove" aria-label="このタイマーを削除">×</button>
      </div>
      <div class="display mini-display" role="timer">05:00</div>
      <div class="mini-row">
        <label>分 <input type="number" class="num-input mini-min" min="0" max="999" value="5" inputmode="numeric"></label>
        <label>秒 <input type="number" class="num-input mini-sec" min="0" max="999" value="0" inputmode="numeric"></label>
      </div>
      <div class="mini-row">
        <button type="button" class="btn btn-primary btn-small mini-start">スタート</button>
        <button type="button" class="btn btn-small mini-reset">リセット</button>
      </div>
      <p class="sub-display mini-status"></p>`;
    multiGrid.appendChild(card);
    const mini = {
      card, state: "idle", durationMs: 5 * 60 * 1000, targetTs: 0,
      pausedRemainingMs: 0, timer: null,
      display: $(".mini-display", card), status: $(".mini-status", card),
      startBtn: $(".mini-start", card),
      labelEl: $(".mini-label", card),
      minEl: $(".mini-min", card), secEl: $(".mini-sec", card),
    };
    minis.push(mini);
    mini.labelEl.value = (savedMini && savedMini.label) || `タイマー${miniSeq}`;
    if (savedMini && savedMini.durationMs) {
      mini.durationMs = savedMini.durationMs;
      const parts = C.msToHms(mini.durationMs);
      mini.minEl.value = parts.h * 60 + parts.m;
      mini.secEl.value = parts.s;
    }
    multiNote.textContent = `${minis.length}個のタイマー`;
    const readMini = () => C.hmsToMs(0, mini.minEl.value, mini.secEl.value);
    function renderMini() {
      if (mini.state === "running") {
        mini.display.textContent = C.formatClock(Math.max(0, mini.targetTs - Date.now()));
      } else if (mini.state === "paused") {
        mini.display.textContent = C.formatClock(mini.pausedRemainingMs);
      } else if (mini.state === "finished") {
        mini.display.textContent = `+${C.formatClock(Date.now() - mini.targetTs, { ceil: false })}`;
      } else {
        mini.display.textContent = C.formatClock(mini.durationMs);
      }
      mini.display.classList.toggle("overtime", mini.state === "finished");
      mini.startBtn.textContent =
        mini.state === "running" ? "一時停止" :
        mini.state === "paused" ? "再開" :
        mini.state === "finished" ? "もう一度" : "スタート";
    }
    function finishMini() {
      if (mini.state !== "running") return;
      mini.state = "finished";
      card.classList.add("finished-card");
      mini.status.textContent = `「${mini.labelEl.value || "タイマー"}」が終了しました`;
      saveAll();
      const s = sound.get();
      UI.startAlarm(s.sound, s.volume, false, { fade: s.fade });
      UI.announceFinish(`「${mini.labelEl.value || "タイマー"}」が終了しました`);
      if (flashToggle.checked || s.sound === "none") UI.flashScreen();
      if (notify.get()) UI.notify(mini.labelEl.value || "タイマー", "時間になりました");
      renderMini();
    }
    function startMini(ms) {
      mini.durationMs = ms != null ? ms : readMini();
      if (mini.durationMs <= 0) mini.durationMs = 60 * 1000;
      card.classList.remove("finished-card");
      mini.status.textContent = "";
      mini.state = "running";
      mini.targetTs = Date.now() + mini.durationMs;
      clearInterval(mini.timer);
      mini.timer = setInterval(() => {
        if (mini.state === "running" && Date.now() >= mini.targetTs) finishMini();
        renderMini();
      }, 100);
      renderMini(); saveAll();
    }
    mini.restore = (savedMini) => {
      if (!savedMini) return;
      const r = C.restoreCountdown(savedMini, Date.now());
      if (r.status === "running") {
        mini.state = "running";
        mini.targetTs = savedMini.targetTs;
        clearInterval(mini.timer);
        mini.timer = setInterval(() => {
          if (mini.state === "running" && Date.now() >= mini.targetTs) finishMini();
          renderMini();
        }, 100);
      } else if (r.status === "paused") {
        mini.state = "paused";
        mini.pausedRemainingMs = r.remainingMs;
      } else if (r.status === "finished" || r.status === "finished-away") {
        mini.state = "finished";
        mini.targetTs = savedMini.targetTs;
        card.classList.add("finished-card");
        mini.status.textContent = r.status === "finished-away"
          ? `「${mini.labelEl.value || "タイマー"}」は離れている間に終了しました`
          : `「${mini.labelEl.value || "タイマー"}」が終了しました`;
      }
      renderMini();
    };
    mini.startBtn.addEventListener("click", () => {
      if (mini.state === "running") {
        mini.pausedRemainingMs = Math.max(0, mini.targetTs - Date.now());
        mini.state = "paused"; renderMini(); saveAll();
      } else if (mini.state === "paused") {
        mini.state = "running";
        mini.targetTs = Date.now() + mini.pausedRemainingMs;
        renderMini(); saveAll();
      } else if (mini.state === "finished") {
        UI.stopAlarm(); UI.stopFlashScreen(); startMini(mini.durationMs);
      } else startMini();
    });
    $(".mini-reset", card).addEventListener("click", () => {
      mini.state = "idle";
      mini.durationMs = readMini() || 5 * 60 * 1000;
      card.classList.remove("finished-card");
      mini.status.textContent = "";
      UI.stopAlarm(); UI.stopFlashScreen();
      renderMini(); saveAll();
    });
    mini.labelEl.addEventListener("change", saveAll);
    [mini.minEl, mini.secEl].forEach((el) => el.addEventListener("input", () => {
      if (mini.state === "idle") { mini.durationMs = readMini(); renderMini(); }
    }));
    $(".mini-remove", card).addEventListener("click", () => {
      clearInterval(mini.timer);
      minis.splice(minis.indexOf(mini), 1);
      card.remove();
      multiNote.textContent = minis.length ? `${minis.length}個のタイマー` : "";
      saveAll();
    });
    renderMini();
    return mini;
  }
  $("#addTimerBtn").addEventListener("click", () => { addMini(); saveAll(); });

  /* ---------- restore: share link wins over saved running state ---------- */
  const shared = C.parseTimerShare(location.search);
  const savedRun = UI.loadState(RUN_KEY);
  const savedMinis = savedRun && Array.isArray(savedRun.minis) ? savedRun.minis : null;
  if (savedMinis && savedMinis.length) {
    savedMinis.slice(0, MAX_MULTI).forEach((m) => addMini(m).restore(m));
  } else {
    addMini(); addMini();
  }
  if (shared) {
    durationMs = shared.ms; writeInputs(shared.ms);
    if (shared.label) labelInput.value = shared.label;
    if (shared.sound) {
      const sel = $("#soundSelect");
      if (sel) { sel.value = shared.sound; sel.dispatchEvent(new Event("change")); }
    }
    if (shared.intervalSec > 0) {
      intervalToggle.checked = true;
      intervalMin.value = Math.floor(shared.intervalSec / 60);
      intervalSec.value = shared.intervalSec % 60;
    }
    if (shared.tick) tickToggle.checked = true;
    if (shared.flash === false) flashToggle.checked = false;
  } else if (savedRun) {
    const r = C.restoreCountdown(savedRun, Date.now());
    if (savedRun.durationMs) { durationMs = savedRun.durationMs; writeInputs(durationMs); }
    if (savedRun.label) labelInput.value = savedRun.label;
    intervalBeepsDone = savedRun.intervalBeepsDone || 0;
    if (r.status === "running") {
      state = "running";
      targetTs = savedRun.targetTs;
      tickTimer = setInterval(render, 100);
      finishTimer = setTimeout(finish, r.remainingMs);
      UI.announce("タイマーを再開しました");
    } else if (r.status === "paused") {
      state = "paused";
      pausedRemainingMs = r.remainingMs;
      UI.setTitle(`一時停止 ${C.formatClock(pausedRemainingMs)}`);
    } else if (r.status === "finished" || r.status === "finished-away") {
      state = "finished";
      targetTs = savedRun.targetTs;
      if (r.status === "finished-away") {
        awayNote = "離れている間にタイマーが終了しました";
      }
      tickTimer = setInterval(render, 250);
    }
  }
  renderHistory();
  render(); setButtons();
})();
