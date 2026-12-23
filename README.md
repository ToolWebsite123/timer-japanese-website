# Japanese Timer site

Preview: https://toolwebsite123.github.io/timer-japanese-website/
Temporary Cloudflare Worker: https://timer-japanese-website.morecodetranslator.workers.dev/
(manual dashboard zip upload — GitHub pushes alone do not update it;
re-upload timer-cloudflare-deploy.zip after changes)

Static site, no backend/database/AI, no external dependencies.

## Design v6 (23 Dec 2026, owner: structure boring / no images)
Full visual redesign: original inline-SVG hero illustration (glowing
timer + orbiting kitchen/study/HIIT/breathing chips), gradient-mesh
background, glass sticky header with logo mark, per-tool colour
identity + illustrated header band on every tool page, 11 tool cards
each with its own SVG icon scene/gradient, feature + 3-step sections,
glowing digits with conic progress ring, colourful preset chips,
micro-animations (float/orbit/reveal/hover, reduced-motion safe),
footer tool-link grid. Charcoal/amber identity kept; light mode warm
cream with the same illustrations. No stock/external images.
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
- `alarm.html` — アラーム (multiple alarms, weekday repeat or one-time,
  add/edit/delete/enable, next-alarm countdown, custom + preset snooze,
  missed-while-away shown honestly)
- `kitchen.html` — キッチンタイマー (labelled dish presets as editable
  目安, up to 12 simultaneous dish timers, +1分, voice/flash finish)
- `study.html` — 勉強・試験タイマー (silent-first, hide-countdown,
  last-5-minutes warning colour, printable study log in localStorage)
- `hiit.html` — HIIT・インターバルタイマー (prepare/work/rest rounds x
  sets, Tabata + other presets, phase voice announcements)
- `metronome.html` — メトロノーム (30-240 BPM, tap tempo, beats per bar,
  accent beat, visual dots for silent practice, lookahead scheduling)
- `breathing.html` — 呼吸タイマー (box 4-4-4-4, 4-7-8, 4-4-6, 5-5;
  animated circle, silent default, reduced-motion respected)
- `chess.html` — 対局時計 (two-player tap switch, optional byoyomi
  秒読み with count beeps, names, reload restore)
- `404.html` — Japanese not-found page linking all tools

Shared: `styles.css` (light/dark + 6 accent colour themes), `core.js`
(pure time math incl. routine/interval/countdown/snooze/lane helpers),
`common.js` (theme/accent, WebAudio sounds + obvious 音をテスト test,
custom sound file played locally only — never uploaded, not saved —
gentle beep/tick, ambient noise, visual-flash finish, browser
notifications, tab-title countdown/flash, fullscreen, 大画面 mode,
wake lock, keyboard shortcuts).

All countdowns use target-timestamp math, so background tabs cannot
drift; finish is also re-checked when the tab becomes visible again.

## v4 additions (23 Dec 2026, "sub fix kry")
- Running-state save + reload restore on every page (timer incl.
  mini timers, pomodoro, routine, stopwatch + laps/lanes, countdown,
  alarm list/snooze). End time passed while away = honest finished/
  missed state, never a fake ring.
- Multiple alarms + weekday repeat (平日/週末/毎日 labels, one-time
  alarms switch off after ringing).
- PWA: `manifest.webmanifest` + icons (192/512/maskable) + `sw.js`
  offline cache (HTML network-first, assets stale-while-revalidate,
  versioned cache) + install button when the browser offers it.
- Accessibility: aria-live finish/phase announcements, large-text
  toggle, keyboard shortcut help (`?` / footer button), reduced-motion
  respected for the finish flash.
- Share links carry label + sound/interval/tick/flash (timer) and
  encoded steps + repeat (routine `?r=`, validated on load).
- Routine templates: 勉強50+10, 教科ローテーション, 料理, 運動HIIT,
  朝の準備 (one-tap load, editable after).
- Japanese voice announcement toggle (speechSynthesis ja-JP, default
  off, graceful without a Japanese voice) + fade-in alarm volume.
- `_headers` security headers for Cloudflare static assets
  (nosniff, referrer-policy, X-Frame-Options SAMEORIGIN,
  permissions-policy camera/mic/geolocation/payment off, COOP).
  Whether the dashboard zip upload honours `_headers`/`404.html`
  routing is not verified until the live redeploy check.
- Basic OG meta per page (no canonical — domain not decided yet).

## v5 additions (23 Dec 2026, top unique features)
Differentiation research (competitors actually run: timer.onl.jp,
online-timer.jp, vclock.jp, onlinealarmkur, pomodorotimer.online,
mihata.jp, stopwatch.jp) found no kitchen-labelled multi-dish mode,
no silent study/exam packaging, no HIIT rounds mode, no metronome,
no breathing timer, no QR/LINE countdown share in the checked set.
Added those six plus 対局時計 with byoyomi. Countdown gained
templates （新年/試験/誕生日/締切, dates editable), locally generated
QR code (`qr.js`, byte mode EC-L v1-9, no external calls; matrix
decode-verified with zxing-cpp for v1/v3/v6/v9 during development,
real-phone scan not verified) and LINE share link. PiP mini timer
deferred (document-picture-in-picture support varies). No keyword
targeting claimed for the new pages; grouping/content later.

Plain limit, stated in the help text: if the browser/tab is fully
closed, nothing can ring — a static page cannot run while closed.
On return, the finished/missed state is shown instead.

## Preview locally
```bash
cd ~/workspace/new-tool-sites/timer
python3 -m http.server 8765
# open http://localhost:8765/index.html
```

## Tests
```bash
node tests/test-core.js   # 144 pure-math tests, no dependencies
node tests/e2e.js         # 314 browser checks incl. system light/dark,
                          # first visit + toggle persistence; needs
                          # playwright-core + Chromium (server running)
```
Screenshots from the E2E run are in `screenshots/`
(desktop 1280px + mobile 375px, all 12 pages).

## Not verified yet
- Real-device audible sound, ambient sound quality, vibration and
  Japanese voice announcement (headless browser only; notification
  permission was granted in tests)
- Real Safari / iOS (wake lock + vibration unsupported there; graceful fallback)
- PWA install prompt on a real phone; _headers/404 handling on the
  Cloudflare dashboard zip upload (verify after redeploy)
- Japan SERP/DR, keyword grouping, content, domain — later phases
