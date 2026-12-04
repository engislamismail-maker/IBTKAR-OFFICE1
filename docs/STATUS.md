# Ibtkar Office: status and handoff (v0.20.0, Dec 4 2026)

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
- **Real employees** run as Claude Code CLI agents on his Claude Pro subscription: boussy (manager), kiro (marketing), mohra (customer service), kareem (engineer).
- **The others** (sarah, simo, mahmoud, mo, ziko, batman, farida) are scripted or chat-only.
- **Mahmoud** is not an agent. His collections logic is code.

## Build and release
- `gh workflow run build-windows.yml -R engislamismail-maker/IBTKAR-OFFICE1 --ref main`
- The run executes the selftests (cad, tts, claude-install), then publishes tag `v<version>` with `Ibtkar-Office-Setup.exe` and `latest.yml`.
- The app auto-updates (electron-updater) when Islam clicks the update button.
- Check the result: `gh api repos/engislamismail-maker/IBTKAR-OFFICE1/releases/latest --jq .tag_name`

## Architecture map
| Feature | Files |
|---|---|
| Main process, IPC, scheduler, office tool API | `main.js` (`officeTool()`, `startScheduler()`, `publicState()`) |
| Renderer UI (one big file) | `renderer/app.js`, `renderer/index.html`, `renderer/style.css`; bridge in `preload.js` |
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
| Calendar | main.js `addEvent`, `checkEventReminders`, `autoMarketing` (daily post and monthly plan); renderer `openCalendar` |
| Meetings | main.js `meeting:*` IPC; agent.js `meetingReply`, `meetingMinutes`; renderer `openMeetingRoom`, `MEET_SEATS`; image `assets/meeting-room.jpg` |
| Telegram (one bot each for boussy, kiro, mohra, kareem) | `src/telegram.js`, main.js `tgBots`, `tgCfgOf`, `charTelegram`; renderer `openTelegram(charId)` |
| Status lights + app icons | `src/pcapps.js` (tasklist / launch / focus), IPC `pc:status` / `pc:open`, renderer `renderDock`, `connRows` |
| Speech-to-text | Groq only: `src/groq-stt.js` (whisper-large-v3-turbo, language=ar, domain prompt `PROMPT`, editable in settings `sttPrompt`). Renderer `listenOnce` records webm/opus via MediaRecorder with silence auto-stop; toast shows latency ms. Key: settings `groqKeyEnc` or `GROQ_API_KEY` in `.env` (userData, exe dir, app dir) or env. Local Whisper/Azure/ElevenLabs and @huggingface/transformers removed in 0.19 |
| Task speed + night queue | main.js `SPEEDS`, `isNight`, `runNightQueue` (status `queued`), IPC `task:runNow`; renderer `speedPicker`/`speedOf`; settings `defaultSpeed`, `nightStart`, `nightEnd` |
| WhatsApp compose window | main.js IPC `wa:chats`, `wa:compose` (brain.structured with tone), `wa:composeSend`; renderer `openWaCompose`, top buttons `#btnWa` `#btnWaNew` |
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

## Approved next: 0.23 (was "0.22")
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
