/* 対局時計: two-player tap-to-switch clock with optional byoyomi
   (秒読み). State persists so a reload mid-game restores the clocks. */
(function () {
  "use strict";
  const C = window.TimerCore;
  const UI = window.TimerUI;
  const $ = UI.$;

  const RUN_KEY = "taimeru-run-chess";
  const phaseEl = $("#phaseLabel"), startBtn = $("#startPauseBtn");
  const minutesInput = $("#minutesInput"), byoyomiInput = $("#byoyomiInput");
  const nameInputs = [$("#name0Input"), $("#name1Input")];
  const soundToggle = $("#soundToggle"), wakeToggle = $("#wakeLockToggle");
  UI.persistCheck(soundToggle, "taimeru-chess-sound", true);

  let game = null; /* {remainingMs, active, lastTs, byoyomiMs, byoyomiUsed, paused} */
  let lastWholeSec = [null, null];

  function names() {
    return [
      nameInputs[0].value.trim() || "先手",
      nameInputs[1].value.trim() || "後手",
    ];
  }
  function freshGame() {
    const ms = C.clampInt(minutesInput.value, 1, 999) * 60000;
    return {
      remainingMs: [ms, ms], active: null, lastTs: 0,
      byoyomiMs: C.clampInt(byoyomiInput.value, 0, 300) * 1000,
      byoyomiUsed: [false, false], paused: false, finished: false,
    };
  }
  function save() {
    UI.saveState(RUN_KEY, { game, names: names(),
      minutes: minutesInput.value, byoyomi: byoyomiInput.value });
  }
  function restore() {
    const saved = UI.loadState(RUN_KEY);
    if (!saved || !saved.game || !Array.isArray(saved.game.remainingMs)) return false;
    game = saved.game;
    if (saved.names) {
      nameInputs[0].value = saved.names[0] === "先手" ? "" : saved.names[0];
      nameInputs[1].value = saved.names[1] === "後手" ? "" : saved.names[1];
    }
    if (saved.minutes) minutesInput.value = saved.minutes;
    if (saved.byoyomi != null) byoyomiInput.value = saved.byoyomi;
    /* a running clock keeps counting across reload (honest timestamps) */
    return true;
  }

  function currentRemaining(now) {
    if (!game || game.paused || game.finished) return game.remainingMs.slice();
    return C.chessRemaining(game, now);
  }

  function render() {
    const now = Date.now();
    let rem = currentRemaining(now);
    /* byoyomi entry / time-up detection for the active side */
    if (game.active !== null && !game.paused && !game.finished && rem[game.active] <= 0) {
      if (game.byoyomiMs > 0 && !game.byoyomiUsed[game.active]) {
        game.remainingMs[game.active] = game.byoyomiMs;
        game.byoyomiUsed[game.active] = true;
        game.lastTs = now;
        rem = currentRemaining(now);
        UI.announceFinish(`${names()[game.active]}は秒読みに入りました`);
        if (soundToggle.checked) UI.gentleBeep(0.8);
        save();
      } else {
        game.finished = true;
        game.remainingMs[game.active] = 0;
        rem = currentRemaining(now);
        UI.announceFinish(`${names()[game.active]}の時間切れです`);
        if (soundToggle.checked) UI.startAlarm("bell", 0.8, false, {});
        UI.flashScreen();
        UI.flashTitle("時間切れ");
        save();
      }
    }
    /* byoyomi count beeps in the last 10 seconds */
    if (game.active !== null && !game.paused && !game.finished &&
        game.byoyomiUsed[game.active] && soundToggle.checked) {
      const sec = Math.ceil(rem[game.active] / 1000);
      if (sec <= 10 && sec >= 1 && lastWholeSec[game.active] !== sec) {
        lastWholeSec[game.active] = sec;
        UI.tick(0.7);
      }
    }
    [0, 1].forEach((i) => {
      $(`#name${i}`).textContent = names()[i];
      $(`#time${i}`).textContent = C.formatClock(rem[i]);
      $(`#note${i}`).textContent = game.finished && rem[i] <= 0 ? "時間切れ"
        : game.byoyomiUsed[i] ? "秒読み中" : "";
      const side = $(`#side${i}`);
      side.classList.toggle("active", game.active === i && !game.finished);
      side.classList.toggle("time-up", game.finished && rem[i] <= 0);
    });
    $("#display").textContent = game.active !== null
      ? C.formatClock(rem[game.active]) : C.formatClock(rem[0]);
    phaseEl.textContent = game.finished ? "時間切れです"
      : game.active === null ? "スタートを押してください"
      : game.paused ? "一時停止中"
      : `${names()[game.active]}の手番です`;
    startBtn.textContent = game.active === null ? "スタート"
      : game.paused ? "再開" : "一時停止";
    if (game.active !== null && !game.paused && !game.finished) {
      UI.setTitle(`${names()[game.active]} ${C.formatClock(rem[game.active])}`);
    }
  }

  function press(side) {
    if (game.finished) return;
    if (game.active === null) { startGame(); return; }
    if (game.paused) return;
    if (side !== game.active) return; /* only the player who moved taps */
    game = Object.assign(C.chessPress(game, Date.now()),
      { paused: false, finished: false });
    lastWholeSec = [null, null];
    UI.announce(`${names()[game.active]}の手番です`);
    save(); render();
  }
  function startGame() {
    if (game.active === null || game.finished) {
      game = freshGame();
      game.active = 0;
      game.lastTs = Date.now();
      UI.stopAlarm(); UI.stopFlashScreen(); UI.resetTitle();
    } else if (game.paused) {
      game.paused = false;
      game.lastTs = Date.now();
    }
    if (wakeToggle.checked) UI.requestWakeLock();
    save(); render();
  }
  function pauseGame() {
    game.remainingMs = currentRemaining(Date.now());
    game.paused = true;
    UI.releaseWakeLock();
    save(); render();
  }
  function resetGame() {
    game = freshGame();
    lastWholeSec = [null, null];
    UI.stopAlarm(); UI.stopFlashScreen(); UI.resetTitle();
    UI.releaseWakeLock();
    save(); render();
  }

  $("#side0").addEventListener("click", () => press(0));
  $("#side1").addEventListener("click", () => press(1));
  startBtn.addEventListener("click", () => {
    if (game.active !== null && !game.paused && !game.finished) pauseGame();
    else startGame();
  });
  $("#resetBtn").addEventListener("click", resetGame);
  [minutesInput, byoyomiInput].forEach((el) => el.addEventListener("change", () => {
    if (game.active === null) { game = freshGame(); save(); render(); }
  }));
  nameInputs.forEach((el) => el.addEventListener("input", () => { save(); render(); }));
  $("#fullscreenBtn").addEventListener("click", () =>
    UI.toggleFullscreen($("#chessCard")));
  wakeToggle.addEventListener("change", () => {
    if (wakeToggle.checked && game.active !== null) UI.requestWakeLock();
    if (!wakeToggle.checked) UI.releaseWakeLock();
  });
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") render();
  });
  UI.onShortcut({
    " ": () => { if (game.active !== null) press(game.active); else startGame(); },
    r: resetGame,
    f: () => UI.toggleFullscreen($("#chessCard")),
  });

  if (!restore()) game = freshGame();
  render();
  setInterval(render, 200);
})();
