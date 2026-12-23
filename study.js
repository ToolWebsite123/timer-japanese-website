/* 勉強・試験タイマー: silent-first exam/study timer with hide-countdown,
   last-5-minutes warning colour, reload restore and a printable log. */
(function () {
  "use strict";
  const C = window.TimerCore;
  const UI = window.TimerUI;
  const $ = UI.$;

  const PRESETS = [
    ["試験 60分", 60], ["試験 50分", 50], ["勉強 25分", 25],
    ["勉強 50分", 50], ["暗記 15分", 15], ["休憩 10分", 10],
  ];
  const RUN_KEY = "taimeru-run-study";
  const LOG_KEY = "taimeru-study-log";
  const display = $("#display"), sub = $("#subDisplay"), phaseEl = $("#phaseLabel");
  const bar = $("#progressBar");
  const startBtn = $("#startPauseBtn"), stopBtn = $("#stopAlarmBtn");
  const hideToggle = $("#hideToggle"), soundToggle = $("#soundToggle");
  const flashToggle = $("#flashToggle"), wakeToggle = $("#wakeLockToggle");
  const subjectInput = $("#subjectInput");
  const sound = UI.mountSoundControls($("#soundSettings"));
  const notify = UI.mountNotifyToggle($("#notifySettings"));
  UI.persistCheck(flashToggle, "taimeru-flash", true);
  UI.persistCheck(hideToggle, "taimeru-study-hide", false);
  /* silent-first: sound toggle defaults OFF on this page */
  UI.persistCheck(soundToggle, "taimeru-study-sound", false);

  let state = "idle"; /* idle | running | paused | finished */
  let durationMs = 50 * 60000, targetTs = 0, pausedRemainingMs = 0;
  let awayNote = "", loggedThisRun = false;

  function saveRun() {
    UI.saveState(RUN_KEY, { state, durationMs, targetTs, pausedRemainingMs,
      subject: subjectInput.value.trim() });
  }
  function inputMs() {
    return C.hmsToMs($("#inH").value, $("#inM").value, $("#inS").value);
  }
  function setInputs(ms) {
    const { h, m, s } = C.msToHms(ms);
    $("#inH").value = h; $("#inM").value = m; $("#inS").value = s;
  }
  function remaining() {
    if (state === "running") return Math.max(0, targetTs - Date.now());
    if (state === "paused") return pausedRemainingMs;
    if (state === "finished") return 0;
    return durationMs;
  }

  function render() {
    const now = Date.now();
    if (state === "running" && targetTs <= now) { finish(); return; }
    const rem = remaining();
    const elapsed = Math.max(0, durationMs - rem);
    if (state === "finished") {
      display.textContent = hideToggle.checked ? "終了" :
        `+${C.formatClock(now - targetTs, { ceil: false })}`;
      display.classList.add("overtime");
      phaseEl.textContent = awayNote || "時間になりました";
    } else if (hideToggle.checked && (state === "running" || state === "paused")) {
      display.textContent = "集中中";
      display.classList.remove("overtime", "warning");
      phaseEl.textContent = subjectInput.value.trim() || "勉強中";
    } else {
      display.textContent = C.formatClock(rem);
      display.classList.remove("overtime");
      display.classList.toggle("warning",
        state === "running" && rem <= 5 * 60000 && rem > 0);
      phaseEl.textContent = state === "running"
        ? (rem <= 5 * 60000 ? "残り5分以内です" : "勉強中")
        : state === "paused" ? "一時停止中" : "時間を選んでください";
    }
    sub.textContent = (state === "running" || state === "paused")
      ? `経過 ${C.formatClock(elapsed, { ceil: false })}` +
        (subjectInput.value.trim() ? `／${subjectInput.value.trim()}` : "")
      : "";
    bar.style.width = `${C.progress01(durationMs, now + rem, now) * 100}%`;
    startBtn.textContent = state === "running" ? "一時停止"
      : state === "paused" ? "再開" : "スタート";
    stopBtn.hidden = state !== "finished";
    $("#studyCard").classList.toggle("finished-card", state === "finished");
    if (state === "running") UI.setTitle(`勉強 ${C.formatClock(rem)}`);
  }

  function start() {
    if (state === "paused") {
      targetTs = Date.now() + pausedRemainingMs;
      state = "running";
    } else {
      durationMs = inputMs();
      if (durationMs < 1000) { UI.toast("時間を入力してください"); return; }
      targetTs = Date.now() + durationMs;
      state = "running";
      awayNote = ""; loggedThisRun = false;
    }
    UI.stopAlarm(); UI.stopFlashScreen();
    if (wakeToggle.checked) UI.requestWakeLock();
    saveRun(); render();
  }
  function pause() {
    pausedRemainingMs = Math.max(0, targetTs - Date.now());
    state = "paused";
    UI.releaseWakeLock();
    saveRun(); render();
  }
  function reset() {
    state = "idle"; awayNote = "";
    UI.stopAlarm(); UI.stopFlashScreen(); UI.resetTitle();
    UI.releaseWakeLock(); UI.clearState(RUN_KEY);
    render();
  }
  function finish() {
    if (state !== "running") return;
    state = "finished";
    if (soundToggle.checked) {
      const s = sound.get();
      UI.startAlarm(s.sound, s.volume, s.repeat, { fade: s.fade });
    }
    if (flashToggle.checked || !soundToggle.checked) UI.flashScreen();
    UI.announceFinish("勉強の時間になりました");
    if (notify.get()) UI.notify("勉強・試験タイマー", "時間になりました");
    UI.flashTitle("時間になりました");
    UI.releaseWakeLock();
    if (!loggedThisRun && durationMs >= 60000) {
      addLog(subjectInput.value.trim() || "勉強",
        Math.round(durationMs / 60000), true);
      loggedThisRun = true;
    }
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
  const presetWrap = $("#studyPresets");
  PRESETS.forEach(([label, min]) => {
    const btn = document.createElement("button");
    btn.type = "button"; btn.className = "chip study-preset";
    btn.textContent = label;
    btn.addEventListener("click", () => {
      setInputs(min * 60000);
      state = "idle";
      start();
    });
    presetWrap.appendChild(btn);
  });
  [hideToggle, soundToggle].forEach((el) =>
    el.addEventListener("change", render));
  $("#fullscreenBtn").addEventListener("click", () =>
    UI.toggleFullscreen($("#studyCard")));
  $("#bigBtn").addEventListener("click", (e) =>
    UI.toggleBig($("#studyCard"), e.currentTarget));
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
    f: () => UI.toggleFullscreen($("#studyCard")),
  });

  /* ---------- printable study log ---------- */
  function loadLog() {
    const list = UI.loadState(LOG_KEY);
    return Array.isArray(list) ? list.slice(0, 200) : [];
  }
  function addLog(subject, minutes, auto) {
    const list = loadLog();
    list.unshift({
      date: new Date().toISOString().slice(0, 10),
      subject: String(subject || "勉強").slice(0, 40),
      minutes: C.clampInt(minutes, 1, 999),
    });
    UI.saveState(LOG_KEY, list.slice(0, 200));
    renderLog();
    if (!auto) UI.toast("学習記録を追加しました");
  }
  function renderLog() {
    const list = loadLog();
    const wrap = $("#logWrap");
    $("#logEmpty").hidden = list.length > 0;
    if (!list.length) { wrap.innerHTML = ""; $("#logTotal").textContent = ""; return; }
    const table = document.createElement("table");
    table.className = "log-table";
    table.innerHTML = "<thead><tr><th>日付</th><th>科目</th><th>時間</th><th></th></tr></thead>";
    const tbody = document.createElement("tbody");
    list.forEach((entry, i) => {
      const tr = document.createElement("tr");
      const tdDate = document.createElement("td"); tdDate.textContent = entry.date;
      const tdSub = document.createElement("td"); tdSub.textContent = entry.subject;
      const tdMin = document.createElement("td"); tdMin.textContent = `${entry.minutes}分`;
      const tdDel = document.createElement("td");
      const del = document.createElement("button");
      del.type = "button"; del.className = "icon-btn log-delete";
      del.textContent = "削除"; del.style.minWidth = "64px";
      del.setAttribute("aria-label", `${entry.subject}の記録を削除`);
      del.addEventListener("click", () => {
        const next = loadLog(); next.splice(i, 1);
        UI.saveState(LOG_KEY, next); renderLog();
      });
      tdDel.appendChild(del);
      tr.append(tdDate, tdSub, tdMin, tdDel);
      tbody.appendChild(tr);
    });
    table.appendChild(tbody);
    wrap.innerHTML = "";
    wrap.appendChild(table);
    const total = list.reduce((a, e) => a + (Number(e.minutes) || 0), 0);
    $("#logTotal").textContent =
      `合計 ${list.length}回・${Math.floor(total / 60)}時間${total % 60}分`;
  }
  $("#addLogBtn").addEventListener("click", () => {
    addLog($("#logSubject").value.trim() || "勉強", $("#logMinutes").value, false);
  });
  $("#printLogBtn").addEventListener("click", () => window.print());

  /* restore running state */
  const saved = UI.loadState(RUN_KEY);
  if (saved && saved.state && saved.state !== "idle") {
    durationMs = Math.max(1000, Number(saved.durationMs) || durationMs);
    targetTs = Number(saved.targetTs) || 0;
    pausedRemainingMs = Number(saved.pausedRemainingMs) || 0;
    if (saved.subject) subjectInput.value = saved.subject;
    setInputs(durationMs);
    if (saved.state === "running" && targetTs <= Date.now()) {
      state = "finished";
      awayNote = "離れている間に時間になりました";
    } else {
      state = saved.state;
      if (state === "running") UI.announce("勉強タイマーを再開しました");
    }
  }
  renderLog();
  render();
  setInterval(render, 250);
})();
