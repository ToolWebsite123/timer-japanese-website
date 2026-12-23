/* メトロノーム: lookahead WebAudio scheduling so beats stay accurate
   even when the tab's timers are throttled; visual beat dots for
   silent practice; tap tempo. */
(function () {
  "use strict";
  const C = window.TimerCore;
  const UI = window.TimerUI;
  const $ = UI.$;

  const display = $("#display"), phaseEl = $("#phaseLabel");
  const startBtn = $("#startStopBtn"), tapBtn = $("#tapBtn");
  const bpmRange = $("#bpmRange"), bpmInput = $("#bpmInput");
  const beatsSelect = $("#beatsSelect"), volumeRange = $("#volumeRange");
  const soundToggle = $("#soundToggle"), accentToggle = $("#accentToggle");
  const wakeToggle = $("#wakeLockToggle");
  UI.persistCheck(soundToggle, "taimeru-metro-sound", true);
  UI.persistCheck(accentToggle, "taimeru-metro-accent", true);

  const TEMPO_NAMES = [
    [40, "Grave"], [60, "Largo"], [76, "Adagio"], [108, "Andante"],
    [120, "Moderato"], [156, "Allegro"], [176, "Vivace"], [241, "Presto"],
  ];
  function tempoName(bpm) {
    for (const [limit, name] of TEMPO_NAMES) if (bpm < limit) return name;
    return "Presto";
  }

  let bpm = C.clampInt(localStorage.getItem("taimeru-metro-bpm") || 120, 30, 240);
  let running = false;
  let audioCtx = null, schedulerTimer = null;
  let nextBeatTime = 0, beatCount = 0;
  const scheduledVisuals = [];

  function beatsPerBar() { return C.clampInt(beatsSelect.value, 2, 6); }
  function renderDots(activeBeat) {
    const row = $("#beatRow");
    const n = beatsPerBar();
    if (row.children.length !== n) {
      row.innerHTML = "";
      for (let i = 0; i < n; i++) {
        const dot = document.createElement("span");
        dot.className = "beat-dot";
        row.appendChild(dot);
      }
    }
    Array.from(row.children).forEach((dot, i) => {
      dot.classList.toggle("on", i === activeBeat && i !== 0);
      dot.classList.toggle("accent-on", i === activeBeat && i === 0);
    });
  }
  function syncBpmUI() {
    bpmRange.value = bpm;
    bpmInput.value = bpm;
    display.textContent = String(bpm);
    $("#tempoName").textContent = tempoName(bpm);
    localStorage.setItem("taimeru-metro-bpm", String(bpm));
  }
  function setBpm(value) {
    bpm = C.clampInt(value, 30, 240);
    syncBpmUI();
  }

  function clickAt(time, accent) {
    if (!soundToggle.checked) return;
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    osc.type = "sine";
    osc.frequency.value = accent ? 1568 : 1046;
    const vol = (Number(volumeRange.value) / 100) * (accent ? 0.5 : 0.32);
    gain.gain.setValueAtTime(0.0001, time);
    gain.gain.exponentialRampToValueAtTime(Math.max(0.001, vol), time + 0.005);
    gain.gain.exponentialRampToValueAtTime(0.0001, time + 0.09);
    osc.connect(gain).connect(audioCtx.destination);
    osc.start(time);
    osc.stop(time + 0.12);
  }
  function scheduler() {
    while (nextBeatTime < audioCtx.currentTime + 0.12) {
      const beatInBar = beatCount % beatsPerBar();
      const accent = accentToggle.checked && beatInBar === 0;
      clickAt(nextBeatTime, accent);
      const delayMs = Math.max(0, (nextBeatTime - audioCtx.currentTime) * 1000);
      const visual = setTimeout(() => {
        if (running) renderDots(beatInBar);
      }, delayMs);
      scheduledVisuals.push(visual);
      beatCount += 1;
      nextBeatTime += 60 / bpm;
    }
  }
  function start() {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) { UI.toast("このブラウザは音に未対応です"); return; }
    if (!audioCtx) audioCtx = new AC();
    if (audioCtx.state === "suspended") audioCtx.resume();
    running = true;
    beatCount = 0;
    nextBeatTime = audioCtx.currentTime + 0.06;
    schedulerTimer = setInterval(scheduler, 25);
    scheduler();
    startBtn.textContent = "停止";
    phaseEl.textContent = `${bpm} BPMで再生中`;
    if (wakeToggle.checked) UI.requestWakeLock();
    UI.announce(`メトロノームを開始しました。${bpm} BPM`);
  }
  function stop() {
    running = false;
    if (schedulerTimer) { clearInterval(schedulerTimer); schedulerTimer = null; }
    scheduledVisuals.forEach(clearTimeout);
    scheduledVisuals.length = 0;
    renderDots(-1);
    startBtn.textContent = "スタート";
    phaseEl.textContent = "テンポを設定してください";
    UI.releaseWakeLock();
  }

  startBtn.addEventListener("click", () => (running ? stop() : start()));
  bpmRange.addEventListener("input", () => setBpm(bpmRange.value));
  bpmInput.addEventListener("change", () => setBpm(bpmInput.value));
  beatsSelect.addEventListener("change", () => renderDots(-1));
  wakeToggle.addEventListener("change", () => {
    if (wakeToggle.checked && running) UI.requestWakeLock();
    if (!wakeToggle.checked) UI.releaseWakeLock();
  });
  $("#fullscreenBtn").addEventListener("click", () =>
    UI.toggleFullscreen($("#metroCard")));

  let taps = [];
  tapBtn.addEventListener("click", () => {
    const now = performance.now();
    if (taps.length && now - taps[taps.length - 1] > 2500) taps = [];
    taps.push(now);
    const measured = C.tapTempoBpm(taps);
    if (measured) {
      setBpm(measured);
      phaseEl.textContent = `タップで測りました：${measured} BPM`;
    } else {
      phaseEl.textContent = "もう一度タップしてください";
    }
  });
  UI.onShortcut({
    " ": () => (running ? stop() : start()),
    t: () => tapBtn.click(),
    f: () => UI.toggleFullscreen($("#metroCard")),
  });

  syncBpmUI();
  renderDots(-1);
})();
