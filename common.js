/* Shared UI helpers: theme, sound engine (WebAudio, no audio files),
   tab-title countdown/flash, fullscreen, wake lock, vibration. */
(function () {
  "use strict";
  const $ = (sel, el) => (el || document).querySelector(sel);
  const $$ = (sel, el) => Array.from((el || document).querySelectorAll(sel));

  /* ---------- theme ---------- */
  function initTheme() {
    const saved = localStorage.getItem("taimeru-theme");
    /* First visit follows the system preference; a saved toggle
       choice persists and overrides it. */
    document.documentElement.dataset.theme =
      (saved === "dark" || saved === "light") ? saved
        : (window.matchMedia &&
           window.matchMedia("(prefers-color-scheme: light)").matches
           ? "light" : "dark");
    const btn = $("#themeToggle");
    if (!btn) return;
    const sync = () => {
      const dark = document.documentElement.dataset.theme !== "light";
      btn.textContent = dark ? "ライト" : "ダーク";
      btn.setAttribute("aria-label", dark ? "ライトモードに切り替え" : "ダークモードに切り替え");
    };
    sync();
    btn.addEventListener("click", () => {
      const dark = document.documentElement.dataset.theme !== "light";
      const next = dark ? "light" : "dark";
      document.documentElement.dataset.theme = next;
      localStorage.setItem("taimeru-theme", next);
      sync();
    });
  }

  /* ---------- sound engine ---------- */
  const SOUNDS = {
    bell:    { label: "ベル",     notes: [[880, 0, 0.9, "sine"], [880, 0.45, 0.9, "sine"], [880, 0.9, 1.2, "sine"]] },
    chime:   { label: "チャイム", notes: [[659.25, 0, 0.7, "sine"], [783.99, 0.22, 0.7, "sine"], [1046.5, 0.44, 1.0, "sine"]] },
    beep:    { label: "ビープ",   notes: [[1000, 0, 0.18, "square"], [1000, 0.3, 0.18, "square"], [1000, 0.6, 0.18, "square"], [1000, 0.9, 0.3, "square"]] },
    digital: { label: "電子音",   notes: [[1318.5, 0, 0.16, "triangle"], [1567.98, 0.16, 0.16, "triangle"], [2093, 0.32, 0.16, "triangle"], [1567.98, 0.48, 0.16, "triangle"], [2093, 0.64, 0.4, "triangle"]] },
    soft:    { label: "やさしい音", notes: [[523.25, 0, 0.8, "sine"], [659.25, 0.35, 0.8, "sine"], [783.99, 0.7, 1.1, "sine"]] },
    none:    { label: "なし",     notes: [] },
  };

  let audioCtx = null;
  let alarmTimer = null;
  let alarmNodes = [];

  function ensureCtx() {
    if (!audioCtx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      audioCtx = new AC();
    }
    if (audioCtx.state === "suspended") audioCtx.resume();
    return audioCtx;
  }

  function playPattern(soundId, volume) {
    const ctx = ensureCtx();
    const sound = SOUNDS[soundId] || SOUNDS.bell;
    if (!ctx || sound.notes.length === 0) return;
    const master = ctx.createGain();
    master.gain.value = Math.min(1, Math.max(0, volume));
    master.connect(ctx.destination);
    const t0 = ctx.currentTime + 0.02;
    sound.notes.forEach(([freq, offset, dur, type]) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = type;
      osc.frequency.value = freq;
      const start = t0 + offset;
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.exponentialRampToValueAtTime(0.5, start + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + dur);
      osc.connect(gain).connect(master);
      osc.start(start);
      osc.stop(start + dur + 0.05);
      alarmNodes.push(osc);
    });
  }

  /* Play once (preview / single notification). */
  function preview(soundId, volume) {
    if (soundId === "custom" && customAudio) { playCustom(volume); return; }
    playPattern(soundId, volume);
  }

  /* One small gentle beep (interval / step switch). */
  function gentleBeep(volume) {
    const ctx = ensureCtx(); if (!ctx) return;
    const osc = ctx.createOscillator(), gain = ctx.createGain();
    osc.type = "sine"; osc.frequency.value = 880;
    const t = ctx.currentTime + 0.01;
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(
      Math.max(0.001, Math.min(1, volume)) * 0.25, t + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.45);
    osc.connect(gain).connect(ctx.destination);
    osc.start(t); osc.stop(t + 0.5);
  }
  /* Short 1-second tick. */
  function tick(volume) {
    const ctx = ensureCtx(); if (!ctx) return;
    const osc = ctx.createOscillator(), gain = ctx.createGain();
    osc.type = "square"; osc.frequency.value = 1200;
    const t = ctx.currentTime + 0.01;
    gain.gain.setValueAtTime(
      Math.max(0.001, Math.min(1, volume)) * 0.08, t);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.06);
    osc.connect(gain).connect(ctx.destination);
    osc.start(t); osc.stop(t + 0.08);
  }

  /* Custom sound file chosen on this device. It is never uploaded:
     playback uses a local object URL only, and it is not saved. */
  let customAudio = null, customName = "";
  function setCustomSound(file) {
    if (customAudio) { customAudio.pause(); URL.revokeObjectURL(customAudio.src); }
    customAudio = new Audio(URL.createObjectURL(file));
    customName = file.name || "カスタム音";
    return customName;
  }
  function playCustom(volume) {
    if (!customAudio) { playPattern("bell", volume); return; }
    customAudio.volume = Math.min(1, Math.max(0, volume));
    customAudio.currentTime = 0;
    customAudio.play().catch(() => {});
  }

  /* Ring until stopAlarm() when repeat=true, otherwise play the pattern
     three times. Vibration runs alongside on devices that support it. */
  const canVibrate = () => !!navigator.vibrate &&
    (!navigator.userActivation || navigator.userActivation.hasBeenActive);
  /* opts.fade: start quiet (25%) and step up to full volume over the
     first repeats, for a gentler wake-up. */
  function startAlarm(soundId, volume, repeat, opts) {
    stopAlarm();
    const fade = !!(opts && opts.fade);
    const volAt = (n) => fade ? volume * Math.min(1, 0.25 * n) : volume;
    if (canVibrate()) navigator.vibrate([400, 200, 400, 200, 600]);
    if (soundId === "custom" && customAudio) playCustom(volAt(1));
    else playPattern(soundId, volAt(1));
    let count = 1;
    alarmTimer = setInterval(() => {
      count += 1;
      if (!repeat && count > 3) { stopAlarm(); return; }
      if (canVibrate()) navigator.vibrate([400, 200, 400]);
      if (soundId === "custom" && customAudio) playCustom(volAt(count));
      else playPattern(soundId, volAt(count));
    }, 2200);
  }

  function stopAlarm() {
    if (alarmTimer) { clearInterval(alarmTimer); alarmTimer = null; }
    alarmNodes.forEach((n) => { try { n.stop(); } catch (e) { /* already stopped */ } });
    alarmNodes = [];
    if (customAudio) { customAudio.pause(); customAudio.currentTime = 0; }
    stopFlashScreen();
    if (canVibrate()) navigator.vibrate(0);
  }

  /* Build the shared sound controls (select + preview + volume + repeat)
     into a container. Settings persist in localStorage across pages.
     Returns { get: () => ({sound, volume, repeat}) }. */
  function mountSoundControls(container) {
    const saved = JSON.parse(localStorage.getItem("taimeru-sound") || "{}");
    container.innerHTML = `
      <label class="field">アラーム音
        <select id="soundSelect" aria-label="アラーム音">
          ${Object.entries(SOUNDS).map(([id, s]) =>
            `<option value="${id}">${s.label}</option>`).join("")}
          <option value="custom">カスタム音（ファイル）</option>
        </select>
      </label>
      <button type="button" class="btn btn-ghost" id="soundPreview">音をテスト</button>
      <label class="field">自分の音ファイル（任意）
        <input type="file" id="customSoundFile" accept="audio/*">
      </label>
      <span class="setting-note" id="soundState" role="status"></span>
      <label class="field field-range">音量
        <input type="range" id="soundVolume" min="0" max="100" step="5" aria-label="音量">
      </label>
      <label class="check">
        <input type="checkbox" id="soundRepeat"> 止めるまで繰り返す
      </label>
      <label class="check">
        <input type="checkbox" id="voiceToggle"> 音声でもお知らせ（日本語）
      </label>
      <label class="check">
        <input type="checkbox" id="fadeToggle"> 音量を少しずつ上げる
      </label>`;
    const select = $("#soundSelect", container);
    const volume = $("#soundVolume", container);
    const repeat = $("#soundRepeat", container);
    const voice = $("#voiceToggle", container);
    const fade = $("#fadeToggle", container);
    voice.checked = localStorage.getItem("taimeru-voice") === "1";
    fade.checked = localStorage.getItem("taimeru-fade") === "1";
    voice.addEventListener("change", () => {
      localStorage.setItem("taimeru-voice", voice.checked ? "1" : "0");
      if (voice.checked) speak("音声のお知らせをオンにしました", true);
    });
    fade.addEventListener("change", () =>
      localStorage.setItem("taimeru-fade", fade.checked ? "1" : "0"));
    select.value = SOUNDS[saved.sound] ? saved.sound : "bell"; // custom file cannot persist
    volume.value = saved.volume != null ? saved.volume : 80;
    repeat.checked = saved.repeat !== false;

    const stateEl = $("#soundState", container);
    const syncState = () => {
      if (select.value === "none") {
        stateEl.textContent = "消音です。終了時は画面の点滅とタブ表示でお知らせします";
        stateEl.classList.add("warn-note");
      } else if (select.value === "custom") {
        stateEl.textContent = customName
          ? `カスタム音「${customName}」（この端末内のみ・保存されません）`
          : "音ファイルを選んでください（選ぶまではベルが鳴ります）";
        stateEl.classList.toggle("warn-note", !customName);
      } else {
        stateEl.textContent = `音：${SOUNDS[select.value].label}／音量 ${volume.value}%`;
        stateEl.classList.remove("warn-note");
      }
    };
    const persist = () => {
      localStorage.setItem("taimeru-sound", JSON.stringify({
        sound: select.value === "custom" ? "bell" : select.value,
        volume: Number(volume.value), repeat: repeat.checked,
      }));
      syncState();
    };
    [select, volume, repeat].forEach((el) => el.addEventListener("change", persist));
    volume.addEventListener("input", syncState);
    $("#customSoundFile", container).addEventListener("change", (e) => {
      const file = e.target.files && e.target.files[0];
      if (!file) return;
      setCustomSound(file);
      select.value = "custom";
      syncState();
      preview("custom", Number(volume.value) / 100);
    });
    syncState();
    $("#soundPreview", container).addEventListener("click", () => {
      preview(select.value, Number(volume.value) / 100);
    });
    return {
      get: () => ({
        sound: select.value,
        volume: Number(volume.value) / 100,
        repeat: repeat.checked,
        voice: voice.checked,
        fade: fade.checked,
      }),
    };
  }

  /* ---------- ambient sound (generated, no audio files) ---------- */
  let ambient = null;
  function startAmbient(type, volume) {
    stopAmbient();
    if (!type || type === "none") return;
    const ctx = ensureCtx(); if (!ctx) return;
    const len = ctx.sampleRate * 2;
    const buffer = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    let last = 0;
    for (let i = 0; i < len; i++) {
      const white = Math.random() * 2 - 1;
      /* rain/waves: smoothed (pink-ish) noise; noise: plain white */
      last = last * 0.94 + white * 0.06;
      data[i] = type === "noise" ? white * 0.5 : last * 3.2;
    }
    const src = ctx.createBufferSource();
    src.buffer = buffer; src.loop = true;
    const filter = ctx.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.value = type === "rain" ? 900 : type === "waves" ? 500 : 4000;
    const gain = ctx.createGain();
    gain.gain.value = Math.min(1, Math.max(0, volume)) * 0.35;
    src.connect(filter).connect(gain).connect(ctx.destination);
    let lfo = null;
    if (type === "waves") {
      lfo = ctx.createOscillator(); lfo.frequency.value = 0.12;
      const lfoGain = ctx.createGain();
      lfoGain.gain.value = gain.gain.value * 0.7;
      lfo.connect(lfoGain).connect(gain.gain);
      lfo.start();
    }
    src.start();
    ambient = { src, gain, lfo };
  }
  function setAmbientVolume(volume) {
    if (ambient) ambient.gain.gain.value =
      Math.min(1, Math.max(0, volume)) * 0.35;
  }
  function stopAmbient() {
    if (!ambient) return;
    try { ambient.src.stop(); } catch (e) { /* stopped */ }
    if (ambient.lfo) try { ambient.lfo.stop(); } catch (e) { /* stopped */ }
    ambient = null;
  }

  /* ---------- tab title ---------- */
  const baseTitle = document.title;
  let flashTimer = null;
  function setTitle(text) {
    stopFlash();
    document.title = text ? `${text} | ${baseTitle}` : baseTitle;
  }
  function flashTitle(text) {
    stopFlash();
    let on = false;
    const tick = () => {
      document.title = on ? baseTitle : `【${text}】${baseTitle}`;
      on = !on;
    };
    tick();
    flashTimer = setInterval(tick, 900);
  }
  function stopFlash() {
    if (flashTimer) { clearInterval(flashTimer); flashTimer = null; }
  }
  function resetTitle() { stopFlash(); document.title = baseTitle; }

  /* ---------- fullscreen / wake lock ---------- */
  function toggleFullscreen(el) {
    if (document.fullscreenElement) {
      document.exitFullscreen().catch(() => {});
    } else if (el && el.requestFullscreen) {
      el.requestFullscreen().catch(() => {});
    }
  }

  let wakeLock = null;
  async function requestWakeLock() {
    try {
      if ("wakeLock" in navigator) wakeLock = await navigator.wakeLock.request("screen");
    } catch (e) { wakeLock = null; /* unsupported or denied: timer still works */ }
  }
  function releaseWakeLock() {
    if (wakeLock) { wakeLock.release().catch(() => {}); wakeLock = null; }
  }
  document.addEventListener("visibilitychange", () => {
    /* Wake locks drop when the tab hides; page scripts re-request on return
       if their toggle is still on (they listen for visibilitychange too). */
    if (document.visibilityState === "hidden") wakeLock = null;
  });

  /* Keyboard shortcuts that ignore typing in form fields. */
  function onShortcut(map) {
    document.addEventListener("keydown", (e) => {
      const tag = (e.target.tagName || "").toLowerCase();
      if (tag === "input" || tag === "select" || tag === "textarea") return;
      const fn = map[e.key.toLowerCase()] || map[e.key];
      if (fn) { e.preventDefault(); fn(); }
    });
  }

  /* ---------- accent colour themes (おしゃれ/かわいい) ---------- */
  const ACCENTS = {
    standard: "アンバー", sakura: "さくら", sora: "そら",
    midori: "みどり", yuyake: "ゆうやけ", sumire: "すみれ",
  };
  function initAccent() {
    const saved = localStorage.getItem("taimeru-accent");
    if (ACCENTS[saved]) document.documentElement.dataset.accent = saved;
    const header = $(".site-header");
    if (!header || $("#accentSelect")) return;
    const label = document.createElement("label");
    label.className = "accent-picker";
    label.innerHTML = `色 <select id="accentSelect" aria-label="テーマカラー">${
      Object.entries(ACCENTS).map(([id, name]) =>
        `<option value="${id}">${name}</option>`).join("")}</select>`;
    header.insertBefore(label, $("#themeToggle"));
    const sel = $("#accentSelect", label);
    sel.value = ACCENTS[saved] ? saved : "standard";
    sel.addEventListener("change", () => {
      document.documentElement.dataset.accent = sel.value;
      localStorage.setItem("taimeru-accent", sel.value);
    });
  }

  /* ---------- visual flash finish (silent office use) ---------- */
  function flashScreen() { document.body.classList.add("flash-finish"); }
  function stopFlashScreen() { document.body.classList.remove("flash-finish"); }

  /* ---------- browser notifications ---------- */
  function notify(title, body) {
    try {
      if ("Notification" in window && Notification.permission === "granted") {
        new Notification(title, { body: body || "" });
        return true;
      }
    } catch (e) { /* unsupported: visual/sound still work */ }
    return false;
  }
  /* Checkbox that asks permission when switched on. Returns {get}. */
  function mountNotifyToggle(container, storageKey) {
    const key = storageKey || "taimeru-notify";
    container.innerHTML = `<label class="check">
      <input type="checkbox" id="notifyToggle"> ブラウザ通知でお知らせ</label>
      <span class="setting-note" id="notifyState"></span>`;
    const box = $("#notifyToggle", container);
    const note = $("#notifyState", container);
    box.checked = localStorage.getItem(key) === "1";
    const sync = () => {
      if (!("Notification" in window)) note.textContent = "このブラウザは通知に未対応です";
      else if (box.checked && Notification.permission === "denied")
        note.textContent = "通知がブロックされています（ブラウザ設定で許可してください）";
      else if (box.checked && Notification.permission === "granted")
        note.textContent = "通知オン";
      else note.textContent = "";
    };
    sync();
    box.addEventListener("change", async () => {
      localStorage.setItem(key, box.checked ? "1" : "0");
      if (box.checked && "Notification" in window &&
          Notification.permission === "default") {
        try { await Notification.requestPermission(); } catch (e) { /* ignore */ }
      }
      sync();
    });
    return { get: () => box.checked };
  }

  /* Persisted checkbox helper. */
  function persistCheck(el, key, defaultOn) {
    if (!el) return;
    const saved = localStorage.getItem(key);
    el.checked = saved == null ? !!defaultOn : saved === "1";
    el.addEventListener("change", () =>
      localStorage.setItem(key, el.checked ? "1" : "0"));
  }

  /* 大画面 mode: extra-large digits without needing fullscreen permission. */
  function toggleBig(card, btn) {
    const on = card.classList.toggle("big-mode");
    if (btn) btn.textContent = on ? "大画面を終了" : "大画面表示";
    return on;
  }

  function toast(msg) {
    const t = document.createElement("div");
    t.className = "toast"; t.textContent = msg;
    document.body.appendChild(t);
    setTimeout(() => t.remove(), 2600);
  }


  /* ---------- screen-reader announcements + Japanese voice ---------- */
  function announce(msg) {
    let el = $("#srAnnouncer");
    if (!el) {
      el = document.createElement("div");
      el.id = "srAnnouncer";
      el.className = "sr-only";
      el.setAttribute("aria-live", "polite");
      el.setAttribute("role", "status");
      document.body.appendChild(el);
    }
    el.textContent = "";
    setTimeout(() => { el.textContent = msg; }, 50);
  }
  /* Japanese TTS. Default off (taimeru-voice); graceful when the
     browser has no Japanese voice or no speechSynthesis at all. */
  function speak(text, force) {
    try {
      if (!force && localStorage.getItem("taimeru-voice") !== "1") return false;
      if (!("speechSynthesis" in window)) return false;
      const utter = new SpeechSynthesisUtterance(text);
      utter.lang = "ja-JP";
      const ja = speechSynthesis.getVoices()
        .find((v) => v.lang && v.lang.toLowerCase().startsWith("ja"));
      if (ja) utter.voice = ja;
      speechSynthesis.cancel();
      speechSynthesis.speak(utter);
      return true;
    } catch (e) { return false; }
  }
  /* Finish/phase announcement: aria-live always, voice when enabled. */
  function announceFinish(text) {
    announce(text);
    speak(text);
  }

  /* ---------- running-state persistence (reload restore) ---------- */
  function saveState(key, obj) {
    try { localStorage.setItem(key, JSON.stringify(obj)); } catch (e) { /* full/blocked */ }
  }
  function loadState(key) {
    try { return JSON.parse(localStorage.getItem(key) || "null"); }
    catch (e) { return null; }
  }
  function clearState(key) {
    try { localStorage.removeItem(key); } catch (e) { /* ignore */ }
  }

  /* ---------- large text ---------- */
  function initLargeText() {
    const on = localStorage.getItem("taimeru-large-text") === "1";
    document.documentElement.classList.toggle("large-text", on);
    const header = $(".site-header");
    if (!header || $("#largeTextToggle")) return;
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "btn btn-ghost btn-small";
    btn.id = "largeTextToggle";
    const sync = () => {
      const active = document.documentElement.classList.contains("large-text");
      btn.textContent = active ? "文字 標準" : "文字 大";
      btn.setAttribute("aria-pressed", String(active));
      btn.setAttribute("aria-label", active ? "文字サイズを標準に戻す" : "文字を大きくする");
    };
    sync();
    btn.addEventListener("click", () => {
      const active = document.documentElement.classList.toggle("large-text");
      localStorage.setItem("taimeru-large-text", active ? "1" : "0");
      sync();
    });
    header.insertBefore(btn, $("#themeToggle"));
  }

  /* ---------- keyboard shortcut help ---------- */
  function initShortcutHelp() {
    const footer = $(".site-footer");
    if (footer && !$("#shortcutHelpBtn")) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "btn btn-ghost btn-small";
      btn.id = "shortcutHelpBtn";
      btn.textContent = "キーボード操作";
      btn.addEventListener("click", openShortcutHelp);
      footer.appendChild(document.createElement("br"));
      footer.appendChild(btn);
    }
    document.addEventListener("keydown", (e) => {
      const tag = (e.target.tagName || "").toLowerCase();
      if (tag === "input" || tag === "select" || tag === "textarea") return;
      if (e.key === "?") { e.preventDefault(); openShortcutHelp(); }
      if (e.key === "Escape") closeShortcutHelp();
    });
  }
  function openShortcutHelp() {
    closeShortcutHelp();
    const box = document.createElement("div");
    box.id = "shortcutHelp";
    box.className = "help-modal";
    box.setAttribute("role", "dialog");
    box.setAttribute("aria-modal", "true");
    box.setAttribute("aria-label", "キーボード操作の一覧");
    box.innerHTML = `<div class="help-modal-card">
      <h2>キーボード操作</h2>
      <ul>
        <li><kbd>Space</kbd> 開始・一時停止（タイマー／ストップウォッチ／ポモドーロ／ルーチン）</li>
        <li><kbd>R</kbd> リセット</li>
        <li><kbd>L</kbd> ラップ（ストップウォッチ）</li>
        <li><kbd>F</kbd> 全画面</li>
        <li><kbd>?</kbd> この一覧を開く</li>
        <li><kbd>Esc</kbd> 閉じる</li>
      </ul>
      <button type="button" class="btn" id="shortcutHelpClose">閉じる</button>
    </div>`;
    document.body.appendChild(box);
    $("#shortcutHelpClose", box).addEventListener("click", closeShortcutHelp);
    box.addEventListener("click", (e) => { if (e.target === box) closeShortcutHelp(); });
    $("#shortcutHelpClose", box).focus();
  }
  function closeShortcutHelp() {
    const box = $("#shortcutHelp");
    if (box) box.remove();
  }

  /* ---------- PWA: service worker + install prompt ---------- */
  let installPromptEvent = null;
  function initPwa() {
    if ("serviceWorker" in navigator &&
        (location.protocol === "https:" || location.hostname === "localhost" ||
         location.hostname === "127.0.0.1")) {
      navigator.serviceWorker.register("sw.js").catch(() => {
        /* offline support is progressive enhancement only */
      });
    }
    window.addEventListener("beforeinstallprompt", (e) => {
      e.preventDefault();
      installPromptEvent = e;
      showInstallButton();
    });
  }
  function showInstallButton() {
    const footer = $(".site-footer");
    if (!footer || $("#installBtn")) return;
    if (localStorage.getItem("taimeru-install-dismissed") === "1") return;
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "btn btn-small";
    btn.id = "installBtn";
    btn.textContent = "ホーム画面に追加（アプリとして使う）";
    btn.addEventListener("click", async () => {
      if (!installPromptEvent) return;
      installPromptEvent.prompt();
      try {
        const choice = await installPromptEvent.userChoice;
        if (choice && choice.outcome !== "accepted") {
          localStorage.setItem("taimeru-install-dismissed", "1");
        }
      } catch (e) { /* ignore */ }
      installPromptEvent = null;
      btn.remove();
    });
    footer.appendChild(document.createElement("br"));
    footer.appendChild(btn);
  }


  /* ---------- v6 redesign: progress ring + reveal animations ---------- */
  function initDisplayRing() {
    const display = document.querySelector("main .card .display");
    if (!display || display.closest(".display-wrap")) return;
    const wrap = document.createElement("div");
    wrap.className = "display-wrap";
    display.parentNode.insertBefore(wrap, display);
    wrap.appendChild(display);
    const bar = document.getElementById("progressBar");
    let lastWidth = null, idleTimer = null;
    const sync = () => {
      const w = bar ? parseFloat(bar.style.width) : NaN;
      if (!Number.isNaN(w)) {
        wrap.style.setProperty("--p", String(Math.max(0, Math.min(100, w))));
        if (lastWidth !== null && w !== lastWidth) {
          wrap.classList.add("running");
          clearTimeout(idleTimer);
          idleTimer = setTimeout(() => wrap.classList.remove("running"), 1600);
        }
        lastWidth = w;
      }
    };
    sync();
    if (bar && window.MutationObserver) {
      new MutationObserver(sync).observe(bar, { attributes: true, attributeFilter: ["style", "class"] });
    }
  }
  function initReveal() {
    const els = document.querySelectorAll("main .card, .feature, .how-steps li");
    if (!els.length) return;
    if (!window.IntersectionObserver ||
        window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const io = new IntersectionObserver((entries) => {
      entries.forEach((e) => {
        if (e.isIntersecting) { e.target.classList.add("in"); io.unobserve(e.target); }
      });
    }, { threshold: 0, rootMargin: "0px 0px 14% 0px" });
    els.forEach((el) => { el.classList.add("reveal"); io.observe(el); });
    /* Safety: never leave content hidden if IO misbehaves. */
    setTimeout(() => els.forEach((el) => el.classList.add("in")), 2500);
  }

  document.addEventListener("DOMContentLoaded", () => {
    initTheme(); initAccent(); initLargeText(); initShortcutHelp(); initPwa();
    initDisplayRing(); initReveal();
  });

  window.TimerUI = {
    $, $$, SOUNDS, preview, gentleBeep, tick, startAlarm, stopAlarm,
    mountSoundControls, setCustomSound,
    startAmbient, setAmbientVolume, stopAmbient,
    flashScreen, stopFlashScreen, notify, mountNotifyToggle,
    persistCheck, toggleBig, toast,
    announce, speak, announceFinish, saveState, loadState, clearState,
    setTitle, flashTitle, resetTitle, toggleFullscreen,
    requestWakeLock, releaseWakeLock, onShortcut,
  };
})();
