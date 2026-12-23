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


  /* ---- multiple alarms with weekday repeat ---- */
  /* days: array of 0(Sun)..6(Sat). Empty/null = one-time (next occurrence).
     Returns epoch ms of the next fire strictly after nowTs. */
  function nextAlarmFire(nowTs, hh, mm, days) {
    hh = clampInt(hh, 0, 23); mm = clampInt(mm, 0, 59);
    const wanted = Array.isArray(days)
      ? days.filter((d) => Number.isInteger(d) && d >= 0 && d <= 6) : [];
    for (let add = 0; add <= 7; add++) {
      const d = new Date(nowTs);
      d.setDate(d.getDate() + add);
      d.setHours(hh, mm, 0, 0);
      if (d.getTime() <= nowTs) continue;
      if (wanted.length && !wanted.includes(d.getDay())) continue;
      return d.getTime();
    }
    return alarmTarget(nowTs, hh, mm);
  }
  const WEEKDAY_JA = ["日", "月", "火", "水", "木", "金", "土"];
  function alarmDaysLabel(days) {
    const wanted = Array.isArray(days)
      ? [...new Set(days.filter((d) => Number.isInteger(d) && d >= 0 && d <= 6))]
        .sort((a, b) => a - b) : [];
    if (!wanted.length) return "一回だけ";
    if (wanted.length === 7) return "毎日";
    if (wanted.join() === "1,2,3,4,5") return "平日（月〜金）";
    if (wanted.join() === "0,6") return "週末（土・日）";
    return wanted.map((d) => WEEKDAY_JA[d]).join("・") + "曜日";
  }
  function sanitizeAlarms(list) {
    if (!Array.isArray(list)) return [];
    return list.slice(0, 20).map((a, i) => {
      const m = /^([01]?\d|2[0-3]):([0-5]\d)$/.exec(String((a && a.time) || ""));
      return {
        id: String((a && a.id) || `a${i + 1}`).slice(0, 40),
        time: m ? `${pad(Number(m[1]))}:${m[2]}` : "07:00",
        label: String((a && a.label) || "").slice(0, 30),
        days: Array.isArray(a && a.days)
          ? [...new Set(a.days.filter((d) => Number.isInteger(d) && d >= 0 && d <= 6))]
          : [],
        enabled: !a || a.enabled !== false,
      };
    });
  }
  /* Earliest enabled alarm fire after nowTs: {alarm, fireTs} or null. */
  function nextEnabledAlarm(alarms, nowTs) {
    let best = null;
    sanitizeAlarms(alarms).forEach((alarm) => {
      if (!alarm.enabled) return;
      const [hh, mm] = alarm.time.split(":").map(Number);
      const fireTs = nextAlarmFire(nowTs, hh, mm, alarm.days);
      if (!best || fireTs < best.fireTs) best = { alarm, fireTs };
    });
    return best;
  }

  /* ---- share links ---- */
  const SHARE_SOUNDS = ["bell", "chime", "beep", "digital", "soft", "none"];
  function buildTimerShareQuery(opts) {
    const q = new URLSearchParams();
    q.set("t", String(Math.round(clampInt(opts.seconds, 1, 99 * 3600))));
    if (opts.label) q.set("label", String(opts.label).slice(0, 40));
    if (SHARE_SOUNDS.includes(opts.sound)) q.set("sound", opts.sound);
    if (opts.intervalSec > 0) q.set("interval", String(clampInt(opts.intervalSec, 1, 999 * 60)));
    if (opts.tick) q.set("tick", "1");
    if (opts.flash === false) q.set("flash", "0");
    return q.toString();
  }
  function parseTimerShare(search) {
    const ms = parseDurationParam(search);
    if (!ms) return null;
    try {
      const q = new URLSearchParams(search || "");
      const sound = SHARE_SOUNDS.includes(q.get("sound")) ? q.get("sound") : null;
      const intervalSec = clampInt(q.get("interval"), 0, 999 * 60);
      return {
        ms,
        label: (q.get("label") || "").slice(0, 40),
        sound,
        intervalSec: intervalSec > 0 ? intervalSec : 0,
        tick: q.get("tick") === "1",
        flash: q.get("flash") === "0" ? false : null,
      };
    } catch (e) { return { ms, label: "", sound: null, intervalSec: 0, tick: false, flash: null }; }
  }
  function b64urlEncode(text) {
    const bytes = new TextEncoder().encode(text);
    let bin = "";
    bytes.forEach((b) => { bin += String.fromCharCode(b); });
    const b64 = typeof btoa !== "undefined" ? btoa(bin)
      : Buffer.from(bytes).toString("base64");
    return b64.replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  }
  function b64urlDecode(str) {
    const b64 = String(str).replace(/-/g, "+").replace(/_/g, "/");
    const padded = b64 + "=".repeat((4 - b64.length % 4) % 4);
    let bytes;
    if (typeof atob !== "undefined") {
      const bin = atob(padded);
      bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
    } else {
      bytes = new Uint8Array(Buffer.from(padded, "base64"));
    }
    return new TextDecoder().decode(bytes);
  }
  /* Routine share: ?r=<base64url JSON {s:[[label,seconds],...],r:repeat}> */
  function encodeRoutineShare(steps, repeat) {
    const clean = sanitizeSteps(steps);
    return b64urlEncode(JSON.stringify({
      s: clean.map((s) => [s.label, Math.round(s.ms / 1000)]),
      r: clampInt(repeat, 1, 99),
    }));
  }
  function decodeRoutineShare(str) {
    try {
      if (!str || String(str).length > 4000) return null;
      const data = JSON.parse(b64urlDecode(String(str)));
      if (!data || !Array.isArray(data.s) || !data.s.length) return null;
      const steps = sanitizeSteps(data.s.slice(0, 30).map((pair) => ({
        label: Array.isArray(pair) ? pair[0] : "",
        ms: (Array.isArray(pair) ? Number(pair[1]) : 0) * 1000,
      })));
      if (!steps.length) return null;
      return { steps, repeat: clampInt(data.r, 1, 99) };
    } catch (e) { return null; }
  }

  /* ---- running-state restore ---- */
  /* saved: {state:"running"|"paused"|"finished", targetTs, pausedRemainingMs}
     Returns {status, remainingMs, overtimeMs}. "finished-away" means the
     end time passed while the page was closed: show finished honestly,
     do not fake a ring. */
  function restoreCountdown(saved, nowTs) {
    if (!saved || typeof saved !== "object") return { status: "none" };
    if (saved.state === "paused") {
      return { status: "paused",
        remainingMs: Math.max(0, Number(saved.pausedRemainingMs) || 0) };
    }
    if (saved.state === "running" && Number.isFinite(saved.targetTs)) {
      const rem = saved.targetTs - nowTs;
      return rem > 0
        ? { status: "running", remainingMs: rem }
        : { status: "finished-away", remainingMs: 0, overtimeMs: -rem };
    }
    if (saved.state === "finished" && Number.isFinite(saved.targetTs)) {
      return { status: "finished", remainingMs: 0,
        overtimeMs: Math.max(0, nowTs - saved.targetTs) };
    }
    return { status: "none" };
  }

  /* ---- HIIT / interval training ---- */
  /* cfg: {prepareSec, workSec, restSec, rounds, sets, setRestSec}
     Position at elapsedMs. Phases: prepare -> (work -> rest) x rounds,
     setRest between sets (no rest after the final work of a set when it
     is the last round overall; between sets setRest replaces rest). */
  function sanitizeHiit(cfg) {
    cfg = cfg || {};
    return {
      prepareSec: clampInt(cfg.prepareSec, 0, 600),
      workSec: clampInt(cfg.workSec, 1, 3600),
      restSec: clampInt(cfg.restSec, 0, 3600),
      rounds: clampInt(cfg.rounds, 1, 99),
      sets: clampInt(cfg.sets, 1, 20),
      setRestSec: clampInt(cfg.setRestSec, 0, 3600),
    };
  }
  function hiitSegments(cfg) {
    const c = sanitizeHiit(cfg);
    const segs = [];
    if (c.prepareSec > 0) segs.push({ phase: "prepare", ms: c.prepareSec * 1000, round: 0, set: 1 });
    for (let set = 1; set <= c.sets; set++) {
      for (let round = 1; round <= c.rounds; round++) {
        segs.push({ phase: "work", ms: c.workSec * 1000, round, set });
        const lastOverall = set === c.sets && round === c.rounds;
        if (lastOverall) break;
        if (round === c.rounds) {
          if (c.setRestSec > 0) segs.push({ phase: "setRest", ms: c.setRestSec * 1000, round, set });
        } else if (c.restSec > 0) {
          segs.push({ phase: "rest", ms: c.restSec * 1000, round, set });
        }
      }
    }
    return segs;
  }
  function hiitTotalMs(cfg) {
    return hiitSegments(cfg).reduce((a, s) => a + s.ms, 0);
  }
  function hiitPosition(cfg, elapsedMs) {
    const segs = hiitSegments(cfg);
    const totalMs = segs.reduce((a, s) => a + s.ms, 0);
    const elapsed = Math.max(0, elapsedMs);
    if (elapsed >= totalMs) {
      const last = segs[segs.length - 1];
      return { done: true, phase: "done", round: last.round, set: last.set,
        segmentRemainingMs: 0, totalRemainingMs: 0, totalMs, segmentIndex: segs.length - 1 };
    }
    let within = elapsed;
    for (let i = 0; i < segs.length; i++) {
      if (within < segs[i].ms) {
        return { done: false, phase: segs[i].phase, round: segs[i].round,
          set: segs[i].set, segmentElapsedMs: within,
          segmentRemainingMs: segs[i].ms - within,
          totalRemainingMs: totalMs - elapsed, totalMs, segmentIndex: i };
      }
      within -= segs[i].ms;
    }
    return { done: true, phase: "done", round: 0, set: 0,
      segmentRemainingMs: 0, totalRemainingMs: 0, totalMs, segmentIndex: segs.length - 1 };
  }

  /* ---- metronome tap tempo ---- */
  /* taps: ascending epoch ms. Uses the last up-to-8 taps; returns BPM
     rounded, clamped 30..240, or null when fewer than 2 usable taps. */
  function tapTempoBpm(taps) {
    if (!Array.isArray(taps)) return null;
    const clean = taps.filter((t) => Number.isFinite(t)).slice(-8);
    if (clean.length < 2) return null;
    const span = clean[clean.length - 1] - clean[0];
    if (span <= 0) return null;
    const bpm = Math.round(60000 / (span / (clean.length - 1)));
    return Math.min(240, Math.max(30, bpm));
  }

  /* ---- breathing timer ---- */
  const BREATH_PATTERNS = {
    box:    { label: "ボックス呼吸 4-4-4-4", phases: [["吸う", 4], ["止める", 4], ["吐く", 4], ["止める", 4]] },
    relax:  { label: "4-7-8呼吸", phases: [["吸う", 4], ["止める", 7], ["吐く", 8]] },
    calm:   { label: "ゆっくり呼吸 4-4-6", phases: [["吸う", 4], ["止める", 4], ["吐く", 6]] },
    equal:  { label: "等間隔呼吸 5-5", phases: [["吸う", 5], ["吐く", 5]] },
  };
  function breathingPosition(patternId, elapsedMs) {
    const pattern = BREATH_PATTERNS[patternId] || BREATH_PATTERNS.box;
    const cycleMs = pattern.phases.reduce((a, p) => a + p[1] * 1000, 0);
    const elapsed = Math.max(0, elapsedMs);
    const cycle = Math.floor(elapsed / cycleMs) + 1;
    let within = elapsed % cycleMs;
    for (let i = 0; i < pattern.phases.length; i++) {
      const [label, sec] = pattern.phases[i];
      const ms = sec * 1000;
      if (within < ms) {
        return { label, phaseIndex: i, cycle, cycleMs,
          phaseElapsedMs: within, phaseRemainingMs: ms - within,
          phaseProgress01: within / ms };
      }
      within -= ms;
    }
    return { label: pattern.phases[0][0], phaseIndex: 0, cycle, cycleMs,
      phaseElapsedMs: 0, phaseRemainingMs: pattern.phases[0][1] * 1000,
      phaseProgress01: 0 };
  }

  /* ---- countdown templates ---- */
  /* Returns {targetTs, label} for a template id relative to nowTs.
     Dates are editable defaults, not claims about real exam dates. */
  function countdownTemplate(id, nowTs) {
    const now = new Date(nowTs);
    const y = now.getFullYear();
    if (id === "newYear") {
      let ts = new Date(y + 1, 0, 1).getTime();
      return { targetTs: ts, label: "新年" };
    }
    if (id === "exam") {
      /* default: 30 days ahead at 09:00, user edits the real date */
      const d = new Date(nowTs + 30 * 86400000);
      d.setHours(9, 0, 0, 0);
      return { targetTs: d.getTime(), label: "試験" };
    }
    if (id === "birthday") {
      const d = new Date(nowTs + 7 * 86400000);
      d.setHours(0, 0, 0, 0);
      return { targetTs: d.getTime(), label: "誕生日" };
    }
    if (id === "deadline") {
      const d = new Date(nowTs + 86400000);
      d.setHours(17, 0, 0, 0);
      if (d.getTime() <= nowTs) d.setDate(d.getDate() + 1);
      return { targetTs: d.getTime(), label: "締切" };
    }
    return null;
  }

  /* ---- chess / shogi clock ---- */
  /* state: {remainingMs:[a,b], active:0|1|null, lastTs, byoyomiMs,
     byoyomiUsed:[bool,bool]} Pure transition helpers for tests. */
  function chessPress(state, nowTs) {
    const s = {
      remainingMs: state.remainingMs.slice(),
      active: state.active, lastTs: state.lastTs,
      byoyomiMs: state.byoyomiMs || 0,
      byoyomiUsed: (state.byoyomiUsed || [false, false]).slice(),
    };
    if (s.active === null || s.active === undefined) {
      s.active = 0; s.lastTs = nowTs; return s;
    }
    const elapsed = Math.max(0, nowTs - s.lastTs);
    s.remainingMs[s.active] = Math.max(0, s.remainingMs[s.active] - elapsed);
    /* entering byoyomi: main time exhausted -> byoyomi period starts */
    if (s.remainingMs[s.active] === 0 && s.byoyomiMs > 0 && !s.byoyomiUsed[s.active]) {
      s.remainingMs[s.active] = s.byoyomiMs;
      s.byoyomiUsed[s.active] = true;
    }
    s.active = s.active === 0 ? 1 : 0;
    s.lastTs = nowTs;
    return s;
  }
  function chessRemaining(state, nowTs) {
    const rem = state.remainingMs.slice();
    if (state.active !== null && state.active !== undefined) {
      rem[state.active] = Math.max(0,
        rem[state.active] - Math.max(0, nowTs - state.lastTs));
    }
    return rem;
  }

  return {
    pad, formatClock, formatStopwatch, hmsToMs, msToHms, clampInt,
    remainingMs, progress01, alarmTarget, isTomorrow,
    nextPomodoroPhase, lapStats, parseDurationParam, durationLabel,
    sanitizeSteps, routineTotalMs, routinePosition, intervalState,
    countdownParts, parseTargetParam, snoozeTarget, laneElapsedMs,
    nextAlarmFire, alarmDaysLabel, sanitizeAlarms, nextEnabledAlarm,
    buildTimerShareQuery, parseTimerShare,
    encodeRoutineShare, decodeRoutineShare, restoreCountdown,
    sanitizeHiit, hiitSegments, hiitTotalMs, hiitPosition,
    tapTempoBpm, BREATH_PATTERNS, breathingPosition,
    countdownTemplate, chessPress, chessRemaining,
  };
});
