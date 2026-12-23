/* アラーム page: multiple alarms with weekday repeat, persisted on this
   device. Fire times are absolute timestamps derived from core math, so
   backgrounding cannot drift. A fire time that passed while the page was
   closed is shown honestly as missed instead of fake-ringing. */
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
  const listEl = $("#alarmList"), nextNote = $("#nextNote");
  const sound = UI.mountSoundControls($("#soundSettings"));
  const notify = UI.mountNotifyToggle($("#notifySettings"));
  UI.persistCheck(flashToggle, "taimeru-flash", true);

  const STORE_KEY = "taimeru-alarms";
  const saved = UI.loadState(STORE_KEY) || {};
  /* Old single-alarm version never persisted its alarm, so there is
     nothing to migrate; start from the saved list when present. */
  let alarms = C.sanitizeAlarms(saved.list || []);
  let editingId = null;
  let ringing = null; // {alarmId, label, targetTs, missed}
  let snoozeState = null; // {alarmId, label, targetTs, setAtTs}
  if (saved.snooze && saved.snooze.targetTs > Date.now()) {
    snoozeState = saved.snooze;
  } else if (saved.snooze && saved.snooze.targetTs) {
    ringing = { alarmId: saved.snooze.alarmId, label: saved.snooze.label || "",
      targetTs: saved.snooze.targetTs, missed: true };
  }
  /* Missed while away: an enabled alarm whose fire time fell between
     the last time this page was open and now. */
  if (!ringing && saved.lastSeen && Date.now() - saved.lastSeen < 12 * 3600 * 1000) {
    const due = C.nextEnabledAlarm(alarms, saved.lastSeen);
    if (due && due.fireTs <= Date.now()) {
      ringing = { alarmId: due.alarm.id, label: due.alarm.label,
        targetTs: due.fireTs, missed: true };
    }
  }

  function persist() {
    UI.saveState(STORE_KEY, {
      list: alarms, snooze: snoozeState, lastSeen: Date.now(),
    });
  }
  function clockText(ts) {
    const d = new Date(ts);
    return `${C.pad(d.getHours())}:${C.pad(d.getMinutes())}`;
  }
  function dayText(now, ts) {
    const a = new Date(now), b = new Date(ts);
    const sameDay = a.getFullYear() === b.getFullYear() &&
      a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
    if (sameDay) return "今日";
    const tom = new Date(a.getFullYear(), a.getMonth(), a.getDate() + 1);
    if (tom.getFullYear() === b.getFullYear() &&
        tom.getMonth() === b.getMonth() && tom.getDate() === b.getDate()) {
      return "明日";
    }
    return `${b.getMonth() + 1}月${b.getDate()}日（${"日月火水木金土"[b.getDay()]}）`;
  }
  const next = () => C.nextEnabledAlarm(alarms, Date.now());
  /* Armed next fire, kept across clock jumps/background throttling so
     checkDue can fire even if the tick lands after the fire time. */
  let armed = null;
  function rearm() {
    const upcoming = next();
    armed = upcoming
      ? { id: upcoming.alarm.id, label: upcoming.alarm.label, fireTs: upcoming.fireTs }
      : null;
  }

  let listSignature = "";
  function renderList() {
    /* Rebuild only when alarms or the calendar day change, so toggles
       and focus are not disturbed by the 250ms render tick. */
    const signature = JSON.stringify(alarms) + new Date().toDateString();
    if (signature === listSignature) return;
    listSignature = signature;
    listEl.innerHTML = "";
    if (!alarms.length) {
      const p = document.createElement("p");
      p.className = "empty-note";
      p.textContent = "登録されたアラームはありません";
      listEl.appendChild(p);
      return;
    }
    const now = Date.now();
    alarms.forEach((alarm) => {
      const [hh, mm] = alarm.time.split(":").map(Number);
      const fireTs = C.nextAlarmFire(now, hh, mm, alarm.days);
      const row = document.createElement("div");
      row.className = "alarm-row" + (alarm.enabled ? "" : " off");
      row.dataset.id = alarm.id;
      const time = document.createElement("span");
      time.className = "alarm-time";
      time.textContent = alarm.time;
      const meta = document.createElement("span");
      meta.className = "alarm-meta";
      meta.textContent = alarm.label || "アラーム";
      const small = document.createElement("small");
      small.textContent = `${C.alarmDaysLabel(alarm.days)}` +
        (alarm.enabled ? `・次は${dayText(now, fireTs)} ${alarm.time}` : "・オフ");
      meta.appendChild(small);
      const toggleLabel = document.createElement("label");
      toggleLabel.className = "check";
      const toggle = document.createElement("input");
      toggle.type = "checkbox";
      toggle.checked = alarm.enabled;
      toggle.className = "alarm-toggle";
      toggle.setAttribute("aria-label", `${alarm.time}のアラームを有効にする`);
      toggle.addEventListener("change", () => {
        alarm.enabled = toggle.checked;
        persist(); render();
      });
      toggleLabel.append(toggle, document.createTextNode("オン"));
      const editBtn = document.createElement("button");
      editBtn.type = "button";
      editBtn.className = "btn btn-small alarm-edit";
      editBtn.textContent = "編集";
      editBtn.addEventListener("click", () => startEdit(alarm));
      const delBtn = document.createElement("button");
      delBtn.type = "button";
      delBtn.className = "icon-btn alarm-delete";
      delBtn.textContent = "×";
      delBtn.setAttribute("aria-label", `${alarm.time}のアラームを削除`);
      delBtn.addEventListener("click", () => {
        alarms = alarms.filter((a) => a.id !== alarm.id);
        if (editingId === alarm.id) cancelEdit();
        persist(); render();
      });
      row.append(time, meta, toggleLabel, editBtn, delBtn);
      listEl.appendChild(row);
    });
  }

  function render() {
    const now = Date.now();
    const upcoming = next();
    if (ringing) {
      display.textContent = clockText(ringing.targetTs);
      display.classList.add("overtime");
      phaseEl.textContent = "アラームの時間です";
      sub.textContent = ringing.missed
        ? "離れている間にアラームの時刻になりました"
        : (ringing.label || "");
      barWrap.hidden = true;
    } else if (snoozeState) {
      const rem = Math.max(0, C.remainingMs(snoozeState.targetTs, now));
      display.textContent = C.formatClock(rem);
      display.classList.remove("overtime");
      phaseEl.textContent = "スヌーズ中";
      sub.textContent = `あと ${C.durationLabel(rem)} でまた鳴ります`;
      barWrap.hidden = false;
      bar.style.width = `${C.progress01(
        snoozeState.targetTs - snoozeState.setAtTs, snoozeState.targetTs, now) * 100}%`;
      UI.setTitle(`スヌーズ あと${C.formatClock(rem)}`);
    } else if (upcoming) {
      const rem = Math.max(0, C.remainingMs(upcoming.fireTs, now));
      display.textContent = C.formatClock(rem);
      display.classList.remove("overtime");
      phaseEl.textContent =
        `アラーム ${upcoming.alarm.time}${C.isTomorrow(now, upcoming.fireTs) ? "（明日）" : ""}`;
      sub.textContent = upcoming.alarm.label
        ? `「${upcoming.alarm.label}」まであと ${C.durationLabel(rem)}`
        : `あと ${C.durationLabel(rem)}`;
      barWrap.hidden = true;
      UI.setTitle(`アラーム ${upcoming.alarm.time}（あと ${C.formatClock(rem)}）`);
    } else {
      display.textContent = clockText(now);
      display.classList.remove("overtime");
      phaseEl.textContent = "現在時刻";
      sub.textContent = "アラームはセットされていません";
      barWrap.hidden = true;
    }
    nextNote.textContent = upcoming && !ringing
      ? `次のアラーム：${dayText(now, upcoming.fireTs)} ${upcoming.alarm.time}` +
        `（${C.alarmDaysLabel(upcoming.alarm.days)}）`
      : "";
    setBtn.textContent = editingId ? "アラームを保存" : "アラームを追加";
    cancelBtn.hidden = !(snoozeState || (upcoming && !ringing));
    cancelBtn.textContent = snoozeState
      ? "スヌーズを取り消す" : "次のアラームを取り消す";
    stopBtn.hidden = !ringing;
    snoozeBox.hidden = !ringing;
    if (!ringing && !snoozeState) rearm();
    renderList();
  }

  function ring(alarmId, label, targetTs) {
    ringing = { alarmId, label: label || "", targetTs, missed: false };
    snoozeState = null;
    const s = sound.get();
    UI.startAlarm(s.sound, s.volume, s.repeat, { fade: s.fade });
    if (flashToggle.checked || s.sound === "none") UI.flashScreen();
    UI.announceFinish(label ? `「${label}」のアラームの時間です` : "アラームの時間です");
    if (notify.get()) UI.notify(label || "アラーム", "アラームの時間です");
    UI.flashTitle("アラーム");
    UI.releaseWakeLock();
    persist(); render();
  }

  function checkDue() {
    const now = Date.now();
    if (ringing) return;
    if (snoozeState && now >= snoozeState.targetTs) {
      ring(snoozeState.alarmId, snoozeState.label, snoozeState.targetTs);
      return;
    }
    if (!snoozeState && armed && now >= armed.fireTs) {
      const due = armed;
      armed = null;
      ring(due.id, due.label, due.fireTs);
    }
  }

  function selectedDays() {
    return UI.$$(".weekday-check")
      .filter((el) => el.checked).map((el) => Number(el.value));
  }
  function startEdit(alarm) {
    editingId = alarm.id;
    timeInput.value = alarm.time;
    labelInput.value = alarm.label;
    UI.$$(".weekday-check").forEach((el) => {
      el.checked = alarm.days.includes(Number(el.value));
    });
    render();
    timeInput.focus();
  }
  function cancelEdit() {
    editingId = null;
    UI.$$(".weekday-check").forEach((el) => { el.checked = false; });
  }
  function addOrSave() {
    const time = timeInput.value || "07:00";
    const data = {
      time, label: labelInput.value.trim().slice(0, 30),
      days: selectedDays(), enabled: true,
    };
    if (editingId) {
      const alarm = alarms.find((a) => a.id === editingId);
      if (alarm) Object.assign(alarm, data);
      cancelEdit();
      UI.toast("アラームを保存しました");
    } else {
      if (alarms.length >= 20) { UI.toast("アラームは最大20件までです"); return; }
      alarms.push({ id: `a${Date.now().toString(36)}`, ...data });
      UI.toast(`${time}にアラームを追加しました`);
      /* Clear label/weekdays so the next alarm does not inherit them. */
      labelInput.value = "";
      UI.$$(".weekday-check").forEach((el) => { el.checked = false; });
    }
    alarms = C.sanitizeAlarms(alarms);
    persist();
    if (wakeToggle.checked) UI.requestWakeLock();
    render();
  }
  function snooze(minutes, seconds) {
    if (!ringing) return;
    UI.stopAlarm(); UI.stopFlashScreen(); UI.resetTitle();
    const now = Date.now();
    snoozeState = {
      alarmId: ringing.alarmId, label: ringing.label,
      targetTs: C.snoozeTarget(now, minutes, seconds), setAtTs: now,
    };
    ringing = null;
    if (wakeToggle.checked) UI.requestWakeLock();
    persist(); render();
  }
  function stopRinging() {
    UI.stopAlarm(); UI.stopFlashScreen(); UI.resetTitle();
    if (ringing) {
      const alarm = alarms.find((a) => a.id === ringing.alarmId);
      /* One-time alarms switch themselves off after ringing. */
      if (alarm && !alarm.days.length) alarm.enabled = false;
    }
    ringing = null;
    persist(); render();
  }
  function cancelNext() {
    if (snoozeState) {
      snoozeState = null;
      UI.resetTitle();
      persist(); render();
      return;
    }
    const upcoming = next();
    if (upcoming) {
      const alarm = alarms.find((a) => a.id === upcoming.alarm.id);
      if (alarm) alarm.enabled = false;
      UI.resetTitle();
      persist(); render();
    }
  }

  setBtn.addEventListener("click", addOrSave);
  cancelBtn.addEventListener("click", cancelNext);
  stopBtn.addEventListener("click", stopRinging);
  $("#fullscreenBtn").addEventListener("click", () => UI.toggleFullscreen($("#alarmCard")));
  $("#bigBtn").addEventListener("click", (e) => UI.toggleBig($("#alarmCard"), e.currentTarget));
  UI.$$(".snooze-preset").forEach((btn) => btn.addEventListener("click", () =>
    snooze(Number(btn.dataset.min), 0)));
  $("#snoozeBtn").addEventListener("click", () =>
    snooze($("#snoozeMin").value, $("#snoozeSec").value));
  wakeToggle.addEventListener("change", () => {
    if (wakeToggle.checked && (next() || snoozeState)) UI.requestWakeLock();
    if (!wakeToggle.checked) UI.releaseWakeLock();
  });
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") {
      checkDue(); render();
      if ((next() || snoozeState) && wakeToggle.checked) UI.requestWakeLock();
    } else {
      persist(); /* lastSeen for missed-alarm detection */
    }
  });
  window.addEventListener("beforeunload", persist);
  UI.onShortcut({ f: () => UI.toggleFullscreen($("#alarmCard")) });

  if (ringing && ringing.missed) {
    UI.announce("離れている間にアラームの時刻になりました");
  }
  persist();
  setInterval(() => { checkDue(); render(); }, 250);
  render();
})();
