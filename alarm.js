/* アラーム page. Target is an absolute timestamp; the countdown and the
   fire timeout are both derived from it, so backgrounding cannot drift. */
(function () {
  "use strict";
  const C = window.TimerCore;
  const UI = window.TimerUI;
  const $ = UI.$;

  const display = $("#display"), sub = $("#subDisplay"), phaseEl = $("#phaseLabel");
  const bar = $("#progressBar"), barWrap = $("#progressWrap");
  const timeInput = $("#alarmTime"), labelInput = $("#alarmLabel");
  const setBtn = $("#setBtn"), cancelBtn = $("#cancelBtn"), stopBtn = $("#stopAlarmBtn");
  const wakeToggle = $("#wakeLockToggle");
  const flashToggle = $("#flashToggle");
  const snoozeBox = $("#snoozeBox");
  const sound = UI.mountSoundControls($("#soundSettings"));
  const notify = UI.mountNotifyToggle($("#notifySettings"));
  UI.persistCheck(flashToggle, "taimeru-flash", true);

  let state = "idle"; // idle | set | ringing | snoozing
  let targetTs = 0, setAtTs = 0;
  let fireTimer = null;

  function clockText(ts) {
    const d = new Date(ts);
    return `${C.pad(d.getHours())}:${C.pad(d.getMinutes())}`;
  }

  function render() {
    const now = Date.now();
    if (state === "set") {
      const rem = Math.max(0, C.remainingMs(targetTs, now));
      display.textContent = C.formatClock(rem);
      phaseEl.textContent = `アラーム ${clockText(targetTs)}${C.isTomorrow(now, targetTs) ? "（明日）" : ""}`;
      sub.textContent = labelInput.value
        ? `「${labelInput.value}」まであと ${C.durationLabel(rem)}`
        : `あと ${C.durationLabel(rem)}`;
      barWrap.hidden = false;
      bar.style.width = `${C.progress01(targetTs - setAtTs, targetTs, now) * 100}%`;
      UI.setTitle(`アラーム ${clockText(targetTs)}（あと ${C.formatClock(rem)}）`);
    } else if (state === "snoozing") {
      const rem = Math.max(0, C.remainingMs(targetTs, now));
      display.textContent = C.formatClock(rem);
      display.classList.remove("overtime");
      phaseEl.textContent = "スヌーズ中";
      sub.textContent = `あと ${C.durationLabel(rem)} でまた鳴ります`;
      barWrap.hidden = false;
      bar.style.width = `${C.progress01(targetTs - setAtTs, targetTs, now) * 100}%`;
      UI.setTitle(`スヌーズ あと${C.formatClock(rem)}`);
    } else if (state === "ringing") {
      display.textContent = clockText(targetTs);
      display.classList.add("overtime");
      phaseEl.textContent = "アラームの時間です";
      sub.textContent = labelInput.value || "";
    } else {
      display.textContent = clockText(now);
      display.classList.remove("overtime");
      phaseEl.textContent = "現在時刻";
      sub.textContent = "アラームはセットされていません";
      barWrap.hidden = true;
    }
  }

  function setButtons() {
    setBtn.hidden = state !== "idle";
    cancelBtn.hidden = state !== "set" && state !== "snoozing";
    stopBtn.hidden = state !== "ringing";
    snoozeBox.hidden = state !== "ringing";
    timeInput.disabled = state !== "idle";
    labelInput.disabled = state !== "idle";
  }

  function setAlarm() {
    const [hh, mm] = (timeInput.value || "07:00").split(":").map(Number);
    const now = Date.now();
    targetTs = C.alarmTarget(now, hh, mm);
    setAtTs = now;
    state = "set";
    display.classList.remove("overtime");
    fireTimer = setTimeout(fire, targetTs - now);
    if (wakeToggle.checked) UI.requestWakeLock();
    render(); setButtons();
  }

  function fire() {
    if (state !== "set" && state !== "snoozing") return;
    state = "ringing";
    const s = sound.get();
    UI.startAlarm(s.sound, s.volume, s.repeat);
    if (flashToggle.checked || s.sound === "none") UI.flashScreen();
    if (notify.get()) UI.notify(labelInput.value || "アラーム", "アラームの時間です");
    UI.flashTitle("アラーム");
    UI.releaseWakeLock();
    render(); setButtons();
  }

  function snooze(minutes, seconds) {
    if (state !== "ringing") return;
    UI.stopAlarm(); UI.stopFlashScreen();
    const now = Date.now();
    targetTs = C.snoozeTarget(now, minutes, seconds);
    setAtTs = now;
    state = "snoozing";
    if (fireTimer) clearTimeout(fireTimer);
    fireTimer = setTimeout(fire, targetTs - now);
    if (wakeToggle.checked) UI.requestWakeLock();
    render(); setButtons();
  }
  function cancel() {
    UI.stopAlarm(); UI.stopFlashScreen();
    if (fireTimer) clearTimeout(fireTimer);
    fireTimer = null;
    state = "idle";
    UI.resetTitle();
    UI.releaseWakeLock();
    render(); setButtons();
  }

  function stopRinging() {
    UI.stopAlarm(); UI.stopFlashScreen();
    UI.resetTitle();
    state = "idle";
    display.classList.remove("overtime");
    render(); setButtons();
  }

  setBtn.addEventListener("click", setAlarm);
  cancelBtn.addEventListener("click", cancel);
  stopBtn.addEventListener("click", stopRinging);
  $("#fullscreenBtn").addEventListener("click", () => UI.toggleFullscreen($("#alarmCard")));
  $("#bigBtn").addEventListener("click", (e) => UI.toggleBig($("#alarmCard"), e.currentTarget));
  UI.$$(".snooze-preset").forEach((btn) => btn.addEventListener("click", () =>
    snooze(Number(btn.dataset.min), 0)));
  $("#snoozeBtn").addEventListener("click", () =>
    snooze($("#snoozeMin").value, $("#snoozeSec").value));
  wakeToggle.addEventListener("change", () => {
    if (wakeToggle.checked && (state === "set" || state === "snoozing")) UI.requestWakeLock();
    if (!wakeToggle.checked) UI.releaseWakeLock();
  });
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") {
      render();
      if ((state === "set" || state === "snoozing") && Date.now() >= targetTs) fire();
      if ((state === "set" || state === "snoozing") && wakeToggle.checked) UI.requestWakeLock();
    }
  });
  UI.onShortcut({ f: () => UI.toggleFullscreen($("#alarmCard")) });

  setInterval(render, 250);
  render(); setButtons();
})();
