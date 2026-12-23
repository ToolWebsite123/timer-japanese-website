# Japanese Timer site

Preview: https://toolwebsite123.github.io/timer-japanese-website/

Static site, no backend/database/AI, no external dependencies.
Keyword grouping/clustering and SEO content come later (owner order,
23 Dec 2026); domain not decided yet.

## Colour (final, user-preference research 23 Dec 2026)
Charcoal + soft golden amber, accent-only (no large amber panels, no
amber body text). Research summary: blue is the favourite colour
globally (YouGov, 23-33% across 10 countries) and in Japan (NRC 2019
n=11,863: blue #1 in every group, orange 5th of 7; Cross Marketing
2024 n=1,100: men blue #1, women pink #1, warm colours hard to use at
scale). Orange is the most-named least-favourite in the Hallock
survey (30%), though associated with "fun"; CXL finds contrast, not
hue, drives CTA clicks. NN/g 2023: dark/light/system preference is
roughly thirds, so the first visit follows the system preference and
the toggle choice persists. Competitors observed: timer.onl.jp
light+blue, online-timer.jp charcoal+sky-blue, OnlineAlarmKur
black+white/cyan, vClock charcoal+amber/orange digits,
pomodorotimer.online navy+violet. No reliable Japanese timer-user
colour data exists (not verified).

Final hex roles:
- Dark: bg #0B0C0C, surface #222222, accent #F4AE52 (soft golden;
  10.28:1 on bg, 8.35:1 on surface), hover/active #FA8112, dark text
  #0B0C0C on accent fills (10.28:1 / 7.66:1), cream digits #FAF3E1
  (~14.4:1), danger red #FF4646 kept distinct for finish/alarm.
- Light (warm cream): bg #FAF3E1, accent deepened within the amber
  family to #C77414 (#F4AE52 on cream is only 1.72:1, below AA
  non-text 3:1; #C77414 is 3.20:1 on cream, dark text on it 5.54:1),
  hover #B96A12, accent text/links #9C4A00 (5.59:1 on cream).
- Accent picker keeps blue (そら) and green (みどり) alternatives,
  plus さくら/ゆうやけ/すみれ, working in both modes.

## Pages
- `index.html` — タイマー (presets, 勉強/料理 chips, custom h/m/s, label/message,
  overtime, history, `?t=seconds`, 1秒tick, インターバル beep, visual-flash
  finish, notifications, 大画面 mode, up to 6 simultaneous mini timers)
- `stopwatch.html` — ストップウォッチ (lap/split, fastest/slowest, copy,
  up to 6 independent labeled lanes with start/stop/reset-all)
- `pomodoro.html` — ポモドーロタイマー (focus/short/long, cycles, auto-start,
  dots, hide-remaining/hide-counts, ToDo list, ambient sound, notifications)
- `routine.html` — ルーチンタイマー (labeled unequal steps, add/remove/reorder,
  repeat count, sound at each switch, saved in localStorage)
- `countdown.html` — カウントダウンタイマー (target date/time, days/h/m/s,
  quick targets, shareable `?to=<ISO>&label=`)
- `alarm.html` — アラーム (clock time, today/tomorrow, label, countdown,
  custom + preset snooze)

Shared: `styles.css` (light/dark + 6 accent colour themes), `core.js`
(pure time math incl. routine/interval/countdown/snooze/lane helpers),
`common.js` (theme/accent, WebAudio sounds + obvious 音をテスト test,
custom sound file played locally only — never uploaded, not saved —
gentle beep/tick, ambient noise, visual-flash finish, browser
notifications, tab-title countdown/flash, fullscreen, 大画面 mode,
wake lock, keyboard shortcuts).

All countdowns use target-timestamp math, so background tabs cannot
drift; finish is also re-checked when the tab becomes visible again.
Plain limit, stated in the help text: if the browser/tab is fully
closed, nothing can ring — a static page cannot run while closed.

## Preview locally
```bash
cd ~/workspace/new-tool-sites/timer
python3 -m http.server 8765
# open http://localhost:8765/index.html
```

## Tests
```bash
node tests/test-core.js   # 67 pure-math tests, no dependencies
node tests/e2e.js         # 175 browser checks incl. system light/dark
                          # first visit + toggle persistence; needs
                          # playwright-core + Chromium (server running)
```
Screenshots from the E2E run are in `screenshots/`
(desktop 1280px + mobile 375px, all 6 pages).

## Not verified yet
- Real-device audible sound, ambient sound quality and vibration
  (headless browser only; notification permission was granted in tests)
- Real Safari / iOS (wake lock + vibration unsupported there; graceful fallback)
- Japan SERP/DR, keyword grouping, content, domain — later phases
