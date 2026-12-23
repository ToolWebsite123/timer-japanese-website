/* Pure time math shared by all pages. No DOM, no dependencies.
   Loaded in the browser as window.TimerCore and in Node tests via require(). */
(function (root, factory) {
  const api = factory();
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  root.TimerCore = api;
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  const pad = (n) => String(n).padStart(2, "0");

  /* Milliseconds -> "MM:SS" or "H:MM:SS" when >= 1 hour. Rounds up so a
     running timer never shows 00:00 before it has actually finished. */
  function formatClock(ms, opts) {
    const ceil = !opts || opts.ceil !== false;
    const totalSec = Math.max(0, ceil ? Math.ceil(ms / 1000) : Math.floor(ms / 1000));
    const h = Math.floor(totalSec / 3600);
    const m = Math.floor((totalSec % 3600) / 60);
    const s = totalSec % 60;
    return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${pad(m)}:${pad(s)}`;
  }

  /* Stopwatch display: "MM:SS.cc" or "H:MM:SS.cc". Floors (elapsed time). */
  function formatStopwatch(ms) {
    ms = Math.max(0, Math.floor(ms));
    const cs = Math.floor((ms % 1000) / 10);
    return `${formatClock(ms, { ceil: false })}.${pad(cs)}`;
  }

  function hmsToMs(h, m, s) {
    h = clampInt(h, 0, 99); m = clampInt(m, 0, 999); s = clampInt(s, 0, 999);
    return ((h * 60 + m) * 60 + s) * 1000;
  }

  function msToHms(ms) {
    const totalSec = Math.round(Math.max(0, ms) / 1000);
    return {
      h: Math.floor(totalSec / 3600),
      m: Math.floor((totalSec % 3600) / 60),
      s: totalSec % 60,
    };
  }

  function clampInt(v, min, max) {
    v = parseInt(v, 10);
    if (!Number.isFinite(v)) return min;
    return Math.min(max, Math.max(min, v));
  }

  /* Remaining ms for a countdown ending at targetTs. Negative = overtime. */
  function remainingMs(targetTs, nowTs) {
    return targetTs - nowTs;
  }

  /* Progress 0..1 elapsed for a countdown of durationMs ending at targetTs. */
  function progress01(durationMs, targetTs, nowTs) {
    if (durationMs <= 0) return 1;
    const done = durationMs - (targetTs - nowTs);
    return Math.min(1, Math.max(0, done / durationMs));
  }

  /* Next alarm timestamp for "HH:MM" local time: today if still ahead,
     otherwise tomorrow. Returns epoch ms. */
  function alarmTarget(nowTs, hh, mm) {
    hh = clampInt(hh, 0, 23); mm = clampInt(mm, 0, 59);
    const d = new Date(nowTs);
    d.setHours(hh, mm, 0, 0);
    if (d.getTime() <= nowTs) d.setDate(d.getDate() + 1);
    return d.getTime();
  }

  function isTomorrow(nowTs, targetTs) {
    const a = new Date(nowTs); const b = new Date(targetTs);
    return a.getFullYear() !== b.getFullYear() ||
      a.getMonth() !== b.getMonth() || a.getDate() !== b.getDate();
  }

  /* Pomodoro phase machine.
     phase: "focus" | "short" | "long"
     completedFocus: focus sessions finished so far (before this transition)
     longEvery: long break after this many focus sessions
     Returns { phase, completedFocus } for the NEXT phase. */
  function nextPomodoroPhase(phase, completedFocus, longEvery) {
    longEvery = Math.max(1, clampInt(longEvery, 1, 12));
    if (phase === "focus") {
      const done = completedFocus + 1;
      return { phase: done % longEvery === 0 ? "long" : "short", completedFocus: done };
    }
    return { phase: "focus", completedFocus };
  }

  /* Lap stats: laps = array of cumulative ms. Returns splits + fastest/
     slowest split indexes (-1 when fewer than 2 laps). */
  function lapStats(laps) {
    const splits = laps.map((total, i) => total - (i === 0 ? 0 : laps[i - 1]));
    let fastest = -1, slowest = -1;
    if (splits.length >= 2) {
      fastest = splits.indexOf(Math.min(...splits));
      slowest = splits.indexOf(Math.max(...splits));
      if (fastest === slowest) slowest = -1;
    }
    return { splits, fastest, slowest };
  }

  /* Parse ?t=seconds share param. Returns ms or null when absent/invalid.
     Accepts 1 second .. 99 hours. */
  function parseDurationParam(search) {
    try {
      const t = new URLSearchParams(search || "").get("t");
      if (t === null) return null;
      const sec = Number(t);
      if (!Number.isFinite(sec) || sec < 1 || sec > 99 * 3600) return null;
      return Math.round(sec) * 1000;
    } catch (e) {
      return null;
    }
  }

  /* Human label for a duration chip, e.g. 300000 -> "5分", 90000 -> "1分30秒". */
  function durationLabel(ms) {
    const { h, m, s } = msToHms(ms);
    const parts = [];
    if (h) parts.push(`${h}時間`);
    if (m) parts.push(`${m}分`);
    if (s || parts.length === 0) parts.push(`${s}秒`);
    return parts.join("");
  }

  /* ---- routine (sequence) timer ---- */
  function sanitizeSteps(steps) {
    if (!Array.isArray(steps)) return [];
    return steps.slice(0, 30).map((s, i) => ({
      label: String((s && s.label) || `ステップ${i + 1}`).slice(0, 40),
      ms: Math.min(99 * 3600 * 1000, Math.max(1000,
        Math.round(Number(s && s.ms) || 60_000))),
    }));
  }
  function routineTotalMs(steps) {
    return sanitizeSteps(steps).reduce((a, s) => a + s.ms, 0);
  }
  /* Position inside a repeating routine at elapsedMs from the start.
     Returns step index/cycle, remaining in step and overall, done flag. */
  function routinePosition(steps, elapsedMs, repeat) {
    const list = sanitizeSteps(steps);
    repeat = clampInt(repeat, 1, 99);
    const total = list.reduce((a, s) => a + s.ms, 0);
    if (!list.length || total <= 0) {
      return { done: true, stepIndex: -1, cycle: repeat, stepRemainingMs: 0,
        totalRemainingMs: 0, totalMs: 0 };
    }
    const grand = total * repeat;
    const elapsed = Math.max(0, elapsedMs);
    if (elapsed >= grand) {
      return { done: true, stepIndex: list.length - 1, cycle: repeat,
        stepRemainingMs: 0, totalRemainingMs: 0, totalMs: grand };
    }
    const cycle = Math.floor(elapsed / total) + 1;
    let within = elapsed % total;
    let idx = 0;
    while (idx < list.length && within >= list[idx].ms) {
      within -= list[idx].ms; idx += 1;
    }
    return {
      done: false, stepIndex: idx, cycle,
      stepElapsedMs: within,
      stepRemainingMs: list[idx].ms - within,
      totalRemainingMs: grand - elapsed,
      totalMs: grand,
    };
  }

  /* ---- interval beep ---- */
  /* Milliseconds until the next interval beep, given elapsed time.
     Beeps land on exact multiples of intervalMs (not at 0, not at finish
     unless the caller allows it). count = beeps already due. */
  function intervalState(elapsedMs, intervalMs) {
    intervalMs = Math.max(0, Math.round(Number(intervalMs) || 0));
    if (!intervalMs) return { count: 0, nextInMs: null };
    const elapsed = Math.max(0, elapsedMs);
    const count = Math.floor(elapsed / intervalMs);
    return { count, nextInMs: (count + 1) * intervalMs - elapsed };
  }

  /* ---- countdown to a date/time ---- */
  function countdownParts(targetTs, nowTs) {
    const diff = targetTs - nowTs;
    const abs = Math.abs(diff);
    const totalSec = Math.floor(abs / 1000);
    return {
      past: diff < 0,
      totalMs: diff,
      days: Math.floor(totalSec / 86400),
      h: Math.floor((totalSec % 86400) / 3600),
      m: Math.floor((totalSec % 3600) / 60),
      s: totalSec % 60,
    };
  }
  /* Parse ?to=<ISO date or epoch seconds>&label= share params. */
  function parseTargetParam(search) {
    try {
      const q = new URLSearchParams(search || "");
      const to = q.get("to");
      if (!to) return null;
      let ts = /^\d+$/.test(to) ? Number(to) * 1000 : Date.parse(to);
      if (!Number.isFinite(ts)) return null;
      return { targetTs: ts, label: (q.get("label") || "").slice(0, 40) };
    } catch (e) { return null; }
  }

  /* Snooze target: now + custom minutes/seconds (min 5 seconds). */
  function snoozeTarget(nowTs, minutes, seconds) {
    const ms = Math.max(5000, hmsToMs(0, minutes, seconds));
    return nowTs + ms;
  }

  /* One independent stopwatch lane's elapsed time. */
  function laneElapsedMs(bankedMs, startTs, running, nowTs) {
    return Math.max(0, bankedMs) + (running ? Math.max(0, nowTs - startTs) : 0);
  }

  return {
    pad, formatClock, formatStopwatch, hmsToMs, msToHms, clampInt,
    remainingMs, progress01, alarmTarget, isTomorrow,
    nextPomodoroPhase, lapStats, parseDurationParam, durationLabel,
    sanitizeSteps, routineTotalMs, routinePosition, intervalState,
    countdownParts, parseTargetParam, snoozeTarget, laneElapsedMs,
  };
});
