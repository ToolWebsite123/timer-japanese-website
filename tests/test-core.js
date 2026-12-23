/* Node tests for core.js pure math. Run: node tests/test-core.js */
"use strict";
const assert = require("assert");
const C = require("../core.js");

let passed = 0;
function eq(actual, expected, name) {
  assert.deepStrictEqual(actual, expected, `${name}: ${JSON.stringify(actual)} !== ${JSON.stringify(expected)}`);
  passed += 1;
  console.log(`ok - ${name}`);
}

/* formatClock */
eq(C.formatClock(0), "00:00", "formatClock 0");
eq(C.formatClock(5 * 60 * 1000), "05:00", "formatClock 5min");
eq(C.formatClock(59_500), "01:00", "formatClock ceil 59.5s -> 01:00 (never early 00:00)");
eq(C.formatClock(59_500, { ceil: false }), "00:59", "formatClock floor");
eq(C.formatClock(3_661_000), "1:01:01", "formatClock hours");
eq(C.formatClock(-5000), "00:00", "formatClock negative clamps");

/* formatStopwatch */
eq(C.formatStopwatch(0), "00:00.00", "stopwatch 0");
eq(C.formatStopwatch(61_234), "01:01.23", "stopwatch 61.234s");
eq(C.formatStopwatch(3_661_789), "1:01:01.78", "stopwatch hours");

/* hms conversions */
eq(C.hmsToMs(1, 2, 3), 3_723_000, "hmsToMs");
eq(C.hmsToMs(0, 90, 0), 5_400_000, "hmsToMs minutes overflow allowed");
eq(C.hmsToMs("x", -5, ""), 0, "hmsToMs invalid -> 0");
eq(C.msToHms(3_723_000), { h: 1, m: 2, s: 3 }, "msToHms");

/* countdown remaining / overtime / pause-resume math */
const t0 = 1_700_000_000_000;
eq(C.remainingMs(t0 + 60_000, t0), 60_000, "remaining at start");
eq(C.remainingMs(t0 + 60_000, t0 + 75_000), -15_000, "remaining negative = overtime 15s");
/* pause at 45s elapsed (15s left), resume 10 min later: new target = resume + 15s */
const pausedRemaining = C.remainingMs(t0 + 60_000, t0 + 45_000);
eq(pausedRemaining, 15_000, "pause remaining");
eq(C.remainingMs(t0 + 600_000 + pausedRemaining, t0 + 600_000), 15_000, "resume keeps remaining");
/* background: tab hidden whole minute, remaining still exact from timestamps */
eq(C.remainingMs(t0 + 300_000, t0 + 299_999), 1, "background accuracy 1ms before finish");

/* progress */
eq(C.progress01(60_000, t0 + 60_000, t0), 0, "progress start");
eq(C.progress01(60_000, t0 + 60_000, t0 + 30_000), 0.5, "progress half");
eq(C.progress01(60_000, t0 + 60_000, t0 + 90_000), 1, "progress clamps at 1");

/* alarm target incl. next-day */
const morning = new Date(2026, 11, 23, 6, 30, 0).getTime(); // 2026-12-23 06:30 local
eq(new Date(C.alarmTarget(morning, 7, 0)).getHours(), 7, "alarm later today hour");
eq(C.isTomorrow(morning, C.alarmTarget(morning, 7, 0)), false, "alarm later today not tomorrow");
const past = C.alarmTarget(morning, 6, 0);
eq(C.isTomorrow(morning, past), true, "alarm past time -> tomorrow");
eq(new Date(past).getDate(), 24, "alarm tomorrow date");
eq(C.alarmTarget(morning, 6, 30) > morning, true, "alarm exactly now -> tomorrow (strictly future)");

/* pomodoro transitions */
eq(C.nextPomodoroPhase("focus", 0, 4), { phase: "short", completedFocus: 1 }, "pomo focus->short");
eq(C.nextPomodoroPhase("short", 1, 4), { phase: "focus", completedFocus: 1 }, "pomo short->focus");
eq(C.nextPomodoroPhase("focus", 3, 4), { phase: "long", completedFocus: 4 }, "pomo 4th focus->long");
eq(C.nextPomodoroPhase("long", 4, 4), { phase: "focus", completedFocus: 4 }, "pomo long->focus");
eq(C.nextPomodoroPhase("focus", 7, 4), { phase: "long", completedFocus: 8 }, "pomo 8th focus->long again");

/* lap stats */
eq(C.lapStats([]), { splits: [], fastest: -1, slowest: -1 }, "laps empty");
eq(C.lapStats([10_000]), { splits: [10_000], fastest: -1, slowest: -1 }, "laps single");
eq(C.lapStats([10_000, 25_000, 33_000]),
  { splits: [10_000, 15_000, 8_000], fastest: 2, slowest: 1 }, "laps splits/fastest/slowest");

/* ?t= param */
eq(C.parseDurationParam("?t=300"), 300_000, "param t=300");
eq(C.parseDurationParam(""), null, "param absent");
eq(C.parseDurationParam("?t=0"), null, "param zero invalid");
eq(C.parseDurationParam("?t=-5"), null, "param negative invalid");
eq(C.parseDurationParam("?t=abc"), null, "param text invalid");
eq(C.parseDurationParam("?t=99999999"), null, "param too large invalid");

/* duration label */
eq(C.durationLabel(10_000), "10秒", "label 10s");
eq(C.durationLabel(300_000), "5分", "label 5min");
eq(C.durationLabel(90_000), "1分30秒", "label 1m30s");
eq(C.durationLabel(3_600_000), "1時間", "label 1h");

/* routine sequence */
const steps = [
  { label: "数学", ms: 60 * 60 * 1000 },
  { label: "英単語", ms: 30 * 60 * 1000 },
  { label: "休憩", ms: 5 * 60 * 1000 },
];
eq(C.routineTotalMs(steps), 95 * 60 * 1000, "routine total 95min");
eq(C.sanitizeSteps([{ label: "x", ms: 500 }])[0].ms, 1000, "routine step min 1s");
eq(C.sanitizeSteps("nope"), [], "routine sanitize non-array");
let pos = C.routinePosition(steps, 0, 1);
eq([pos.stepIndex, pos.cycle, pos.done], [0, 1, false], "routine at start");
pos = C.routinePosition(steps, 61 * 60 * 1000, 1);
eq([pos.stepIndex, pos.stepRemainingMs], [1, 29 * 60 * 1000], "routine second step");
pos = C.routinePosition(steps, 95 * 60 * 1000, 2);
eq([pos.stepIndex, pos.cycle, pos.totalRemainingMs],
  [0, 2, 95 * 60 * 1000], "routine second cycle");
pos = C.routinePosition(steps, 190 * 60 * 1000, 2);
eq(pos.done, true, "routine done after repeat");
eq(C.routinePosition([], 0, 1).done, true, "routine empty done");

/* interval beep */
eq(C.intervalState(0, 120_000), { count: 0, nextInMs: 120_000 }, "interval start");
eq(C.intervalState(119_000, 120_000), { count: 0, nextInMs: 1000 }, "interval near beep");
eq(C.intervalState(120_000, 120_000), { count: 1, nextInMs: 120_000 }, "interval first beep due");
eq(C.intervalState(370_000, 120_000).count, 3, "interval count 3");
eq(C.intervalState(5000, 0), { count: 0, nextInMs: null }, "interval off");

/* countdown to date/time */
const cdTarget = t0 + (2 * 86400 + 3 * 3600 + 4 * 60 + 5) * 1000;
eq(C.countdownParts(cdTarget, t0),
  { past: false, totalMs: cdTarget - t0, days: 2, h: 3, m: 4, s: 5 },
  "countdown parts 2d3h4m5s");
eq(C.countdownParts(t0 - 61_000, t0).past, true, "countdown past flag");
eq(C.parseTargetParam("?to=2030-01-01T00:00:00.000Z&label=x").label, "x",
  "countdown param label");
eq(C.parseTargetParam("?to=1893456000").targetTs, 1893456000 * 1000,
  "countdown param epoch seconds");
eq(C.parseTargetParam("?to=banana"), null, "countdown param invalid");
eq(C.parseTargetParam(""), null, "countdown param absent");

/* snooze + lanes */
eq(C.snoozeTarget(t0, 7, 30), t0 + 450_000, "snooze custom 7m30s");
eq(C.snoozeTarget(t0, 0, 0), t0 + 5000, "snooze minimum 5s");
eq(C.laneElapsedMs(5000, t0, true, t0 + 3000), 8000, "lane running elapsed");
eq(C.laneElapsedMs(5000, t0, false, t0 + 3000), 5000, "lane paused elapsed");

/* multiple alarms + weekday repeat (local time construction) */
const wed = new Date(2026, 11, 23, 6, 0, 0).getTime(); // Wed 2026-12-23 06:00 local
eq(new Date(wed).getDay(), 3, "fixture is Wednesday");
eq(C.nextAlarmFire(wed, 7, 0, []), new Date(2026, 11, 23, 7, 0).getTime(),
  "one-time alarm later today");
eq(C.nextAlarmFire(wed, 5, 0, []), new Date(2026, 11, 24, 5, 0).getTime(),
  "one-time alarm past time -> tomorrow");
eq(C.nextAlarmFire(wed, 7, 0, [1, 2, 3, 4, 5]),
  new Date(2026, 11, 23, 7, 0).getTime(), "weekday alarm today Wed");
eq(C.nextAlarmFire(wed, 5, 0, [1, 2, 3, 4, 5]),
  new Date(2026, 11, 24, 5, 0).getTime(), "weekday alarm past -> Thu");
const fri = new Date(2026, 11, 25, 8, 0, 0).getTime(); // Fri 08:00
eq(C.nextAlarmFire(fri, 7, 0, [1, 2, 3, 4, 5]),
  new Date(2026, 11, 28, 7, 0).getTime(), "weekday alarm Fri past -> Mon");
eq(C.nextAlarmFire(fri, 7, 0, [0, 6]),
  new Date(2026, 11, 26, 7, 0).getTime(), "weekend alarm Fri -> Sat");
eq(C.nextAlarmFire(wed, 6, 0, [3]),
  new Date(2026, 11, 30, 6, 0).getTime(), "same weekday exact now -> next week");
eq(C.alarmDaysLabel([]), "一回だけ", "days label one-time");
eq(C.alarmDaysLabel([0,1,2,3,4,5,6]), "毎日", "days label daily");
eq(C.alarmDaysLabel([5,1,2,3,4]), "平日（月〜金）", "days label weekdays unsorted");
eq(C.alarmDaysLabel([6,0]), "週末（土・日）", "days label weekend");
eq(C.alarmDaysLabel([2,4]), "火・木曜日", "days label Tue Thu");
eq(C.sanitizeAlarms([{time:"7:05",label:"起床",days:[1,1,9,-1],enabled:true},
  {time:"bad"}, "junk", null]).length, 4, "sanitize alarms keeps capped list");
eq(C.sanitizeAlarms([{time:"7:05",days:[1,1,9]}])[0],
  {id:"a1",time:"07:05",label:"",days:[1],enabled:true}, "sanitize alarm fields");
const nextA = C.nextEnabledAlarm([
  {id:"x",time:"09:00",label:"遅い",days:[],enabled:true},
  {id:"y",time:"07:30",label:"早い",days:[],enabled:true},
  {id:"z",time:"06:30",label:"無効",days:[],enabled:false},
], wed);
eq(nextA.alarm.id, "y", "next enabled alarm picks earliest");
eq(nextA.fireTs, new Date(2026, 11, 23, 7, 30).getTime(), "next enabled fire ts");
eq(C.nextEnabledAlarm([{time:"07:00",enabled:false}], wed), null,
  "no enabled alarm -> null");

/* share links */
const shareQ = C.buildTimerShareQuery({seconds:300,label:"数学",sound:"chime",
  intervalSec:120,tick:true,flash:false});
eq(C.parseTimerShare("?" + shareQ),
  {ms:300000,label:"数学",sound:"chime",intervalSec:120,tick:true,flash:false},
  "timer share roundtrip label/sound/interval/tick/flash");
eq(C.parseTimerShare("?t=60&sound=custom").sound, null,
  "timer share rejects custom sound");
eq(C.parseTimerShare("?t=60&sound=evil&interval=-5").intervalSec, 0,
  "timer share sanitizes interval");
eq(C.parseTimerShare("?label=x"), null, "timer share needs duration");
const routineCode = C.encodeRoutineShare(
  [{label:"数学",ms:3600000},{label:"休憩",ms:300000}], 3);
eq(C.decodeRoutineShare(routineCode),
  {steps:[{label:"数学",ms:3600000},{label:"休憩",ms:300000}],repeat:3},
  "routine share roundtrip Japanese labels");
eq(C.decodeRoutineShare("!!!not-base64!!!"), null, "routine share invalid");
eq(C.decodeRoutineShare("x".repeat(5000)), null, "routine share length guard");
eq(C.decodeRoutineShare(C.encodeRoutineShare([{label:"<script>",ms:1000}], 1))
  .steps[0].label, "<script>", "routine share label kept as text (escaped at render)");

/* running-state restore math */
eq(C.restoreCountdown({state:"running",targetTs:t0+60000}, t0),
  {status:"running",remainingMs:60000}, "restore running remaining");
eq(C.restoreCountdown({state:"running",targetTs:t0-5000}, t0),
  {status:"finished-away",remainingMs:0,overtimeMs:5000},
  "restore finished while away");
eq(C.restoreCountdown({state:"paused",pausedRemainingMs:42000}, t0),
  {status:"paused",remainingMs:42000}, "restore paused");
eq(C.restoreCountdown({state:"finished",targetTs:t0-9000}, t0),
  {status:"finished",remainingMs:0,overtimeMs:9000}, "restore finished");
eq(C.restoreCountdown(null, t0), {status:"none"}, "restore none");
eq(C.restoreCountdown({state:"running"}, t0), {status:"none"},
  "restore running without target -> none");


console.log(`\n${passed} tests passed`);

/* ---- v5 unique tools ---- */
const QR = require("../qr.js");
/* HIIT phase math: prepare10 work20 rest10 x8 = 10+8*20+7*10=240s */
const tabata = { prepareSec: 10, workSec: 20, restSec: 10, rounds: 8, sets: 1, setRestSec: 60 };
eq(C.hiitTotalMs(tabata), 240000, "hiit tabata total");
eq(C.hiitPosition(tabata, 0).phase, "prepare", "hiit starts prepare");
eq(C.hiitPosition(tabata, 10000).phase, "work", "hiit work after prepare");
eq(C.hiitPosition(tabata, 10000).round, 1, "hiit round 1");
eq(C.hiitPosition(tabata, 30000).phase, "rest", "hiit rest after work");
eq(C.hiitPosition(tabata, 40000).round, 2, "hiit round 2");
eq(C.hiitPosition(tabata, 239999).done, false, "hiit not done before end");
eq(C.hiitPosition(tabata, 240000).done, true, "hiit done at total");
eq(C.hiitPosition(tabata, 10000).segmentRemainingMs, 20000, "hiit segment remaining");
/* sets: work10 rest5 x2 rounds, setRest30, 2 sets = 10+5+10+30+10+5+10=80 */
const setsCfg = { prepareSec: 0, workSec: 10, restSec: 5, rounds: 2, sets: 2, setRestSec: 30 };
eq(C.hiitTotalMs(setsCfg), 80000, "hiit sets total");
eq(C.hiitPosition(setsCfg, 25000).phase, "setRest", "hiit set rest phase");
eq(C.hiitPosition(setsCfg, 55000).set, 2, "hiit second set");
eq(C.sanitizeHiit({ workSec: 0, rounds: 500 }).workSec, 1, "hiit sanitize work min");
eq(C.sanitizeHiit({ rounds: 500 }).rounds, 99, "hiit sanitize rounds cap");

/* tap tempo */
eq(C.tapTempoBpm([0, 500, 1000, 1500]), 120, "tap tempo 120bpm");
eq(C.tapTempoBpm([0, 1000]), 60, "tap tempo 60bpm");
eq(C.tapTempoBpm([0]), null, "tap tempo one tap null");
eq(C.tapTempoBpm([]), null, "tap tempo empty null");
eq(C.tapTempoBpm([0, 100]), 240, "tap tempo clamps 240");
eq(C.tapTempoBpm([0, 4000]), 30, "tap tempo clamps 30");

/* breathing cycles */
eq(C.breathingPosition("box", 0).label, "吸う", "breath box inhale");
eq(C.breathingPosition("box", 4000).label, "止める", "breath box hold");
eq(C.breathingPosition("box", 8000).label, "吐く", "breath box exhale");
eq(C.breathingPosition("box", 16000).cycle, 2, "breath box cycle 2");
eq(C.breathingPosition("relax", 4000).phaseRemainingMs, 7000, "breath 4-7-8 hold 7s");
eq(C.breathingPosition("nope", 0).label, "吸う", "breath unknown pattern falls back");

/* countdown templates */
const dec23 = new Date(2026, 11, 23, 12, 0).getTime();
eq(C.countdownTemplate("newYear", dec23).targetTs,
  new Date(2027, 0, 1).getTime(), "template new year");
eq(C.countdownTemplate("newYear", dec23).label, "新年", "template new year label");
eq(C.countdownTemplate("exam", dec23).targetTs > dec23, true, "template exam future");
eq(new Date(C.countdownTemplate("exam", dec23).targetTs).getHours(), 9, "template exam 09:00");
eq(C.countdownTemplate("deadline", dec23).targetTs > dec23, true, "template deadline future");
eq(C.countdownTemplate("bogus", dec23), null, "template unknown null");

/* chess clock + byoyomi */
let game = { remainingMs: [600000, 600000], active: null, lastTs: 0, byoyomiMs: 30000, byoyomiUsed: [false, false] };
game = C.chessPress(game, 1000);
eq(game.active, 0, "chess first press starts sente");
game = C.chessPress(game, 11000);
eq(game.remainingMs[0], 590000, "chess sente used 10s");
eq(game.active, 1, "chess switches to gote");
eq(C.chessRemaining(game, 16000)[1], 595000, "chess gote counting");
let byo = { remainingMs: [5000, 600000], active: 0, lastTs: 0, byoyomiMs: 30000, byoyomiUsed: [false, false] };
byo = C.chessPress(byo, 8000);
eq(byo.remainingMs[0], 30000, "chess enters byoyomi");
eq(byo.byoyomiUsed[0], true, "chess byoyomi flag");

/* QR encoder structure (decode verified separately with zxing) */
const qr1 = QR.makeMatrix("HELLO WORLD");
eq(qr1.version, 1, "qr short text v1");
eq(qr1.size, 21, "qr v1 size 21");
eq(qr1.modules[0][0] && qr1.modules[0][6] && qr1.modules[6][0], true, "qr finder corners dark");
eq(qr1.modules[1][1], false, "qr finder inner light");
const qrUrl = QR.makeMatrix("https://timer-japanese-website.morecodetranslator.workers.dev/countdown.html?to=2027-01-01T00%3A00%3A00.000Z");
eq(qrUrl.size, qrUrl.version * 4 + 17, "qr size formula");
eq(QR.makeMatrix("x".repeat(231)), null, "qr too long null");
eq(QR.dataCapacityBytes(9), 230, "qr v9 capacity");
