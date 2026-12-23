/* キッチンタイマー: multiple labelled dish timers at once.
   Preset times are editable 目安 (guides), not cooking instructions.
   Running dishes persist by end timestamp, so reload restores them. */
(function () {
  "use strict";
  const C = window.TimerCore;
  const UI = window.TimerUI;
  const $ = UI.$;

  const PRESETS = [
    ["ゆで卵（半熟）", 7], ["ゆで卵（固ゆで）", 12], ["パスタ", 9],
    ["ご飯（蒸らし）", 10], ["味噌汁", 3], ["冷凍食品", 5],
    ["カップ麺", 3], ["お茶（蒸らし）", 2],
  ];
  const RUN_KEY = "taimeru-run-kitchen";
  const sound = UI.mountSoundControls($("#soundSettings"));
  const notify = UI.mountNotifyToggle($("#notifySettings"));
  const flashToggle = $("#flashToggle"), wakeToggle = $("#wakeLockToggle");
  UI.persistCheck(flashToggle, "taimeru-flash", true);

  let dishes = []; /* {id,label,durationMs,targetTs,state,pausedRemainingMs} */
  let seq = 0;

  function save() { UI.saveState(RUN_KEY, { dishes, seq }); }
  function restore() {
    const saved = UI.loadState(RUN_KEY);
    if (!saved || !Array.isArray(saved.dishes)) return;
    seq = saved.seq || 0;
    const now = Date.now();
    dishes = saved.dishes.slice(0, 12).map((d) => {
      const dish = {
        id: String(d.id || `d${++seq}`),
        label: String(d.label || "料理").slice(0, 30),
        durationMs: Math.max(1000, Number(d.durationMs) || 60000),
        targetTs: Number(d.targetTs) || 0,
        state: d.state,
        pausedRemainingMs: Number(d.pausedRemainingMs) || 0,
        away: false,
      };
      if (dish.state === "running" && dish.targetTs <= now) {
        dish.state = "finished"; dish.away = true;
      }
      return dish;
    });
  }

  function addDish(label, ms) {
    if (dishes.length >= 12) { UI.toast("タイマーは最大12個までです"); return; }
    seq += 1;
    dishes.push({
      id: `d${seq}`, label: String(label || "料理").slice(0, 30),
      durationMs: ms, targetTs: Date.now() + ms, state: "running",
      pausedRemainingMs: 0, away: false,
    });
    UI.announce(`${label}のタイマーを開始しました`);
    if (wakeToggle.checked) UI.requestWakeLock();
    save(); render();
  }

  function finishDish(dish) {
    dish.state = "finished";
    const s = sound.get();
    UI.startAlarm(s.sound, s.volume, s.repeat, { fade: s.fade });
    if (flashToggle.checked || s.sound === "none") UI.flashScreen();
    UI.announceFinish(`${dish.label}の時間になりました`);
    if (notify.get()) UI.notify("キッチンタイマー", `${dish.label}の時間になりました`);
    UI.flashTitle(`${dish.label} 終了`);
    $("#stopAlarmBtn").hidden = false;
    save();
  }

  function render() {
    const now = Date.now();
    const grid = $("#dishGrid");
    grid.innerHTML = "";
    let next = null;
    dishes.forEach((dish) => {
      if (dish.state === "running" && dish.targetTs <= now) finishDish(dish);
      const remaining = dish.state === "running"
        ? Math.max(0, dish.targetTs - now)
        : dish.state === "paused" ? dish.pausedRemainingMs : 0;
      if (dish.state === "running" && (!next || remaining < next.remaining)) {
        next = { dish, remaining };
      }
      const card = document.createElement("div");
      card.className = "mini-card dish-card" +
        (dish.state === "finished" ? " finished" : "");
      card.dataset.dishId = dish.id;
      const title = document.createElement("p");
      title.className = "phase-label";
      title.textContent = dish.state === "finished"
        ? `${dish.label}：できました${dish.away ? "（離れている間に終了）" : ""}`
        : dish.label;
      const disp = document.createElement("div");
      disp.className = "display" + (dish.state === "finished" ? " overtime" : "");
      disp.textContent = dish.state === "finished"
        ? `+${C.formatClock(now - dish.targetTs, { ceil: false })}`
        : C.formatClock(remaining);
      const row = document.createElement("div");
      row.className = "mini-row";
      const pauseBtn = document.createElement("button");
      pauseBtn.type = "button"; pauseBtn.className = "btn btn-small dish-pause";
      pauseBtn.textContent = dish.state === "running" ? "一時停止"
        : dish.state === "paused" ? "再開" : "もう一度";
      pauseBtn.addEventListener("click", () => {
        if (dish.state === "running") {
          dish.pausedRemainingMs = Math.max(0, dish.targetTs - Date.now());
          dish.state = "paused";
        } else {
          dish.targetTs = Date.now() +
            (dish.state === "paused" ? dish.pausedRemainingMs : dish.durationMs);
          dish.state = "running"; dish.away = false;
          UI.stopAlarm(); UI.stopFlashScreen(); UI.resetTitle();
          $("#stopAlarmBtn").hidden = true;
        }
        save(); render();
      });
      const addMin = document.createElement("button");
      addMin.type = "button"; addMin.className = "btn btn-small dish-addmin";
      addMin.textContent = "+1分";
      addMin.addEventListener("click", () => {
        dish.durationMs += 60000;
        if (dish.state === "running") dish.targetTs += 60000;
        else if (dish.state === "paused") dish.pausedRemainingMs += 60000;
        else { dish.state = "running"; dish.targetTs = Date.now() + 60000; dish.away = false; }
        save(); render();
      });
      const del = document.createElement("button");
      del.type = "button"; del.className = "btn btn-small dish-delete";
      del.textContent = "削除";
      del.setAttribute("aria-label", `${dish.label}のタイマーを削除`);
      del.addEventListener("click", () => {
        dishes = dishes.filter((d) => d.id !== dish.id);
        save(); render();
      });
      row.append(pauseBtn, addMin, del);
      card.append(title, disp, row);
      grid.appendChild(card);
    });
    $("#dishEmpty").hidden = dishes.length > 0;
    const display = $("#display"), phase = $("#phaseLabel"), sub = $("#subDisplay");
    if (next) {
      display.textContent = C.formatClock(next.remaining);
      phase.textContent = `次は「${next.dish.label}」`;
      const running = dishes.filter((d) => d.state === "running").length;
      sub.textContent = `${running}個のタイマーが動いています`;
      UI.setTitle(`${next.dish.label} ${C.formatClock(next.remaining)}`);
    } else if (dishes.some((d) => d.state === "finished")) {
      display.textContent = "00:00";
      phase.textContent = "できました";
      sub.textContent = "";
    } else {
      display.textContent = "--:--";
      phase.textContent = "料理を選ぶか追加してください";
      sub.textContent = "";
      UI.resetTitle();
    }
  }

  const presetWrap = $("#dishPresets");
  PRESETS.forEach(([label, min]) => {
    const btn = document.createElement("button");
    btn.type = "button"; btn.className = "chip dish-preset";
    btn.innerHTML = "";
    btn.textContent = `${label} ${min}分`;
    btn.addEventListener("click", () => addDish(label, min * 60000));
    presetWrap.appendChild(btn);
  });
  $("#addDishBtn").addEventListener("click", () => {
    const ms = C.hmsToMs(0, $("#dishMin").value, $("#dishSec").value);
    if (ms < 1000) { UI.toast("時間を入力してください"); return; }
    addDish($("#dishName").value.trim() || "料理", ms);
  });
  $("#stopAlarmBtn").addEventListener("click", () => {
    UI.stopAlarm(); UI.stopFlashScreen(); UI.resetTitle();
    $("#stopAlarmBtn").hidden = true;
  });
  $("#fullscreenBtn").addEventListener("click", () =>
    UI.toggleFullscreen($("#kitchenCard")));
  wakeToggle.addEventListener("change", () => {
    if (wakeToggle.checked) UI.requestWakeLock(); else UI.releaseWakeLock();
  });
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") render();
  });
  UI.onShortcut({ f: () => UI.toggleFullscreen($("#kitchenCard")) });

  restore();
  render();
  setInterval(render, 250);
})();
