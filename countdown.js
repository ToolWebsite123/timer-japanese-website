/* カウントダウンタイマー: countdown to a target date/time.
   Remaining time is always target - now, so backgrounding cannot drift.
   Shareable via ?to=<ISO>&label=<name>. */
(function () {
  "use strict";
  const C = window.TimerCore;
  const UI = window.TimerUI;
  const $ = UI.$;

  const display = $("#display"), sub = $("#subDisplay"), phaseEl = $("#phaseLabel");
  const bar = $("#progressBar"), barWrap = $("#progressWrap");
  const targetInput = $("#targetInput"), labelInput = $("#countdownLabel");
  const startBtn = $("#startBtn"), cancelBtn = $("#cancelBtn"), stopBtn = $("#stopAlarmBtn");
  const wakeToggle = $("#wakeLockToggle"), flashToggle = $("#flashToggle");
  const sound = UI.mountSoundControls($("#soundSettings"));
  const notify = UI.mountNotifyToggle($("#notifySettings"));
  UI.persistCheck(flashToggle, "taimeru-flash", true);

  let state = "idle"; // idle | running | finished
  let targetTs = 0, setAtTs = 0;
  let awayNote = "";
  const RUN_KEY = "taimeru-run-countdown";
  function saveRun() {
    UI.saveState(RUN_KEY, { state, targetTs, setAtTs, label: label() });
  }

  const label = () => labelInput.value.trim();
  function toLocalInputValue(ts) {
    const d = new Date(ts);
    return `${d.getFullYear()}-${C.pad(d.getMonth() + 1)}-${C.pad(d.getDate())}` +
      `T${C.pad(d.getHours())}:${C.pad(d.getMinutes())}`;
  }
  function targetText(ts) {
    const d = new Date(ts);
    return `${d.getFullYear()}年${d.getMonth() + 1}月${d.getDate()}日 ` +
      `${C.pad(d.getHours())}:${C.pad(d.getMinutes())}`;
  }
  function partsText(p) {
    return `${p.days}日 ${C.pad(p.h)}:${C.pad(p.m)}:${C.pad(p.s)}`;
  }

  function render() {
    const now = Date.now();
    if (state === "running") {
      const p = C.countdownParts(targetTs, now);
      if (p.totalMs <= 0) { finish(); return; }
      display.textContent = partsText(p);
      display.classList.remove("overtime");
      phaseEl.textContent = label() ? `「${label()}」まで` : "目標まで";
      sub.textContent = `目標：${targetText(targetTs)}`;
      barWrap.hidden = false;
      bar.style.width = `${C.progress01(targetTs - setAtTs, targetTs, now) * 100}%`;
      UI.setTitle(`${label() ? label() + " " : ""}あと${partsText(p)}`);
    } else if (state === "finished") {
      const p = C.countdownParts(targetTs, now);
      display.textContent = `+${partsText(p)}`;
      display.classList.add("overtime");
      phaseEl.textContent = label() ? `「${label()}」の日時になりました` : "目標の日時になりました";
      sub.textContent = awayNote || `目標：${targetText(targetTs)}`;
      barWrap.hidden = false;
      bar.style.width = "100%";
    } else {
      display.textContent = "--日 --:--:--";
      display.classList.remove("overtime");
      phaseEl.textContent = "日時を選んでください";
      sub.textContent = "";
      barWrap.hidden = true;
    }
    startBtn.hidden = state === "running";
    startBtn.textContent = state === "finished" ? "もう一度セット" : "カウントダウン開始";
    cancelBtn.hidden = state !== "running";
    stopBtn.hidden = state !== "finished";
    $("#countdownCard").classList.toggle("finished-card", state === "finished");
  }

  function start(ts) {
    targetTs = ts != null ? ts : new Date(targetInput.value).getTime();
    if (!Number.isFinite(targetTs)) {
      UI.toast("日時を選んでください");
      return;
    }
    UI.stopAlarm(); UI.stopFlashScreen();
    setAtTs = Date.now();
    if (targetTs <= setAtTs) {
      state = "finished";
      render();
      UI.toast("その日時はすでに過ぎています");
      return;
    }
    state = "running";
    awayNote = "";
    const q = new URLSearchParams({ to: new Date(targetTs).toISOString() });
    if (label()) q.set("label", label());
    history.replaceState(null, "", `?${q.toString()}`);
    if (wakeToggle.checked) UI.requestWakeLock();
    render(); saveRun();
  }
  function finish() {
    if (state !== "running") return;
    state = "finished";
    const s = sound.get();
    UI.startAlarm(s.sound, s.volume, s.repeat, { fade: s.fade });
    if (flashToggle.checked || s.sound === "none") UI.flashScreen();
    UI.announceFinish(label() ? `「${label()}」の日時になりました` : "目標の日時になりました");
    if (notify.get()) UI.notify(label() || "カウントダウン", "目標の日時になりました");
    UI.flashTitle("カウントダウン終了");
    UI.releaseWakeLock();
    render(); saveRun();
  }
  function cancel() {
    UI.stopAlarm(); UI.stopFlashScreen();
    state = "idle";
    awayNote = "";
    UI.resetTitle();
    UI.releaseWakeLock();
    UI.clearState(RUN_KEY);
    render();
  }

  startBtn.addEventListener("click", () => {
    if (state === "finished") { cancel(); return; }
    start();
  });
  cancelBtn.addEventListener("click", cancel);
  stopBtn.addEventListener("click", () => {
    UI.stopAlarm(); UI.stopFlashScreen(); UI.resetTitle(); stopBtn.hidden = true;
  });
  UI.$$(".quick-target").forEach((btn) => btn.addEventListener("click", () => {
    const now = new Date();
    let ts;
    if (btn.dataset.quick === "tomorrow") {
      ts = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1).getTime();
    } else if (btn.dataset.quick === "nextMonth") {
      ts = new Date(now.getFullYear(), now.getMonth() + 1, 1).getTime();
    } else {
      ts = new Date(now.getFullYear() + 1, 0, 1).getTime();
    }
    targetInput.value = toLocalInputValue(ts);
    start(ts);
  }));
  function shareUrl() {
    const ts = state === "idle"
      ? new Date(targetInput.value).getTime() : targetTs;
    if (!Number.isFinite(ts)) return null;
    const q = new URLSearchParams({ to: new Date(ts).toISOString() });
    if (label()) q.set("label", label());
    return `${location.origin}${location.pathname}?${q.toString()}`;
  }
  function syncLineShare() {
    const url = shareUrl();
    const btn = $("#lineShareBtn");
    if (!btn) return;
    if (!url) { btn.href = "#"; return; }
    const text = label() ? `「${label()}」までカウントダウン中` : "カウントダウン中";
    btn.href = "https://line.me/R/share?text=" +
      encodeURIComponent(`${text}\n${url}`);
  }
  $("#shareBtn").addEventListener("click", async () => {
    const url = shareUrl();
    if (!url) { UI.toast("先に日時を選んでください"); return; }
    try {
      await navigator.clipboard.writeText(url);
      UI.toast("リンクをコピーしました");
    } catch (e) { UI.toast(url); }
  });
  $("#qrBtn").addEventListener("click", () => {
    const url = shareUrl();
    if (!url) { UI.toast("先に日時を選んでください"); return; }
    const wrap = $("#qrWrap");
    if (!wrap.hidden) { wrap.hidden = true; return; }
    const qr = window.TimerQR && window.TimerQR.makeMatrix(url);
    if (!qr) { UI.toast("リンクが長すぎてQRにできません。名前を短くしてください"); return; }
    const canvas = $("#qrCanvas");
    const quiet = 4, scale = Math.floor(canvas.width / (qr.size + quiet * 2));
    const dim = (qr.size + quiet * 2) * scale;
    canvas.width = dim; canvas.height = dim;
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "#FFFFFF"; ctx.fillRect(0, 0, dim, dim);
    ctx.fillStyle = "#000000";
    qr.modules.forEach((row, r) => row.forEach((dark, c) => {
      if (dark) ctx.fillRect((c + quiet) * scale, (r + quiet) * scale, scale, scale);
    }));
    wrap.hidden = false;
    UI.announce("QRコードを表示しました");
  });
  UI.$$(".template-target").forEach((btn) => btn.addEventListener("click", () => {
    const tpl = C.countdownTemplate(btn.dataset.template, Date.now());
    if (!tpl) return;
    targetInput.value = toLocalInputValue(tpl.targetTs);
    labelInput.value = tpl.label;
    start(tpl.targetTs);
    syncLineShare();
  }));
  [targetInput, labelInput].forEach((el) =>
    el.addEventListener("input", syncLineShare));
  $("#fullscreenBtn").addEventListener("click", () => UI.toggleFullscreen($("#countdownCard")));
  $("#bigBtn").addEventListener("click", (e) => UI.toggleBig($("#countdownCard"), e.currentTarget));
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
  UI.onShortcut({ f: () => UI.toggleFullscreen($("#countdownCard")) });

  /* default target: tomorrow 00:00; restore shared ?to= if present */
  const tomorrow = new Date();
  tomorrow.setDate(tomorrow.getDate() + 1);
  tomorrow.setHours(0, 0, 0, 0);
  targetInput.value = toLocalInputValue(tomorrow.getTime());
  const shared = C.parseTargetParam(location.search);
  if (shared) {
    targetInput.value = toLocalInputValue(shared.targetTs);
    if (shared.label) labelInput.value = shared.label;
    start(shared.targetTs);
  } else {
    /* restore saved countdown after reload */
    const savedRun = UI.loadState(RUN_KEY);
    if (savedRun && savedRun.targetTs &&
        (savedRun.state === "running" || savedRun.state === "finished")) {
      targetTs = savedRun.targetTs;
      setAtTs = savedRun.setAtTs || Date.now();
      if (savedRun.label) labelInput.value = savedRun.label;
      targetInput.value = toLocalInputValue(targetTs);
      if (savedRun.state === "running" && targetTs <= Date.now()) {
        state = "finished";
        awayNote = "離れている間に目標の日時になりました";
      } else {
        state = savedRun.state;
        if (state === "running") UI.announce("カウントダウンを再開しました");
      }
    }
    render();
  }
  syncLineShare();
  setInterval(render, 250);
})();
