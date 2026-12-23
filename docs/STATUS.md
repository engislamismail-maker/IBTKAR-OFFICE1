# Ibtkar Office: status and handoff (v0.29.0, Dec 23 2026)

Read this first. It's enough for small fixes, so you don't need to re-read the whole codebase.

## Rules (from Islam)
- Reply in Egyptian Arabic. Give a short numbered plan before big changes.
- Repo: `engislamismail-maker/IBTKAR-OFFICE1`. Push with `git push office1 HEAD:main`. Never push to the `ibtkar-office` duplicate.
- Bump `package.json` version before every build. Always give him the direct link:
  https://github.com/engislamismail-maker/IBTKAR-OFFICE1/releases/latest/download/Ibtkar-Office-Setup.exe
- Never enter passwords or tokens for him. He logs in himself (WhatsApp QR, BotFather, Azure, Meta).
- Anything leaving the company (WhatsApp messages, posts) or involving money must be approved by Islam in the app.
- Characters are half-body. Android is postponed. Don't bring up Remote Control.

## What it is
An Electron 38 Windows app: a virtual office of AI employees on his always-on PC.
- **Real employees** run as Claude Code CLI agents on his Claude subscription: boussy (manager) and `REAL_TEAM` = kiro (marketing), mohra (customer service), kareem (engineer), sarah (interior design), mahmoud (accounts), mo (sales). Light work goes to Gemini Flash first.
- **The others** (simo, ziko, batman, farida) are scripted or chat-only.

## Build and release
- `gh workflow run build-windows.yml -R engislamismail-maker/IBTKAR-OFFICE1 --ref main`
- The run executes the selftests (cad, tts, claude-install), then publishes tag `v<version>` with `Ibtkar-Office-Setup.exe` and `latest.yml`.
- The app auto-updates (electron-updater) when Islam clicks the update button.
- Check the result: `gh api repos/engislamismail-maker/IBTKAR-OFFICE1/releases/latest --jq .tag_name`

## Architecture map
| Feature | Files |
|---|---|
| Main process, IPC, scheduler, office tool API | `main.js` (`officeTool()`, `startScheduler()`, `publicState()`) |
| Renderer UI | `renderer/app.js` (core, ~2.9k lines) + `renderer/views/*.js` (0.25: `dock.js` work dock, `calendar.js` unified calendar/tasks/reports, `workspace.js` split WhatsApp + Meta, `project-boq.js`). Views are classic scripts loaded BEFORE app.js and share its globals (`S`, `$`, `esc`, `office`...); only call app.js functions inside functions. Check duplicate top-level names across files (a clash kills the whole renderer). `renderer/index.html`, `renderer/style.css` (0.25 block at the end: dark tokens scoped to `.board, .drawer, .ws-side`, `--card` replaces hardcoded `#fff`); bridge in `preload.js` |
| Agents: prompts, rules, memory, CLI runner | `src/agent.js` (`agentRules()`, `memories()`, `TONE_DEFAULT`, `agentRun`) |
| MCP tools exposed to agents | `src/cad/mcp-server.js` (`OFFICE_TOOLS` with `only:[ids]`, plus CAD tools). Add a new tool there AND in agent.js `allowedTools` AND in main.js `officeTool()` |
| CAD plan pipeline (0.19) | `src/cad/plan.js` (PLAN_SCHEMA, `check`, `toLisp`, `toDxf`, `toPng` preview, `toSkp`), `src/cad/assets.js` (assets_index.json in the library folder, `scan`, `measure` via AutoCAD InsertBlock bbox / SketchUp definitions.load bounds). MCP tools `assets_list`, `assets_scan`, `plan_check`, `plan_build` (max 4 builds per run). Free-form `autocad_lisp`/`sketchup_ruby` are filtered out (FREEFORM). AutoCAD entities carry xdata `IBKPLAN`, so a rebuild erases only them. SketchUp builds into group `IBK Plan` (ruby `build_plan`, `bbox`, `set_view`; extension VERSION 2, auto-refreshed by `refreshSketchup` on cad:state). Settings `cadAssetsDir`; env `IBTKAR_ASSETS_DIR`. Plans saved to `<userData>/cad/plans/*.json|dxf|png|lsp` |
| AutoCAD / SketchUp bridge | `src/cad/autocad.ps1` (COM), `src/cad/bridge.js`, `src/cad/ibtkar_bridge.rb`, `src/cad/takeoff.js` (BOQ from drawing; layers IBK-WALL/ROOM/WIN/DOOR/CEIL) |
| BOQ calculator + quote from BOQ | `src/boq.js`, `tools/boq-source.html` (build with `node tools/build-boq.js`), `renderer/boq/shell.js`, IPC `boq:quote` |
| Quotes / PDF | `src/quotes.js`, `quoteEditor()` in renderer |
| Projects + action plan | `src/projects.js` (`plan[]`, `addPlan`, `flagsFor`), main.js `projectExtras`, `planToTask`, renderer `projectDetail`, `planHtml` |
| WhatsApp (in-app WhatsApp Web) | `src/whatsapp.js` (DOM selectors, `send`). Every send goes to `store.data.outbox` and waits for approval on the board |
| Mohra week (0.20): client WhatsApp groups | main.js `WG_TYPES`, `wgTodayItems`, `wgPrepare` (one brain.structured call per group → outbox items with `sendAt`, `groupId`, `itemId`, `files`), `wgMorning` (scheduler, once a day in work hours, not Friday), `wgWeekly` (Thursday summary to the company group), `sendOutbox` (text or images), `checkScheduledOutbox` (status `scheduled`). Approving an item with a future `sendAt` schedules it. Data `waGroups[{chat, projectId, note, active, days{weekday:[{type,time,idea,files,auto}]}, must{weekday}, payments[{amount,date,note,done}]}]`. IPC `wg:*`, `outbox:now`. Renderer `paneWeek` (Mohra tab 🗓️), `openWgPicker` (chat list or search), `openWgEditor`. whatsapp.js `search`, `sendImages` (clipboard paste + caption; unverified on real WhatsApp) |
| WhatsApp signature | main.js `WA_SIGN_DEFAULT`, `waSign`, `signed()`: every send starts with "emoji name | ابتكار" per employee; settings `waSigns`, `waSignOn` |
| Mohra tone + follow-ups | main.js `addFollowup`, `checkFollowups`; renderer `paneWa`; data `followups`, `waTone` |
| Mahmoud collections | main.js `checkCollections`, `COLLECT_MSG`, IPC `collect:*`; data `collects`; source `src/accounts.js` (Firebase read-only or JSON import) |
| Calendar = single source of truth for tasks (0.25) | Tasks carry `dueAt` and/or `recurrence` {type none/daily(no Fri)/weekdays(Sun–Thu)/weekly(daysOfWeek)/monthly(dayOfMonth), time, includeFriday} + `notifyTelegram`, `telegramPrompt` ({اليوم}/{التاريخ}), `action` run/remind/both. `src/recur.js` (clean/next/between/dueNow/label). A recurring task is a TEMPLATE (status `scheduled`, or `proposed` when an agent made it → approval card); main.js `checkRecurring` (scheduler, 6 h grace, once/day via `lastFire`) → `fireTemplate`: Telegram via `tgFrom(charId)` (employee's own bot, fallback Boussy's with name prefix) + message in that employee's chat, and/or a child task (`parentId`, dueAt +8h). `checkDeadlines` warns once when dueAt passes. IPC `task:update`, `task:schedule`, `task:fireNow`, `cal:range`. Agents: `assign_task` requires `due_at` (or recurrence; `agentTaskTime` defaults to tomorrow workEnd), `calendar_add` with assignee+recurrence = proposed recurring task, `calendar_list` lists tasks too (`tasksCalText`). Events unchanged (`addEvent`, `checkEventReminders`). Renderer `views/calendar.js`: `openCalendar(opts)` month/week/agenda + pills (الكل/تاسكات/متكرر/مواعيد/مستني مراجعتك), task/event form, `calOpenTask`, `taskCard`, drawer `paneTasks`, `paneReports` (Boussy tab). Top-bar badge `#calCount` = `calPendingCount()` |
| Meetings | main.js `meeting:*` IPC; agent.js `meetingReply`, `meetingMinutes`; renderer `openMeetingRoom`, `MEET_SEATS`; image `assets/meeting-room.jpg` |
| Telegram (one bot each for boussy, kiro, mohra, kareem) | `src/telegram.js`, main.js `tgBots`, `tgCfgOf`, `charTelegram`; renderer `openTelegram(charId)` |
| Status lights + app icons | `src/pcapps.js` (tasklist / launch / focus), IPC `pc:status` / `pc:open`, renderer `renderDock`, `connRows` |
| Speech-to-text | `stt()` in main.js (mic via IPC `voice:transcribe` + Telegram voice notes): Gemini first when settings `sttProvider` = gemini (default) and a Gemini key exists, else / on any error Groq. `src/gemini-stt.js` (Flash, inline audio, strict transcribe+cleanup prompt with Islam's vocab, no invention). `src/groq-stt.js` (whisper-large-v3-turbo, `sttPrompt`). Renderer `listenOnce`: dictation manual start/stop (3 min, timer + level), call VAD 2200 ms + rolling noise floor. Toast shows ms + provider (and a note when it fell back to Groq) |
| Gemini (0.23) | `src/gemini-api.js` (REST generateContent via electron net.fetch, x-goog-api-key, 1 retry on 5xx/network, error codes NO_KEY/AUTH/MODEL/RATE/NET/BUSY; 0.25.1: on 5xx retries 2x (1 s, 2.5 s) then `FALLBACK` model {gemini-3.8-flash→gemini-3.6-flash, gemini-nano-banana-2.1→gemini-3.1-flash-image}, result carries `model`/`fellBack`; default `MODELS` {stt: gemini-3.8-flash, live: gemini-3.8-live, image: gemini-nano-banana-2.1} verified on ai.google.dev Dec 4 2026, rough `PRICE`). Key: settings `geminiKeyEnc`/`geminiKeyPlain` or `GEMINI_API_KEY` in .env/env (`getGeminiKey`/`setGeminiKey`). `geminiGuard()` enforces the daily USD cap. Spend: `store.addGemini(kind, usd)` → `spend['gemini:YYYY-MM-DD']` {requests, usd, stt, live, image, test} + adds to the normal day spend. Settings card ✨ Gemini (key + test `gemini:test`, STT provider, call mode, model overrides `geminiModels`). Test hooks: `IBTKAR_GEMINI_URL`, `IBTKAR_GEMINI_WS`, `IBTKAR_GROQ_URL` |
| Gemini Live call (0.23) | `src/gemini-live.js` `LiveSession` (Node global WebSocket in main; setup with responseModalities AUDIO, prebuilt voice, systemInstruction, functionDeclarations, input/output transcription). `VOICES` per character (female Kore/Aoede/Leda/Despina for Boussy/Mohra/Sarah/Farida). `TOOL_DECLS` save_rule, assign_task (boussy), calendar_list, calendar_add, project_list, followup_add (mohra), wa_chats (kiro/mohra/boussy) → `officeTool()`. main.js IPC `live:start` (persona = `buildVoiceSystem` + `LIVE_RULES` + last 10 msgs), `live:audio` (ipc send, PCM16 16k), `live:stop`; events to renderer `live:event` (audio/inText/outText/interrupted/turnComplete/tool/end). Transcripts saved to `store.chat(charId)` with `live:true`. Spend billed by audio seconds every turn + cap check every 15 s. Renderer `startLiveCall`/`endLive`/`livePlay` (24 kHz AudioBufferSource queue), `liveInterrupt` (click call bar or loud local voice → clear queue + mute rest of turn), worklet `renderer/pcm-worklet.js`. If `callMode`=classic, no key, or Live fails to connect → old classic call |
| Gemini images (0.23) | `src/gemini-image.js` (text-to-image or edit with up to 6 reference photos, saves to `<workspace>/<char>/out/`). main.js `makeImage()`; office tool `generate_image` (mcp-server.js `only: kiro, sarah`, agent.js allowed list, officeTool). Kiro rules tell him to use it. Sarah is not a CLI agent: chat:send intercepts "صورة/ريندر/غيّري ستايل..." (+ attached photos) → image reply. Mood board (`moods:start`): after Claude's JSON, 2 Gemini images (concept render from room photos + flat-lay board) in `m.images`, shown in `boardHtml` |
| Task speed + night queue | main.js `SPEEDS`, `isNight`, `runNightQueue` (status `queued`), IPC `task:runNow`; renderer `speedPicker`/`speedOf`; settings `defaultSpeed`, `nightStart`, `nightEnd` |
| Split screen (0.25) | `src/embed.js` `EmbedView` = WebContentsView kept in a hidden host window; `attach(win,bounds)` moves it into the main window over `.ws-slot`, `detach()` back to the host (session keeps running). WhatsApp (`wa.page`, partition persist:whatsapp, `wa.win` is a compat adapter) and Meta (`meta`, persist:meta-suite, `IBTKAR_META_URL`, popups allowed only for facebook/instagram/meta). IPC `ws:attach/bounds/visible/detach/reload/popout/home`, `ws:drag` (startDrag a media file into Meta). `wa.onShow` → `ws:open`. Renderer `views/workspace.js`: `openWorkspace(kind)`, ResizeObserver pushes bounds, MutationObserver hides the native view while #modal/#meeting is open (native views paint over HTML). WA side: Mohra/Kiro picker, `wa:peek` (open chat + last msgs, polled 7 s), `wa:assist` (brain.structured with tone), send = `wa:composeSend`, schedule = `wa:schedule` (outbox `scheduled`), follow-ups tab. Old `openWaCompose` removed |
| Kiro Meta queue (0.25) | `src/social.js` (`store.data.social` items {kind post/story/reel, caption, hashtags, media[], plan, status pending/approved/published/rejected}); inbox `<userData>/workspace/kiro/instagram-inbox/`, per-item folder `../ready/<id>` + caption.txt. Kiro's Telegram bot: photos/videos (also `video`, `animation`, `video_note`; 20 MB bot limit) → `kiroMediaIn` (albums batched 5 s) → `kiroCaption` (brain.structured, images attached) → card in Work Dock + Meta panel. MCP tool `social_draft` (kiro only). Nothing auto-publishes: Islam copies caption / drags media into Meta and presses اتنشر. Bottom dock 📷 and Kiro's drawer tab 📸 open it |
| BOQ inside Projects (0.25) | `src/boq.js` `linkAll` (auto-link by name → `officeProjectId`), `forOffice`, `calcsOfOffice`; main.js `boqAutoLink` (startup + each tab open), `boqQuote(calcId, pick)`, IPC `boq:forProject/newForProject/link/openCalc/details/quoteFrom` (quote:open with `pdf:true` auto-clicks PDF). Renderer `views/project-boq.js` `projectBoqTab`; project page tabs `projTab`; Projects header link "حسبة سريعة بدون مشروع" opens the standalone calculator |
| CLI errors | agent.js `runCli` flushes the last line on close; `noResultError` writes `%APPDATA%/Ibtkar Office/logs/cli-*.log` |
| Office movement | renderer `bustleLoop`, `BUSTLE` spots, `ambientLoop`, `faridaRound` |
| Store (JSON in userData) | `src/store.js` |

## What's done (through 0.17)
- Home work board: needs-approval / running / done, including outbox, proposed events and collections.
- Hashtags `#تاسك`, `#بوست`, `#ابروف` in any chat or meeting.
- Memory per employee plus a shared company memory.
- Kareem: plan image → AutoCAD → takeoff → BOQ.
- WhatsApp for Kiro and Mohra.
- Meeting room: team or 1:1 meetings, minutes, tasks from minutes.
- Calendar.
- Kiro: daily post and monthly strategy.
- Boussy: 9am brief.
- Daily report, and a weekly report on Thursday.
- Quote from BOQ.
- Project plan.
- Mohra: tone guide and follow-ups. Mahmoud: overdue-balance checks.
- Per-employee tasks tab.
- Status lights and app icons.
- Telegram: 4 bots.
- Office movement ("beehive").
- Azure mic option.

## 0.18 (Dec 4)
- Kareem: raw `Claude Code: {"type":"system"...}` bug fixed (last stdout line without \n was dropped, so no `result`; now flushed, friendly error + log file, one fresh retry). Chat text like "ارسم على الأوتوكاد" goes to `startCadRun` and opens the PC tab. PC tab has 📎 attachments (cadWork gets `Read` + `--add-dir`).
- Task speed (slow = night queue 1–7, mid1 sonnet/low, mid2 sonnet/medium, fast default model/high).
- Update installs silently (`quitAndInstall(true,true)`), checks hourly, pops a modal. 0.17→0.18 may still show the old wizard once.
- Tasks top icon fixed (openTasksModal referenced undefined `c`).
- Arabic guide PDF (updated for 0.19): /mnt/project-files/virtual-office/guides/kareem-cad-guide-ar.pdf

## 0.19 (Dec 4): Islam's technical spec
- Groq mic replaced everything (see map). Deterministic CAD pipeline (see map). Kareem's prompt in agent.js `cadWork` describes the 6-step flow.
- Not verified on real AutoCAD/SketchUp yet: LISP tested only for syntax + fake ACAD; Ruby tested against a stub. Waiting on Islam's block folder + a real plan image.

## 0.20 (Dec 4): Mohra's week for client groups + WhatsApp signature (see map). Not tested on real WhatsApp: group search and image sending.

## 0.21 (Dec 4): Supplier catalog
- `src/suppliers.js` (store.data.suppliers, images in DATA/suppliers/). Boussy vision-extracts name/category/products/location/phones/links/tags from a post screenshot; merges with same supplier (same phone or name, or model's sameAs). Search = Boussy ranks the catalog by meaning (top 5 + reason); fallback keyword search.
- App: header 📇 الموردين (cards w/ image, categories, stars, notes, edit, add photo, text/mic search). Telegram (Boussy bot): photo with caption #مورد → catalog (albums keep caption); text "#مورد <need>" → results with photos (sendPhoto).
- `_shared/suppliers.md` is rewritten on every change; Kareem/Sarah/Boussy/Mahmoud/Mo get a context line pointing to it.
- Not tested with real Telegram/real screenshots yet.

## 0.22 (Dec 4): Islam's audit fixes
- Voice: dictation 🎤 is manual start/stop (max 3 min, live timer + level bar); call mode keeps VAD with 2200 ms silence and a rolling-minimum noise floor (no 350 ms calibration). Groq: bigger default prompt (team names + finishing vocab; old saved default auto-upgrades), 1 retry after 800 ms on 5xx/network, filename matches mime. voiceChat uses light `buildVoiceSystem()`.
- CAD: autocad.ps1 `shot` plots a clean PNG (PublishToWeb PNG.pc3, extents) and falls back to window capture with black detection (MCP then returns the 2D plan preview); LISP result file written/read as UTF-8 (ANSI fallback). plan.js: endpoint auto-snap ≤15 mm (end-to-end and T), near-orthogonal warnings (88–92°), rooms must lie inside walls / not inside wall bodies, flush corners by mating wall half-thickness (thicker wall wins), IBK-WALL-HATCH solid hatch, real DIMALIGNED dims (outer extents + each room W×L, mm), 40 mm door leaf rectangles, double-line windows, IBK-AR Arial style for TEXT/MTEXT (room name + size/area). SketchUp bridge v3: one solid per wall with openings cut through, 20 mm floor slabs (z −20..0), materials, 3D door frame + leaf at 35°, aluminium window frame + glass, camera framed from plan bounds. Old bridge (<3) is refused with "restart SketchUp".
- Kareem chat rules + bio now describe the JSON-plan flow; autocad_lisp/sketchup_ruby removed from mcp-server.js.
- buildSystem status lines updated (WhatsApp live via approval; social/email future). store.js: fsync + rename with retry, daily backups/office-data-YYYY-MM-DD.json (keep 7), auto-recovery from latest backup if main file is corrupt. scripts/test-voice.js deleted.
- Not verified on real AutoCAD/SketchUp yet (plot config, hatch, dims, Arabic shaping, Ruby geometry).

## 0.23 (Dec 4): Gemini hybrid (Islam's spec)
- Gemini key/settings/spend guard, Gemini STT with Groq fallback, Gemini Live calls with office tools + barge-in, generate_image for Kiro & Sarah + real mood-board images (see map rows "Gemini").
- Dictation/VAD part of the spec had already shipped in 0.22.
- Tested in the container against a fake Gemini REST+WebSocket server (Electron + Playwright, fake mic): STT, key test, bad-key fallback to Groq, Sarah image, Live setup/voice/tools/tool responses/transcripts saved/spend, Live failure → classic call, MCP tool lists. NOT tested against real Google servers or real speakers/echo; Live voices, the 24 kHz rate and setup field placement follow the docs as of Dec 4 2026.

## 0.24 (Dec 4): Islam's "Update 3" spec
- The spec repeated the 0.22 audit list; almost all of it was already in 0.22 (checked by grep, not redone).
- New: plan.js `openingGeom` returns `lines`: door jamb lines across the wall at both sides of a door, and a centre mullion for windows ≥ 1000 mm. Drawn in LISP (IBK-DOOR / IBK-WIN), DXF and the PNG preview. CAD selftest now checks 2 door jamb lines + 3 window lines.
- buildSystem status line: Meta Business Suite posting will be approval-gated but is NOT linked yet (waits for Islam's login); email is a future phase. Islam chose the honest wording over "Meta connected".
- Still not verified on real AutoCAD/SketchUp.

## 0.25 (Dec 4): Islam's "Update 2" UI spec
- Top bar = 8 buttons on one line (واتساب، الكالندر، المشاريع، الموردين، الملفات، جروب ابتكار، الاجتماعات، الإعدادات); labels hide under 1320 px width (icons + tooltips). Removed: Possy report (now Boussy's 🗂️ tab + her chat + Telegram), Tasks (calendar), BOQ (projects), new WA message (split WA), work toggle.
- Work Dock fixed right 260 px, dark: النهارده / محتاج موافقتك (Meta items, WA drafts, proposed recurring tasks, proposed events, collections) / شغال دلوقتي (+ scheduled WA, Meta items ready to publish) / مستني مراجعتك (+ overdue) / خلص (collapsed). Drawer is dark too.
- Unified calendar, split WhatsApp, Meta workspace, BOQ tab: see map rows above.
- Tested in the container (Electron + Playwright + X screenshots, fake WA/Meta pages, fake Telegram API, fake Claude CLI): top bar, dock, calendar views/forms, recurring fire → Kiro bot message, Telegram album → social card with caption, WA peek/draft/send, native view hidden under modals, Meta view, BOQ auto-link + tab. NOT tested: real WhatsApp/Meta login inside the embedded view, drag-and-drop into real Meta, real Telegram video sizes.

## 0.25.1 (Dec 4): Gemini 503
Islam saw `503 high demand` on the Gemini test. Model IDs re-checked on ai.google.dev Dec 4 2026: gemini-3.8-flash, gemini-3.8-live, gemini-nano-banana-2.1 are all current stable (2.0/1.5 are shut down, Imagen 4 shut down). 503 = Google overload, not a bad ID (bad ID gives 404). Fix: more retries + fallback model + clear Arabic BUSY message.

## 0.26.0 (Dec 23): 3D office + mic freeze fixes
**3D office** (Islam approved the plan and the trial page). The picture stays the default on every start; the 🧊 button sits on the picture (`#btn3d`), the 8 top buttons are unchanged.
- `renderer/office3d/`: `three.min.js` (0.147 UMD, local because of the CSP), `OrbitControls.js`, `world.js` (`buildWorld` → nav grids, `spots`, stair, `board(list)`), `people.js` (`makePeople`, one skinned mesh each), `office3d.js` (`createOffice3D(box, hooks, opts)`: camera, walking, labels, pins, speed guard). It knows nothing about app data.
- `renderer/views/office3d-view.js`: the bridge. `open3D/close3D` (scripts load on first press; close frees GPU memory), `sync3D()` (running tasks and `busy` → at desk with the label, open meeting → meeting room, after hours → only boussy/kiro/mohra/kareem stay), `v3Board()` (today's calendar items on the wall), `v3Active()` (stops rendering when minimised, under WhatsApp/Meta, or under the meeting room).
- Person `mode`: free | work | meet | gone. `go(..., {arrive, done})`: `done` fires exactly once ('end' or 'cancel').
- Speed guard: ~30 fps full, ~21 lite, ~10 when the window has no focus; slow PC → lite → back to the picture with a toast. `window.O3D_TEST = true` before opening turns the guard off (containers have no GPU).
- No drag-and-drop in 3D (picture only). Old dead 3D hooks (`DEFAULT3D`, `setView`...) removed; `positions3d` in main.js is unused.
- Fixed on the way: `ambientLoop` started one more `bustleLoop` every round, so timers piled up on a 24/7 PC.

**Mic** (audit section 0): Groq 30 s limit covering the body, Gemini STT 25 s with no fallback chain (Groq is the fallback), 75 s renderer limit; `mic` state machine by element id (re-render safe, red pill when its button is not visible, text goes to the clipboard if the screen changed); recorder cleanup on error/unplug; `call.gen` so an old call cannot touch a new one; hang-up while connecting no longer starts a classic call; `logs/voice.log` (timings and errors, no speech text). The audit's "20 s silence watchdog" was NOT used (Gemini Live is silent while the user is quiet); a stuck send buffer closes the call instead.
NOT tested: real GPU speed on Islam's PC, a real microphone, real Gemini Live.

## 0.27.0 (Dec 23): learning from Islam's notes + daily site report
- **Task notes:** the feedback branch of `taskPrompt` asks the employee to call `save_rule` only when the note is a general way of working. `brain.ruleSource[charId]='feedback'` during that run tags the rule's `from`. `save_rule` skips duplicates.
- **Hand edits:** `src/learn.js` queues before/after pairs (`store.data.learnQueue`) from outbox sends, WhatsApp assistant drafts (`learnWaDraft`), Instagram captions and site reports. The scheduler digests them once a day after `workEnd`, one low-effort call per employee, only if something is queued. A failed call keeps the queue.
- Rules show in the work guide with a 💡 badge (`paneRules`), editable and deletable.
- **Site report:** `src/site-reports.js` (data `siteReports`, `match()` for project names), `renderer/views/site-report.js`, IPC `site:*`. Kareem organises the notes and must not invent facts. One open draft per project per day; new notes join it and keep Islam's edits. Approved reports are locked. PDF has the logo and that day's project photos (max 8).
- **Telegram:** `#موقع <project> <notes>` on any of the bots; a photo with the same hashtag goes to the project's photos. An unclear project name makes the bot ask. Nothing goes to the client by itself.
- Tested with a fake Claude CLI and a fake Telegram server. Not tested: the quality of the real model's rules/reports, a real Telegram bot, Telegram voice notes.


## 0.28.0 (Dec 23): workflows + skills pack
Islam's `ibtkar-workflows-skills-pack.zip` and then its v2, wired on top of 0.27.0. The pack's own copies of these files still contain bugs fixed here: three-way merge any v3, never copy over.
- **Skills:** `src/skills.js` `SkillsManager`. `seedAll` copies `assets/knowledge/brain/*` to `workspace/_shared` and `starter-skills/<id>/*` to `workspace/<id>/skills` only when missing (Islam's edits survive updates, so changed starter files do NOT reach an installed copy). `agentRun` gets agent-os + active context + an index of skill paths (`brain.skillLines`); files are read on demand. MCP tools `skill_list`, `skill_update`, `set_active_context` (every agent). `active_context.json` is cleared with the chat. `skills/` and `active_context.json` are ignored by `snapshot()` so they don't show as delivered files.
- **Workflows:** `src/workflows.js`, 8 fixed flows, `store.data.workflows` (enabled) + `wfRuns` (last 80). Real triggers: the button, `POST /webhook/n8n`, and `tickSchedule(now)` from `startScheduler()`. The "telegram"/"whatsapp" words in `trigger` are labels only. Runs stay `waiting_approval`; approving in the dock does not update the run.
- **Schedule:** Kiro competitor/trend radar Sat-Thu from 9:30, `wf_business_radar` Sun+Wed from 8:30, `wf_profit_200k` Sun from 10:00. `store.data.wfSched` marks a day done only after success; a failure retries after 30 minutes inside the window. These use Islam's Claude subscription; the "enabled" checkbox stops them.
- **Market radar:** `wf_business_radar` writes `market-radar.md` in `workspace/_shared` (an incomplete run never overwrites it). `skills.meetingContext()` puts brain + BD + radar in EVERY meeting reply. Button `#mtRadar` in the meeting room header runs it with the topic.
- **BOQ export:** `src/cad/boq-export.js` (takeoff to xlsx + md, never overwrites), used by `wf_kareem_cad_boq` and the MCP tool `autocad_export_boq` (kareem only). Falls back to the last saved plan JSON when AutoCAD is closed. Defaults are listed as assumptions. Its constants follow `assets/knowledge/boq-methods.md`, not the pack (Islam's decision, Dec 23): kitchen gypsum red, tile waste 10%, AC 16/24/32/45/60 m². Keep that if a v3 pack arrives.
- **Webhook:** same local server as `/tool`, 127.0.0.1 only, fixed port 47815 (falls back to a random one if taken), header `x-ibtkar-secret`; 401 bad secret, 409 workflow switched off.
- **Boardroom mode:** `isBoardroom(m)` in agent.js matches keywords in the meeting topic or Islam's lines (خطة الشركة، تطوير أعمال، بيزنس، أرباح، 200 ألف...) and only switches the longer structured reply; the company context is there in every meeting.
- **Files in chat:** the last 6 messages always go with an attachment, also on a resumed session.
- UI: `views/workflows.js` (⚡ in `#dock`), `views/skills.js` (drawer tab 🧠).
- Tested in the container with a fake Claude CLI. NOT tested: real Claude output and web search, the BOQ export on a real AutoCAD drawing, real n8n, real WhatsApp send of these drafts.

## 0.29.0 (Dec 23): the autonomous daily shift (Islam's spec, he called it v0.26.0)
- **Schedule** (`SCHEDULE` in `src/workflows.js`, ticked every minute; Friday off; each entry runs once a day with a catch-up window and retries after 30 min): 8:30 market radar (Sun+Wed) then morning brief, 9:30 Kiro radar (with one full post draft when `dailyPost` is on), 13:00 silent money check, 17:00 daily harvest. Texts and numbers come from code only (`src/shift.js`), no model. Legacy `autoMarketing()` and the separate collections job are gone. Night 1-6: slow tasks, then one skill research (`nightResearch`).
- **Queue and locks** (`src/bg-queue.js`): all background work goes through `bg`, one job at a time. `locks.during(charId)` wraps Islam's chat, calls and meetings, and a job waits while one of its employees is held. `heavy` jobs count against `autoMaxRuns` (default 30 a day, 0 = no limit). A workflow started by an agent tool runs directly, never via the queue (deadlock).
- **Gemini first:** `brain.fastStructured()` (30 s, 1 retry, then Claude; `geminiOnly` returns null instead, used by the critic).
- **WhatsApp watcher** (`src/wa-watcher.js`): every 20 min, 9-18, not Friday. `wa.chatsQuick()` never waits. No tokens unless there is a new message. Ignore-list `waWatchIgnore`. Opening a chat clears its unread badge, so failures are kept in `waWatch.retry` (3 tries). Skips while Islam has WhatsApp open.
- **Telegram approvals** (`src/tg-approvals.js`): every pending outbox or social item gets 3 buttons. A tap on an old message or changed text re-sends instead of approving. Edit waits 5 min for text or voice. Posts say "اعتمده" because publishing is still manual. Commands `/status`, `/pending`, `/run <number or id> [details]`.
- **Leads** (`src/leads.js`, `renderer/views/leads.js`): Mo's drawer tab, stages, convert to project; tools `lead_list`, `lead_update`. Client follow-up two days after a message is really sent.
- **Learning** (`src/style-learning.js`): `learned-edits.json` (40, top 8 injected) and `output-history.json` (14).
- **Watchdog** (`src/watchdog.js`): every 5 min, heals once, then one alert per issue per hour. Light in the top bar.
- **Money check:** installments due (accounts app + client groups) and spending over 80% of the project's BOQ. Trade split is guessed from expense descriptions (`tradeOf`).
- **BOQ export:** indicative price column (only gypsum boards and AC have prices), separate sheet for items outside the basic package. With a project name it saves area and height in the calculator, flagged `takeoff`, never used as a budget.
- **UI:** modals share the dark tokens; `.board` dock rules are scoped to `#board.board`. In regexes over Arabic text never use `\W` (it matches Arabic letters); use `\p{L}` with `u`.
- Tested in the container with fake Telegram, WhatsApp, Gemini and Claude. NOT tested: the real services, AutoCAD, real answer quality, Windows sleep behaviour.
- Left out on purpose: Sarah's twice-weekly idea (Islam's spec didn't include it).

## Approved next: 0.30 (was "0.28")
(Item 10 "calendar deadlines per person" is covered by 0.25's unified calendar.)
9. Supplier sites list in Settings + daily morning price update by Boussy & Mahmoud into a growing materials DB (start from /mnt/project-files/boq-methods/supplier-prices.json; bnaia API best).
10. Calendar notes/deadlines with date+time for a specific person.
11. BOQ: new project/calc saved; quote includes material specs (ceramic type, pipes...) built together with Islam.
12. Fixed schedules for Mohra & Kiro (posting times, WhatsApp send times).
13. Prep only: Mahmoud reads ibtkar-app analysis (negative balances, banks) for financial advice.

## Pending (by priority)
1. **Real-device checks on Islam's PC:** WhatsApp DOM selectors (`src/whatsapp.js`), AutoCAD COM and takeoff on his real drawings, SketchUp plugin install.
2. **Azure mic:** waiting for Islam to create an Azure "Speech" resource (5 free hours a month) and paste Key 1 and the Region in Settings. Send him simple steps if he asks.
3. **Instagram / Meta:** Kiro posts after approval. The light is a placeholder. Islam does the Meta login.
4. **Site follow-up via WhatsApp photos:** photos go to the project and stage.
5. **Kiro AI image edits / quick render from a room photo.**
6. **Follow-ups on unanswered quotes** (reuse Mohra's follow-ups) and a weekly price watch.
   - bnaia has an open API: `dashboard.bnaia.com/api/v1/products?search=...&paginated=ok`
   - Use the higher price.
7. **Project budget vs actual spend** (from `accounts.js`).
8. **Coohom, then Blender.**
9. **Optional:** lock Firebase (agree on the method with Islam first).

## Known issues and limits
- Mahmoud's tab, plan items and the collections target are typed manually. Phone numbers aren't saved per client yet.
- Tasks-tab badge counts update when the drawer re-renders, not live.
- Plan item status follows its linked task (`syncPlans`). Manual toggles still win.
- Moving people around the office uses straight-line CSS. Spots are per floor (`floorOf`: `pos.y<50 && pos.x<72` = upstairs).
- `pc:open` only works on Windows (Program Files search for acad.exe / SketchUp.exe).
- `renderer/app.js` is about 2.7k lines. Grep for the function names above rather than reading the whole file.

## Testing (in the cloud container)
- Electron Playwright under `xvfb-run -a node runNN.js`.
- Fakes: `IBTKAR_CLAUDE_PATH` (fake CLI), `IBTKAR_TG_API`, `IBTKAR_WA_URL`, `IBTKAR_AZURE_URL`, `IBTKAR_NO_OPEN=1`.
- Old scripts lived in /tmp and are lost. Write a small script for just the feature you touch.
