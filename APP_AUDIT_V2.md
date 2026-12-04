# APP_AUDIT_V2: Ibtkar Office full technical audit (v0.25.1)

Generated 2026-12-04 for external architect review before final testing.
Audited commit: `cdd7779` (tag `v0.25.1`, the build Islam has installed). Static checks run on this exact tree.

How to read this file: sections 0 and 1b are findings. Every code block marked "complete" is the **entire file, verbatim**. Blocks marked "lines A–B" are verbatim excerpts with the original line numbers prefixed as `/*NNNN*/` so they can be cross-referenced; nothing inside a range is omitted.

## Contents
0. Executive summary: why the microphone hangs (findings, timeout inventory, fix plan)
1. Version, tech stack, git log, file tree, static check results
2. Deep dive: microphone, dictation, STT, Gemini Live (verbatim code)
3. Deep dive: UI/UX, top bar, work dock, calendar/tasks, split WhatsApp, Meta Business Suite, project BOQ (verbatim code)

## 0. Executive summary: why the microphone "hangs"

The mic freeze is not one bug. It is four independent ways the dictation/call state can get stuck, and every one of them ends in the same symptom: the 🎤 button stops reacting (or shows idle while still recording) until the app is restarted.

| # | Severity | Where | What gets stuck | Symptom Islam sees |
|---|----------|-------|-----------------|--------------------|
| M1 | **Critical** | `src/groq-stt.js` `transcribe()` | `net.fetch` to Groq has **no timeout / AbortController** (neither attempt). If Groq or the network stalls, `voice:transcribe` never resolves. | `mic.busy` stays `true` forever → every 🎤 in the app silently ignores clicks (`if (mic.busy) return;`). Classic call stuck on "✍️ بكتب كلامك...". Telegram voice notes also hang. |
| M2 | **High** | `src/gemini-api.js` `generate()` + `main.js` `stt()` | Gemini STT worst case is very long: 90 s per attempt; abort → 1 retry (≈180 s); 5xx → 3 attempts + fallback model 3 more attempts (≈9 min), then it falls through to Groq (M1, unbounded). The abort timer is cleared in `finally` **before** `res.json()`, so a stalled response body is unbounded too. | "⏳ بكتب كلامك..." for minutes; mic dead meanwhile. |
| M3 | **High** | `renderer/app.js` `toggleMic()` | Mic state is one global (`mic`) bound to the **captured** `btn` and `input` DOM nodes. Many re-renders replace those nodes while recording/transcribing (list below). | New button shows idle "🎤" while recording continues invisibly; pressing it stops the old recorder and the transcript is written into the **detached** textarea → text lost. During transcription clicks are ignored with no feedback. Looks exactly like a freeze. |
| M4 | **High** | `toggleMic()` / `listenOnce()` | `mic.h` is assigned only **after** `await getUserMedia()`. A second click during a slow `getUserMedia` (Windows privacy prompt, USB mic waking, device busy) starts a **second** recorder; the first handle is overwritten and orphaned. | Mic LED stays on up to 3 min, two recordings, the visible one may be the wrong one. |
| M5 | Medium | `listenOnce()` | No `try/finally` cleanup: if `new MediaRecorder()` or `rec.start()` throws, the stream + AudioContext leak. No `rec.onerror`, no `track.onended` (mic unplugged / taken by another app). If `blob.arrayBuffer()` rejects inside `rec.onstop`, the promise never resolves → `toggleMic` awaits forever, `mic.h` is never cleared, later clicks call `stop()` on an already-finished handle → **permanently dead mic**. | Rare, but unrecoverable without restart. |
| M6 | High | `startCall()` classic loop | No generation token. Hang up while the loop awaits `transcribe`/`voiceTurn`, then start a new call: the old loop resumes (it checks `call.on`, which is `true` again), runs **in parallel** with the new one, overwrites `call.h`, and its `finally { endCall() }` kills the new call. | Calls that end by themselves, double listening, "mic busy" behaviour. |
| M7 | Medium | `startLiveCall()` | (a) Hanging up during "⏳ بتصل..." makes `liveStart` return `ok:false` (closed by us) → renderer shows "هكمل بالمكالمة العادية" and **starts a classic call** the user just hung up. (b) If `ready` arrives just as the user hangs up, the ok-path still creates two AudioContexts + the worklet and assigns `live.cap` after `endLive()` ran → mic stream and contexts leak (LED stays on). | Phantom call after hang-up; mic LED stays on. |
| M8 | Medium | `voiceTurn()` → `chat:voice` → `brain.voiceChat` | Up to 2 × 3 min CLI runs (sonnet, then default model) with no renderer-side timeout. | Call bar on "💭 بيفكر..." for minutes. |
| M9 | Low | `fallbackVoice()` | `speechSynthesis` `onend` is not guaranteed on Windows Chromium; `q.done` can then never resolve → classic call waits in "speaking". Clicking the bar (`stopSpeaking` → `speechSynthesis.cancel()`) usually releases it. | Occasional stuck "🔊 بيتكلم". |
| M10 | Low | `src/gemini-live.js` | No keep-alive / silence watchdog after setup: if the network drops silently the WebSocket can stay "open" and the call shows "🎧 بسمعك" forever. API key is sent in the WS URL query string (normal for this API, but it shows up in any network log). | Silent dead call. |

**Most likely cause of the reported freeze, in order:** M1 (if Groq is the active provider or Gemini failed over to it), M3 (meeting room / Boussy chat / WhatsApp assistant re-render during dictation), M2, M4.

### Re-renders that detach a mic button while it is recording or transcribing (M3)

| Mic button | Re-rendered by |
|---|---|
| `#micBtn` (employee chat) | `renderDrawer()` on `report:new` (Boussy chat tab), switching employee/tab, closing drawer |
| `#micBtn` (Ibtkar group) | `renderGroup()` (clear group), opening other panels |
| `#mtMic` (meeting room) | `renderMeeting()` on **every** `meeting:msg` and `meeting:typing` event, i.e. constantly while the team replies |
| `#waMic` (split WhatsApp assistant) | `renderWaSide()` after send / schedule / tab switch / employee switch |
| `#supMic` (suppliers) | `renderSuppliers()` on `suppliers:changed` |
| `#cadMic`, `#qMic` | re-render of the CAD tab / quote editor |

### Timeout inventory (every network/long call on the voice path)

| Call | File | Timeout? |
|---|---|---|
| Groq `net.fetch` (both attempts) | `src/groq-stt.js` | ❌ **none** |
| Groq `res.json()` | `src/groq-stt.js` | ❌ none |
| Gemini `generateContent` fetch | `src/gemini-api.js` | ✅ AbortController (90 s for STT, 120 s default, 30 s test) **per attempt**; up to 6 attempts incl. fallback model |
| Gemini `res.json()` body | `src/gemini-api.js` | ❌ timer cleared before body read |
| Gemini Live WebSocket connect + `setupComplete` | `main.js` `live:start` | ✅ 15 s |
| Gemini Live after setup | `src/gemini-live.js` | ❌ no heartbeat/idle watchdog |
| Edge TTS (`msedge-tts`) | `src/tts.js` | ✅ 15 s connect / 45 s synth, 1 retry |
| Claude CLI voice reply | `src/agent.js` `voiceChat` | ✅ 3 min per run, up to 2 runs |
| `office.transcribe()` IPC from renderer | `renderer/app.js` | ❌ none (inherits M1/M2) |
| `navigator.mediaDevices.getUserMedia` | `renderer/app.js` | ❌ none |
| `office.voiceChat()` IPC from renderer | `renderer/app.js` | ❌ none |

### Recommended fix plan (proposed 0.25.2, not applied in this commit)

1. **Groq:** `AbortController` 30 s per attempt, body read inside the timer; total budget ≤ 65 s.
2. **Gemini STT:** keep the timer alive until `res.json()` finishes; for STT use 25 s per attempt, at most 1 retry and **no** fallback-model chain (Groq is the fallback); total budget ≤ 60 s.
3. **Renderer guard:** wrap `office.transcribe()` in `Promise.race` with a 75 s client timeout so `mic.busy` is always released (`finally`) and a toast explains it.
4. **Mic state machine:** `mic = { state: 'idle'|'starting'|'recording'|'transcribing', btnId, inputId, gen }`. Set `starting` **before** `getUserMedia`; look the button and input up by id (`document.getElementById`) every time the UI is updated and when inserting text; if the input was re-rendered, insert into the new one (or keep the text in a buffer and toast it). Show a global "🔴 recording · stop" pill in the top bar so a re-render never hides an active recording. Re-apply the recording look in each render function when `mic.btnId` matches.
5. **listenOnce hardening:** `try/finally` cleanup when the recorder cannot start; `rec.onerror` and `track.onended` → `finish(false)`; `try/catch` around `blob.arrayBuffer()`; 10 s timeout on `getUserMedia` with a clear toast ("المايك مشغول في برنامج تاني").
6. **Classic call:** `const gen = ++call.gen` per call; every `await` checks `call.gen === gen`; only the owning loop may call `endCall()`.
7. **Live call:** a `live.connecting` flag; hang-up during connect cancels and does **not** fall back to classic; after `liveStart` resolves, if `!live.on` stop the stream and return. Add a 20 s "no server message" watchdog in `LiveSession` that closes and reports.
8. **Telemetry:** log every voice step with timestamps to `store.dir/logs/voice.log` (start, getUserMedia ms, bytes, provider, STT ms, errors) so the next real-PC test shows exactly where it stops.

---

## 1b. Static check results

### Syntax (`node --check`)

All **40** tracked `.js` files pass `node --check` (Node 22.23.5). **0 syntax errors.**

### IPC: renderer ↔ `preload.js` ↔ `main.js`

Checked by script: every `office.<method>` / `window.office.<method>` used in `renderer/app.js`, `renderer/views/*.js` and `renderer/index.html`, every method exposed by `preload.js` (175), and every `ipcMain.handle` (179) / `ipcMain.on` (6) in `main.js` + `src/*.js`.

| Check | Result |
|---|---|
| Renderer calls a method that preload does not expose | **None** (the only hit was `office.jpg` inside an `<img src>` path, a false positive) |
| Preload `invoke` channel without `ipcMain.handle` | **None** |
| Preload `send` channel without `ipcMain.on` (`live:audio`, `ws:bounds`, `ws:visible`, `ws:drag`) | **None** |
| Renderer subscribes (`office.on`) to a channel not in the preload allow-list | **None** (27 subscriptions, all allowed) |
| Allow-listed event channel that main never sends | `voice:progress` (dead entry, harmless) |
| Preload methods never called by the renderer (dead API) | `removeApproval`, `waChats`, `waCompose`, `showOutput`, `addActivity`, `socialList`, `socialRemove` |
| Main handlers not exposed by `preload.js` | `wa:state` (unused). The `boq:*` handlers `load/save/list/open/newProject/newCalc/rename/remove/print/quote` are exposed by `boq-preload.js` (BOQ window) and all match. |

### Missing files / broken imports

| Check | Result |
|---|---|
| Every relative `require()` resolves to a file | ✅ all resolve |
| Every bare `require()` is a Node builtin, `electron`, or in `package.json` | ✅ |
| Every `path.join(__dirname, …)` / `loadFile()` target exists (`assets/icon.png`, `assets/logo.png`, `preload.js`, `boq-preload.js`, `renderer/index.html`, `renderer/boq/calc.html`, `src/cad/autocad.ps1`, `src/cad/ibtkar_bridge.rb`, `assets/knowledge`) | ✅ |
| Every `src=` / `href=` in tracked `.html` files exists | ✅ |
| `audioWorklet.addModule('pcm-worklet.js')` → `renderer/pcm-worklet.js` | ✅ exists and is packaged (`renderer/**/*` in `build.files`) |

Static checks cannot prove runtime behaviour: embedded WhatsApp / Meta login, Gemini Live audio, AudioWorklet over `file://` in a sandboxed renderer, and AutoCAD are still untested on the real PC.

### Other non-mic observations

- `package.json` `version` is **0.25.1** on the release branch, but `main` is still at **0.25.0** (commit `e93d9f2`). Release `v0.25.1` was built from branch `claude/project-thread-kfnyho` (`cdd7779`). This audit is of `cdd7779` (what Islam has installed).
- `session.defaultSession.setPermissionRequestHandler` grants only `media`; the WhatsApp (`persist:whatsapp`) and Meta (`persist:meta-suite`) partitions have **no** permission handler, so Electron's default (grant everything, incl. mic/notifications/geolocation) applies to those web pages.
- Telegram voice notes (`onVoice`) use the same `stt()` and inherit M1/M2.

---

## 1. Current version, tech stack and file tree

- App: Electron 38.8.6 desktop app (Windows NSIS installer via electron-builder 26.0.20, auto-update via electron-updater from GitHub Releases).
- Renderer: plain HTML/CSS/vanilla JS (no framework), `contextIsolation: true`, `sandbox: true`, single `window.office` bridge.
- Main: Node (CommonJS), JSON file store, Claude Code CLI (subscription) as the agent engine, Gemini REST + Live WebSocket, Groq Whisper, Microsoft Edge TTS, Telegram bots, embedded WhatsApp Web / Meta Business Suite in `WebContentsView`.


### `package.json` (complete, 73 lines)

`````json
{
  "name": "ibtkar-office",
  "productName": "Ibtkar Office",
  "version": "0.25.1",
  "description": "مكتب ابتكار الافتراضي - موظفين AI متوصلين بـ Claude",
  "main": "main.js",
  "private": true,
  "scripts": {
    "start": "electron .",
    "dist:win": "electron-builder --win nsis --x64 --publish never"
  },
  "dependencies": {
    "@anthropic-ai/sdk": "1.14.0",
    "electron-updater": "6.6.2",
    "msedge-tts": "^2.1.1",
    "xlsx": "^0.18.5"
  },
  "devDependencies": {
    "electron": "38.8.6",
    "electron-builder": "26.0.20"
  },
  "build": {
    "appId": "com.ibtkar.office",
    "productName": "Ibtkar Office",
    "directories": {
      "output": "dist"
    },
    "files": [
      "main.js",
      "preload.js",
      "boq-preload.js",
      "src/**/*",
      "renderer/**/*",
      "assets/**/*",
      "package.json",
      "!**/*.map"
    ],
    "win": {
      "target": [
        {
          "target": "nsis",
          "arch": [
            "x64"
          ]
        }
      ],
      "icon": "assets/icon.png"
    },
    "nsis": {
      "oneClick": false,
      "perMachine": false,
      "allowToChangeInstallationDirectory": true,
      "createDesktopShortcut": "always",
      "createStartMenuShortcut": true,
      "shortcutName": "Ibtkar Office",
      "runAfterFinish": true,
      "deleteAppDataOnUninstall": false,
      "artifactName": "Ibtkar-Office-Setup-${version}.${ext}",
      "installerIcon": "assets/icon.ico",
      "uninstallerIcon": "assets/icon.ico"
    },
    "publish": [
      {
        "provider": "github",
        "owner": "engislamismail-maker",
        "repo": "IBTKAR-OFFICE1"
      }
    ],
    "asarUnpack": []
  },
  "author": "Ibtkar"
}
`````

### Git log: last 10 commits (titles + changed files)

`````
--- cdd7779 2026-12-04 v0.25.1: Gemini 503 handling: 2 retries + fallback model (3.6-flash / 3.1-flash-image), clear BUSY message; model IDs re-verified

M	docs/STATUS.md
M	main.js
M	package.json
M	src/gemini-api.js
--- e93d9f2 2026-12-04 v0.25.0: 8-button top bar, fixed dark work dock + dark drawer, unified calendar (dueAt/recurring tasks, Telegram reminders from each employee's bot), split-screen WhatsApp with Mohra/Kiro assistant, Meta Business Suite workspace + Kiro media queue from Telegram, BOQ tab inside projects, renderer/views modules, STATUS

M	docs/STATUS.md
M	main.js
M	package.json
M	preload.js
M	renderer/app.js
M	renderer/index.html
M	renderer/style.css
A	renderer/views/calendar.js
A	renderer/views/dock.js
A	renderer/views/project-boq.js
A	renderer/views/workspace.js
M	src/agent.js
M	src/boq.js
M	src/cad/mcp-server.js
A	src/embed.js
M	src/gemini-live.js
A	src/recur.js
A	src/social.js
M	src/telegram.js
M	src/whatsapp.js
--- cd393fe 2026-12-04 v0.24.0: door jambs + window mullions, honest Meta status in prompts, STATUS

M	docs/STATUS.md
M	package.json
M	src/agent.js
--- 203b84c 2026-12-04 plan.js: door jamb lines + window mullion (LISP/DXF/PNG), selftest checks them

M	main.js
M	src/cad/plan.js
--- 4044c32 2026-12-04 v0.23.0: Gemini hybrid: encrypted Gemini key + settings + daily-cap spend tracking, Gemini Flash STT (mic + Telegram) with Groq fallback, Gemini Live calls (PCM worklet, 24 kHz playback, barge-in, per-character voices, office tools, transcripts in chat), generate_image for Kiro & Sarah, real mood-board images

M	docs/STATUS.md
M	main.js
M	package.json
M	preload.js
M	renderer/app.js
A	renderer/pcm-worklet.js
M	src/agent.js
M	src/cad/mcp-server.js
A	src/gemini-api.js
A	src/gemini-image.js
A	src/gemini-live.js
A	src/gemini-stt.js
M	src/store.js
--- 8ab6a77 2026-12-04 v0.22.0: audit fixes: manual dictation + call VAD fix, Groq prompt/retry/filename, light voice prompt; CAD plot screenshots, UTF-8 LISP results, wall snap/angle/room checks, flush corners, hatch, dimensions, Arabic text style, SketchUp solid walls with cut openings + doors/windows/floors/materials/auto camera; Kareem prompt/bio, dead CAD tools removed; prompt status, safer store with daily backups

M	docs/STATUS.md
M	main.js
M	package.json
M	renderer/app.js
M	renderer/style.css
D	scripts/test-voice.js
M	src/agent.js
M	src/cad/autocad.ps1
M	src/cad/bridge.js
M	src/cad/ibtkar_bridge.rb
M	src/cad/mcp-server.js
M	src/cad/plan.js
M	src/cad/takeoff.js
M	src/characters.js
M	src/groq-stt.js
M	src/store.js
--- 9f5d3e5 2026-12-04 docs: APP_AUDIT_REPORT.md (full technical audit for external review); let chat-only employees read the shared supplier catalog

A	APP_AUDIT_REPORT.md
M	src/agent.js
--- c6130a1 2026-12-04 v0.21.0: supplier catalog (screenshot -> Boussy vision card, merge duplicates, categories/stars/notes, meaning search by text/mic/Telegram with photos, shared suppliers.md for Kareem/Sarah)

M	docs/STATUS.md
M	main.js
M	package.json
M	preload.js
M	renderer/app.js
M	renderer/index.html
M	renderer/style.css
M	src/agent.js
A	src/suppliers.js
M	src/telegram.js
--- 4d6dc5c 2026-12-04 v0.20.0: Mohra weekly schedule for client WhatsApp groups (pick groups, per-day items, must-send-today box, payments reminders, photos, daily prep -> approval -> sends at its time, Thursday summary), per-employee WhatsApp signature

M	docs/STATUS.md
M	main.js
M	package.json
M	preload.js
M	renderer/app.js
M	renderer/style.css
M	src/whatsapp.js
--- 8e3662e 2026-12-04 docs: STATUS for 0.19

M	docs/STATUS.md
`````

### File tree with line counts (tracked files; excludes node_modules, .git, dist, build)

94 files, 20763 lines of text excluding package-lock.json.

`````
.github/workflows/build-windows.yml  (77 lines, 3.3 KB)
.gitignore  (5 lines, 0.0 KB)
APP_AUDIT_REPORT.md  (3481 lines, 199.4 KB)
README.md  (145 lines, 16.5 KB)
assets/avatars/batman-face.jpg  (binary, 15.1 KB)
assets/avatars/batman.jpg  (binary, 61.4 KB)
assets/avatars/boussy-face.jpg  (binary, 20.1 KB)
assets/avatars/boussy.jpg  (binary, 50.1 KB)
assets/avatars/farida-face.jpg  (binary, 16.0 KB)
assets/avatars/farida.jpg  (binary, 57.6 KB)
assets/avatars/kareem-face.jpg  (binary, 22.8 KB)
assets/avatars/kareem.jpg  (binary, 112.0 KB)
assets/avatars/kiro-face.jpg  (binary, 21.3 KB)
assets/avatars/kiro.jpg  (binary, 115.9 KB)
assets/avatars/mahmoud-face.jpg  (binary, 17.7 KB)
assets/avatars/mahmoud.jpg  (binary, 39.8 KB)
assets/avatars/mo-face.jpg  (binary, 23.0 KB)
assets/avatars/mo.jpg  (binary, 66.4 KB)
assets/avatars/mohra-face.jpg  (binary, 17.2 KB)
assets/avatars/mohra.jpg  (binary, 78.9 KB)
assets/avatars/sarah-face.jpg  (binary, 20.1 KB)
assets/avatars/sarah.jpg  (binary, 69.9 KB)
assets/avatars/simo-face.jpg  (binary, 17.5 KB)
assets/avatars/simo.jpg  (binary, 33.7 KB)
assets/avatars/ziko-face.jpg  (binary, 14.1 KB)
assets/avatars/ziko.jpg  (binary, 43.3 KB)
assets/icon.ico  (binary, 50.0 KB)
assets/icon.png  (binary, 78.0 KB)
assets/knowledge/boq-methods.md  (131 lines, 18.7 KB)
assets/knowledge/supplier-prices.json  (816 lines, 20.2 KB)
assets/logo.png  (binary, 144.4 KB)
assets/meeting-room.jpg  (binary, 78.8 KB)
assets/office.jpg  (binary, 346.2 KB)
assets/people/batman.png  (binary, 186.8 KB)
assets/people/boussy.png  (binary, 225.7 KB)
assets/people/farida.png  (binary, 176.7 KB)
assets/people/kareem.png  (binary, 187.6 KB)
assets/people/kiro.png  (binary, 290.5 KB)
assets/people/mahmoud.png  (binary, 155.2 KB)
assets/people/mo.png  (binary, 184.4 KB)
assets/people/mohra.png  (binary, 138.6 KB)
assets/people/sarah.png  (binary, 181.2 KB)
assets/people/simo.png  (binary, 113.1 KB)
assets/people/ziko.png  (binary, 141.3 KB)
boq-preload.js  (29 lines, 1.6 KB)
docs/STATUS.md  (158 lines, 22.9 KB)
main.js  (2964 lines, 185.1 KB)
package-lock.json  (6030 lines, 209.9 KB)
package.json  (73 lines, 1.7 KB)
preload.js  (189 lines, 7.5 KB)
renderer/app.js  (2871 lines, 192.0 KB)
renderer/boq/calc.html  (787 lines, 111.7 KB)
renderer/boq/shell.css  (24 lines, 1.8 KB)
renderer/boq/shell.js  (82 lines, 5.7 KB)
renderer/index.html  (78 lines, 3.9 KB)
renderer/pcm-worklet.js  (29 lines, 0.9 KB)
renderer/style.css  (908 lines, 61.2 KB)
renderer/views/calendar.js  (434 lines, 34.6 KB)
renderer/views/dock.js  (142 lines, 13.9 KB)
renderer/views/project-boq.js  (62 lines, 5.1 KB)
renderer/views/workspace.js  (257 lines, 20.3 KB)
src/accounts.js  (122 lines, 6.5 KB)
src/agent.js  (1141 lines, 76.8 KB)
src/boq.js  (118 lines, 4.5 KB)
src/cad/assets.js  (100 lines, 5.6 KB)
src/cad/autocad.ps1  (242 lines, 12.4 KB)
src/cad/bridge.js  (213 lines, 11.5 KB)
src/cad/ibtkar_bridge.rb  (344 lines, 12.1 KB)
src/cad/mcp-server.js  (366 lines, 24.8 KB)
src/cad/plan.js  (524 lines, 36.1 KB)
src/cad/takeoff.js  (134 lines, 7.4 KB)
src/characters.js  (229 lines, 18.4 KB)
src/cv.js  (176 lines, 8.9 KB)
src/embed.js  (95 lines, 4.2 KB)
src/gemini-api.js  (84 lines, 5.0 KB)
src/gemini-image.js  (60 lines, 3.4 KB)
src/gemini-live.js  (125 lines, 8.7 KB)
src/gemini-stt.js  (35 lines, 2.8 KB)
src/groq-stt.js  (69 lines, 3.9 KB)
src/group.js  (69 lines, 3.5 KB)
src/library.js  (86 lines, 3.9 KB)
src/pcapps.js  (70 lines, 3.4 KB)
src/projects.js  (218 lines, 8.7 KB)
src/quotes.js  (204 lines, 10.5 KB)
src/recur.js  (99 lines, 4.2 KB)
src/scripted.js  (264 lines, 23.6 KB)
src/social.js  (82 lines, 3.8 KB)
src/store.js  (184 lines, 7.9 KB)
src/suppliers.js  (218 lines, 12.1 KB)
src/telegram.js  (208 lines, 9.5 KB)
src/tts.js  (97 lines, 4.1 KB)
src/whatsapp.js  (246 lines, 13.0 KB)
tools/boq-source.html  (782 lines, 111.4 KB)
tools/build-boq.js  (17 lines, 1.4 KB)
`````

Static check results are in section **1b** above.

---

## 2. Deep dive: microphone, voice dictation, STT and Gemini Live (exact code)

There is no `renderer/views/` voice file: all renderer voice code lives in `renderer/app.js`. Findings for this section are M1–M10 in section 0.

### `src/gemini-stt.js` (complete, 35 lines)

`````js
// فهم الكلام بـ Gemini Flash: الصوت (webm من المايك أو ogg من تليجرام) بيتبعت inline،
// والموديل بيكتبه نضيف بعلامات ترقيم ومن غير تهتهة، من غير ما يألف أي حاجة.
const api = require('./gemini-api');

const VOCAB = 'ابتكار، بوسي، كيرو، مهرة، كريم، سارة، محمود، أوتوكاد، سكتش أب، شوب دروينج، مقايسة، حصر كميات، جيبسون بورد، بيت نور، محارة، نقاشة، سيراميك، بورسلين، رخام كرارة، ألوميتال، شاترز، تكييف كونسيلد، مطبخ، دريسنج، ريسبشن، ماستر، حمام، بلان، كاد، موديلينج، AutoCAD, SketchUp, BOQ, 3D, render, layout, DWG, SKP, PDF';

function instruction(vocab = VOCAB) {
  return [
    'You are a precise speech-to-text transcriber for Eng. Islam, owner of "Ibtkar" (ابتكار), an Egyptian interior design and finishing company.',
    'Transcribe the attached audio exactly as spoken, in Egyptian Arabic (عامية مصرية) written in Arabic script. Keep English technical words in English letters when spoken in English (AutoCAD, SketchUp, BOQ, 3D, render, layout, DWG, SKP, PDF).',
    `Vocabulary you must spell exactly like this when you hear it: ${vocab}`,
    'Cleanup rules:',
    '- Add natural punctuation (، . ؟ !) and split into sentences.',
    '- Remove filler sounds and stutters (اه، امم، يعني يعني، repeated words from hesitation, false starts) but keep every real word and meaning.',
    '- Never add, guess, summarize, translate or answer anything. Never invent numbers, names or facts. Write numbers as spoken (digits are fine for measurements and prices).',
    '- If a word is unclear, write your best phonetic guess; do not drop the sentence.',
    '- If there is no speech at all, return an empty string.',
    'Output ONLY the final transcript text, nothing else (no quotes, no labels, no notes).',
  ].join('\n');
}

async function transcribe(buf, { key, model = api.MODELS.stt, mime = 'audio/webm', vocab } = {}) {
  const type = String(mime || 'audio/webm').split(';')[0].trim().toLowerCase() || 'audio/webm';
  const body = {
    contents: [{ role: 'user', parts: [{ inlineData: { mimeType: type, data: Buffer.from(buf).toString('base64') } }, { text: 'Transcribe this voice note.' }] }],
    systemInstruction: { parts: [{ text: instruction(vocab) }] },
    generationConfig: { temperature: 0, maxOutputTokens: 4096 },
  };
  const { json, ms } = await api.generate({ key, model, body, timeoutMs: 90000 });
  const text = api.textOf(json).replace(/^["'«]+|["'»]+$/g, '').trim();
  return { text, ms, usage: json.usageMetadata || {}, usd: api.costOf('stt', json.usageMetadata) };
}

module.exports = { transcribe, instruction, VOCAB };
`````

### `src/gemini-api.js` (complete, 84 lines)

Shared REST helper used by gemini-stt (timeouts/retries/fallback live here; see M2).

`````js
// طلبات Gemini (REST) المشتركة: فهم الكلام والصور. JS بس، من غير أي native modules.
// الموديلات الافتراضية اتراجعت على صفحة موديلات Gemini API (ai.google.dev) في ٤ ديسمبر ٢٠٢٦، وتتغير من الإعدادات.
const BASE = process.env.IBTKAR_GEMINI_URL || 'https://generativelanguage.googleapis.com/v1beta';
const WS_BASE = process.env.IBTKAR_GEMINI_WS || 'wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent';

const MODELS = {
  stt: 'gemini-3.8-flash',        // Flash ثابت: بيسمع الصوت ويكتبه نضيف
  live: 'gemini-3.8-live',        // Live API الافتراضي (صوت native)
  image: 'gemini-nano-banana-2.1', // Nano Banana 2.1: عمل وتعديل الصور
};

// لو الموديل الأساسي مضغوط (503 "high demand") بنجرب موديل ثابت تاني من نفس الصفحة
const FALLBACK = {
  'gemini-3.8-flash': 'gemini-3.6-flash',
  'gemini-nano-banana-2.1': 'gemini-3.1-flash-image',
};

// أسعار تقريبية بالدولار لكل مليون توكن (للحد اليومي بس، مش فاتورة)
const PRICE = {
  stt: { in: 1, out: 3 },
  image: { in: 0.5, out: 30 },
  live: { inPerSec: 0.000075, outPerSec: 0.0003 }, // ~25 توكن صوت في الثانية
};
function costOf(kind, usage = {}) {
  const p = PRICE[kind];
  if (!p || !p.in) return 0;
  return ((Number(usage.promptTokenCount) || 0) * p.in + ((Number(usage.candidatesTokenCount) || 0) + (Number(usage.thoughtsTokenCount) || 0)) * p.out) / 1e6;
}

const sleep = (ms) => new Promise((ok) => setTimeout(ok, ms));
const NET_RE = /fetch failed|ENOTFOUND|ECONN|network|getaddrinfo|ERR_INTERNET|ERR_NAME|ERR_CONNECTION|socket|timed? ?out/i;

function getFetch() {
  try { const { net } = require('electron'); if (net?.fetch) return net.fetch.bind(net); } catch { /* not electron */ }
  return fetch;
}

// POST models/{model}:generateContent، ومحاولة واحدة زيادة لو النت قطع أو 5xx
async function generate({ key, model, body, timeoutMs = 120000, noFallback = false }) {
  if (!key) throw Object.assign(new Error('مفتاح Gemini مش متحط. حطه في الإعدادات ⚙️ أو GEMINI_API_KEY في ملف .env.'), { code: 'NO_KEY' });
  const doFetch = getFetch();
  const url = `${BASE}/models/${encodeURIComponent(model)}:generateContent`;
  const once = async () => {
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), timeoutMs);
    try {
      return await doFetch(url, { method: 'POST', headers: { 'content-type': 'application/json', 'x-goog-api-key': key }, body: JSON.stringify(body), signal: ctl.signal });
    } finally { clearTimeout(t); }
  };
  const t0 = Date.now();
  let res;
  try {
    res = await once();
    // 5xx (غالبا 503 ضغط عند جوجل): نستنى ونعيد مرتين، وبعدين نجرب الموديل البديل
    for (const wait of [1000, 2500]) { if (res.status < 500) break; await sleep(wait); res = await once(); }
  } catch (e) {
    if (!NET_RE.test(String(e?.message || e)) && e?.name !== 'AbortError') throw e;
    await sleep(800);
    try { res = await once(); } catch (e2) { throw Object.assign(new Error('مش قادر أوصل لـ Gemini. اتأكد إن النت شغال.'), { code: 'NET', cause: e2 }); }
  }
  const ms = Date.now() - t0;
  let j = null;
  try { j = await res.json(); } catch { /* not json */ }
  if (!res.ok) {
    const m = j?.error?.message || '';
    if (res.status === 400 && /API key/i.test(m)) throw Object.assign(new Error('مفتاح Gemini غلط.'), { code: 'AUTH' });
    if (res.status === 401 || res.status === 403) throw Object.assign(new Error('مفتاح Gemini غلط أو مالوش صلاحية.'), { code: 'AUTH' });
    if (res.status === 404) throw Object.assign(new Error(`موديل Gemini "${model}" مش موجود. غيّره من الإعدادات.`), { code: 'MODEL' });
    if (res.status === 429) throw Object.assign(new Error('Gemini: وصلت للحد المسموح دلوقتي، استنى دقيقة.'), { code: 'RATE' });
    if (res.status >= 500 && FALLBACK[model] && !noFallback) {
      const r = await generate({ key, model: FALLBACK[model], body, timeoutMs, noFallback: true });
      return { ...r, ms: Date.now() - t0, model: FALLBACK[model], fellBack: true };
    }
    if (res.status === 503) throw Object.assign(new Error(`Gemini (${model}) عليه ضغط عالي دلوقتي من جوجل نفسها (503)، مش مشكلة في المفتاح. جرّب كمان شوية.`), { code: 'BUSY' });
    throw new Error(`Gemini رد بـ ${res.status} ${m}`.trim());
  }
  return { json: j || {}, ms, model };
}

const partsOf = (j) => j?.candidates?.[0]?.content?.parts || [];
const textOf = (j) => partsOf(j).filter((p) => typeof p.text === 'string' && !p.thought).map((p) => p.text).join('').trim();

module.exports = { BASE, WS_BASE, MODELS, FALLBACK, PRICE, costOf, generate, partsOf, textOf, NET_RE };
`````

### `src/gemini-live.js` (complete, 125 lines)

`````js
// مكالمة فورية بـ Gemini Live API (BidiGenerateContent على WebSocket) من البرنامج الرئيسي.
// المفتاح ما بيخرجش للواجهة: الواجهة بتبعت صوت PCM 16kHz، وإحنا بنرجعلها صوت PCM 24kHz وكلام مكتوب.
// WebSocket العادي اللي جوه Node/Electron (JS بس، من غير native modules).
const { EventEmitter } = require('events');
const api = require('./gemini-api');

// صوت مختلف لكل شخصية: بنات بأصوات ستات وولاد بأصوات رجالة
const VOICES = {
  boussy: 'Kore', mohra: 'Aoede', sarah: 'Leda', farida: 'Despina',
  kiro: 'Puck', kareem: 'Orus', mahmoud: 'Charon', mo: 'Fenrir', ziko: 'Achird', batman: 'Zubenelgenubi', simo: 'Iapetus',
};
const FEMALE = new Set(['boussy', 'mohra', 'sarah', 'farida']);
const voiceOf = (charId) => VOICES[charId] || (FEMALE.has(charId) ? 'Kore' : 'Puck');

// أدوات المكتب في المكالمة (نفس officeTool في main.js) ومين يقدر يستخدمها
const T = (type, description, extra = {}) => ({ type, description, ...extra });
const TOOL_DECLS = [
  { name: 'save_rule', description: 'Save a standing rule/preference Islam just told you ("from now on...") into your work guide.', parameters: { type: 'OBJECT', properties: { rule: T('STRING', 'the rule, short and clear, in Arabic') }, required: ['rule'] } },
  { name: 'assign_task', only: ['boussy'], description: 'Boussy only: hand a task to a working teammate (kiro = marketing, mohra = customer service, kareem = shop drawings/BOQ). They start immediately.', parameters: { type: 'OBJECT', properties: { to: T('STRING', 'kiro | mohra | kareem', { enum: ['kiro', 'mohra', 'kareem'] }), title: T('STRING', 'short task title'), details: T('STRING', 'what exactly to do'), due_at: T('STRING', 'ISO local deadline like 2026-12-07T17:00, empty if recurring'), recurrence: T('STRING', 'none | daily | weekdays | weekly | monthly', { enum: ['none', 'daily', 'weekdays', 'weekly', 'monthly'] }), time: T('STRING', 'HH:MM for recurring') }, required: ['to', 'title', 'details', 'due_at'] } },
  { name: 'calendar_list', description: 'Company calendar: upcoming meetings, site visits, deadlines, calls and posting dates (next N days, default 14).', parameters: { type: 'OBJECT', properties: { days: T('NUMBER', 'how many days ahead') } } },
  { name: 'calendar_add', description: 'PROPOSE an event in the company calendar (Islam approves it on his board). at = ISO local date-time like 2026-12-07T11:00.', parameters: { type: 'OBJECT', properties: { title: T('STRING', 'event title'), at: T('STRING', 'ISO local date-time'), kind: T('STRING', 'meeting | visit | deadline | call | post | other', { enum: ['meeting', 'visit', 'deadline', 'call', 'post', 'other'] }), notes: T('STRING', 'optional notes') }, required: ['title', 'at', 'kind'] } },
  { name: 'project_list', description: 'Office projects: stage, delivery date and each project action plan.', parameters: { type: 'OBJECT', properties: { all: T('BOOLEAN', 'include delivered projects') } } },
  { name: 'followup_add', only: ['mohra'], description: 'Schedule a WhatsApp follow-up to a client (chat = exact WhatsApp chat name, or phone). when = ISO local date-time. text = ready message. It goes to Islam for approval at that time; never sent on its own.', parameters: { type: 'OBJECT', properties: { chat: T('STRING', 'exact chat name'), phone: T('STRING', 'phone, if no chat'), when: T('STRING', 'ISO local date-time'), text: T('STRING', 'the message'), why: T('STRING', 'one line reason') }, required: ['when', 'text'] } },
  { name: 'wa_chats', only: ['kiro', 'mohra', 'boussy'], description: 'Company WhatsApp: list the most recent chats with last message, time and unread count.', parameters: { type: 'OBJECT', properties: { limit: T('NUMBER', 'how many chats') } } },
];
const toolsFor = (charId) => TOOL_DECLS.filter((t) => !t.only || t.only.includes(charId)).map(({ only, ...t }) => t);

const LIVE_RULES = [
  '## المكالمة',
  '- إنت في مكالمة صوتية مباشرة مع المهندس إسلام. اتكلم بالعامية المصرية بس، بجمل قصيرة وطبيعية زي التليفون (جملة أو اتنين، إلا لو طلب تفاصيل).',
  '- ما تقراش رموز ولا نقط ولا لينكات. الأرقام قولها بالكلام.',
  '- لو إسلام قاطعك، اسكت وكمّل على كلامه هو.',
  '- لو طلب حاجة من الأدوات (قاعدة، تاسك، مواعيد، مشاريع، فولو اب، واتساب): نفّذها بالأداة الأول، وبعدين أكّدله بالكلام في جملة: "تمام يا باشمهندس، ...". ما تقولش إنك عملت حاجة قبل ما الأداة ترد.',
  '- أي حاجة بتطلع برا الشركة أو فيها فلوس بتستنى موافقته على اللوحة.',
].join('\n');

class LiveSession extends EventEmitter {
  constructor({ key, model = api.MODELS.live, voice = 'Kore', system = '', tools = [] }) {
    super();
    this.key = key; this.model = model; this.voice = voice; this.system = system; this.tools = tools;
    this.ws = null; this.ready = false; this.closed = false;
    this.inSec = 0; this.outSec = 0;
  }

  start() {
    const WS = globalThis.WebSocket;
    if (!WS) throw new Error('WebSocket مش متاح في النسخة دي.');
    const url = `${api.WS_BASE}?key=${encodeURIComponent(this.key)}`;
    const ws = new WS(url);
    this.ws = ws;
    ws.binaryType = 'arraybuffer';
    const td = new TextDecoder();
    ws.onopen = () => {
      const model = this.model.startsWith('models/') ? this.model : `models/${this.model}`;
      this._send({
        setup: {
          model,
          generationConfig: { responseModalities: ['AUDIO'], speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: this.voice } } } },
          systemInstruction: { parts: [{ text: this.system }] },
          ...(this.tools.length ? { tools: [{ functionDeclarations: this.tools }] } : {}),
          inputAudioTranscription: {},
          outputAudioTranscription: {},
        },
      });
    };
    ws.onmessage = (ev) => {
      let m;
      try { m = JSON.parse(typeof ev.data === 'string' ? ev.data : td.decode(ev.data)); } catch { return; }
      this._handle(m);
    };
    ws.onerror = (e) => { if (!this.closed) this.emit('error', new Error(e?.message || 'Gemini Live: الاتصال وقع')); };
    ws.onclose = (e) => { const was = this.closed; this.closed = true; this.ready = false; this.emit('close', { code: e?.code, reason: String(e?.reason || ''), byUs: was }); };
    return this;
  }

  _send(o) { if (this.ws && this.ws.readyState === 1) this.ws.send(JSON.stringify(o)); }

  _handle(m) {
    if (m.setupComplete) { this.ready = true; this.emit('ready'); return; }
    const sc = m.serverContent;
    if (sc) {
      for (const p of sc.modelTurn?.parts || []) {
        const d = p.inlineData;
        if (d?.data && /^audio\//.test(d.mimeType || 'audio/pcm')) {
          const rate = Number(/rate=(\d+)/.exec(d.mimeType || '')?.[1]) || 24000;
          this.outSec += (d.data.length * 0.75) / 2 / rate;
          this.emit('audio', { data: d.data, rate });
        }
      }
      if (sc.inputTranscription?.text) this.emit('inText', sc.inputTranscription.text);
      if (sc.outputTranscription?.text) this.emit('outText', sc.outputTranscription.text);
      if (sc.interrupted) this.emit('interrupted');
      if (sc.turnComplete) this.emit('turnComplete');
    }
    if (m.toolCall?.functionCalls?.length) this.emit('toolCall', m.toolCall.functionCalls);
    if (m.toolCallCancellation) this.emit('toolCancel', m.toolCallCancellation.ids || []);
    if (m.goAway) this.emit('goAway', m.goAway.timeLeft);
    if (m.usageMetadata) this.emit('usage', m.usageMetadata);
  }

  // b64: PCM 16-bit little-endian، 16kHz، mono
  sendAudio(b64) {
    if (!this.ready || !b64) return;
    this.inSec += (b64.length * 0.75) / 2 / 16000;
    this._send({ realtimeInput: { audio: { data: b64, mimeType: 'audio/pcm;rate=16000' } } });
  }

  sendText(text) { if (this.ready && text) this._send({ realtimeInput: { text: String(text) } }); }

  sendToolResponses(list) {
    this._send({ toolResponse: { functionResponses: list.map((r) => ({ id: r.id, name: r.name, response: r.error ? { error: String(r.error) } : { result: String(r.result ?? '') } })) } });
  }

  // تكلفة تقريبية لحد دلوقتي
  usd() { return this.inSec * api.PRICE.live.inPerSec + this.outSec * api.PRICE.live.outPerSec; }

  close() {
    if (this.closed) return;
    this.closed = true;
    try { this.ws?.close(1000, 'bye'); } catch { /* ignore */ }
  }
}

module.exports = { LiveSession, VOICES, voiceOf, toolsFor, TOOL_DECLS, LIVE_RULES };
`````

### `src/groq-stt.js` (complete, 69 lines)

`````js
// فهم الكلام بـ Groq: whisper-large-v3-turbo، عربي، ومعاه قاموس مصطلحات الشغل.
// الصوت بيوصل webm صغير (أو ogg من تليجرام) ويتبعت على طول، واسم الملف بيطابق نوعه.
const URL = process.env.IBTKAR_GROQ_URL || 'https://api.groq.com/openai/v1/audio/transcriptions';
const MODEL = 'whisper-large-v3-turbo';
const PROMPT = 'ابتكار، بوسي، كيرو، مهرة، كريم، سارة، محمود، أوتوكاد، سكتش أب، شوب دروينج، مقايسة، حصر كميات، جيبسون بورد، بيت نور، محارة، نقاشة، سيراميك، بورسلين، رخام كرارة، ألوميتال، شاترز، تكييف كونسيلد، مطبخ، دريسنج، ريسبشن، ماستر، حمام، بلان، كاد، موديلينج، AutoCAD, SketchUp, BOQ, 3D, render, layout, DWG, SKP, PDF';
const EXT = { 'audio/webm': 'webm', 'audio/ogg': 'ogg', 'audio/wav': 'wav', 'audio/x-wav': 'wav', 'audio/mpeg': 'mp3', 'audio/mp4': 'm4a' };
// اسم الملف لازم يطابق نوعه، وإلا Groq ممكن يرفضه أو يفهمه غلط
const fileName = (mime) => `voice.${EXT[String(mime || '').split(';')[0].trim().toLowerCase()] || 'webm'}`;
const sleep = (ms) => new Promise((ok) => setTimeout(ok, ms));

async function transcribe(buf, { key, mime = 'audio/webm', prompt = PROMPT } = {}) {
  if (!key) throw Object.assign(new Error('مفتاح Groq مش متحط. حطه في الإعدادات ⚙️ أو في ملف .env.'), { code: 'NO_KEY' });
  const { net } = require('electron');
  const type = String(mime || 'audio/webm').split(';')[0].trim();
  const once = async () => {
    const fd = new FormData();
    fd.append('file', new Blob([buf], { type }), fileName(type));
    fd.append('model', MODEL);
    fd.append('language', 'ar');
    fd.append('prompt', prompt);
    fd.append('response_format', 'json');
    fd.append('temperature', '0');
    return net.fetch(URL, { method: 'POST', headers: { Authorization: `Bearer ${key}` }, body: fd });
  };
  const t0 = Date.now();
  let res;
  // محاولة واحدة زيادة بعد 800ms لو النت قطع أو Groq رجّع 5xx
  try {
    res = await once();
    if (res.status >= 500) { await sleep(800); res = await once(); }
  } catch {
    await sleep(800);
    res = await once();
  }
  const ms = Date.now() - t0;
  if (res.status === 401 || res.status === 403) throw Object.assign(new Error('مفتاح Groq غلط.'), { code: 'AUTH' });
  if (res.status === 429) throw new Error('Groq: وصلت للحد المسموح دلوقتي، استنى دقيقة.');
  if (!res.ok) { let m = ''; try { m = (await res.json())?.error?.message || ''; } catch { /* ignore */ } throw new Error(`Groq رد بـ ${res.status} ${m}`.trim()); }
  const j = await res.json();
  return { text: String(j.text || '').trim(), ms };
}

// ملف .env بسيط: KEY=value في كل سطر
function readEnv(file) {
  const fs = require('fs');
  const out = {};
  try {
    for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
      const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/.exec(line);
      if (m) out[m[1]] = m[2].replace(/^["']|["']$/g, '');
    }
  } catch { /* no file */ }
  return out;
}

// wav بسيط (للتجربة من الإعدادات)
function wav(pcm, rate = 16000) {
  const n = pcm.length;
  const buf = Buffer.alloc(44 + n * 2);
  buf.write('RIFF', 0); buf.writeUInt32LE(36 + n * 2, 4); buf.write('WAVE', 8);
  buf.write('fmt ', 12); buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20); buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(rate, 24); buf.writeUInt32LE(rate * 2, 28); buf.writeUInt16LE(2, 32); buf.writeUInt16LE(16, 34);
  buf.write('data', 36); buf.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) buf.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(pcm[i] * 32767))), 44 + i * 2);
  return buf;
}

module.exports = { transcribe, readEnv, wav, fileName, MODEL, PROMPT };
`````

### `renderer/pcm-worklet.js` (complete, 29 lines)

The only AudioWorklet processor in the app.

`````js
// AudioWorklet: صوت المايك (الـ AudioContext نفسه شغال 16kHz) → PCM 16-bit mono حتت ١٠٠ms لـ Gemini Live.
class Pcm16 extends AudioWorkletProcessor {
  constructor(opts) {
    super();
    this.size = opts?.processorOptions?.chunk || 1600;
    this.buf = new Int16Array(this.size);
    this.n = 0;
    this.sum = 0;
  }
  process(inputs) {
    const ch = inputs[0]?.[0];
    if (!ch) return true;
    for (let i = 0; i < ch.length; i++) {
      const v = Math.max(-1, Math.min(1, ch[i]));
      this.sum += v * v;
      this.buf[this.n++] = v < 0 ? v * 0x8000 : v * 0x7fff;
      if (this.n === this.size) {
        const pcm = this.buf.buffer;
        this.port.postMessage({ pcm, rms: Math.sqrt(this.sum / this.size) }, [pcm]);
        this.buf = new Int16Array(this.size);
        this.n = 0;
        this.sum = 0;
      }
    }
    return true;
  }
}
registerProcessor('pcm16', Pcm16);
`````

### `src/tts.js` (complete, 97 lines)

Reply audio (Edge TTS) used by the classic call and 🔊 buttons.

`````js
// الردود بالصوت: كل شخصية ليها صوت مصري مختلف (أصوات Microsoft Edge المجانية، محتاجة إنترنت).
// لو النت مش موجود، الواجهة بترجع لأصوات الويندوز اللي على الجهاز.
const SALMA = 'ar-EG-SalmaNeural';   // صوت ست مصري
const SHAKIR = 'ar-EG-ShakirNeural'; // صوت راجل مصري

// pitch و rate بيفرقوا بين الشخصيات حسب السن والشخصية
const VOICES = {
  boussy: { voice: SALMA, pitch: '-4%', rate: '-4%' },   // المديرة: هادية وواثقة
  mohra: { voice: SALMA, pitch: '+6%', rate: '+2%' },    // خدمة العملاء: بشوشة
  sarah: { voice: SALMA, pitch: '-9%', rate: '-8%' },    // الأقدم: راقية وتقيلة
  farida: { voice: SALMA, pitch: '+14%', rate: '+6%' },  // صغيرة وخجولة
  kiro: { voice: SHAKIR, pitch: '+6%', rate: '+10%' },   // ماركتينج: حماس
  kareem: { voice: SHAKIR, pitch: '+0%', rate: '-2%' },  // مهندس هادي
  simo: { voice: SHAKIR, pitch: '+10%', rate: '+14%' },  // سريع ومنظم
  mahmoud: { voice: SHAKIR, pitch: '-10%', rate: '-6%' },// حسابات: متضايق ومدقق
  mo: { voice: SHAKIR, pitch: '-15%', rate: '-10%' },    // الأكبر سنًا
  ziko: { voice: SHAKIR, pitch: '-5%', rate: '+4%' },    // HR: حازم
  batman: { voice: SHAKIR, pitch: '+18%', rate: '+8%' }, // ١٩ سنة
};

// نشيل الإيموجي والماركداون علشان الصوت ما يقراش رموز
function cleanForSpeech(text) {
  return String(text || '')
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/https?:\/\/\S+/g, ' ')
    .replace(/[*_`#>|~]/g, ' ')
    .replace(/^\s*[-•]\s+/gm, '')
    .replace(/\p{Extended_Pictographic}|️|‍/gu, '')
    .replace(/\s*\n+\s*/g, '. ')
    .replace(/\s{2,}/g, ' ')
    .trim()
    .slice(0, 900);
}

const xmlEsc = (s) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' }[c]));

class Tts {
  constructor() {
    this.clients = new Map(); // voice -> MsEdgeTTS
    this.cache = new Map();   // key -> Buffer (آخر الردود بس)
    this.chain = Promise.resolve(); // جملة ورا جملة على نفس الاتصال
  }

  async client(voice) {
    if (this.clients.has(voice)) return this.clients.get(voice);
    const { MsEdgeTTS, OUTPUT_FORMAT } = require('msedge-tts');
    const tts = new MsEdgeTTS({ connectionTimeoutMs: 15000, synthesisTimeoutMs: 45000 });
    await tts.setMetadata(voice, OUTPUT_FORMAT.AUDIO_24KHZ_48KBITRATE_MONO_MP3);
    this.clients.set(voice, tts);
    return tts;
  }

  // بيرجع mp3 كـ Buffer
  speak(charId, text) {
    const run = this.chain.then(() => this.speakNow(charId, text));
    this.chain = run.catch(() => {});
    return run;
  }

  async speakNow(charId, text) {
    const v = VOICES[charId] || VOICES.boussy;
    const clean = cleanForSpeech(text);
    if (!clean) throw new Error('مفيش كلام يتقري');
    const key = `${charId}|${clean}`;
    if (this.cache.has(key)) return this.cache.get(key);
    let buf;
    try {
      buf = await this.synth(v, clean);
    } catch (err) {
      // الاتصال ممكن يكون اتقفل؛ نجرب مرة كمان باتصال جديد
      this.clients.get(v.voice)?.close?.();
      this.clients.delete(v.voice);
      buf = await this.synth(v, clean);
    }
    this.cache.set(key, buf);
    if (this.cache.size > 80) this.cache.delete(this.cache.keys().next().value);
    return buf;
  }

  async synth(v, clean) {
    const tts = await this.client(v.voice);
    const { audioStream } = tts.toStream(xmlEsc(clean), { pitch: v.pitch, rate: v.rate });
    const chunks = [];
    await new Promise((resolve, reject) => {
      audioStream.on('data', (d) => chunks.push(d));
      audioStream.on('end', resolve);
      audioStream.on('close', resolve);
      audioStream.on('error', reject);
    });
    const buf = Buffer.concat(chunks);
    if (buf.length < 500) throw new Error('الصوت ما اتولدش');
    return buf;
  }
}

module.exports = { Tts, VOICES, cleanForSpeech };
`````

### `renderer/app.js` lines 341–504: renderDrawer() and the chat panes that create and wire #micBtn / #callBtn / #callBar (re-render source for M3)

`````js
/* 341*/ function renderDrawer() {
/* 342*/   if (call.on) endCall();
/* 343*/   if (selected === GROUP) { renderGroup(); return; }
/* 344*/   const c = byId(selected);
/* 345*/   if (!c) return;
/* 346*/   const tabs = c.real
/* 347*/     ? [['chat', 'الشات'], ['tasks', tasksLabel(c.id)], ['rules', 'دليل الشغل'], ['control', 'المهارات والمزاج'], ['about', 'الشخصية']]
/* 348*/     : [['chat', 'الشات'], ['about', 'الشخصية']];
/* 349*/   if (c.id === 'ziko') tabs.splice(1, 0, ['hr', '📁 ملفات الموظفين']);
/* 350*/   if (c.id === 'kareem') tabs.splice(1, 0, ['pc', '🖥️ على الكمبيوتر'], ['review', '📐 مراجعة اللوح']);
/* 351*/   if (c.id === 'sarah') tabs.splice(1, 0, ['mood', '🎨 أفكار ومود بورد']);
/* 352*/   if (c.id === 'mahmoud') tabs.splice(1, 0, ['money', '💰 حسابات التطبيق']);
/* 353*/   if (c.id === 'mohra') tabs.splice(1, 0, ['week', '🗓️ جروبات العملاء'], ['wa', '💬 الواتساب والفولو اب']);
/* 354*/   if (c.id === 'boussy') tabs.splice(1, 0, ['reports', '🗂️ التقارير']);
/* 355*/   if (c.id === 'kiro') tabs.splice(1, 0, ['meta', '📸 إنستجرام']);
/* 356*/   const ti = tabs.findIndex(([k]) => k === 'tasks');
/* 357*/   if (ti > 1) tabs.splice(1, 0, ...tabs.splice(ti, 1)); // التاسكات دايمًا جنب الشات
/* 358*/   if (!tabs.some(([k]) => k === tab)) tab = tabs[0][0];
/* 359*/   $('#drawerBody').innerHTML = `
/* 360*/     <div class="profile">
/* 361*/       <img src="${portrait(c.id)}" alt="${esc(c.name)}" />
/* 362*/       <div>
/* 363*/         <h2>${esc(c.name)} <span class="badge ${c.real ? '' : 'ambient'}">${c.real ? 'شغال بجد' : 'جو عام'}</span></h2>
/* 364*/         <div class="sub">${esc(c.title)} · ${c.age} سنة</div>
/* 365*/         <div class="emo">${esc(c.emojis)}</div>
/* 366*/       </div>
/* 367*/     </div>
/* 368*/     <div class="tabs">${tabs.map(([k, l]) => `<button data-tab="${k}" class="${k === tab ? 'active' : ''}">${l}</button>`).join('')}</div>
/* 369*/     <div id="pane" class="tabpane ${tab === 'chat' ? 'chat' : ''}"></div>`;
/* 370*/   $('#drawerBody').querySelectorAll('.tabs button').forEach((b) => b.addEventListener('click', () => { tab = b.dataset.tab; renderDrawer(); }));
/* 371*/   ({ chat: paneChat, tasks: paneTasks, rules: paneRules, control: paneControl, about: paneAbout, hr: paneHr, review: paneReview, pc: panePc, mood: paneMood, money: paneMoney, wa: paneWa, week: paneWeek, reports: paneReports, meta: paneKiroMeta })[tab](c, $('#pane'));
/* 372*/ }
/* 373*/ 
/* 374*/ // ===== جروب ابتكار =====
/* 375*/ const GROUP = '__group';
/* 376*/ const groupTyping = new Set();
/* 377*/ function openGroup() {
/* 378*/   selected = GROUP;
/* 379*/   pendingFiles = [];
/* 380*/   $('#drawer').hidden = false;
/* 381*/   renderDrawer();
/* 382*/   refreshTokenStates();
/* 383*/ }
/* 384*/ 
/* 385*/ function groupMsgHtml(m) {
/* 386*/   if (m.who === 'islam') {
/* 387*/     return `<div class="msg islam">${esc(m.text).replace(/\n/g, '<br/>')}${m.files?.length ? `<div class="files">📎 ${m.files.map((f) => esc(f.name)).join('، ')}</div>` : ''}</div>`;
/* 388*/   }
/* 389*/   const c = byId(m.who);
/* 390*/   return `<div class="gmsg"><img src="${face(m.who)}" alt="" /><div class="msg char"><button class="spk" data-who="${esc(m.who)}" title="اسمع بصوته">🔊</button><div class="who">${esc(c?.name || m.who)}</div>${md(m.text)}</div></div>`;
/* 391*/ }
/* 392*/ 
/* 393*/ async function renderGroup() {
/* 394*/   $('#drawerBody').innerHTML = `
/* 395*/     <div class="profile group-head">
/* 396*/       <div class="faces">${S.characters.map((c) => `<img src="${face(c.id)}" title="${esc(c.name)}" />`).join('')}</div>
/* 397*/       <div>
/* 398*/         <h2>جروب ابتكار</h2>
/* 399*/         <div class="sub">إنت والـ ١١ موظف. نادي حد باسمه علشان هو اللي يرد، أو اكتب للكل وبوسي ترد.</div>
/* 400*/       </div>
/* 401*/     </div>
/* 402*/     <div id="pane" class="tabpane chat">
/* 403*/       <div class="messages" id="gmsgs"><div class="empty">بتحمّل...</div></div>
/* 404*/       <div class="composer">
/* 405*/         <div class="suggest" id="mentions">${S.characters.map((c) => `<button class="sq" data-name="${esc(c.name)}">@${esc(c.name)}</button>`).join('')}</div>
/* 406*/         <div class="chips" id="chips"></div>
/* 407*/         <textarea id="chatInput" placeholder="اكتب للجروب... (Enter للإرسال)"></textarea>
/* 408*/         <div class="row">
/* 409*/           <button class="btn ghost small" id="attach">📎 صورة أو PDF</button>
/* 410*/           <button class="btn ghost small mic" id="micBtn">🎤 اتكلم</button>
/* 411*/           <button class="btn ghost small" id="briefBtn" title="بوسي تقول صباح الخير وتلخص اليوم">☀️ صباح الخير</button>
/* 412*/           <button class="btn ghost small" id="clearGroup" title="يمسح كلام الجروب">🧹 مسح</button>
/* 413*/           <span class="spacer"></span>
/* 414*/           <button class="btn primary" id="sendBtn">إرسال</button>
/* 415*/         </div>
/* 416*/       </div>
/* 417*/     </div>`;
/* 418*/   const log = await office.getGroup();
/* 419*/   if (selected !== GROUP) return;
/* 420*/   const box = $('#gmsgs');
/* 421*/   box.innerHTML = log.length ? log.map(groupMsgHtml).join('') : '<div class="empty">قول صباح الخير للفريق 😄</div>';
/* 422*/   renderGroupTyping();
/* 423*/   box.scrollTop = box.scrollHeight;
/* 424*/   const input = $('#chatInput');
/* 425*/   input.focus();
/* 426*/   const sendIt = async () => {
/* 427*/     const text = input.value.trim();
/* 428*/     if (!text && !pendingFiles.length) return;
/* 429*/     const files = pendingFiles; pendingFiles = []; renderChips();
/* 430*/     input.value = '';
/* 431*/     box.querySelector('.empty')?.remove();
/* 432*/     box.insertAdjacentHTML('beforeend', groupMsgHtml({ who: 'islam', text, files }));
/* 433*/     box.scrollTop = box.scrollHeight;
/* 434*/     await office.sendGroup({ text, files });
/* 435*/   };
/* 436*/   input.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); sendIt(); } });
/* 437*/   $('#sendBtn').addEventListener('click', sendIt);
/* 438*/   $('#attach').addEventListener('click', async () => { pendingFiles.push(...await office.pickFiles()); renderChips(); });
/* 439*/   $('#micBtn').addEventListener('click', () => toggleMic($('#micBtn'), input));
/* 440*/   $('#clearGroup').addEventListener('click', async () => { await office.clearGroup(); renderGroup(); });
/* 441*/   $('#briefBtn').addEventListener('click', () => office.makeBrief());
/* 442*/   $('#mentions').querySelectorAll('.sq').forEach((b) => b.addEventListener('click', () => {
/* 443*/     input.value = `${input.value.trim() ? `${input.value.trimEnd()} ` : ''}يا ${b.dataset.name} `;
/* 444*/     input.focus();
/* 445*/   }));
/* 446*/ }
/* 447*/ 
/* 448*/ function renderGroupTyping() {
/* 449*/   const box = $('#gmsgs');
/* 450*/   if (!box || selected !== GROUP) return;
/* 451*/   box.querySelector('.msg.typing')?.remove();
/* 452*/   if (groupTyping.size) {
/* 453*/     box.insertAdjacentHTML('beforeend', `<div class="msg typing">${[...groupTyping].map((id) => byId(id)?.name).join(' و')} بيكتب...</div>`);
/* 454*/     box.scrollTop = box.scrollHeight;
/* 455*/   }
/* 456*/ }
/* 457*/ 
/* 458*/ // --- الشات ---
/* 459*/ async function paneChat(c, pane) {
/* 460*/   pane.innerHTML = `
/* 461*/     <div class="messages" id="msgs"><div class="empty">بتحمّل...</div></div>
/* 462*/     <div class="composer">
/* 463*/       <div class="suggest" id="suggest">${(c.suggest || []).map((q) => `<button class="sq">${esc(q)}</button>`).join('')}</div>
/* 464*/       <div class="chips" id="chips"></div>
/* 465*/       <div id="callBar" class="callbar" hidden><span class="lvl"></span><span class="ctext"></span></div>
/* 466*/       <textarea id="chatInput" placeholder="اكتب لـ${esc(c.name)}... (Enter للإرسال، Shift+Enter لسطر جديد)"></textarea>
/* 467*/       ${c.real ? '<div class="tags" id="hashTags" title="اكتب الهاشتاج في الرسالة، أو لوحده عشان يتطبق على آخر رد"><button data-h="#تاسك">#تاسك</button><button data-h="#ابروف">#ابروف</button>' + (c.id === 'kiro' ? '<button data-h="#بوست">#بوست</button>' : '') + '<span>هاشتاج لوحده = على آخر رد</span></div>' : ''}
/* 468*/       <div class="row">
/* 469*/         <button class="btn ghost small" id="attach">📎 صورة أو PDF</button>
/* 470*/         <button class="btn ghost small mic" id="micBtn" title="دوس تبدأ تسجيل، ودوس تاني توقف وتبعت (لحد ٣ دقايق)">🎤 اتكلم</button>
/* 471*/         <button class="btn small call" id="callBtn" title="كلّمه بصوتك وهو يرد عليك بصوته، زي المكالمة">📞 مكالمة</button>
/* 472*/         <button class="btn ghost small" id="clearChat" title="يمسح الشات بس، دليل الشغل بيفضل زي ما هو">🧹 شات جديد</button>
/* 473*/         <span class="spacer"></span>
/* 474*/         <button class="btn primary" id="sendBtn">إرسال</button>
/* 475*/       </div>
/* 476*/     </div>`;
/* 477*/   const log = await office.getChat(c.id);
/* 478*/   if (selected !== c.id || tab !== 'chat') return;
/* 479*/   const msgs = $('#msgs');
/* 480*/   msgs.innerHTML = '';
/* 481*/   if (log.length === 0) {
/* 482*/     msgs.innerHTML = c.real
/* 483*/       ? `<div class="empty">ابدأ الكلام مع ${esc(c.name)}.<br/>أي قاعدة تقولها مرة واحدة زي "بعد كده اعمل كذا" هتتحفظ في دليل الشغل.</div>`
/* 484*/       : `<div class="empty">اتكلم مع ${esc(c.name)} أو دوس على سؤال من تحت.<br/>${esc(c.name)} بيرد بشخصيته عن طريق Claude، ولو Claude مش متاح بيرد بكلام جاهز.</div>`;
/* 485*/   }
/* 486*/   log.forEach((m) => addMsg(m.role, m.text, m.files, m.steps));
/* 487*/   if (busy.has(c.id)) addMsg('typing', `${c.name} ${busy.get(c.id)}`);
/* 488*/   renderChips();
/* 489*/   const input = $('#chatInput');
/* 490*/   input.focus();
/* 491*/   input.addEventListener('keydown', (e) => {
/* 492*/     if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); sendChat(c); }
/* 493*/   });
/* 494*/   $('#sendBtn').addEventListener('click', () => sendChat(c));
/* 495*/   $('#suggest').querySelectorAll('.sq').forEach((b) => b.addEventListener('click', () => { input.value = b.textContent; sendChat(c); }));
/* 496*/   $('#micBtn').addEventListener('click', () => toggleMic($('#micBtn'), input));
/* 497*/   $('#callBtn').addEventListener('click', () => startCall(c));
/* 498*/   $('#callBar').addEventListener('click', () => { if (live.on) liveInterrupt(); else if (call.on && speakingId) stopSpeaking(); });
/* 499*/   $('#attach')?.addEventListener('click', async () => { pendingFiles.push(...await office.pickFiles()); renderChips(); });
/* 500*/   $('#clearChat').addEventListener('click', async () => { await office.clearChat(c.id); renderDrawer(); });
/* 501*/   $('#hashTags')?.querySelectorAll('[data-h]').forEach((b) => b.addEventListener('click', () => {
/* 502*/     input.value = `${input.value.trim()} ${b.dataset.h}`.trim(); input.focus();
/* 503*/   }));
/* 504*/ }
`````

### `renderer/app.js` lines 505–831: mic state, listenOnce(), toggleMic(), classic call (setCallState, startCall, voiceTurn), Gemini Live client (livePlay, onLiveEvent, liveInterrupt, startLiveCall, endLive, endCall)

`````js
/* 505*/ 
/* 506*/ // ===== المايك =====
/* 507*/ // الشات العادي (إملاء): دوس تبدأ، ودوس تاني تبعت. مفيش قطع لوحده لما تسكت (لحد ٣ دقايق) علشان تفكر براحتك.
/* 508*/ // المكالمة بس هي اللي بتحس إنك خلصت (VAD) وبتبعت لوحدها.
/* 509*/ const mic = { busy: false, h: null };
/* 510*/ 
/* 511*/ // vad=true: بيقف لوحده بعد silenceMs سكوت بعد الكلام (للمكالمة). vad=false: يدوي لحد maxMs.
/* 512*/ // أرضية الدوشة بتتحسب بالحد الأدنى المتحرك (rolling minimum) من غير فترة معايرة في الأول،
/* 513*/ // فلو بدأت تتكلم أول ما تدوس، الكلام ما بيتحسبش دوشة.
/* 514*/ async function listenOnce({ onLevel, onTick, vad = true, silenceMs = 2200, maxMs = 45000, idleMs = 20000 } = {}) {
/* 515*/   const stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
/* 516*/   const ctx = new AudioContext();
/* 517*/   const src = ctx.createMediaStreamSource(stream);
/* 518*/   const an = ctx.createAnalyser();
/* 519*/   an.fftSize = 2048;
/* 520*/   src.connect(an);
/* 521*/   const mime = MediaRecorder.isTypeSupported('audio/webm;codecs=opus') ? 'audio/webm;codecs=opus' : 'audio/webm';
/* 522*/   const rec = new MediaRecorder(stream, { mimeType: mime, audioBitsPerSecond: 32000 });
/* 523*/   const parts = [];
/* 524*/   rec.ondataavailable = (e) => { if (e.data.size) parts.push(e.data); };
/* 525*/   rec.start(250);
/* 526*/   let started = !vad; // في الإملاء اليدوي أي تسجيل بيتبعت
/* 527*/   let lastVoice = 0;
/* 528*/   let noise = 0.004; // أرضية دوشة مبدئية واطية
/* 529*/   const t0 = performance.now();
/* 530*/   const buf = new Float32Array(an.fftSize);
/* 531*/   let finish;
/* 532*/   const promise = new Promise((resolve) => {
/* 533*/     let done = false;
/* 534*/     let timer = null;
/* 535*/     finish = (cancel) => {
/* 536*/       if (done) return;
/* 537*/       done = true;
/* 538*/       clearInterval(timer);
/* 539*/       const close = () => { stream.getTracks().forEach((t) => t.stop()); ctx.close().catch(() => {}); };
/* 540*/       if (cancel || !started) { try { rec.stop(); } catch { /* ignore */ } close(); resolve(null); return; }
/* 541*/       rec.onstop = async () => {
/* 542*/         close();
/* 543*/         const blob = new Blob(parts, { type: 'audio/webm' });
/* 544*/         resolve({ data: new Uint8Array(await blob.arrayBuffer()), mime: 'audio/webm', ms: Math.round(performance.now() - t0) });
/* 545*/       };
/* 546*/       try { rec.stop(); } catch { close(); resolve(null); }
/* 547*/     };
/* 548*/     timer = setInterval(() => {
/* 549*/       an.getFloatTimeDomainData(buf);
/* 550*/       let sum = 0;
/* 551*/       for (let k = 0; k < buf.length; k++) sum += buf[k] * buf[k];
/* 552*/       const rms = Math.sqrt(sum / buf.length);
/* 553*/       const now = performance.now();
/* 554*/       // الحد الأدنى المتحرك: بينزل على طول مع أي لحظة هدوء، وبيطلع ببطء شديد (علشان الكلام ما يرفعوش)
/* 555*/       noise = rms < noise ? rms : noise * 1.004 + 0.00002;
/* 556*/       const thr = Math.max(0.012, noise * 3);
/* 557*/       onLevel?.(Math.min(1, rms / (thr * 3)));
/* 558*/       onTick?.(now - t0);
/* 559*/       if (rms > thr) { started = true; lastVoice = now; }
/* 560*/       if (now - t0 > maxMs) { finish(false); return; }
/* 561*/       if (!vad) return;
/* 562*/       if (started && now - lastVoice > silenceMs) finish(false);
/* 563*/       else if (!started && now - t0 > idleMs) finish(true);
/* 564*/     }, 50);
/* 565*/   });
/* 566*/   return { promise, stop: () => finish(false), cancel: () => finish(true) };
/* 567*/ }
/* 568*/ 
/* 569*/ const fmtSec = (ms) => { const t = Math.floor(ms / 1000); return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`; };
/* 570*/ 
/* 571*/ // زرار 🎤 (إملاء): دوسة تبدأ، ودوسة تانية توقف وتبعت (Gemini أو Groq). لحد ٣ دقايق.
/* 572*/ async function toggleMic(btn, input) {
/* 573*/   if (mic.busy) return;
/* 574*/   if (mic.h) { mic.h.stop(); return; }
/* 575*/   const label = btn.dataset.label || (btn.dataset.label = btn.textContent);
/* 576*/   try {
/* 577*/     mic.h = await listenOnce({
/* 578*/       vad: false, maxMs: 180000,
/* 579*/       onLevel: (l) => btn.style.setProperty('--lvl', l.toFixed(2)),
/* 580*/       onTick: (ms) => { btn.textContent = `🔴 ${fmtSec(ms)} · دوس للإرسال`; },
/* 581*/     });
/* 582*/   } catch {
/* 583*/     toast('مش قادر أوصل للمايك. اتأكد إن فيه مايك متوصل وإن الويندوز سامح للبرامج تستخدمه.', 6000);
/* 584*/     return;
/* 585*/   }
/* 586*/   btn.classList.add('rec');
/* 587*/   const audio = await mic.h.promise;
/* 588*/   mic.h = null;
/* 589*/   btn.classList.remove('rec');
/* 590*/   btn.style.setProperty('--lvl', 0);
/* 591*/   if (!audio) { btn.textContent = label; return; }
/* 592*/   mic.busy = true;
/* 593*/   btn.textContent = '⏳ بكتب كلامك...';
/* 594*/   try {
/* 595*/     const r = await office.transcribe(audio);
/* 596*/     if (r?.ok) toast(r.note ? `⚠️ ${r.note}` : `⏱ ${r.ms} ms · ${r.device === 'gemini' ? 'Gemini' : 'Groq'}`, r.note ? 5000 : 2500);
/* 597*/     if (r.ok && r.text) {
/* 598*/       input.value = (input.value ? `${input.value.trimEnd()} ` : '') + r.text;
/* 599*/       input.focus();
/* 600*/     } else toast(r.error || 'ما فهمتش الكلام، جرب تاني.', 6000);
/* 601*/   } finally {
/* 602*/     mic.busy = false;
/* 603*/     btn.textContent = label;
/* 604*/   }
/* 605*/ }
/* 606*/ 
/* 607*/ // ===== المكالمة: زي وضع الصوت في Claude =====
/* 608*/ // تدوس مرة: يسمعك، لما تسكت يبعت كلامك، الشخصية ترد بصوتها، وبعدها يسمعك تاني لوحده
/* 609*/ const call = { on: false, id: null, h: null };
/* 610*/ function setCallState(state, level) {
/* 611*/   const bar = $('#callBar');
/* 612*/   if (!bar) return;
/* 613*/   const c = byId(call.id);
/* 614*/   const txt = {
/* 615*/     listening: '🎧 بسمعك... اتكلم براحتك، ولما تسكت هبعت كلامك',
/* 616*/     writing: '✍️ بكتب كلامك...',
/* 617*/     thinking: `💭 ${c?.name || ''} بيفكر...`,
/* 618*/     speaking: `🔊 ${c?.name || ''} بيتكلم... (دوس على الشريط ده علشان تقاطعه)`,
/* 619*/   }[state] || '';
/* 620*/   bar.hidden = !call.on;
/* 621*/   bar.dataset.state = state;
/* 622*/   bar.querySelector('.ctext').textContent = txt;
/* 623*/   if (level !== undefined) bar.style.setProperty('--lvl', level.toFixed(2));
/* 624*/ }
/* 625*/ async function startCall(c) {
/* 626*/   if (call.on) { endCall(); return; }
/* 627*/   if (S.settings?.callMode !== 'classic' && S.settings?.hasGemini) {
/* 628*/     const r = await startLiveCall(c);
/* 629*/     if (r) return;
/* 630*/   }
/* 631*/   call.on = true;
/* 632*/   call.id = c.id;
/* 633*/   $('#callBtn').classList.add('on');
/* 634*/   $('#callBtn').textContent = '⏹️ اقفل المكالمة';
/* 635*/   try {
/* 636*/     office.voicePrepare?.();
/* 637*/     while (call.on && selected === c.id) {
/* 638*/       setCallState('listening', 0);
/* 639*/       try {
/* 640*/         call.h = await listenOnce({ vad: true, silenceMs: 2200, onLevel: (l) => setCallState('listening', l) });
/* 641*/       } catch {
/* 642*/         toast('مش قادر أوصل للمايك. اتأكد إن فيه مايك متوصل وإن الويندوز سامح للبرامج تستخدمه.', 6000);
/* 643*/         break;
/* 644*/       }
/* 645*/       const audio = await call.h.promise;
/* 646*/       call.h = null;
/* 647*/       if (!call.on) break;
/* 648*/       if (!audio) continue;
/* 649*/       setCallState('writing');
/* 650*/       const r = await office.transcribe(audio);
/* 651*/       if (r?.ok) toast(`⏱ ${r.ms} ms · ${r.device === 'gemini' ? 'Gemini' : 'Groq'}`, 2000);
/* 652*/       if (!call.on) break;
/* 653*/       if (!r.ok) { toast(r.error, 6000); if (/إنترنت|مش شغال/.test(r.error || '')) break; continue; }
/* 654*/       if (!r.text) continue;
/* 655*/       setCallState('thinking');
/* 656*/       const res = await voiceTurn(c, r.text);
/* 657*/       if (!call.on) break;
/* 658*/       if (!res?.ok) { toast(res?.error || 'حصلت مشكلة، جرب تاني.', 6000); continue; }
/* 659*/     }
/* 660*/   } finally {
/* 661*/     endCall();
/* 662*/   }
/* 663*/ }
/* 664*/ // دور واحد في المكالمة: كلامك يتكتب في الشات، والرد يتكتب ويتقال جملة جملة وهو لسه بيوصل
/* 665*/ const deltaSinks = new Map();
/* 666*/ async function voiceTurn(c, text) {
/* 667*/   addMsg('islam', text);
/* 668*/   const reqId = `v${Date.now()}${Math.random().toString(36).slice(2, 6)}`;
/* 669*/   let shown = '';
/* 670*/   let bubble = null;
/* 671*/   let q = null;
/* 672*/   deltaSinks.set(reqId, (d) => {
/* 673*/     if (!call.on) return;
/* 674*/     if (!q) { q = startSpeech(c.id); setCallState('speaking'); }
/* 675*/     q.feed(d);
/* 676*/     shown += d;
/* 677*/     if (selected === c.id && tab === 'chat') {
/* 678*/       $('#msgs')?.querySelector('.typing')?.remove();
/* 679*/       if (!bubble) bubble = addMsg('char', shown);
/* 680*/       else { bubble.innerHTML = `<button class="spk" data-who="${esc(c.id)}" title="اسمع الرد بصوته">🔊</button>${md(shown)}`; $('#msgs').scrollTop = $('#msgs').scrollHeight; }
/* 681*/     }
/* 682*/   });
/* 683*/   let r;
/* 684*/   try {
/* 685*/     r = await office.voiceChat({ charId: c.id, text, reqId });
/* 686*/   } finally {
/* 687*/     deltaSinks.delete(reqId);
/* 688*/   }
/* 689*/   if (r.spentToday !== undefined) { S.spentToday = r.spentToday; renderTop(); }
/* 690*/   if (r.ok) {
/* 691*/     if (selected === c.id && tab === 'chat' && bubble && r.reply && r.reply !== shown) bubble.innerHTML = `<button class="spk" data-who="${esc(c.id)}" title="اسمع الرد بصوته">🔊</button>${md(r.reply)}`;
/* 692*/     if (r.note) toast(r.note, 6000);
/* 693*/     if (q) { q.end(); setCallState('speaking'); await q.done; }
/* 694*/   } else if (selected === c.id && tab === 'chat') addMsg('err', r.error);
/* 695*/   return r;
/* 696*/ }
/* 697*/ // ===== مكالمة Gemini Live: المايك بيتبعت PCM 16kHz أول بأول، والرد صوت 24kHz بيتشغل على طول =====
/* 698*/ // لو إسلام اتكلم أو داس على الشريط، الصوت اللي بيتقال بيتمسح فورًا (barge-in).
/* 699*/ const live = { on: false, cap: null, play: null, sources: new Set(), nextT: 0, mute: false, inB: null, outB: null, inT: '', outT: '', loud: 0, noise: 0.004 };
/* 700*/ function liveStopPlayback() {
/* 701*/   for (const src of live.sources) { try { src.stop(); } catch { /* ignore */ } }
/* 702*/   live.sources.clear();
/* 703*/   live.nextT = 0;
/* 704*/ }
/* 705*/ function livePlay(b64, rate) {
/* 706*/   if (!live.play || live.mute) return;
/* 707*/   const bin = atob(b64);
/* 708*/   const n = bin.length >> 1;
/* 709*/   if (!n) return;
/* 710*/   const f = new Float32Array(n);
/* 711*/   for (let i = 0; i < n; i++) { let v = bin.charCodeAt(2 * i) | (bin.charCodeAt(2 * i + 1) << 8); if (v >= 32768) v -= 65536; f[i] = v / 32768; }
/* 712*/   const ab = live.play.createBuffer(1, n, rate || 24000);
/* 713*/   ab.copyToChannel(f, 0);
/* 714*/   const src = live.play.createBufferSource();
/* 715*/   src.buffer = ab;
/* 716*/   src.connect(live.play.destination);
/* 717*/   const now = live.play.currentTime;
/* 718*/   if (live.nextT < now + 0.03) live.nextT = now + 0.06;
/* 719*/   src.start(live.nextT);
/* 720*/   live.nextT += ab.duration;
/* 721*/   live.sources.add(src);
/* 722*/   src.onended = () => { live.sources.delete(src); if (!live.sources.size && live.on) setCallState('listening'); };
/* 723*/   setCallState('speaking');
/* 724*/ }
/* 725*/ function liveBubble(role, text) {
/* 726*/   if (selected !== call.id || tab !== 'chat') return null;
/* 727*/   const key = role === 'islam' ? 'inB' : 'outB';
/* 728*/   const tkey = role === 'islam' ? 'inT' : 'outT';
/* 729*/   live[tkey] += text;
/* 730*/   const b = live[key];
/* 731*/   if (!b || !b.isConnected) { live[key] = addMsg(role, live[tkey]); return live[key]; }
/* 732*/   if (role === 'char') b.innerHTML = `<button class="spk" data-who="${esc(call.id)}" title="اسمع الرد بصوته">🔊</button>${md(live[tkey])}`;
/* 733*/   else b.textContent = live[tkey];
/* 734*/   $('#msgs').scrollTop = $('#msgs').scrollHeight;
/* 735*/   return b;
/* 736*/ }
/* 737*/ function liveTurnEnd() { live.inB = null; live.outB = null; live.inT = ''; live.outT = ''; }
/* 738*/ function onLiveEvent(ev) {
/* 739*/   if (!live.on) return;
/* 740*/   if (ev.type === 'audio') livePlay(ev.data, ev.rate);
/* 741*/   else if (ev.type === 'inText') { if (live.outT) liveTurnEnd(); live.mute = false; liveBubble('islam', ev.text); }
/* 742*/   else if (ev.type === 'outText') liveBubble('char', ev.text);
/* 743*/   else if (ev.type === 'interrupted') { liveStopPlayback(); liveTurnEnd(); setCallState('listening'); }
/* 744*/   else if (ev.type === 'turnComplete') { live.mute = false; liveTurnEnd(); if (ev.spentToday !== undefined) { S.spentToday = ev.spentToday; renderTop(); } }
/* 745*/   else if (ev.type === 'tool') toast(`🛠️ ${TOOL_LABEL[ev.name] || STEP_LABEL[ev.name] || ev.name}`, 2500);
/* 746*/   else if (ev.type === 'note') toast(ev.text, 6000);
/* 747*/   else if (ev.type === 'error') toast(`Gemini Live: ${ev.error}`, 6000);
/* 748*/   else if (ev.type === 'end') { if (ev.why) toast(ev.why, 7000); endCall(); }
/* 749*/ }
/* 750*/ // إسلام داس على الشريط أو بدأ يتكلم: نسكّت الصوت فورًا، والباقي من نفس الرد ما يتشغلش
/* 751*/ function liveInterrupt() {
/* 752*/   if (!live.on || !live.sources.size) return;
/* 753*/   liveStopPlayback();
/* 754*/   live.mute = true;
/* 755*/   setCallState('listening');
/* 756*/ }
/* 757*/ async function startLiveCall(c) {
/* 758*/   let stream;
/* 759*/   try {
/* 760*/     stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
/* 761*/   } catch {
/* 762*/     toast('مش قادر أوصل للمايك. اتأكد إن فيه مايك متوصل وإن الويندوز سامح للبرامج تستخدمه.', 6000);
/* 763*/     return true;
/* 764*/   }
/* 765*/   call.on = true; call.id = c.id; live.on = true;
/* 766*/   $('#callBtn').classList.add('on');
/* 767*/   $('#callBtn').textContent = '⏳ بتصل...';
/* 768*/   setCallState('thinking');
/* 769*/   const r = await office.liveStart({ charId: c.id });
/* 770*/   if (!r?.ok) {
/* 771*/     stream.getTracks().forEach((t) => t.stop());
/* 772*/     live.on = false; call.on = false;
/* 773*/     $('#callBtn').classList.remove('on'); $('#callBtn').textContent = '📞 مكالمة';
/* 774*/     $('#callBar').hidden = true;
/* 775*/     toast(`${r?.error || 'Gemini Live ما اشتغلش'}، هكمل بالمكالمة العادية.`, 6000);
/* 776*/     return false; // المكالمة العادية تشتغل بدلها
/* 777*/   }
/* 778*/   $('#callBtn').textContent = '⏹️ اقفل المكالمة';
/* 779*/   try {
/* 780*/     live.play = new AudioContext({ sampleRate: 24000 });
/* 781*/     const ctx = new AudioContext({ sampleRate: 16000 });
/* 782*/     await ctx.audioWorklet.addModule('pcm-worklet.js');
/* 783*/     const src = ctx.createMediaStreamSource(stream);
/* 784*/     const node = new AudioWorkletNode(ctx, 'pcm16', { processorOptions: { chunk: 1600 } });
/* 785*/     node.port.onmessage = (e) => {
/* 786*/       if (!live.on) return;
/* 787*/       const { pcm, rms } = e.data;
/* 788*/       office.liveAudio(pcm);
/* 789*/       // أرضية الدوشة المتحركة: لو صوت إسلام عالي بوضوح وهي بتتكلم، نقطعها على طول
/* 790*/       live.noise = rms < live.noise ? rms : live.noise * 1.004 + 0.00002;
/* 791*/       const thr = Math.max(0.05, live.noise * 6);
/* 792*/       live.loud = rms > thr ? live.loud + 1 : 0;
/* 793*/       if (live.loud >= 3) liveInterrupt();
/* 794*/       if (!live.sources.size) setCallState('listening', Math.min(1, rms / 0.08));
/* 795*/     };
/* 796*/     src.connect(node);
/* 797*/     live.cap = { stream, ctx, node };
/* 798*/     setCallState('listening', 0);
/* 799*/     toast(`📞 ${c.name} معاك على Gemini Live`, 2500);
/* 800*/   } catch (err) {
/* 801*/     stream.getTracks().forEach((t) => t.stop());
/* 802*/     toast(`مشكلة في الصوت: ${err.message}`, 6000);
/* 803*/     endCall();
/* 804*/   }
/* 805*/   return true;
/* 806*/ }
/* 807*/ function endLive() {
/* 808*/   if (!live.on && !live.cap) return;
/* 809*/   live.on = false;
/* 810*/   office.liveStop?.();
/* 811*/   liveStopPlayback();
/* 812*/   try { live.cap?.node.disconnect(); } catch { /* ignore */ }
/* 813*/   live.cap?.stream.getTracks().forEach((t) => t.stop());
/* 814*/   live.cap?.ctx.close().catch(() => {});
/* 815*/   live.play?.close().catch(() => {});
/* 816*/   live.cap = null; live.play = null; live.mute = false;
/* 817*/   liveTurnEnd();
/* 818*/ }
/* 819*/ 
/* 820*/ function endCall() {
/* 821*/   endLive();
/* 822*/   call.on = false;
/* 823*/   call.h?.cancel();
/* 824*/   call.h = null;
/* 825*/   stopSpeaking();
/* 826*/   const b = $('#callBtn');
/* 827*/   if (b) { b.classList.remove('on'); b.textContent = '📞 مكالمة'; }
/* 828*/   const bar = $('#callBar');
/* 829*/   if (bar) bar.hidden = true;
/* 830*/ }
/* 831*/ 
`````

### `renderer/app.js` lines 2195–2350: audio playback: splitSentences, fallbackVoice (speechSynthesis), SpeechQueue, stopSpeaking, startSpeech, speak, 🔊 click handler

`````js
/*2195*/ // ===== الردود بالصوت =====
/*2196*/ // صوت مصري مختلف لكل شخصية (محتاج نت)، ولو مفيش نت بنستخدم صوت الويندوز العربي.
/*2197*/ // الكلام بيتقسم جمل: أول جملة تتقال على طول، والباقي بيتجهز وهي بتتقال، زي Claude بالظبط.
/*2198*/ const FEMALE = ['boussy', 'mohra', 'sarah', 'farida'];
/*2199*/ let speakingId = null;
/*2200*/ let ttsWarned = false;
/*2201*/ let curQueue = null;
/*2202*/ 
/*2203*/ // بيقطع النص لجمل كاملة؛ rest = الحتة اللي لسه ما خلصتش
/*2204*/ function splitSentences(buf, final = false) {
/*2205*/   const out = [];
/*2206*/   const re = /[^.!?؟\n…]*[.!?؟\n…]+/gu;
/*2207*/   let m;
/*2208*/   let last = 0;
/*2209*/   while ((m = re.exec(buf))) {
/*2210*/     const s = m[0].trim();
/*2211*/     last = re.lastIndex;
/*2212*/     if (s.replace(/[\s.!?؟…]/gu, '').length) out.push(s);
/*2213*/   }
/*2214*/   let rest = buf.slice(last);
/*2215*/   // جملة طويلة من غير نقطة: نقطعها عند فصلة علشان الصوت ما يتأخرش
/*2216*/   if (!final && rest.length > 140) {
/*2217*/     const i = Math.max(rest.lastIndexOf('،'), rest.lastIndexOf(','));
/*2218*/     if (i > 40) { out.push(rest.slice(0, i + 1).trim()); rest = rest.slice(i + 1); }
/*2219*/   }
/*2220*/   if (final && rest.trim()) { out.push(rest.trim()); rest = ''; }
/*2221*/   return { out, rest };
/*2222*/ }
/*2223*/ 
/*2224*/ function fallbackVoice(charId, text) {
/*2225*/   return new Promise((resolve) => {
/*2226*/     const voices = speechSynthesis.getVoices().filter((v) => v.lang?.toLowerCase().startsWith('ar'));
/*2227*/     if (!voices.length) {
/*2228*/       if (!ttsWarned) { ttsWarned = true; toast('الردود بالصوت محتاجة إنترنت (أو صوت عربي متسطب على الويندوز).', 6000); }
/*2229*/       resolve();
/*2230*/       return;
/*2231*/     }
/*2232*/     const u = new SpeechSynthesisUtterance(text.replace(/\p{Extended_Pictographic}/gu, '').slice(0, 900));
/*2233*/     u.voice = voices.find((v) => /EG/i.test(v.lang)) || voices[0];
/*2234*/     u.lang = u.voice.lang;
/*2235*/     const ids = S.characters.map((x) => x.id);
/*2236*/     u.pitch = (FEMALE.includes(charId) ? 1.25 : 0.85) + (ids.indexOf(charId) % 4) * 0.08;
/*2237*/     u.rate = 1;
/*2238*/     u.onend = resolve;
/*2239*/     u.onerror = resolve;
/*2240*/     speechSynthesis.speak(u);
/*2241*/   });
/*2242*/ }
/*2243*/ 
/*2244*/ class SpeechQueue {
/*2245*/   constructor(charId) {
/*2246*/     this.charId = charId;
/*2247*/     this.items = [];      // [{ text, audio: Promise<{ok, mp3}> }]
/*2248*/     this.ended = false;
/*2249*/     this.stopped = false;
/*2250*/     this.buf = '';
/*2251*/     this.player = null;
/*2252*/     this.wake = null;
/*2253*/     this.done = this.loop();
/*2254*/   }
/*2255*/ 
/*2256*/   // نص جاي حتة حتة من الرد
/*2257*/   feed(chunk) {
/*2258*/     this.buf += chunk;
/*2259*/     const { out, rest } = splitSentences(this.buf);
/*2260*/     this.buf = rest;
/*2261*/     out.forEach((s) => this.push(s));
/*2262*/   }
/*2263*/ 
/*2264*/   push(text) {
/*2265*/     if (this.stopped) return;
/*2266*/     // بنطلب الصوت على طول؛ السيرفر بيجهزهم واحدة ورا التانية
/*2267*/     this.items.push({ text, audio: office.speak({ charId: this.charId, text }).catch(() => ({ ok: false })) });
/*2268*/     this.wake?.();
/*2269*/   }
/*2270*/ 
/*2271*/   end() {
/*2272*/     if (this.buf.trim()) splitSentences(this.buf, true).out.forEach((s) => this.push(s));
/*2273*/     this.buf = '';
/*2274*/     this.ended = true;
/*2275*/     this.wake?.();
/*2276*/   }
/*2277*/ 
/*2278*/   stop() {
/*2279*/     this.stopped = true;
/*2280*/     this.ended = true;
/*2281*/     this.items = [];
/*2282*/     try { this.player?.pause(); } catch { /* ignore */ }
/*2283*/     try { speechSynthesis.cancel(); } catch { /* ignore */ }
/*2284*/     this.player?.onended?.();
/*2285*/     this.wake?.();
/*2286*/   }
/*2287*/ 
/*2288*/   async loop() {
/*2289*/     const el = () => tokenEl(this.charId);
/*2290*/     while (!this.stopped) {
/*2291*/       if (!this.items.length) {
/*2292*/         if (this.ended) break;
/*2293*/         await new Promise((ok) => { this.wake = ok; });
/*2294*/         this.wake = null;
/*2295*/         continue;
/*2296*/       }
/*2297*/       const it = this.items.shift();
/*2298*/       const r = await it.audio;
/*2299*/       if (this.stopped) break;
/*2300*/       el()?.classList.add('speaking');
/*2301*/       if (r.ok) {
/*2302*/         await new Promise((ok) => {
/*2303*/           this.player = new Audio(`data:audio/mpeg;base64,${r.mp3}`);
/*2304*/           this.player.onended = ok;
/*2305*/           this.player.onerror = ok;
/*2306*/           this.player.play().catch(ok);
/*2307*/         });
/*2308*/       } else {
/*2309*/         await fallbackVoice(this.charId, it.text);
/*2310*/       }
/*2311*/     }
/*2312*/     el()?.classList.remove('speaking');
/*2313*/   }
/*2314*/ }
/*2315*/ 
/*2316*/ function stopSpeaking() {
/*2317*/   curQueue?.stop();
/*2318*/   curQueue = null;
/*2319*/   if (speakingId) tokenEl(speakingId)?.classList.remove('speaking');
/*2320*/   speakingId = null;
/*2321*/ }
/*2322*/ 
/*2323*/ // بيبدأ كلام جديد؛ ترجع الطابور علشان تزود عليه (feed/end)، و q.done بتخلص لما يسكت
/*2324*/ function startSpeech(charId) {
/*2325*/   stopSpeaking();
/*2326*/   const q = new SpeechQueue(charId);
/*2327*/   curQueue = q;
/*2328*/   speakingId = charId;
/*2329*/   q.done.then(() => {
/*2330*/     if (curQueue === q) { curQueue = null; speakingId = null; }
/*2331*/   });
/*2332*/   return q;
/*2333*/ }
/*2334*/ 
/*2335*/ function speak(charId, text) {
/*2336*/   const q = startSpeech(charId);
/*2337*/   q.feed(String(text || ''));
/*2338*/   q.end();
/*2339*/   return q.done;
/*2340*/ }
/*2341*/ document.addEventListener('click', (e) => {
/*2342*/   const b = e.target.closest('.spk');
/*2343*/   if (!b) return;
/*2344*/   const msg = b.closest('.msg');
/*2345*/   const text = msg.querySelector('.md')?.innerText || msg.innerText;
/*2346*/   if (speakingId === b.dataset.who && b.classList.contains('on')) { stopSpeaking(); b.classList.remove('on'); return; }
/*2347*/   document.querySelectorAll('.spk.on').forEach((x) => x.classList.remove('on'));
/*2348*/   b.classList.add('on');
/*2349*/   speak(b.dataset.who, text).finally(() => setTimeout(() => b.classList.remove('on'), 500));
/*2350*/ });
`````

### Every other place a mic button is wired (`grep -n "toggleMic("`)

`````
renderer/app.js:439:  $('#micBtn').addEventListener('click', () => toggleMic($('#micBtn'), input));
renderer/app.js:496:  $('#micBtn').addEventListener('click', () => toggleMic($('#micBtn'), input));
renderer/app.js:572:async function toggleMic(btn, input) {
renderer/app.js:1403:  $('#cadMic').addEventListener('click', () => toggleMic($('#cadMic'), req));
renderer/app.js:1767:  $('#qMic').addEventListener('click', () => toggleMic($('#qMic'), $('#q_description')));
renderer/app.js:2413:  $('#supMic').addEventListener('click', () => toggleMic($('#supMic'), $('#supQ')));
renderer/app.js:2702:    $('#mtMic').onclick = () => toggleMic($('#mtMic'), input);
renderer/views/workspace.js:121:  $('#waMic').onclick = () => toggleMic($('#waMic'), $('#waIns'));
`````

### `renderer/app.js` lines 2664–2706: renderMeeting(): #mtMic wiring (re-rendered on every meeting:msg, see M3)

`````js
/*2664*/ function renderMeeting() {
/*2665*/   const m = MEET.m; const el = $('#meeting');
/*2666*/   if (!m) return;
/*2667*/   const open = m.status === 'open';
/*2668*/   el.innerHTML = `<div class="mt-room">
/*2669*/     <header class="mt-head"><button class="mt-x" id="mtBack">✕</button>
/*2670*/       <div><b>${m.kind === 'one' ? '🤝 ون تو ون' : '👥 اجتماع الفريق'}</b>${m.topic ? ` · ${esc(m.topic)}` : ''}<small>${new Date(m.at).toLocaleString('ar-EG', { weekday: 'long', hour: '2-digit', minute: '2-digit' })}</small></div>
/*2671*/       <span class="sp"></span>${open ? '<button class="btn" id="mtEnd">📝 إنهاء الاجتماع وكتابة المحضر</button>' : ''}</header>
/*2672*/     <div class="mt-stage">
/*2673*/       ${m.members.map((id, i) => { const st = MEET_SEATS[i % MEET_SEATS.length]; const last = [...m.log].reverse().find((x) => x.who === id); return `<div class="mt-seat ${MEET.typing.has(id) ? 'talking' : ''}" style="left:${st.x}%;top:${st.y}%;height:${st.h}%;z-index:${Math.round(st.y)}"><img src="../assets/people/${id}.png" alt=""><span class="nm">${esc(byId(id)?.name || id)}</span>${MEET.typing.has(id) ? '<span class="mt-bub">...</span>' : ''}</div>`; }).join('')}
/*2674*/     </div>
/*2675*/     <div class="mt-log" id="mtLog">${m.log.map(meetLine).join('')}${[...MEET.typing].map((w) => `<div class="mt-typing">${esc(byId(w)?.name || w)} بيتكلم...</div>`).join('')}</div>
/*2676*/     ${m.minutes ? minutesHtml(m) : ''}
/*2677*/     ${open ? `<div class="mt-compose"><div class="tags"><button data-h="#تاسك">#تاسك</button><button data-h="#ابروف">#ابروف</button><button data-h="#بوست">#بوست</button><span>اكتب اسم الشخص في السطر عشان التاسك تنزل عليه، وإلا هتنزل على آخر واحد اتكلم</span></div>
/*2678*/       <div class="row"><textarea id="mtIn" rows="2" placeholder="اتكلم في الاجتماع... (Enter للإرسال)"></textarea><button class="btn ghost" id="mtMic" title="اتكلم">🎤</button><button class="btn primary" id="mtSend">قول</button></div></div>` : ''}
/*2679*/   </div>`;
/*2680*/   const log = $('#mtLog'); log.scrollTop = log.scrollHeight;
/*2681*/   $('#mtBack').onclick = () => { el.hidden = true; if (m.status !== 'open') MEET.id = null; };
/*2682*/   $('#mtEnd')?.addEventListener('click', async () => {
/*2683*/     const b = $('#mtEnd'); b.disabled = true; b.textContent = 'بيكتبوا المحضر...';
/*2684*/     const r = await office.meetingEnd(m.id);
/*2685*/     MEET.m = r.meeting || m;
/*2686*/     if (!r.ok) toast(r.error || 'ما عرفوش يكتبوا المحضر', 6000);
/*2687*/     renderMeeting(); reload();
/*2688*/   });
/*2689*/   const input = $('#mtIn');
/*2690*/   if (input) {
/*2691*/     input.focus();
/*2692*/     const say = async () => {
/*2693*/       const t = input.value.trim(); if (!t) return;
/*2694*/       input.value = '';
/*2695*/       m.log.push({ who: 'islam', text: t, at: Date.now() });
/*2696*/       renderMeeting();
/*2697*/       const r = await office.meetingSay({ id: m.id, text: t });
/*2698*/       if (!r.ok && r.error) toast(r.error);
/*2699*/     };
/*2700*/     input.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); say(); } });
/*2701*/     $('#mtSend').onclick = say;
/*2702*/     $('#mtMic').onclick = () => toggleMic($('#mtMic'), input);
/*2703*/     el.querySelectorAll('.mt-compose [data-h]').forEach((b) => b.addEventListener('click', () => { input.value = `${input.value.trim()} ${b.dataset.h}`.trim(); input.focus(); }));
/*2704*/   }
/*2705*/   el.querySelectorAll('[data-mtask]').forEach((b) => b.addEventListener('click', async () => {
/*2706*/     b.disabled = true;
`````

### `renderer/app.js` lines 2764–2870: event subscriptions that trigger re-renders (report:new, followups:changed, meeting:msg, suppliers:changed, live:event, chat:delta ...)

`````js
/*2764*/   $('#drawerClose').addEventListener('click', closeDrawer);
/*2765*/   $('#modalClose').addEventListener('click', closeModal);
/*2766*/   $('#modal').addEventListener('click', (e) => { if (e.target.id === 'modal') closeModal(); });
/*2767*/   office.on('approvals:changed', () => reload());
/*2768*/   office.on('outbox:changed', () => reload());
/*2769*/   $('#btnWa')?.addEventListener('click', () => openWorkspace('wa'));
/*2770*/   office.on('ws:open', ({ kind }) => openWorkspace(kind));
/*2771*/   office.on('social:changed', async () => { await reload(); refreshSocialViews(); });
/*2772*/   $('#btnSup')?.addEventListener('click', () => openSuppliers());
/*2773*/   office.on('suppliers:changed', async () => { if (!$('#modal').hidden && $('.sup-grid') && !sup.results) { const r = await office.supList(); sup.list = r.list; renderSuppliers(); } });
/*2774*/   $('#btnMeet').addEventListener('click', openMeetingRoom);
/*2775*/   $('#btnCal').addEventListener('click', () => openCalendar({ form: null, focus: null }));
/*2776*/   office.on('events:changed', () => reload());
/*2777*/   office.on('event:due', ({ ev, soon }) => {
/*2778*/     if (soon) { say('simo', `يا باشمهندس، ${ev.title} بعد نص ساعة ⏰`, 12000); return; }
/*2779*/     if (ev.kind === 'meeting') { say('boussy', `يلا يا باشمهندس، الفريق مستني في أوضة الاجتماعات: ${ev.title} 🪑`, 15000); startMeetingFromEvent(ev); }
/*2780*/     else say('simo', `دلوقتي: ${ev.title}`, 12000);
/*2781*/   });
/*2782*/   office.on('meeting:msg', ({ id, msg }) => {
/*2783*/     if (MEET.id !== id || !MEET.m) return;
/*2784*/     if (msg.who !== 'islam') MEET.m.log.push(msg);
/*2785*/     if (!$('#meeting').hidden) renderMeeting();
/*2786*/     if (msg.who !== 'system' && msg.who !== 'islam') say(msg.who, msg.text.split('\n')[0].slice(0, 80), 6000);
/*2787*/   });
/*2788*/   office.on('meeting:typing', ({ id, who, on }) => {
/*2789*/     if (MEET.id !== id) return;
/*2790*/     if (on) MEET.typing.add(who); else MEET.typing.delete(who);
/*2791*/     if (!$('#meeting').hidden) renderMeeting();
/*2792*/   });
/*2793*/   $('#btnGroup').addEventListener('click', () => { $('#groupCount').hidden = true; $('#groupCount').textContent = '0'; openGroup(); });
/*2794*/   $('#btnFiles').addEventListener('click', openLibrary);
/*2795*/   office.on('followups:changed', async () => { await reload(); if (selected === 'mohra' && tab === 'wa') renderDrawer(); });
/*2796*/   office.on('collects:changed', async () => { await reload(); });
/*2797*/   office.on('projects:changed', async ({ id }) => {
/*2798*/     if ($('#modal').hidden || !$('#pExtras')) return;
/*2799*/     PS = await office.projectsState(); projectDetail(id);
/*2800*/   });
/*2801*/   office.on('quote:open', async ({ id, pdf }) => {
/*2802*/     QS = await office.quotesState();
/*2803*/     const q = QS.quotes.find((x) => x.id === id);
/*2804*/     if (q) { qEdit = JSON.parse(JSON.stringify(q)); quoteEditor('اتعمل من حسبة الكميات. راجع البنود والأسعار ودوس PDF.'); if (pdf) setTimeout(() => $('#qPdf')?.click(), 300); }
/*2805*/   });
/*2806*/   $('#btnUpdate').addEventListener('click', () => { if (UPD.state === 'ready') { toast('بيحدّث نفسه وهيفتح تاني لوحده...', 8000); office.updateInstall(); } });
/*2807*/   office.on('update:state', showUpdate);
/*2808*/   office.updateGet().then(showUpdate).catch(() => {});
/*2809*/   $('#btnProjects').addEventListener('click', () => openProjects());
/*2810*/   refreshFlags();
/*2811*/   renderDock(); setTimeout(refreshPc, 6000); setInterval(refreshPc, 90 * 1000);
/*2812*/   $('#dock').addEventListener('click', (e) => { const b = e.target.closest('[data-app]'); if (b) openPcApp(b.dataset.app); });
/*2813*/   setInterval(refreshFlags, 10 * 60 * 1000);
/*2814*/   $('#btnSettings').addEventListener('click', openSettings);
/*2815*/   $('#bannerSettings').addEventListener('click', openSettings);
/*2816*/   document.addEventListener('keydown', (e) => { if (e.key === 'Escape') { if (!$('#modal').hidden) closeModal(); else closeDrawer(); } });
/*2817*/ 
/*2818*/   office.on('char:busy', ({ charId, busy: on, label }) => {
/*2819*/     if (on) { busy.set(charId, label || 'شغال'); say(charId, `✍️ ${label || 'شغال...'}`, 0, 'busy'); }
/*2820*/     else { busy.delete(charId); tokenEl(charId)?.querySelector('.bubble.busy')?.remove(); if (selected === charId) $('#msgs')?.querySelector('.typing')?.remove(); }
/*2821*/     refreshTokenStates();
/*2822*/     renderBoard();
/*2823*/     if (selected === charId && tab === 'chat' && on && !$('#msgs')?.querySelector('.typing')) addMsg('typing', `${byId(charId).name} بيكتب...`);
/*2824*/   });
/*2825*/   office.on('tasks:changed', async (t) => {
/*2826*/     await reload();
/*2827*/     if (t.status === 'review') { say(t.charId, `خلّصت "${t.title}" 🎉 مستني رأيك`, 10000); tick(t.charId, `خلّص "${t.title}"`); }
/*2828*/     if (t.status === 'running' && t.by === 'boussy') tick('boussy', `وزّعت "${t.title}" على ${byId(t.charId).name}`);
/*2829*/     if (selected && tab === 'tasks') renderDrawer();
/*2830*/     if (calIsOpen()) openCalendar();
/*2831*/   });
/*2832*/   office.on('rules:changed', async ({ charId }) => {
/*2833*/     await reload();
/*2834*/     toast(`${byId(charId).name} حفظ قاعدة جديدة في دليل الشغل 📌`);
/*2835*/     tick(charId, 'حفظ قاعدة جديدة في دليل الشغل 📌');
/*2836*/     if (selected === charId && tab === 'rules') renderDrawer();
/*2837*/   });
/*2838*/   office.on('report:new', () => { if (selected === 'boussy' && (tab === 'reports' || tab === 'chat')) renderDrawer(); });
/*2839*/   office.on('group:typing', ({ charId, on }) => {
/*2840*/     if (on) groupTyping.add(charId); else groupTyping.delete(charId);
/*2841*/     renderGroupTyping();
/*2842*/   });
/*2843*/   office.on('group:msg', (m) => {
/*2844*/     say(m.who, m.text.split('\n')[0].slice(0, 90), 7000);
/*2845*/     tick(m.who, `في الجروب: ${m.text.split('\n')[0].slice(0, 60)}`);
/*2846*/     const box = $('#gmsgs');
/*2847*/     if (box && selected === GROUP) {
/*2848*/       box.querySelector('.msg.typing')?.remove();
/*2849*/       box.insertAdjacentHTML('beforeend', groupMsgHtml(m));
/*2850*/       renderGroupTyping();
/*2851*/       box.scrollTop = box.scrollHeight;
/*2852*/     } else {
/*2853*/       $('#groupCount').hidden = false;
/*2854*/       $('#groupCount').textContent = String(Number($('#groupCount').textContent || 0) + 1);
/*2855*/     }
/*2856*/   });
/*2857*/   office.on('live:event', onLiveEvent);
/*2858*/   office.on('moods:changed', () => { if (selected === 'sarah' && tab === 'mood') renderDrawer(); });
/*2859*/   office.on('cad:event', onCadEvent);
/*2860*/   office.on('chat:step', onChatStep);
/*2861*/   office.on('reviews:changed', () => { if (selected === 'kareem' && tab === 'review') renderDrawer(); });
/*2862*/   office.on('chat:delta', ({ reqId, text }) => deltaSinks.get(reqId)?.(text));
/*2863*/   office.on('library:changed', () => { if (libraryOpen()) openLibrary(); });
/*2864*/   office.on('report:new', async () => {
/*2865*/     await reload();
/*2866*/     say('boussy', 'التقرير اليومي جاهز يا باشمهندس 📋', 12000);
/*2867*/   });
/*2868*/ }
/*2869*/ 
/*2870*/ init();
`````

### `main.js` lines 81–148: Groq + Gemini key handling, geminiGuard(), sttProvider(), stt() provider/fallback

`````js
/*  81*/ // ===== فهم الكلام: Groq whisper-large-v3-turbo (المفتاح من الإعدادات أو .env) =====
/*  82*/ // ===== فهم الكلام: Groq whisper-large-v3-turbo بس =====
/*  83*/ // المفتاح: من الإعدادات (متشفر)، أو GROQ_API_KEY في ملف .env جنب بيانات البرنامج أو جنب الـ exe
/*  84*/ function getGroqKey() {
/*  85*/   const s = store?.data.settings || {};
/*  86*/   if (s.groqKeyEnc) { try { return safeStorage.decryptString(Buffer.from(s.groqKeyEnc, 'base64')); } catch { /* ignore */ } }
/*  87*/   if (s.groqKeyPlain) return s.groqKeyPlain;
/*  88*/   if (process.env.GROQ_API_KEY) return process.env.GROQ_API_KEY;
/*  89*/   for (const dir of [app.getPath('userData'), path.dirname(process.execPath), app.getAppPath()]) {
/*  90*/     const k = groqStt.readEnv(path.join(dir, '.env')).GROQ_API_KEY;
/*  91*/     if (k) return k;
/*  92*/   }
/*  93*/   return null;
/*  94*/ }
/*  95*/ function setGroqKey(k) {
/*  96*/   const s = store.data.settings;
/*  97*/   s.groqKeyEnc = null; s.groqKeyPlain = null;
/*  98*/   if (!k) return;
/*  99*/   if (safeStorage.isEncryptionAvailable()) s.groqKeyEnc = safeStorage.encryptString(k).toString('base64'); else s.groqKeyPlain = k;
/* 100*/ }
/* 101*/ const OLD_STT_PROMPT = 'أوتوكاد، سكتش أب، شوب دروينج، مقايسة، حصر كميات، جيبسون بورد، محارة، سيراميك، بلان، كاد، موديلينج، AutoCAD, SketchUp, BOQ, 3D, render, layout';
/* 102*/ // لو المحفوظ هو القاموس القديم بالظبط، نستخدم الجديد الأكبر
/* 103*/ const groqPrompt = () => { const p = String(store.data.settings.sttPrompt || '').trim(); return p && p !== OLD_STT_PROMPT ? p : groqStt.PROMPT; };
/* 104*/ // ===== Gemini: المفتاح متشفر في الإعدادات، أو GEMINI_API_KEY في .env =====
/* 105*/ function getGeminiKey() {
/* 106*/   const s = store?.data.settings || {};
/* 107*/   if (s.geminiKeyEnc) { try { return safeStorage.decryptString(Buffer.from(s.geminiKeyEnc, 'base64')); } catch { /* ignore */ } }
/* 108*/   if (s.geminiKeyPlain) return s.geminiKeyPlain;
/* 109*/   if (process.env.GEMINI_API_KEY) return process.env.GEMINI_API_KEY;
/* 110*/   for (const dir of [app.getPath('userData'), path.dirname(process.execPath), app.getAppPath()]) {
/* 111*/     const k = groqStt.readEnv(path.join(dir, '.env')).GEMINI_API_KEY;
/* 112*/     if (k) return k;
/* 113*/   }
/* 114*/   return null;
/* 115*/ }
/* 116*/ function setGeminiKey(k) {
/* 117*/   const s = store.data.settings;
/* 118*/   s.geminiKeyEnc = null; s.geminiKeyPlain = null;
/* 119*/   if (!k) return;
/* 120*/   if (safeStorage.isEncryptionAvailable()) s.geminiKeyEnc = safeStorage.encryptString(k).toString('base64'); else s.geminiKeyPlain = k;
/* 121*/ }
/* 122*/ const gModel = (kind) => String(store.data.settings.geminiModels?.[kind] || '').trim() || gApi.MODELS[kind];
/* 123*/ // الحد اليومي للصرف بيتطبق على Gemini كمان
/* 124*/ function geminiGuard() {
/* 125*/   const key = getGeminiKey();
/* 126*/   if (!key) throw Object.assign(new Error('مفتاح Gemini مش متحط. حطه في الإعدادات ⚙️.'), { code: 'NO_KEY' });
/* 127*/   const cap = Number(store.data.settings.dailyCapUsd) || 0;
/* 128*/   if (store.spentToday() >= cap) throw Object.assign(new Error(`وصلنا للحد الأقصى للصرف النهارده (${cap}$). تقدر ترفعه من الإعدادات ⚙️.`), { code: 'CAP' });
/* 129*/   return key;
/* 130*/ }
/* 131*/ const sttProvider = () => (store.data.settings.sttProvider === 'groq' ? 'groq' : 'gemini');
/* 132*/ 
/* 133*/ // المايك وفويسات تليجرام: Gemini لو متختار وفيه مفتاح، وإلا (أو لو حصل خطأ) Groq
/* 134*/ async function stt(buf, mime = 'audio/webm') {
/* 135*/   const groq = () => groqStt.transcribe(buf, { key: getGroqKey(), mime, prompt: groqPrompt() }).then((r) => ({ ...r, device: 'groq' }));
/* 136*/   if (sttProvider() === 'gemini' && getGeminiKey()) {
/* 137*/     let gErr;
/* 138*/     try {
/* 139*/       const key = geminiGuard();
/* 140*/       const r = await geminiStt.transcribe(buf, { key, model: gModel('stt'), mime });
/* 141*/       store.addGemini('stt', r.usd);
/* 142*/       return { text: r.text, ms: r.ms, device: 'gemini' };
/* 143*/     } catch (e) { gErr = e; }
/* 144*/     if (getGroqKey()) { const r = await groq(); return { ...r, note: `Gemini: ${gErr.message} (اشتغلت بـ Groq)` }; }
/* 145*/     throw gErr;
/* 146*/   }
/* 147*/   return groq();
/* 148*/ }
`````

### `main.js` lines 2132–2245: IPC: live:start, live:audio, live:stop (Gemini Live session in main), chat:voice (classic call reply)

`````js
/*2132*/   // ===== مكالمة Gemini Live: صوت مباشر في الاتجاهين + أدوات المكتب =====
/*2133*/   let live = null; // { s: LiveSession, charId, inBuf, outBuf, startedAt, billed }
/*2134*/   const liveEvent = (o) => send('live:event', o);
/*2135*/   const liveFlush = () => {
/*2136*/     if (!live) return;
/*2137*/     const log = store.chat(live.charId);
/*2138*/     const a = live.inBuf.trim(); const b = live.outBuf.trim();
/*2139*/     if (a) log.push({ role: 'islam', text: a, at: Date.now(), voice: true, live: true });
/*2140*/     if (b) log.push({ role: 'char', text: b, at: Date.now(), voice: true, live: true });
/*2141*/     if (a || b) store.save();
/*2142*/     live.inBuf = ''; live.outBuf = '';
/*2143*/   };
/*2144*/   const liveBill = () => {
/*2145*/     if (!live) return;
/*2146*/     const usd = live.s.usd();
/*2147*/     const d = usd - live.billed;
/*2148*/     if (d > 0) { live.billed = usd; store.addSpend(d); }
/*2149*/   };
/*2150*/   const liveEnd = (why) => {
/*2151*/     if (!live) return;
/*2152*/     const L = live;
/*2153*/     liveFlush(); liveBill();
/*2154*/     const g = store.data.spend[`gemini:${store.today()}`];
/*2155*/     if (g && typeof g === 'object') { g.usd = Math.round((g.usd + L.billed) * 1e6) / 1e6; store.save(); }
/*2156*/     live = null;
/*2157*/     try { L.s.close(); } catch { /* ignore */ }
/*2158*/     clearInterval(L.timer);
/*2159*/     liveEvent({ type: 'end', why: why || '' });
/*2160*/   };
/*2161*/   ipcMain.handle('live:start', async (_e, { charId } = {}) => {
/*2162*/     const char = CHARACTERS.find((c) => c.id === charId);
/*2163*/     if (!char) return { ok: false, error: 'الشخصية دي مش موجودة.' };
/*2164*/     let key;
/*2165*/     try { key = geminiGuard(); } catch (e) { return { ok: false, error: e.message, code: e.code }; }
/*2166*/     if (live) liveEnd('new');
/*2167*/     const state = store.charState(charId, char);
/*2168*/     const hist = store.chat(charId).filter((m) => m.text && (m.role === 'islam' || m.role === 'char')).slice(-10);
/*2169*/     const system = [
/*2170*/       buildVoiceSystem(char, state, geminiLive.LIVE_RULES, 10),
/*2171*/       hist.length ? `\n## آخر كلام بينك وبين إسلام (للسياق بس)\n${hist.map((m) => `${m.role === 'islam' ? 'إسلام' : char.name}: ${String(m.text).slice(0, 400)}`).join('\n')}` : '',
/*2172*/       `\nالنهارده ${new Date().toLocaleDateString('ar-EG', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}، والساعة ${new Date().toLocaleTimeString('ar-EG', { hour: '2-digit', minute: '2-digit' })}.`,
/*2173*/     ].join('\n');
/*2174*/     const s = new geminiLive.LiveSession({ key, model: gModel('live'), voice: geminiLive.voiceOf(charId), system, tools: geminiLive.toolsFor(charId) });
/*2175*/     live = { s, charId, inBuf: '', outBuf: '', startedAt: Date.now(), billed: 0 };
/*2176*/     const L = live;
/*2177*/     store.addGemini('live', 0);
/*2178*/     s.on('audio', (a) => { if (live === L) liveEvent({ type: 'audio', data: a.data, rate: a.rate }); });
/*2179*/     s.on('inText', (t) => { if (live !== L) return; if (L.outBuf.trim()) liveFlush(); L.inBuf += t; liveEvent({ type: 'inText', text: t }); });
/*2180*/     s.on('outText', (t) => { if (live !== L) return; L.outBuf += t; liveEvent({ type: 'outText', text: t }); });
/*2181*/     s.on('interrupted', () => { if (live !== L) return; liveFlush(); liveEvent({ type: 'interrupted' }); });
/*2182*/     s.on('turnComplete', () => { if (live !== L) return; liveFlush(); liveBill(); liveEvent({ type: 'turnComplete', spentToday: store.spentToday() }); });
/*2183*/     s.on('goAway', () => liveEvent({ type: 'note', text: 'المكالمة هتقفل خلال لحظات (حد Gemini للمكالمة الواحدة). افتحها تاني لو محتاج.' }));
/*2184*/     s.on('toolCall', async (calls) => {
/*2185*/       const out = [];
/*2186*/       for (const fc of calls) {
/*2187*/         liveEvent({ type: 'tool', name: fc.name });
/*2188*/         try { out.push({ id: fc.id, name: fc.name, result: await officeTool(charId, fc.name, fc.args || {}) }); }
/*2189*/         catch (e) { out.push({ id: fc.id, name: fc.name, error: e.message }); }
/*2190*/       }
/*2191*/       if (live === L) s.sendToolResponses(out);
/*2192*/     });
/*2193*/     s.on('error', (e) => { if (live === L) liveEvent({ type: 'error', error: e.message }); });
/*2194*/     s.on('close', ({ code, reason, byUs }) => {
/*2195*/       if (live !== L || byUs) return;
/*2196*/       const msg = code === 1008 || /key|auth|permission/i.test(reason) ? `Gemini رفض المكالمة: ${reason || 'المفتاح أو الموديل'}` : reason ? `المكالمة قفلت: ${reason}` : 'المكالمة قفلت.';
/*2197*/       liveEnd(msg);
/*2198*/     });
/*2199*/     const ok = await new Promise((resolve) => {
/*2200*/       const t = setTimeout(() => resolve({ ok: false, error: 'Gemini Live ما ردش. اتأكد من النت والموديل في الإعدادات.' }), 15000);
/*2201*/       s.once('ready', () => { clearTimeout(t); resolve({ ok: true }); });
/*2202*/       s.once('close', ({ reason }) => { clearTimeout(t); resolve({ ok: false, error: reason ? `Gemini: ${reason}` : 'Gemini قفل الاتصال. اتأكد من المفتاح والموديل.' }); });
/*2203*/       try { s.start(); } catch (e) { clearTimeout(t); resolve({ ok: false, error: e.message }); }
/*2204*/     });
/*2205*/     if (!ok.ok) { if (live === L) { live = null; try { s.close(); } catch { /* ignore */ } } return ok; }
/*2206*/     // الحد اليومي بيتراجع كل ١٥ ثانية أثناء المكالمة
/*2207*/     L.timer = setInterval(() => {
/*2208*/       if (live !== L) return;
/*2209*/       liveBill();
/*2210*/       if (store.spentToday() >= (Number(store.data.settings.dailyCapUsd) || 0)) liveEnd('وصلنا للحد الأقصى للصرف النهارده، فقفلت المكالمة.');
/*2211*/     }, 15000);
/*2212*/     return { ok: true, voice: geminiLive.voiceOf(charId), model: gModel('live') };
/*2213*/   });
/*2214*/   ipcMain.on('live:audio', (_e, buf) => {
/*2215*/     if (!live?.s.ready || !buf) return;
/*2216*/     live.s.sendAudio(Buffer.from(buf).toString('base64'));
/*2217*/   });
/*2218*/   ipcMain.handle('live:stop', () => { liveEnd(''); return true; });
/*2219*/ 
/*2220*/   // المكالمة: الرد بيوصل حتة حتة علشان الصوت يبدأ على طول
/*2221*/   ipcMain.handle('chat:voice', async (_e, { charId, text, reqId }) => {
/*2222*/     const char = CHARACTERS.find((c) => c.id === charId);
/*2223*/     if (!char) return { ok: false, error: 'الشخصية دي مش موجودة.' };
/*2224*/     const log = store.chat(charId);
/*2225*/     log.push({ role: 'islam', text: text || '', at: Date.now(), voice: true });
/*2226*/     store.save();
/*2227*/     send('char:busy', { charId, busy: true, label: 'بيرد عليك...' });
/*2228*/     try {
/*2229*/       const { text: reply } = await brain.voiceChat(charId, text, (d) => send('chat:delta', { reqId, text: d }));
/*2230*/       log.push({ role: 'char', text: reply, at: Date.now(), voice: true });
/*2231*/       store.save();
/*2232*/       return { ok: true, reply, spentToday: store.spentToday() };
/*2233*/     } catch (err) {
/*2234*/       if (['NO_KEY', 'CAP', 'NO_CLI', 'NO_LOGIN', 'SUB_LIMIT'].includes(err.code)) {
/*2235*/         const reply = scriptedReply(char, text);
/*2236*/         log.push({ role: 'char', text: reply, at: Date.now(), scripted: true });
/*2237*/         store.save();
/*2238*/         send('chat:delta', { reqId, text: reply });
/*2239*/         return { ok: true, reply, scripted: true, note: friendlyError(err), spentToday: store.spentToday() };
/*2240*/       }
/*2241*/       return { ok: false, error: friendlyError(err) };
/*2242*/     } finally {
/*2243*/       send('char:busy', { charId, busy: false });
/*2244*/     }
/*2245*/   });
`````

### `main.js` lines 2726–2764: IPC: tts:speak, voice:prepare, voice:transcribe, gemini:test, app:openData, groq:test

`````js
/*2726*/   // المايك: كلام إسلام بيتحول لكتابة على الجهاز
/*2727*/   ipcMain.handle('tts:speak', async (_e, { charId, text }) => {
/*2728*/     try {
/*2729*/       const buf = await tts.speak(charId, text);
/*2730*/       return { ok: true, mp3: buf.toString('base64') };
/*2731*/     } catch (err) {
/*2732*/       return { ok: false, error: String(err?.message || err) };
/*2733*/     }
/*2734*/   });
/*2735*/   // المايك اتداس أو المكالمة اتفتحت: نجهّز فهم الكلام وإسلام لسه بيتكلم
/*2736*/   ipcMain.handle('voice:prepare', () => true);
/*2737*/ 
/*2738*/   ipcMain.handle('voice:transcribe', async (_e, audio) => {
/*2739*/     try {
/*2740*/       const buf = Buffer.from(audio?.data || audio || []);
/*2741*/       if (buf.length < 1500) return { ok: false, error: 'التسجيل قصير قوي، اتكلم تاني.' };
/*2742*/       const r = await stt(buf, audio?.mime || 'audio/webm');
/*2743*/       return { ok: true, text: r.text, ms: r.ms, device: r.device, note: r.note || '' };
/*2744*/     } catch (err) {
/*2745*/       const net = err.code === 'NET' || /fetch failed|ENOTFOUND|ECONN|network|getaddrinfo|ERR_INTERNET/i.test(String(err.message));
/*2746*/       return { ok: false, error: net ? 'المايك محتاج إنترنت. اتأكد إن النت شغال وجرب تاني.' : err.message };
/*2747*/     }
/*2748*/   });
/*2749*/   ipcMain.handle('gemini:test', async (_e, { key } = {}) => {
/*2750*/     const k = String(key || getGeminiKey() || '').trim();
/*2751*/     if (!k) return { ok: false, error: 'حط المفتاح الأول.' };
/*2752*/     try {
/*2753*/       const { json, ms, model, fellBack } = await gApi.generate({ key: k, model: gModel('stt'), body: { contents: [{ role: 'user', parts: [{ text: 'رد بكلمة واحدة: تمام' }] }], generationConfig: { temperature: 0, maxOutputTokens: 20 } }, timeoutMs: 30000 });
/*2754*/       store.addGemini('test', gApi.costOf('stt', json.usageMetadata));
/*2755*/       return { ok: true, ms, model: fellBack ? `${model} (البديل، ${gModel('stt')} كان مضغوط)` : model };
/*2756*/     } catch (e) { return { ok: false, error: e.message }; }
/*2757*/   });
/*2758*/   ipcMain.handle('app:openData', () => { const f = path.join(app.getPath('userData'), '.env'); if (!fs.existsSync(f)) fs.writeFileSync(f, '# حط مفتاح Groq هنا\nGROQ_API_KEY=\n'); shell.showItemInFolder(f); return true; });
/*2759*/   ipcMain.handle('groq:test', async (_e, { key } = {}) => {
/*2760*/     const k = String(key || getGroqKey() || '').trim();
/*2761*/     if (!k) return { ok: false, error: 'حط المفتاح الأول.' };
/*2762*/     // ثانية صوت (wav) للتجربة
/*2763*/     const pcm = new Float32Array(16000); for (let i = 0; i < pcm.length; i++) pcm[i] = 0.05 * Math.sin(i / 8);
/*2764*/     try { const r = await groqStt.transcribe(groqStt.wav(pcm), { key: k, mime: 'audio/wav' }); return { ok: true, ms: r.ms }; } catch (e) { return { ok: false, error: e.message }; }
`````

### `main.js` lines 2866–2869: mic permission handler (defaultSession only)

`````js
/*2866*/   }
/*2867*/   // نسمح للبرنامج يستخدم المايك
/*2868*/   session.defaultSession.setPermissionRequestHandler((_wc, permission, cb) => cb(permission === 'media'));
/*2869*/   session.defaultSession.setPermissionCheckHandler((_wc, permission) => permission === 'media');
`````

### `src/agent.js` lines 883–961: Brain.voiceChat(): classic-call reply via Claude CLI (3 min timeout per run, 2 runs)

`````js
/* 883*/   // المكالمة: رد قصير بالكلام، وبيوصل حتة حتة (onDelta) علشان الصوت يبدأ من أول جملة
/* 884*/   async voiceChat(charId, text, onDelta) {
/* 885*/     const char = this.chars[charId];
/* 886*/     const history = this.store.chat(charId).slice(0, -1).slice(-12).map((m) => ({
/* 887*/       role: m.role === 'islam' ? 'user' : 'assistant',
/* 888*/       text: m.text,
/* 889*/     }));
/* 890*/     const voiceRules = [
/* 891*/       '## إنت دلوقتي في مكالمة صوتية مع إسلام (مهم)',
/* 892*/       '- ردك هيتقري بصوتك على طول، فاتكلم زي ما بتتكلم في التليفون بالمصري.',
/* 893*/       '- جملة لتلات جمل قصيرة بالكتير، إلا لو إسلام طلب تفاصيل.',
/* 894*/       '- من غير إيموجي ولا نقط ولا عناوين ولا لينكات ولا أي تنسيق.',
/* 895*/       '- كلام إسلام جاي من المايك، فلو فيه كلمة غريبة خمّن قصده من السياق.',
/* 896*/     ].join('\n');
/* 897*/     if (this.engine() !== 'subscription') {
/* 898*/       const r = await this.converseAPI(charId, { history, prompt: text }, { effort: 'low', noActions: true, extraSystem: voiceRules });
/* 899*/       onDelta?.(r.text);
/* 900*/       return r;
/* 901*/     }
/* 902*/     const cli = this.getClaudeCli?.();
/* 903*/     if (!cli) {
/* 904*/       const e = new Error('Claude Code مش متسطب على الجهاز ده، أو البرنامج مش لاقيه. شوف الإعدادات ⚙️.');
/* 905*/       e.code = 'NO_CLI';
/* 906*/       throw e;
/* 907*/     }
/* 908*/     const state = this.store.charState(charId, char);
/* 909*/     const system = buildVoiceSystem(char, state, voiceRules);
/* 910*/     const parts = [];
/* 911*/     if (history.length) {
/* 912*/       parts.push('## الكلام اللي فات بينك وبين إسلام (للسياق بس)');
/* 913*/       for (const m of history) parts.push(`${m.role === 'user' ? 'إسلام' : char.name}: ${m.text}`);
/* 914*/       parts.push('', '## إسلام بيقولك دلوقتي (رد عليه هو)');
/* 915*/     }
/* 916*/     parts.push(text);
/* 917*/     const work = path.join(this.store.dir, 'claude-work');
/* 918*/     fs.mkdirSync(work, { recursive: true });
/* 919*/     const sysFile = path.join(work, `voice-${charId}-${Date.now()}.md`);
/* 920*/     fs.writeFileSync(sysFile, system, 'utf8');
/* 921*/     let anyDelta = false;
/* 922*/     const run = async (model) => {
/* 923*/       let streamed = '';
/* 924*/       let result = null;
/* 925*/       const args = [
/* 926*/         ...cli.args, '-p',
/* 927*/         '--output-format', 'stream-json', '--verbose', '--include-partial-messages',
/* 928*/         '--no-session-persistence', '--setting-sources', 'project',
/* 929*/         '--system-prompt-file', sysFile,
/* 930*/         ...(model ? ['--model', model] : []),
/* 931*/         '--effort', 'low', '--disable-slash-commands', '--strict-mcp-config', '--tools', '',
/* 932*/       ];
/* 933*/       const out = await runCli(cli.cmd, args, parts.join('\n'), {
/* 934*/         cwd: work, env: cli.env, timeoutMs: 3 * 60 * 1000,
/* 935*/         onLine: (l) => {
/* 936*/           const d = JSON.parse(l);
/* 937*/           if (d.type === 'stream_event' && d.event?.type === 'content_block_delta' && d.event.delta?.type === 'text_delta') {
/* 938*/             streamed += d.event.delta.text;
/* 939*/             anyDelta = true;
/* 940*/             onDelta?.(d.event.delta.text);
/* 941*/           } else if (d.type === 'result') result = d;
/* 942*/         },
/* 943*/       });
/* 944*/       if (!result) throw noResultError(out);
/* 945*/       if (result.is_error || (result.subtype && result.subtype !== 'success')) throw cliError(String(result.result || result.subtype || 'خطأ'));
/* 946*/       const final = String(result.result || streamed).trim();
/* 947*/       if (!streamed && final) onDelta?.(final);
/* 948*/       return { text: final || '(مفيش رد)', events: [] };
/* 949*/     };
/* 950*/     try {
/* 951*/       try {
/* 952*/         return await run('sonnet');
/* 953*/       } catch (err) {
/* 954*/         // لو الموديل السريع مش متاح في الاشتراك، نرجع للموديل العادي
/* 955*/         if (anyDelta || ['NO_CLI', 'NO_LOGIN', 'SUB_LIMIT'].includes(err.code)) throw err;
/* 956*/         return await run(null);
/* 957*/       }
/* 958*/     } finally {
/* 959*/       fs.rm(sysFile, { force: true }, () => {});
/* 960*/     }
/* 961*/   }
`````

### `preload.js`: voice/mic/Gemini/Groq bridges (verbatim lines)

`````js
/*  10*/   voiceChat: invoke('chat:voice'),
/*  75*/   groqTest: invoke('groq:test'),
/*  76*/   geminiTest: invoke('gemini:test'),
/*  77*/   liveStart: invoke('live:start'),
/*  78*/   liveStop: invoke('live:stop'),
/*  79*/   liveAudio: (buf) => ipcRenderer.send('live:audio', buf),
/* 121*/   speak: invoke('tts:speak'),
/* 133*/   transcribe: invoke('voice:transcribe'),
/* 134*/   voicePrepare: invoke('voice:prepare'),
/* 184*/     const allowed = ['tasks:changed', 'char:busy', 'rules:changed', 'report:new', 'voice:progress', 'group:msg', 'group:typing', 'library:changed', 'chat:delta', 'reviews:changed', 'moods:changed', 'cad:event', 'chat:step', 'update:state', 'approvals:changed', 'outbox:changed', 'meeting:msg', 'meeting:typing', 'events:changed', 'event:due', 'quote:open', 'projects:changed', 'followups:changed', 'collects:changed', 'suppliers:changed', 'live:event', 'ws:open', 'social:changed'];
`````

The full `preload.js` is in section 3.

---

## 3. Deep dive: UI/UX, top bar, work dock, calendar/tasks, split WhatsApp, Meta Business Suite and project BOQ (exact code)

### `renderer/index.html` (complete, 78 lines)

`````html
<!doctype html>
<html lang="ar" dir="rtl">
<head>
  <meta charset="utf-8" />
  <meta http-equiv="Content-Security-Policy" content="default-src 'self'; img-src 'self' data: file:; media-src 'self' blob: data: mediastream: file:; style-src 'self' 'unsafe-inline'; script-src 'self'" />
  <title>مكتب ابتكار</title>
  <link rel="stylesheet" href="style.css" />
</head>
<body>
  <header class="topbar">
    <div class="brand">
      <span class="logo"><img src="../assets/logo.png" alt="IBTKAR" /></span>
      <span class="brand-sub">المكتب الافتراضي</span>
    </div>
    <div class="status">
      <span id="clock" class="clock">--:--</span>
      <span id="openState" class="pill">...</span>
      <span class="spend" title="الصرف على Claude النهارده">
        <span id="spendText">0.00$</span>
        <span class="meter"><span id="spendBar"></span></span>
      </span>
    </div>
    <nav class="actions">
      <button id="btnUpdate" class="btn update" hidden></button>
      <button id="btnWa" class="btn" title="واتساب الشركة على الشاشة ومعاه مهرة أو كيرو"><i>📱</i><span>واتساب</span></button>
      <button id="btnCal" class="btn" title="الكالندر: المواعيد والتاسكات والمتكرر"><i>📅</i><span>الكالندر</span><b id="calCount" class="count" hidden>0</b></button>
      <button id="btnProjects" class="btn" title="المشاريع وحساب الكميات"><i>🏗️</i><span>المشاريع</span><b id="flagCount" class="count" hidden>0</b></button>
      <button id="btnSup" class="btn" title="كتالوج الموردين: صور بوستاتهم وبحث بالكلام"><i>📇</i><span>الموردين</span></button>
      <button id="btnFiles" class="btn" title="ملفات الشركة"><i>📁</i><span>الملفات</span></button>
      <button id="btnGroup" class="btn" title="جروب ابتكار"><i>💬</i><span>جروب ابتكار</span><b id="groupCount" class="count" hidden>0</b></button>
      <button id="btnMeet" class="btn" title="أوضة الاجتماعات: اجتماع الفريق أو ون تو ون"><i>🪑</i><span>الاجتماعات</span></button>
      <button id="btnSettings" class="btn" title="الإعدادات"><i>⚙️</i><span>الإعدادات</span></button>
    </nav>
  </header>

  <main class="layout">
    <aside id="board" class="board"></aside>
    <section id="ws" class="ws" hidden></section>
    <section class="stage-wrap">
      <div id="stage" class="stage">
        <img id="officeImg" src="../assets/office.jpg" alt="مكتب ابتكار" draggable="false" />
        <div id="tokens"></div>
      </div>
      <div id="dock" class="dock" title="البرامج اللي على الكمبيوتر"></div>
      <div id="keyBanner" class="banner" hidden>
        <span class="msg-text">مفيش مفتاح API لسه، فالموظفين هيردوا بكلام جاهز بس.</span>
        <button id="bannerSettings" class="btn small">الإعدادات</button>
      </div>
    </section>

    <aside id="drawer" class="drawer" hidden>
      <button id="drawerClose" class="close" title="قفل">✕</button>
      <div id="drawerBody"></div>
    </aside>
  </main>

  <footer class="ticker">
    <span class="ticker-label">في المكتب دلوقتي</span>
    <div id="ticker" class="ticker-items"></div>
  </footer>

  <div id="modal" class="modal" hidden>
    <div class="modal-card">
      <button id="modalClose" class="close" title="قفل">✕</button>
      <div id="modalBody"></div>
    </div>
  </div>

  <div id="meeting" class="meeting" hidden></div>
  <div id="toast" class="toast" hidden></div>
  <script src="views/dock.js"></script>
  <script src="views/calendar.js"></script>
  <script src="views/workspace.js"></script>
  <script src="views/project-boq.js"></script>
  <script src="app.js"></script>
</body>
</html>
`````

### `renderer/views/dock.js` (complete, 142 lines)

`````js
/* global office, S, $, esc, byId, busy, toast, reload, openChar, openCalendar, openWorkspace, egp, calOpenTask */
// ===== لوحة الشغل: ثابتة على اليمين (محتاج موافقتك / شغال دلوقتي / مستني مراجعتك) =====
// كل الموافقات في مكان واحد: رسايل الواتساب، بوستات وستوريز ميتا، اقتراحات الكالندر، والتاسكات المتكررة.

const dkTime = (t) => new Date(t).toLocaleTimeString('ar-EG', { hour: 'numeric', minute: '2-digit' });
const dkAgo = (t) => new Date(t).toLocaleString('ar-EG', { weekday: 'short', hour: 'numeric', minute: '2-digit' });
const dkWho = (id) => byId(id)?.name || id;
const dkDay = (t) => { const d = new Date(t); return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`; };
const SOCIAL_KIND = { post: '🖼️ بوست', story: '⏱️ ستوري', reel: '🎬 ريلز' };
let dockDoneOpen = false;

function renderBoard() {
  const el = $('#board');
  if (!el || !S) return;
  const keepScroll = el.scrollTop;
  const tasks = S.tasks || [];
  const now = Date.now();
  const isTpl = (t) => !!t.recurrence?.type;
  const review = tasks.filter((t) => !isTpl(t) && (t.status === 'review' || t.status === 'error')).sort((a, b) => b.updatedAt - a.updatedAt);
  const outbox = (S.outbox || []).filter((o) => ['pending', 'sending', 'error'].includes(o.status)).sort((a, b) => (a.sendAt || a.at) - (b.sendAt || b.at));
  const sched = (S.outbox || []).filter((o) => o.status === 'scheduled').sort((a, b) => a.sendAt - b.sendAt);
  const proposed = (S.events || []).filter((e) => e.status === 'proposed' && e.at > now - 864e5);
  const propTasks = tasks.filter((t) => isTpl(t) && t.status === 'proposed');
  const collects = (S.collects || []).filter((c) => c.status === 'ask');
  const socialNeed = (S.social || []).filter((x) => x.status === 'pending');
  const socialReady = (S.social || []).filter((x) => x.status === 'approved');
  const todayEv = (S.events || []).filter((e) => e.status === 'ok' && dkDay(e.at) === dkDay(now));
  const todayDue = tasks.filter((t) => !isTpl(t) && t.dueAt && dkDay(t.dueAt) === dkDay(now) && t.status !== 'approved');
  const todayRec = tasks.filter((t) => isTpl(t) && t.status === 'scheduled' && !t.paused && t.nextAt && dkDay(t.nextAt) === dkDay(now));
  const running = tasks.filter((t) => t.status === 'running');
  const busyOnly = [...busy.entries()].filter(([id]) => !running.some((t) => t.charId === id));
  const late = tasks.filter((t) => !isTpl(t) && t.dueAt && t.dueAt < now && !['approved', 'review'].includes(t.status));
  const dayAgo = now - 3 * 864e5;
  const done = [
    ...tasks.filter((t) => t.status === 'approved' && t.updatedAt > dayAgo).map((t) => ({ at: t.updatedAt, html: `<b>${esc(dkWho(t.charId))}</b>: ${esc(t.title)}`, task: t.id })),
    ...(S.social || []).filter((x) => x.status === 'published' && (x.publishedAt || 0) > dayAgo).map((x) => ({ at: x.publishedAt, html: `📸 اتنشر ${SOCIAL_KIND[x.kind] || ''}` })),
    ...(S.approvals || []).filter((a) => a.at > dayAgo).map((a) => ({ at: a.at, html: `${a.kind === 'post' ? '📣 بوست' : '✅'} <b>${esc(dkWho(a.charId))}</b>: ${esc(String(a.text).replace(/[*#>`_]/g, '').split('\n').find((x) => x.trim()) || '').slice(0, 70)}` })),
  ].sort((a, b) => b.at - a.at).slice(0, 15);
  const needN = outbox.length + proposed.length + propTasks.length + collects.length + socialNeed.length;
  const todayN = todayEv.length + todayDue.length + todayRec.length;
  const thumb = (x) => { const m = x.media?.[0]; if (!m) return ''; return m.video ? '<span class="dk-thumb vid">🎬</span>' : `<img class="dk-thumb" src="${esc(m.url)}" alt="" />`; };

  el.innerHTML = `
    <div class="bh"><b>🧭 لوحة الشغل</b><small>${new Date().toLocaleDateString('ar-EG', { weekday: 'long', day: 'numeric', month: 'short' })}</small></div>
    ${todayN ? `<section class="bs today"><h4>📅 النهارده <span>${todayN}</span></h4>
      ${todayEv.map((e) => `<div class="bi" data-cal="1"><div>${dkTime(e.at)} · ${esc(e.title)}</div></div>`).join('')}
      ${todayRec.map((t) => `<div class="bi" data-ctask="${t.id}"><div>🔁 ${dkTime(t.nextAt)} · <b>${esc(dkWho(t.charId))}</b>: ${esc(t.title)}</div></div>`).join('')}
      ${todayDue.map((t) => `<div class="bi" data-ctask="${t.id}"><div>⏰ تسليم ${dkTime(t.dueAt)} · <b>${esc(dkWho(t.charId))}</b>: ${esc(t.title)}</div></div>`).join('')}
    </section>` : ''}
    <section class="bs need"><h4>🔔 محتاج موافقتك <span>${needN}</span></h4>
      ${socialNeed.map((x) => `<div class="bi so" data-so="${x.id}">${thumb(x)}<div>📸 <b>كيرو</b> جهّز ${SOCIAL_KIND[x.kind] || 'بوست'}${x.media?.length > 1 ? ` (${x.media.length} ملف)` : ''}</div>
        <small>${esc((x.caption || '⏳ بيكتب الكابشن...').slice(0, 110))}</small>
        <div class="ba"><button data-s="ok">✅ موافق</button><button data-s="open">افتح في ميتا</button><button data-s="no">إلغاء</button></div></div>`).join('')}
      ${outbox.map((o) => `<div class="bi wa" data-wa="${o.id}"><div>📱 <b>${esc(dkWho(o.charId))}</b> جهّز رسالة لـ <b>${esc(o.chat || o.phone)}</b></div>
        ${o.why ? `<small>${esc(o.why)}</small>` : ''}${o.sendAt && o.sendAt > now ? `<small>⏰ هتتبعت ${dkAgo(o.sendAt)} بعد موافقتك</small>` : ''}${o.files?.length ? `<small>📷 معاها ${o.files.length} صورة</small>` : ''}<textarea rows="3">${esc(o.text)}</textarea>
        ${o.status === 'error' ? `<small class="err">⚠️ ${esc(o.error || '')}</small>` : ''}
        <div class="ba">${o.status === 'sending' ? '<small>بيتبعت...</small>' : `<button data-w="send">${o.sendAt && o.sendAt > now ? '✅ موافق' : '📤 ابعت'}</button><button data-w="reject">إلغاء</button>`}</div></div>`).join('')}
      ${propTasks.map((t) => `<div class="bi" data-ptask="${t.id}"><div>🔁 <b>${esc(dkWho(t.by))}</b> اقترح تاسك متكرر لـ ${esc(dkWho(t.charId))}: ${esc(t.title)}</div><small>${esc(t.recLabel || '')}${t.notifyTelegram ? ' · 📲 تليجرام' : ''}</small><div class="ba"><button data-pt="ok">✅ موافق</button><button data-pt="edit">تعديل</button><button data-pt="no">رفض</button></div></div>`).join('')}
      ${proposed.map((e) => `<div class="bi" data-pev="${e.id}"><div>📅 <b>${esc(dkWho(e.by))}</b> اقترح: ${esc(e.title)}</div><small>${new Date(e.at).toLocaleString('ar-EG', { weekday: 'long', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}</small><div class="ba"><button data-pe="ok">✅ موافق</button><button data-pe="no">رفض</button></div></div>`).join('')}
      ${collects.map((c) => `<div class="bi col" data-col="${c.id}"><div>💰 <b>محمود</b>: ${esc(c.client || c.name)} عليه <b>${egp(c.amount)}</b>. أبعتله تذكير على الواتساب؟</div>
        <small>${esc(c.reason)}${c.name && c.client ? ` · ${esc(c.name)}` : ''}</small>
        <input class="col-to" value="${esc(c.phone || c.client || '')}" placeholder="اسم الشات في الواتساب أو الرقم" />
        <div class="ba"><button data-c="yes">✍️ أيوه جهّز الرسالة</button><button data-c="no">لأ</button></div></div>`).join('')}
      ${needN ? '' : '<div class="be">مفيش حاجة مستنياك 👌</div>'}
    </section>
    <section class="bs run"><h4>⏳ شغال دلوقتي <span>${running.length + busyOnly.length + sched.length + socialReady.length}</span></h4>
      ${running.map((t) => `<div class="bi" data-task="${t.id}"><div><b>${esc(dkWho(t.charId))}</b>: ${esc(t.title)}</div><small>بدأ ${dkAgo(t.createdAt)}${t.dueAt ? ` · التسليم ${dkAgo(t.dueAt)}` : ''}</small></div>`).join('')}
      ${busyOnly.map(([id, label]) => `<div class="bi" data-char="${id}"><div><b>${esc(dkWho(id))}</b>: ${esc(label)}</div></div>`).join('')}
      ${socialReady.map((x) => `<div class="bi so ready" data-so="${x.id}">${thumb(x)}<div>📸 ${SOCIAL_KIND[x.kind] || 'بوست'} جاهز تنشره</div><small>${esc((x.caption || '').slice(0, 70))}</small><div class="ba"><button data-s="open">افتح ميتا</button><button data-s="pub">✅ اتنشر</button></div></div>`).join('')}
      ${sched.map((o) => `<div class="bi" data-wsch="${o.id}"><div>🕒 📱 ${esc(dkWho(o.charId))} ← <b>${esc(o.chat || o.phone)}</b> · ${dkAgo(o.sendAt)}</div><small>${esc(o.text.slice(0, 80))}</small><div class="ba"><button data-ws="now">ابعت دلوقتي</button><button data-ws="cancel">إلغاء</button></div></div>`).join('')}
      ${running.length + busyOnly.length + sched.length + socialReady.length ? '' : '<div class="be">محدش شغال على حاجة دلوقتي.</div>'}
    </section>
    <section class="bs rev"><h4>👀 مستني مراجعتك <span>${review.length + late.length}</span></h4>
      ${review.map((t) => `<div class="bi" data-task="${t.id}"><div><b>${esc(dkWho(t.charId))}</b>: ${esc(t.title)}</div>
        <small>${t.status === 'error' ? '⚠️ اتعطل' : 'خلّص ومستني رأيك'} · ${dkAgo(t.updatedAt)}</small>
        <div class="ba">${t.status === 'review' ? '<button data-b="approve">✅ موافق</button><button data-b="open">شوف</button>' : '<button data-b="retry">إعادة</button>'}</div></div>`).join('')}
      ${late.map((t) => `<div class="bi late" data-ctask="${t.id}"><div>⚠️ <b>${esc(dkWho(t.charId))}</b>: ${esc(t.title)}</div><small>ميعاد التسليم عدّى (${dkAgo(t.dueAt)})</small></div>`).join('')}
      ${review.length + late.length ? '' : '<div class="be">مفيش حاجة مستنية رأيك.</div>'}
    </section>
    <details class="bs done" ${dockDoneOpen ? 'open' : ''}><summary><h4>✅ خلص (آخر ٣ أيام) <span>${done.length}</span></h4></summary>
      ${done.map((d) => `<div class="bi"${d.task ? ` data-task="${d.task}"` : ''}><div>${d.html}</div><small>${dkAgo(d.at)}</small></div>`).join('') || '<div class="be">لسه.</div>'}
    </details>
    <div class="bhint">في أي شات: <b>#تاسك</b> تنزّل تاسك، <b>#ابروف</b> موافقة، <b>#بوست</b> بوست اتوافق عليه.</div>`;
  el.scrollTop = keepScroll;
  el.querySelector('details.done')?.addEventListener('toggle', (e) => { dockDoneOpen = e.target.open; });

  el.querySelectorAll('.bi[data-task]').forEach((bi) => {
    const id = bi.dataset.task;
    bi.querySelectorAll('[data-b]').forEach((b) => b.addEventListener('click', async (e) => {
      e.stopPropagation();
      if (b.dataset.b === 'approve') { await office.approveTask(id); await reload(); toast('✅ اتوافق'); }
      if (b.dataset.b === 'retry') { await office.retryTask(id); await reload(); }
      if (b.dataset.b === 'open') calOpenTask(id);
    }));
    bi.addEventListener('click', () => calOpenTask(id));
  });
  el.querySelectorAll('.bi[data-ctask]').forEach((bi) => bi.addEventListener('click', () => calOpenTask(bi.dataset.ctask)));
  el.querySelectorAll('.bi[data-ptask]').forEach((bi) => bi.querySelectorAll('[data-pt]').forEach((b) => b.addEventListener('click', async (e) => {
    e.stopPropagation();
    const id = bi.dataset.ptask;
    if (b.dataset.pt === 'edit') { calOpenTask(id, true); return; }
    await office.scheduleTask({ id, ok: b.dataset.pt === 'ok' }); await reload();
    toast(b.dataset.pt === 'ok' ? '🔁 اتجدول في الكالندر' : 'اترفض');
  })));
  el.querySelectorAll('.bi[data-pev]').forEach((bi) => bi.querySelectorAll('[data-pe]').forEach((b) => b.addEventListener('click', async (e) => {
    e.stopPropagation();
    await office.updateEvent({ id: bi.dataset.pev, status: b.dataset.pe === 'ok' ? 'ok' : 'rejected' }); await reload();
  })));
  el.querySelectorAll('.bi[data-col]').forEach((bi) => bi.querySelectorAll('[data-c]').forEach((b) => b.addEventListener('click', async () => {
    const r = await office.collectAnswer({ id: bi.dataset.col, yes: b.dataset.c === 'yes', chat: bi.querySelector('.col-to').value });
    if (r.error) { toast(r.error, 5000); return; }
    await reload(); if (b.dataset.c === 'yes') toast('محمود جهّز الرسالة، راجعها ودوس ابعت 📤');
  })));
  el.querySelectorAll('.bi[data-cal]').forEach((bi) => bi.addEventListener('click', () => openCalendar()));
  el.querySelectorAll('.bi[data-wsch]').forEach((bi) => bi.querySelectorAll('[data-ws]').forEach((b) => b.addEventListener('click', async () => {
    if (b.dataset.ws === 'cancel') await office.rejectOutbox(bi.dataset.wsch);
    else { toast('بيتبعت...'); const r = await office.outboxNow(bi.dataset.wsch); toast(r.ok ? '✅ اتبعتت' : `ما اتبعتتش: ${r.error}`, 6000); }
    await reload();
  })));
  el.querySelectorAll('.bi[data-wa]').forEach((bi) => {
    const id = bi.dataset.wa;
    bi.querySelectorAll('[data-w]').forEach((b) => b.addEventListener('click', async () => {
      if (b.dataset.w === 'reject') { await office.rejectOutbox(id); await reload(); return; }
      b.disabled = true; b.textContent = 'بيتبعت...';
      const r = await office.sendOutbox({ id, text: bi.querySelector('textarea').value });
      toast(r.scheduled ? `✅ تمام، هتتبعت لوحدها ${dkTime(r.scheduled)}` : r.ok ? '✅ اتبعتت على الواتساب' : `ما اتبعتتش: ${r.error}`, 6000);
      await reload();
    }));
  });
  el.querySelectorAll('.bi[data-so]').forEach((bi) => bi.querySelectorAll('[data-s]').forEach((b) => b.addEventListener('click', async (e) => {
    e.stopPropagation();
    const id = bi.dataset.so; const a = b.dataset.s;
    if (a === 'open') { openWorkspace('meta', id); return; }
    await office.socialUpdate({ id, patch: { status: a === 'ok' ? 'approved' : a === 'pub' ? 'published' : 'rejected' } });
    toast(a === 'ok' ? '✅ جاهز تنشره من ميتا' : a === 'pub' ? '🎉 اتسجل إنه اتنشر' : 'اتلغى');
    await reload();
  })));
  el.querySelectorAll('.bi[data-char]').forEach((bi) => bi.addEventListener('click', () => openChar(bi.dataset.char)));
}
// متوافق مع الكود القديم: اللوحة بقت ثابتة
function toggleBoard() { renderBoard(); }
`````

### `renderer/views/calendar.js` (complete, 434 lines)

`````js
/* global office, S, $, esc, md, byId, toast, reload, openModal, closeModal, renderDrawer, renderChips, speedPicker, speedOf, startMeetingFromEvent, selected, tab */
// ===== 📅 الكالندر الموحد: المواعيد + التاسكات بمواعيد تسليمها + التاسكات المتكررة =====
// الكالندر هو المكان الوحيد للتاسكات. شهر / أسبوع / أجندة، وفلاتر، وإنشاء وتعديل وموافقة من نفس الشاشة.

const EVK = { meeting: '🪑 اجتماع', visit: '📍 معاينة', deadline: '⏰ تسليم', call: '📞 مكالمة', post: '📣 نشر', other: '📌 حاجة تانية' };
const STATUS_X = { scheduled: '🔁 متجدول', proposed: '💡 مقترح', rejected: 'اترفض' };
const TASK_FROM = { manual: '✍️ منك', chat: '💬 من الشات (#تاسك)', meeting: '🪑 من اجتماع', boussy: '🤖 بوسي وزعته', schedule: '⏰ شغل مجدول' };
const REC_TYPES = [['none', 'مرة واحدة'], ['daily', 'كل يوم'], ['weekdays', 'الحد للخميس'], ['weekly', 'أيام معينة في الأسبوع'], ['monthly', 'كل شهر']];
const CF_DAYS = [[6, 'سبت'], [0, 'حد'], [1, 'اتنين'], [2, 'تلات'], [3, 'أربع'], [4, 'خميس'], [5, 'جمعة']];
const CAL_FILTERS = [['all', 'الكل'], ['tasks', 'تاسكات'], ['rec', 'متكرر'], ['events', 'مواعيد'], ['review', 'مستني مراجعتك']];
const CAL = { view: 'month', filter: 'all', cursor: null, sel: null, form: null, focus: null };
const dayKey = (t) => { const d = new Date(t); return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`; };
const isTplT = (t) => !!t?.recurrence?.type;
const pad2 = (n) => String(n).padStart(2, '0');
const isoDate = (t) => { const d = new Date(t); return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`; };
const isoTime = (t) => { const d = new Date(t); return `${pad2(d.getHours())}:${pad2(d.getMinutes())}`; };
const hm = (t) => new Date(t).toLocaleTimeString('ar-EG', { hour: 'numeric', minute: '2-digit' });
const dayLong = (t) => new Date(t).toLocaleDateString('ar-EG', { weekday: 'long', day: 'numeric', month: 'long' });
const statusOf = (s) => (typeof STATUS !== 'undefined' && STATUS[s]) || STATUS_X[s] || s;

function calPendingCount() {
  if (!S) return 0;
  return (S.tasks || []).filter((t) => (!isTplT(t) && t.status === 'review') || (isTplT(t) && t.status === 'proposed')).length
    + (S.events || []).filter((e) => e.status === 'proposed' && e.at > Date.now() - 864e5).length;
}
function calIsOpen() { return !$('#modal').hidden && !!$('#calRoot'); }
function recLabelOf(t) {
  if (t.recLabel) return t.recLabel;
  const r = t.recurrence; if (!r) return '';
  return `${REC_TYPES.find(([k]) => k === r.type)?.[1] || ''} ${r.time || ''}`;
}

// --- العناصر في فترة ---
async function calItems(from, to) {
  const out = [];
  for (const e of S.events || []) {
    if (e.status === 'rejected' || e.at < from || e.at >= to) continue;
    out.push({ type: 'event', at: e.at, title: e.title, ev: e, review: e.status === 'proposed' });
  }
  for (const t of S.tasks || []) {
    if (isTplT(t)) continue;
    const at = t.dueAt || (['running', 'review', 'queued', 'error'].includes(t.status) ? t.createdAt : null);
    if (!at || at < from || at >= to) continue;
    out.push({ type: 'task', at, title: t.title, task: t, review: t.status === 'review' || t.status === 'error', noDue: !t.dueAt });
  }
  let occ = [];
  try { occ = await office.calRange({ from, to }); } catch { /* ignore */ }
  for (const o of occ) {
    const t = (S.tasks || []).find((x) => x.id === o.taskId);
    if (t) out.push({ type: 'rec', at: o.at, title: t.title, task: t, review: t.status === 'proposed' });
  }
  return out.sort((a, b) => a.at - b.at);
}
function calPass(it, f = CAL.filter) {
  if (f === 'all') return true;
  if (f === 'tasks') return it.type === 'task';
  if (f === 'rec') return it.type === 'rec';
  if (f === 'events') return it.type === 'event';
  if (f === 'review') return it.review;
  return true;
}
function chipHtml(it, withTime = true) {
  const t = it.task;
  const cls = it.type === 'event' ? `ev ${it.ev.kind} ${it.ev.status}` : it.type === 'rec' ? `rec ${t.status}` : `tk ${t.status}${t.dueAt && t.dueAt < Date.now() && !['approved', 'review'].includes(t.status) ? ' late' : ''}`;
  const icon = it.type === 'event' ? (EVK[it.ev.kind] || '📌').split(' ')[0] : it.type === 'rec' ? '🔁' : t.status === 'approved' ? '✅' : t.status === 'review' ? '👀' : '📌';
  const who = t ? `${byId(t.charId)?.name || ''}: ` : '';
  const data = it.type === 'event' ? `data-cev="${it.ev.id}"` : `data-ctask="${t.id}"`;
  return `<span class="ce ${cls}" ${data} title="${esc(who + it.title)}">${withTime && !it.noDue ? `${hm(it.at)} ` : ''}${icon} ${esc(who)}${esc(it.title)}</span>`;
}

// --- الشاشة ---
async function openCalendar(opts = {}) {
  if (typeof opts === 'number') opts = { day: opts };
  if (opts.filter) CAL.filter = opts.filter;
  if (opts.view) CAL.view = opts.view;
  if (opts.day) { CAL.sel = opts.day; CAL.cursor = new Date(opts.day); }
  if (opts.form !== undefined) CAL.form = opts.form;
  if (opts.focus !== undefined) CAL.focus = opts.focus;
  const now = new Date();
  CAL.cursor = CAL.cursor || new Date(now);
  const c = new Date(CAL.cursor);
  let from; let to; let title;
  if (CAL.view === 'month') {
    from = new Date(c.getFullYear(), c.getMonth(), 1).getTime(); to = new Date(c.getFullYear(), c.getMonth() + 1, 1).getTime();
    title = new Date(from).toLocaleDateString('ar-EG', { month: 'long', year: 'numeric' });
  } else if (CAL.view === 'week') {
    const s = new Date(c); s.setHours(0, 0, 0, 0); s.setDate(s.getDate() - ((s.getDay() + 1) % 7)); // السبت أول الأسبوع
    from = s.getTime(); to = from + 7 * 864e5;
    title = `${new Date(from).toLocaleDateString('ar-EG', { day: 'numeric', month: 'short' })} – ${new Date(to - 1).toLocaleDateString('ar-EG', { day: 'numeric', month: 'short' })}`;
  } else {
    const s = new Date(c); s.setHours(0, 0, 0, 0); from = s.getTime() - (CAL.filter === 'review' ? 60 * 864e5 : 0); to = s.getTime() + 30 * 864e5;
    title = `من ${new Date(s).toLocaleDateString('ar-EG', { day: 'numeric', month: 'short' })} لـ ٣٠ يوم`;
  }
  const all = await calItems(Math.min(from, Date.now() - 60 * 864e5), Math.max(to, Date.now() + 30 * 864e5));
  const inRange = all.filter((it) => it.at >= from && it.at < to);
  const items = inRange.filter((it) => calPass(it));
  const counts = Object.fromEntries(CAL_FILTERS.map(([k]) => [k, (k === 'review' ? all : inRange).filter((it) => calPass(it, k)).length]));
  // اللي مستني مراجعتك من غير ميعاد في الفترة: نعرضه برضه
  const reviewOnly = CAL.filter === 'review' ? (S.tasks || []).filter((t) => (!isTplT(t) && (t.status === 'review' || t.status === 'error')) || (isTplT(t) && t.status === 'proposed')) : [];

  let body = '';
  if (CAL.view === 'month') {
    const first = new Date(from); const startDow = (first.getDay() + 1) % 7;
    const days = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate();
    const cells = [];
    for (let i = 0; i < startDow; i++) cells.push('<div class="cd empty"></div>');
    for (let d = 1; d <= days; d++) {
      const t = new Date(first.getFullYear(), first.getMonth(), d).getTime();
      const all1 = items.filter((it) => dayKey(it.at) === dayKey(t));
      // المتكرر بيتجمع في سطر واحد علشان الشهر ما يتزحمش (إلا في فلتر "متكرر")
      const rec = CAL.filter === 'rec' ? [] : all1.filter((it) => it.type === 'rec');
      const list = all1.filter((it) => !rec.includes(it));
      cells.push(`<div class="cd ${dayKey(t) === dayKey(now) ? 'today' : ''} ${CAL.sel && dayKey(CAL.sel) === dayKey(t) ? 'sel' : ''} ${new Date(t).getDay() === 5 ? 'fri' : ''}" data-day="${t}"><b>${d}</b>${list.slice(0, 3).map((it) => chipHtml(it)).join('')}${list.length > 3 ? `<span class="more">+${list.length - 3}</span>` : ''}${rec.length ? `<span class="ce rec sum">🔁 ${rec.length === 1 ? `${hm(rec[0].at)} ${esc(rec[0].title)}` : `${rec.length} متكرر`}</span>` : ''}</div>`);
    }
    body = `<div class="cal-grid">${['سبت', 'حد', 'اتنين', 'تلات', 'أربع', 'خميس', 'جمعة'].map((d) => `<div class="cdn">${d}</div>`).join('')}${cells.join('')}</div>`;
  } else if (CAL.view === 'week') {
    const cols = [];
    for (let i = 0; i < 7; i++) {
      const t = from + i * 864e5;
      const list = items.filter((it) => dayKey(it.at) === dayKey(t));
      cols.push(`<div class="wk-col ${dayKey(t) === dayKey(now) ? 'today' : ''} ${new Date(t).getDay() === 5 ? 'fri' : ''}" data-day="${t}"><div class="wk-h">${new Date(t).toLocaleDateString('ar-EG', { weekday: 'short', day: 'numeric' })}</div>${list.map((it) => chipHtml(it)).join('') || '<small class="muted">—</small>'}</div>`);
    }
    body = `<div class="wk-grid">${cols.join('')}</div>`;
  } else {
    const byDay = new Map();
    for (const it of items) { const k = dayKey(it.at); if (!byDay.has(k)) byDay.set(k, []); byDay.get(k).push(it); }
    body = `<div class="agenda">${[...byDay.values()].map((list) => `<div class="ag-day"><h4>${dayLong(list[0].at)}</h4>${list.map((it) => `<div class="ag-row">${chipHtml(it)}${it.task ? ` <small class="muted">${statusOf(it.task.status)}</small>` : it.ev?.status === 'proposed' ? ' <small class="muted">مقترح</small>' : ''}</div>`).join('')}</div>`).join('') || '<div class="empty">مفيش حاجة في الفترة دي.</div>'}</div>`;
  }

  // تفاصيل اليوم المختار أو التاسك المفتوح أو الفورم
  let side = '';
  if (CAL.form) side = calFormHtml(CAL.form);
  else if (CAL.focus) side = calFocusHtml(CAL.focus);
  else if (CAL.filter === 'review') side = `<h3 class="sec">👀 مستني مراجعتك (${reviewOnly.length})</h3>${reviewOnly.map((t) => taskCard(t, true)).join('') || '<div class="empty">مفيش حاجة مستنية رأيك 👌</div>'}`;
  else if (CAL.sel) {
    const list = all.filter((it) => dayKey(it.at) === dayKey(CAL.sel) && calPass(it));
    side = `<h3 class="sec">${dayLong(CAL.sel)} <button class="btn small ghost" id="cNewDay">➕ حاجة في اليوم ده</button></h3>${list.map((it) => (it.type === 'event' ? eventCard(it.ev) : taskCard(it.task, true, it.type === 'rec' ? it.at : null))).join('') || '<div class="empty">فاضي.</div>'}`;
  }

  openModal(`<div id="calRoot">
    <div class="cal-top"><h2>📅 الكالندر</h2>
      <div class="seg">${[['month', 'شهر'], ['week', 'أسبوع'], ['agenda', 'أجندة']].map(([k, l]) => `<button data-v="${k}" class="${CAL.view === k ? 'on' : ''}">${l}</button>`).join('')}</div>
      <span class="spacer"></span><button class="btn primary small" id="cNewTask">➕ تاسك</button><button class="btn small ghost" id="cNewEv">➕ ميعاد</button></div>
    <div class="cal-head"><button class="btn ghost small" id="cPrev">→</button><b>${title}</b><button class="btn ghost small" id="cNext">←</button><button class="btn ghost small" id="cToday">النهارده</button></div>
    <div class="pills">${CAL_FILTERS.map(([k, l]) => `<button data-f="${k}" class="${CAL.filter === k ? 'on' : ''} ${k === 'review' && counts[k] ? 'hot' : ''}">${l} <small>${counts[k]}</small></button>`).join('')}</div>
    ${body}
    <div id="calSide">${side}</div></div>`);
  $('#modal .modal-card').classList.add('wide');
  const root = $('#calRoot');
  const step = (dir) => {
    const d = new Date(CAL.cursor);
    if (CAL.view === 'month') d.setMonth(d.getMonth() + dir, 1); else d.setDate(d.getDate() + dir * (CAL.view === 'week' ? 7 : 30));
    CAL.cursor = d; openCalendar();
  };
  $('#cPrev').onclick = () => step(-1);
  $('#cNext').onclick = () => step(1);
  $('#cToday').onclick = () => { CAL.cursor = new Date(); CAL.sel = Date.now(); openCalendar(); };
  root.querySelectorAll('[data-v]').forEach((b) => b.addEventListener('click', () => { CAL.view = b.dataset.v; openCalendar(); }));
  root.querySelectorAll('.pills [data-f]').forEach((b) => b.addEventListener('click', () => { CAL.filter = b.dataset.f; CAL.focus = null; CAL.form = null; openCalendar(); }));
  root.querySelectorAll('[data-day]').forEach((cell) => cell.addEventListener('click', (e) => { if (e.target.closest('[data-ctask],[data-cev]')) return; CAL.sel = Number(cell.dataset.day); CAL.focus = null; CAL.form = null; openCalendar(); }));
  root.querySelectorAll('[data-ctask]').forEach((x) => x.addEventListener('click', (e) => { e.stopPropagation(); CAL.focus = x.dataset.ctask; CAL.form = null; openCalendar(); }));
  root.querySelectorAll('[data-cev]').forEach((x) => x.addEventListener('click', (e) => { e.stopPropagation(); const ev = S.events.find((y) => y.id === x.dataset.cev); if (ev) { CAL.sel = ev.at; CAL.focus = null; CAL.form = null; openCalendar(); } }));
  $('#cNewTask').onclick = () => { CAL.form = { kind: 'task', at: CAL.sel }; CAL.focus = null; openCalendar(); };
  $('#cNewEv').onclick = () => { CAL.form = { kind: 'event', at: CAL.sel }; CAL.focus = null; openCalendar(); };
  $('#cNewDay')?.addEventListener('click', () => { CAL.form = { kind: 'task', at: CAL.sel }; openCalendar(); });
  wireTaskButtons(root, () => openCalendar());
  wireEventButtons(root);
  if (CAL.form) wireCalForm(CAL.form);
  if (CAL.focus) { $('#cfEdit')?.addEventListener('click', () => { CAL.form = { kind: 'task', id: CAL.focus }; openCalendar(); }); $('#cfBack')?.addEventListener('click', () => { CAL.focus = null; openCalendar(); }); }
  if (CAL.form || CAL.focus) $('#calSide')?.scrollIntoView({ block: 'start' });
}
// افتح تاسك معين (من لوحة الشغل أو درج الموظف)
function calOpenTask(id, edit = false) {
  const t = (S.tasks || []).find((x) => x.id === id);
  if (!t) { openCalendar({ filter: 'review' }); return; }
  CAL.focus = edit ? null : id;
  CAL.form = edit ? { kind: 'task', id } : null;
  if (t.dueAt) { CAL.cursor = new Date(t.dueAt); CAL.sel = t.dueAt; }
  openCalendar();
}
function calFocusHtml(id) {
  const t = (S.tasks || []).find((x) => x.id === id);
  if (!t) return '';
  return `<h3 class="sec">📌 التاسك <button class="btn small ghost" id="cfEdit">✏️ تعديل الميعاد والتكرار</button><button class="btn small ghost" id="cfBack">رجوع</button></h3>${taskCard(t, true)}`;
}

function eventCard(e) {
  return `<div class="card ev" data-ev="${e.id}"><div><b>${EVK[e.kind] || ''}</b> ${esc(e.title)} ${e.status === 'proposed' ? '<span class="st review">مقترح</span>' : ''}<div class="meta">${new Date(e.at).toLocaleString('ar-EG', { weekday: 'long', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}${e.members.length ? ` · ${e.members.map((x) => esc(byId(x)?.name || x)).join('، ')}` : ''}${e.by !== 'islam' ? ` · اقترحه ${esc(byId(e.by)?.name || e.by)}` : ''}</div>${e.notes ? `<div class="hint">${esc(e.notes)}</div>` : ''}</div>
    <div class="btns">${e.status === 'proposed' ? '<button class="btn ok small" data-e="ok">✅ موافق</button><button class="btn ghost small" data-e="no">رفض</button>' : ''}${e.kind === 'meeting' ? '<button class="btn small" data-e="meet">🪑 ابدأ الاجتماع</button>' : ''}<button class="btn ghost small" data-e="del">مسح</button></div></div>`;
}
function wireEventButtons(root) {
  root.querySelectorAll('[data-ev]').forEach((card) => card.querySelectorAll('[data-e]').forEach((b) => b.addEventListener('click', async () => {
    const id = card.dataset.ev; const a = b.dataset.e;
    if (a === 'ok') await office.updateEvent({ id, status: 'ok' });
    if (a === 'no') await office.updateEvent({ id, status: 'rejected' });
    if (a === 'del') await office.removeEvent(id);
    if (a === 'meet') { const e = S.events.find((x) => x.id === id); closeModal(); startMeetingFromEvent(e); return; }
    await reload(); openCalendar();
  })));
}

// --- فورم تاسك / ميعاد ---
const KIRO_STORY = { charId: 'kiro', title: 'فيديوهات ستوري النهارده', recurrence: { type: 'daily', time: '10:00' }, action: 'remind', notifyTelegram: true, telegramPrompt: 'صباح الخير يا باشمهندس ☀️ ابعتلي هنا فيديوهات أو صور النهارده من المواقع علشان أجهز ستوري إنستجرام 🎬\n(ابعتها رد على الرسالة دي، وأنا هكتب الكابشن وأحطها في طابور ميتا)' };
function calFormHtml(f) {
  if (f.kind === 'event') {
    const d = f.at ? new Date(f.at) : new Date();
    return `<div class="card cal-form-card"><h4>➕ ميعاد جديد</h4>
      <div class="cal-form"><input id="eTitle" placeholder="العنوان، مثلاً: اجتماع ماركتينج، أو معاينة شقة أحمد" value="${esc(f.title || '')}"><select id="eKind">${Object.entries(EVK).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select>
      <input id="eDate" type="date" value="${isoDate(d)}"><input id="eTime" type="time" value="11:00"></div>
      <div class="cal-people" id="ePeople">${S.characters.map((c) => `<label><input type="checkbox" value="${c.id}">${esc(c.name)}</label>`).join('')}</div>
      <div class="btns"><span class="hint">الاجتماع بيفكّرك قبلها بنص ساعة، وفي ميعاده يفتحلك أوضة الاجتماعات بالحاضرين.</span><span class="spacer"></span><button class="btn ghost" id="cfCancel">إلغاء</button><button class="btn primary" id="eAdd">حط في الكالندر</button></div></div>`;
  }
  const t = f.id ? (S.tasks || []).find((x) => x.id === f.id) || {} : { ...(f.preset || {}) };
  const r = t.recurrence || { type: 'none', time: '10:00' };
  const due = t.dueAt || (f.at ? new Date(new Date(f.at).setHours(17, 0, 0, 0)).getTime() : null);
  const real = S.characters.filter((c) => c.real);
  const days = r.daysOfWeek || [];
  return `<div class="card cal-form-card"><h4>${f.id ? '✏️ تعديل التاسك' : '➕ تاسك جديد'}</h4>
    ${f.id ? '' : '<div class="btns" style="margin:0 0 8px"><button class="btn small ghost" id="cfKiro">🎬 قالب: كيرو يطلب فيديوهات الستوري كل يوم الصبح</button></div>'}
    <div class="cf-grid">
      <label class="field"><span>لمين؟</span><select id="cfWho">${real.map((c) => `<option value="${c.id}" ${c.id === (t.charId || f.charId || 'kiro') ? 'selected' : ''}>${esc(c.name)} · ${esc(c.title.split('،')[0])}</option>`).join('')}</select></label>
      <label class="field"><span>العنوان</span><input id="cfTitle" value="${esc(t.title || '')}" placeholder="مثلاً: بوست افتتاح مشروع التجمع" /></label>
    </div>
    <label class="field"><span>التفاصيل والمطلوب بالظبط</span><textarea id="cfDetails" rows="3">${esc(t.details || '')}</textarea></label>
    <div class="cf-grid3">
      <label class="field"><span>بيتكرر؟</span><select id="cfRec">${REC_TYPES.map(([k, l]) => `<option value="${k}" ${r.type === k ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
      <label class="field cf-once"><span>ميعاد التسليم</span><input id="cfDue" type="datetime-local" value="${due ? `${isoDate(due)}T${isoTime(due)}` : ''}" /></label>
      <label class="field cf-rec"><span>الساعة</span><input id="cfTime" type="time" value="${esc(r.time || '10:00')}" /></label>
      <label class="field cf-month"><span>يوم كام في الشهر</span><input id="cfDom" type="number" min="1" max="28" value="${r.dayOfMonth || new Date().getDate()}" /></label>
    </div>
    <div class="cf-days cf-week">${CF_DAYS.map(([d, l]) => `<label class="${d === 5 ? 'fri' : ''}"><input type="checkbox" value="${d}" ${days.includes(d) ? 'checked' : ''}>${l}</label>`).join('')}</div>
    <label class="chip cf-rec"><input type="checkbox" id="cfFri" ${r.includeFriday ? 'checked' : ''}> يشتغل يوم الجمعة كمان</label>
    <div class="cf-rec"><label class="field"><span>في الميعاد يعمل إيه؟</span><select id="cfAction">
      <option value="run" ${(t.action || 'run') === 'run' ? 'selected' : ''}>الموظف يعمل التاسك ويستنى مراجعتك</option>
      <option value="remind" ${t.action === 'remind' ? 'selected' : ''}>يبعتلك رسالة تذكير بس</option>
      <option value="both" ${t.action === 'both' ? 'selected' : ''}>الاتنين: رسالة + يعمل التاسك</option></select></label></div>
    <label class="chip"><input type="checkbox" id="cfTg" ${t.notifyTelegram ? 'checked' : ''}> 📲 ابعتلي على تليجرام من بوت الموظف (ولو مالوش بوت، من بوت بوسي)</label>
    <label class="field cf-tg"><span>رسالة التليجرام (تقدر تكتب {اليوم} أو {التاريخ})</span><textarea id="cfTgText" rows="3" placeholder="مثلاً: صباح الخير يا باشمهندس، ابعتلي فيديوهات النهارده للستوري">${esc(t.telegramPrompt || '')}</textarea></label>
    ${f.id ? '' : speedPicker('cfSpeed')}
    ${f.id ? '' : '<div class="chips" id="chips"></div>'}
    <div class="btns">${f.id ? '' : '<button class="btn ghost small" id="attach">📎 صورة أو PDF</button>'}
      ${f.id && isTplT(t) ? `<button class="btn ghost small" id="cfPause">${t.paused ? '▶️ شغّله تاني' : '⏸️ وقّفه مؤقتًا'}</button><button class="btn ghost small" id="cfFire">🧪 جرّبه دلوقتي</button>` : ''}
      ${f.id ? '<button class="btn ghost small" id="cfDel">مسح</button>' : ''}
      <span class="spacer"></span><button class="btn ghost" id="cfCancel">إلغاء</button><button class="btn primary" id="cfSave">${f.id ? 'حفظ' : 'حط في الكالندر'}</button></div></div>`;
}
function wireCalForm(f) {
  $('#cfCancel')?.addEventListener('click', () => { CAL.form = null; openCalendar(); });
  if (f.kind === 'event') {
    $('#eAdd').onclick = async () => {
      const title = $('#eTitle').value.trim();
      if (!title) { toast('اكتب عنوان للميعاد'); return; }
      const at = `${$('#eDate').value}T${$('#eTime').value || '11:00'}`;
      const members = [...document.querySelectorAll('#ePeople input:checked')].map((b) => b.value);
      const r = await office.addEvent({ title, at, kind: $('#eKind').value, members, meetingKind: members.length === 1 ? 'one' : 'team' });
      if (!r.ok) { toast(r.error); return; }
      CAL.form = null; CAL.sel = r.ev.at; await reload(); openCalendar(); toast('📅 اتحط في الكالندر');
    };
    return;
  }
  const sync = () => {
    const k = $('#cfRec').value;
    document.querySelectorAll('.cf-rec').forEach((x) => { x.hidden = k === 'none'; });
    document.querySelectorAll('.cf-once').forEach((x) => { x.hidden = k !== 'none'; });
    document.querySelectorAll('.cf-week').forEach((x) => { x.hidden = k !== 'weekly'; });
    document.querySelectorAll('.cf-month').forEach((x) => { x.hidden = k !== 'monthly'; });
    $('.cf-tg').hidden = !$('#cfTg').checked && $('#cfAction').value === 'run';
  };
  $('#cfRec').addEventListener('change', sync); $('#cfTg').addEventListener('change', sync); $('#cfAction').addEventListener('change', sync);
  sync();
  if (!f.id) { pendingFilesReset(); renderChips(); $('#attach')?.addEventListener('click', async () => { pendingFilesAdd(await office.pickFiles()); renderChips(); }); }
  $('#cfKiro')?.addEventListener('click', () => { CAL.form = { kind: 'task', preset: KIRO_STORY }; openCalendar(); });
  const read = () => {
    const type = $('#cfRec').value;
    const p = {
      charId: $('#cfWho').value, title: $('#cfTitle').value.trim(), details: $('#cfDetails').value.trim(),
      notifyTelegram: $('#cfTg').checked, telegramPrompt: $('#cfTgText').value.trim(),
    };
    if (type === 'none') { p.recurrence = null; p.dueAt = $('#cfDue').value ? new Date($('#cfDue').value).getTime() : null; }
    else {
      p.recurrence = { type, time: $('#cfTime').value || '10:00', includeFriday: $('#cfFri').checked, daysOfWeek: [...document.querySelectorAll('.cf-days input:checked')].map((x) => Number(x.value)), dayOfMonth: Number($('#cfDom').value) || 1 };
      p.action = $('#cfAction').value;
      if (type === 'weekly' && !p.recurrence.daysOfWeek.length) return { err: 'اختار يوم واحد على الأقل' };
    }
    if (!p.title) return { err: 'اكتب عنوان للتاسك' };
    if (type === 'none' && !p.dueAt) return { err: 'حط ميعاد تسليم (أو خليه متكرر)' };
    return p;
  };
  $('#cfSave').onclick = async () => {
    const p = read(); if (p.err) { toast(p.err); return; }
    if (f.id) { const r = await office.updateTask({ id: f.id, ...p }); if (!r.ok) { toast(r.error); return; } toast('اتحفظ ✅'); }
    else {
      await office.createTask({ ...p, files: pendingFilesTake(), speed: speedOf('cfSpeed') });
      toast(p.recurrence ? '🔁 اتجدول في الكالندر' : '📌 التاسك نزل وبدأ');
    }
    CAL.form = null; await reload(); openCalendar();
  };
  $('#cfDel')?.addEventListener('click', async () => {
    if ($('#cfDel').dataset.sure !== '1') { $('#cfDel').dataset.sure = '1'; $('#cfDel').textContent = 'متأكد؟ دوس تاني'; return; }
    await office.deleteTask(f.id); CAL.form = null; await reload(); openCalendar();
  });
  $('#cfPause')?.addEventListener('click', async () => { const t = S.tasks.find((x) => x.id === f.id); await office.updateTask({ id: f.id, paused: !t?.paused }); await reload(); openCalendar(); });
  $('#cfFire')?.addEventListener('click', async () => { await office.fireTaskNow(f.id); toast('اتنفذ دلوقتي ✅ بص على تليجرام أو التاسكات'); await reload(); });
}
// المرفقات (pendingFiles متعرّفة في app.js)
function pendingFilesReset() { pendingFiles = []; } // eslint-disable-line no-global-assign
function pendingFilesAdd(list) { pendingFiles.push(...list); }
function pendingFilesTake() { const f = pendingFiles; pendingFiles = []; return f; } // eslint-disable-line no-global-assign

// --- كارت التاسك (في الكالندر ولوحة الموظف) ---
function taskCard(t, withOwner = false, occAt = null) {
  const c = byId(t.charId);
  const tpl = isTplT(t);
  const when = new Date(t.createdAt).toLocaleString('ar-EG', { weekday: 'short', hour: '2-digit', minute: '2-digit' });
  const late = !tpl && t.dueAt && t.dueAt < Date.now() && !['approved', 'review'].includes(t.status);
  const tags = [
    tpl ? `<span class="tag rec">🔁 ${esc(recLabelOf(t))}</span>` : '',
    tpl && t.nextAt && t.status === 'scheduled' && !t.paused ? `<span class="tag">الجاي: ${new Date(t.nextAt).toLocaleString('ar-EG', { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}</span>` : '',
    tpl && t.paused ? '<span class="tag">⏸️ واقف</span>' : '',
    occAt ? `<span class="tag">${hm(occAt)}</span>` : '',
    !tpl && t.dueAt ? `<span class="tag ${late ? 'late' : ''}">⏰ ${new Date(t.dueAt).toLocaleString('ar-EG', { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}${late ? ' (عدّى)' : ''}</span>` : '',
    t.notifyTelegram ? '<span class="tag">📲 تليجرام</span>' : '',
  ].join('');
  return `
    <div class="card task" data-task="${t.id}">
      <h4>${withOwner ? `${esc(c?.name)}: ` : ''}${esc(t.title)} <span class="st ${t.status}">${statusOf(t.status)}</span></h4>
      ${tags ? `<div class="tags">${tags}</div>` : ''}
      <div class="meta">${TASK_FROM[t.from] || (t.by === 'boussy' ? '🤖 من بوسي' : '✍️ منك')} · ${when}${t.files?.length ? ` · 📎 ${t.files.length}` : ''}${t.feedback?.length ? ` · ملاحظات: ${t.feedback.length}` : ''}</div>
      ${t.details ? `<div class="hint" style="margin-top:4px">${esc(t.details).replace(/\n/g, '<br/>')}</div>` : ''}
      ${tpl && t.telegramPrompt ? `<div class="hint">📲 «${esc(t.telegramPrompt.slice(0, 160))}»</div>` : ''}
      ${t.status === 'error' ? `<div class="msg err" style="margin-top:6px">${esc(t.error || '')}</div>` : ''}
      ${t.result ? `<div class="result">${md(t.result)}</div>` : ''}
      <div class="btns">
        ${tpl && t.status === 'proposed' ? '<button class="btn ok small" data-act="schedOk">✅ موافق على التكرار</button><button class="btn ghost small" data-act="schedNo">رفض</button>' : ''}
        ${t.status === 'review' ? '<button class="btn ok small" data-act="approve">موافق ✅</button><button class="btn ghost small" data-act="feedback">عندي ملاحظات</button>' : ''}
        ${t.status === 'error' ? '<button class="btn ghost small" data-act="retry">إعادة</button>' : ''}
        ${t.status === 'queued' ? '<button class="btn ghost small" data-act="runnow">▶️ شغّلها دلوقتي</button>' : ''}
        ${t.result ? '<button class="btn ghost small" data-act="copy">نسخ النتيجة</button>' : ''}
        <button class="btn ghost small" data-act="edit">✏️ الميعاد</button>
        ${t.status !== 'running' ? '<button class="btn ghost small" data-act="delete">مسح</button>' : ''}
      </div>
    </div>`;
}

function wireTaskButtons(root, after) {
  root.querySelectorAll('.card[data-task]').forEach((card) => {
    const id = card.dataset.task;
    card.querySelectorAll('[data-act]').forEach((b) => b.addEventListener('click', async () => {
      const act = b.dataset.act;
      if (act === 'edit') { calOpenTask(id, true); return; }
      if (act === 'approve') await office.approveTask(id);
      if (act === 'schedOk' || act === 'schedNo') await office.scheduleTask({ id, ok: act === 'schedOk' });
      if (act === 'retry') await office.retryTask(id);
      if (act === 'runnow') await office.runTaskNow(id);
      if (act === 'delete') {
        if (b.dataset.sure !== '1') { b.dataset.sure = '1'; b.textContent = 'متأكد؟'; return; }
        await office.deleteTask(id);
      }
      if (act === 'copy') {
        const t = S.tasks.find((x) => x.id === id);
        await navigator.clipboard.writeText(t?.result || '');
        toast('اتنسخت ✅');
        return;
      }
      if (act === 'feedback') {
        const box = document.createElement('div');
        box.innerHTML = `<textarea rows="3" style="width:100%;margin-top:8px;border:1px solid var(--line);border-radius:10px;padding:8px;background:var(--card);color:var(--ink)" placeholder="اكتب ملاحظاتك وهو هيعدّل..."></textarea>
          <div class="btns"><button class="btn primary small">ابعت الملاحظات</button></div>`;
        card.appendChild(box);
        const ta = box.querySelector('textarea');
        ta.focus();
        box.querySelector('button').addEventListener('click', async () => {
          if (!ta.value.trim()) return;
          await office.feedbackTask({ id, text: ta.value.trim() });
          await reload(); after();
        });
        b.disabled = true;
        return;
      }
      await reload(); after();
    }));
  });
}

// --- تاب التاسكات في درج الموظف: نفس تاسكات الكالندر بتاعته ---
function tasksLabel(id) {
  const open = S.tasks.filter((t) => t.charId === id && (t.status === 'running' || t.status === 'review' || t.status === 'proposed')).length;
  return `📋 التاسكات${open ? ` <span class="tcount">${open}</span>` : ''}`;
}
let paneTaskFilter = 'open';
function paneTasks(c, pane) {
  const mine = S.tasks.filter((t) => t.charId === c.id && t.status !== 'rejected');
  const F = {
    open: ['📌 مفتوح', (t) => !isTplT(t) && ['running', 'review', 'queued', 'error'].includes(t.status)],
    due: ['⏰ بمواعيد', (t) => !isTplT(t) && t.dueAt && t.status !== 'approved'],
    rec: ['🔁 متكرر', (t) => isTplT(t)],
    review: ['🔔 مستني موافقتك', (t) => t.status === 'review' || t.status === 'proposed'],
    approved: ['✅ خلص', (t) => !isTplT(t) && t.status === 'approved'],
    all: ['الكل', () => true],
  };
  if (!F[paneTaskFilter]) paneTaskFilter = 'open';
  const sortKey = (t) => (isTplT(t) ? t.nextAt || 9e15 : t.dueAt || t.createdAt);
  const shown = mine.filter(F[paneTaskFilter][1]).sort((a, b) => (paneTaskFilter === 'approved' || paneTaskFilter === 'all' ? b.createdAt - a.createdAt : sortKey(a) - sortKey(b)));
  pane.innerHTML = `
    <div class="tfilters">${Object.entries(F).map(([k, [l, fn]]) => { const n = mine.filter(fn).length; return `<button data-tf="${k}" class="${k === paneTaskFilter ? 'cur' : ''}">${l} <small>${n}</small></button>`; }).join('')}
      <span class="spacer"></span><button class="btn primary small" id="tNewBtn">➕ تاسك في الكالندر</button></div>
    ${shown.length ? shown.map((t) => taskCard(t)).join('') : `<div class="empty">${mine.length ? 'مفيش تاسكات هنا.' : 'مفيش تاسكات لسه. كل التاسكات بقت في 📅 الكالندر: بميعاد تسليم أو متكررة. دوس "تاسك في الكالندر".'}</div>`}`;
  pane.querySelectorAll('[data-tf]').forEach((b) => b.addEventListener('click', () => { paneTaskFilter = b.dataset.tf; paneTasks(c, pane); }));
  $('#tNewBtn').addEventListener('click', () => openCalendar({ form: { kind: 'task', charId: c.id, preset: { charId: c.id } }, focus: null }));
  wireTaskButtons(pane, renderDrawer);
}
// متوافق مع الكود القديم
function openTasksModal() { openCalendar({ filter: 'review', view: 'agenda', form: null, focus: null }); }

// --- 🗂️ تقارير بوسي (جوه درج بوسي بدل زرار الشريط العلوي) ---
function paneReports(_c, pane) {
  const reports = [...(S.reports || [])].sort((a, b) => b.at - a.at);
  pane.innerHTML = `
    <p class="hint">بوسي بتكتب التقرير اليومي لوحدها بعد الساعة ${S.settings.workEnd}، وكل خميس تقرير الأسبوع. التقرير بينزل كمان في الشات هنا وعلى تليجرام بوسي.</p>
    <div class="btns" style="margin-bottom:12px"><button class="btn primary small" id="mkReport">اطلب تقرير النهارده</button><button class="btn small ghost" id="mkWeekly">🗓️ تقرير الأسبوع</button></div>
    ${reports.length ? reports.map((r) => `<div class="card ${r.weekly ? 'weekly' : ''}"><h4>${r.weekly ? '🗓️ التقرير الأسبوعي · ' : '📋 '}${esc(r.date)}</h4><div class="report">${md(r.text)}</div></div>`).join('') : '<div class="empty">لسه مفيش تقارير.</div>'}`;
  $('#mkReport').addEventListener('click', async (e) => {
    e.target.disabled = true; e.target.textContent = 'بوسي بتكتب...';
    const r = await office.makeReport();
    if (!r.ok) toast(r.error, 6000);
    await reload(); paneReports(_c, pane);
  });
  $('#mkWeekly').addEventListener('click', async (e) => {
    e.target.disabled = true; e.target.textContent = 'بتكتب تقرير الأسبوع...';
    const r = await office.makeWeekly();
    if (!r.ok) toast(r.error, 6000);
    await reload(); paneReports(_c, pane);
  });
}
`````

### `renderer/views/workspace.js` (complete, 257 lines)

`````js
/* global office, S, $, esc, byId, face, toast, reload, closeDrawer, toggleMic, renderBoard */
// ===== الشاشة المقسومة: 📱 واتساب أو 📸 Meta Business Suite (ثلثين) + لوحة الموظف (ثلث) =====
// الصفحة نفسها (واتساب ويب / ميتا) بتترسم من البرنامج الأساسي فوق المستطيل .ws-slot بنفس الجلسة الدايمة.

const WS = { kind: null, focus: null, waWho: 'mohra', waTab: 'assist', chat: '', msgs: [], draft: '', busy: false, metaFilter: 'pending', ro: null, peekTimer: null };
const WS_TITLE = { wa: '📱 واتساب الشركة', meta: '📸 Meta Business Suite' };

function wsSlotBounds() {
  const r = $('#ws .ws-slot')?.getBoundingClientRect();
  return r ? { x: r.left, y: r.top, width: r.width, height: r.height } : null;
}
function wsPush() { const b = wsSlotBounds(); if (b && WS.kind) office.wsBounds(WS.kind, b); }
function wsCovered() { return !$('#modal').hidden || !$('#meeting').hidden; }

async function openWorkspace(kind = 'wa', focus = null) {
  if (kind !== 'wa' && kind !== 'meta') kind = 'wa';
  if (WS.kind && WS.kind !== kind) await office.wsDetach(WS.kind);
  WS.kind = kind; WS.focus = focus;
  closeDrawer();
  document.body.classList.add('ws-open');
  $('.stage-wrap').hidden = true;
  const el = $('#ws');
  el.hidden = false;
  el.className = `ws ws-${kind}`;
  el.innerHTML = `
    <div class="ws-main">
      <div class="ws-bar"><b>${WS_TITLE[kind]}</b>
        <span class="spacer"></span>
        <button class="btn small ghost" id="wsHome" title="الصفحة الرئيسية">🏠</button>
        <button class="btn small ghost" id="wsReload" title="تحديث الصفحة">🔄</button>
        <button class="btn small ghost" id="wsPop" title="افتحها في شباك لوحده">↗️</button>
        <button class="btn small" id="wsClose">⬅️ رجوع للمكتب</button></div>
      <div class="ws-slot"><div class="ws-loading">${kind === 'wa' ? 'بيفتح الواتساب... لو أول مرة اعمل سكان للـ QR من الموبايل.' : 'بيفتح Meta Business Suite... سجّل دخولك بنفسك أول مرة وهيفضل فاكرك.'}</div></div>
    </div>
    <aside class="ws-side" id="wsSide"></aside>`;
  $('#wsClose').onclick = closeWorkspace;
  $('#wsReload').onclick = () => office.wsReload(kind);
  $('#wsHome').onclick = () => office.wsHome(kind);
  $('#wsPop').onclick = async () => { await office.wsPopout(kind); closeWorkspace(true); };
  renderWsSide();
  await new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(ok)));
  await office.wsAttach({ kind, bounds: wsSlotBounds() });
  if (wsCovered()) office.wsVisible(kind, false);
  WS.ro?.disconnect();
  WS.ro = new ResizeObserver(wsPush);
  WS.ro.observe($('#ws .ws-slot'));
  if (kind === 'wa') wsPeek();
  clearInterval(WS.peekTimer);
  WS.peekTimer = kind === 'wa' ? setInterval(() => { if (WS.kind === 'wa' && WS.waTab === 'assist' && !WS.busy && !wsCovered()) wsPeek(true); }, 7000) : null;
}

async function closeWorkspace(already = false) {
  const k = WS.kind;
  WS.kind = null;
  clearInterval(WS.peekTimer);
  WS.ro?.disconnect();
  if (k && already !== true) await office.wsDetach(k);
  document.body.classList.remove('ws-open');
  $('#ws').hidden = true; $('#ws').innerHTML = '';
  $('.stage-wrap').hidden = false;
}

// لما شباك حوار أو أوضة الاجتماعات يفتح، الصفحة المتركبة لازم تستخبى (لأنها بتترسم فوق أي HTML)
(() => {
  const mo = new MutationObserver(() => { if (WS.kind) { office.wsVisible(WS.kind, !wsCovered()); if (!wsCovered()) wsPush(); } });
  for (const id of ['modal', 'meeting']) { const n = document.getElementById(id); if (n) mo.observe(n, { attributes: true, attributeFilter: ['hidden'] }); }
  window.addEventListener('resize', () => { if (WS.kind) wsPush(); });
})();

function renderWsSide() {
  if (WS.kind === 'wa') renderWaSide(); else if (WS.kind === 'meta') renderMetaSide();
}
function refreshSocialViews() {
  if (WS.kind === 'meta') renderMetaSide();
  if (typeof selected !== 'undefined' && selected === 'kiro' && typeof tab !== 'undefined' && tab === 'meta') { const p = $('#pane'); if (p) paneKiroMeta(byId('kiro'), p); }
}

// ===== 📱 لوحة مساعد الواتساب =====
async function wsPeek(quiet = false) {
  const r = await office.waPeek().catch(() => ({ ok: false }));
  if (!WS.kind || WS.kind !== 'wa') return;
  if (r.ok) {
    const changed = r.chat !== WS.chat;
    WS.chat = r.chat || ''; WS.msgs = r.messages || [];
    if (!quiet || changed) { const el = $('#waChatName'); if (el) el.textContent = WS.chat || 'افتح شات في الواتساب'; const m = $('#waLast'); if (m) m.innerHTML = waLastHtml(); }
  } else if (!quiet) { const el = $('#waChatName'); if (el) el.textContent = r.error || 'الواتساب لسه بيحمّل'; }
}
function waLastHtml() {
  const last = WS.msgs.slice(-3);
  return last.map((m) => `<div class="wa-l ${m.from === 'إحنا' ? 'me' : ''}"><b>${esc(m.from || '')}</b> ${esc((m.text || (m.image ? '📷 صورة' : '')).slice(0, 120))}</div>`).join('') || '<small class="muted">مفيش رسايل ظاهرة.</small>';
}
function waPending() {
  const out = (S.outbox || []).filter((o) => ['pending', 'error', 'scheduled'].includes(o.status));
  const fu = (S.followups || []).filter((f) => ['scheduled', 'queued'].includes(f.status));
  return { out, fu, n: out.filter((o) => o.status !== 'scheduled').length + fu.filter((f) => f.status === 'queued').length };
}
function renderWaSide() {
  const side = $('#wsSide'); if (!side) return;
  const P = waPending();
  const who = ['mohra', 'kiro'].map((id) => byId(id)).filter(Boolean);
  side.innerHTML = `
    <div class="ws-tabs"><button data-wt="assist" class="${WS.waTab === 'assist' ? 'on' : ''}">✍️ المساعد</button><button data-wt="fu" class="${WS.waTab === 'fu' ? 'on' : ''}">🔔 متابعات مهرة ${P.n ? `<b class="count">${P.n}</b>` : ''}</button></div>
    <div class="ws-body" id="wsBody"></div>`;
  side.querySelectorAll('[data-wt]').forEach((b) => b.addEventListener('click', () => { WS.waTab = b.dataset.wt; renderWaSide(); }));
  const body = $('#wsBody');
  if (WS.waTab === 'fu') { waFuPane(body, P); return; }
  body.innerHTML = `
    <div class="who-pick">${who.map((c) => `<button data-who="${c.id}" class="${WS.waWho === c.id ? 'on' : ''}"><img src="${face(c.id)}" alt=""><span>${esc(c.name)}</span></button>`).join('')}</div>
    <div class="wa-chat"><small class="muted">الشات المفتوح</small><div class="row"><b id="waChatName">${esc(WS.chat || '...')}</b><span class="spacer"></span><button class="btn small ghost" id="waPeekBtn" title="اقرا الشات تاني">🔄</button></div><div id="waLast">${waLastHtml()}</div></div>
    <label class="field"><span>عايز ${esc(byId(WS.waWho)?.name || '')} تقول إيه؟</span><textarea id="waIns" rows="3" placeholder="مثلًا: قوليله المعاينة بكرة الساعة ٥ ونطلب اللوكيشن"></textarea></label>
    <div class="btns"><button class="btn small ghost mic" id="waMic">🎤 اتكلم</button><span class="spacer"></span><button class="btn primary" id="waDraft">✍️ اكتب الرد</button></div>
    <div id="waOut" ${WS.draft ? '' : 'hidden'}>
      <label class="field"><span>الرد (عدّل براحتك)</span><textarea id="waText" rows="7">${esc(WS.draft)}</textarea></label>
      <small class="muted" id="waSign"></small>
      <div class="btns"><button class="btn ghost small" id="waAgain">🔄 صيغة تانية</button><span class="spacer"></span><button class="btn ok" id="waSend">✅ تمام ابعت</button></div>
      <div class="row wa-sched"><input id="waAt" type="datetime-local" /><button class="btn small ghost" id="waLater">🕒 جدولها</button></div>
    </div>
    <p class="hint">الرد بيتبعت في الشات المفتوح بإمضاء الموظف. مفيش حاجة بتطلع غير لما تدوس "تمام ابعت".</p>`;
  body.querySelectorAll('[data-who]').forEach((b) => b.addEventListener('click', () => { WS.waWho = b.dataset.who; renderWaSide(); }));
  $('#waPeekBtn').onclick = () => wsPeek();
  $('#waMic').onclick = () => toggleMic($('#waMic'), $('#waIns'));
  const at = new Date(Date.now() + 3600e3); at.setMinutes(0);
  $('#waAt').value = `${at.getFullYear()}-${String(at.getMonth() + 1).padStart(2, '0')}-${String(at.getDate()).padStart(2, '0')}T${String(at.getHours()).padStart(2, '0')}:00`;
  const draft = async (again = false) => {
    const ins = $('#waIns').value.trim();
    if (!ins) { toast('اكتب أو قول عايز تقول إيه'); return; }
    WS.busy = true;
    const b = $('#waDraft'); b.disabled = true; b.textContent = '⏳ بتكتب...';
    await wsPeek(true);
    const r = await office.waAssist({ charId: WS.waWho, chat: WS.chat, messages: WS.msgs, instruction: ins, previous: again ? $('#waText')?.value : '' });
    WS.busy = false;
    if (!$('#waDraft')) return;
    b.disabled = false; b.textContent = '✍️ اكتب الرد';
    if (!r.ok) { toast(r.error, 6000); return; }
    WS.draft = r.text;
    $('#waOut').hidden = false; $('#waText').value = r.text;
    $('#waSign').textContent = r.sign ? `هتتبعت بالإمضاء: ${r.sign}` : '';
  };
  $('#waDraft').onclick = () => draft(false);
  $('#waAgain').onclick = () => draft(true);
  $('#waText')?.addEventListener('input', (e) => { WS.draft = e.target.value; });
  $('#waSend').onclick = async () => {
    const text = $('#waText').value.trim();
    if (!text) return;
    if (!WS.chat) { toast('افتح الشات في الواتساب الأول'); return; }
    const b = $('#waSend'); b.disabled = true; b.textContent = '⏳ بتتبعت...';
    const r = await office.waComposeSend({ charId: WS.waWho, to: WS.chat, text });
    if (r.ok) { toast('اتبعتت ✅'); WS.draft = ''; $('#waIns').value = ''; renderWaSide(); wsPeek(); } else { b.disabled = false; b.textContent = '✅ تمام ابعت'; toast(`ما اتبعتتش: ${r.error || ''}`, 8000); }
    reload();
  };
  $('#waLater').onclick = async () => {
    const text = $('#waText').value.trim(); const when = $('#waAt').value;
    if (!text || !when || !WS.chat) { toast('محتاج الشات والرد والميعاد'); return; }
    const r = await office.waSchedule({ charId: WS.waWho, to: WS.chat, text, sendAt: new Date(when).getTime() });
    if (!r.ok) { toast(r.error); return; }
    toast(`🕒 هتتبعت لوحدها ${new Date(when).toLocaleString('ar-EG', { weekday: 'short', hour: 'numeric', minute: '2-digit' })}`, 6000);
    WS.draft = ''; renderWaSide(); reload();
  };
}
function waFuPane(body, P) {
  const name = (id) => byId(id)?.name || id;
  const tm = (t) => new Date(t).toLocaleString('ar-EG', { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
  body.innerHTML = `
    <h4 class="ws-h">📤 رسايل مستنية موافقتك</h4>
    ${P.out.filter((o) => o.status !== 'scheduled').map((o) => `<div class="ws-card" data-o="${o.id}"><div><b>${esc(name(o.charId))}</b> ← ${esc(o.chat || o.phone)}</div>${o.why ? `<small class="muted">${esc(o.why)}</small>` : ''}<textarea rows="3">${esc(o.text)}</textarea>${o.status === 'error' ? `<small class="err">⚠️ ${esc(o.error || '')}</small>` : ''}<div class="btns"><button class="btn ok small" data-oa="send">📤 ابعت</button><button class="btn ghost small" data-oa="no">إلغاء</button></div></div>`).join('') || '<p class="muted">مفيش.</p>'}
    <h4 class="ws-h">🕒 متجدول</h4>
    ${P.out.filter((o) => o.status === 'scheduled').map((o) => `<div class="ws-card" data-o="${o.id}"><div>${tm(o.sendAt)} · <b>${esc(o.chat || o.phone)}</b></div><small class="muted">${esc(o.text.slice(0, 100))}</small><div class="btns"><button class="btn small ghost" data-oa="now">ابعت دلوقتي</button><button class="btn ghost small" data-oa="no">إلغاء</button></div></div>`).join('') || '<p class="muted">مفيش.</p>'}
    <h4 class="ws-h">🔁 فولو اب مهرة</h4>
    ${P.fu.map((f) => `<div class="ws-card"><div>${tm(f.when)} · <b>${esc(f.chat || f.phone)}</b> ${f.status === 'queued' ? '<span class="st review">مستني موافقتك</span>' : ''}</div><small class="muted">${esc(f.text.slice(0, 110))}</small></div>`).join('') || '<p class="muted">مفيش فولو اب متجدول.</p>'}`;
  body.querySelectorAll('[data-o]').forEach((card) => card.querySelectorAll('[data-oa]').forEach((b) => b.addEventListener('click', async () => {
    const id = card.dataset.o; const a = b.dataset.oa;
    if (a === 'no') await office.rejectOutbox(id);
    if (a === 'now') { toast('بيتبعت...'); const r = await office.outboxNow(id); toast(r.ok ? '✅ اتبعتت' : `ما اتبعتتش: ${r.error}`, 6000); }
    if (a === 'send') { b.disabled = true; const r = await office.sendOutbox({ id, text: card.querySelector('textarea').value }); toast(r.scheduled ? '✅ اتجدولت' : r.ok ? '✅ اتبعتت' : `ما اتبعتتش: ${r.error}`, 6000); }
    await reload(); renderWaSide();
  })));
}

// ===== 📸 طابور كيرو بجنب Meta Business Suite =====
const SO_KIND = { post: '🖼️ بوست', story: '⏱️ ستوري', reel: '🎬 ريلز' };
const SO_FILTERS = [['pending', 'مستني موافقتك'], ['approved', 'جاهز للنشر'], ['published', 'اتنشر']];
function socialCard(x, compact = false) {
  const media = (x.media || []).map((m) => (m.video
    ? `<video src="${esc(m.url)}" muted preload="metadata" draggable="true" data-drag="${esc(m.path)}" title="اسحبه لميتا"></video>`
    : `<img src="${esc(m.url)}" alt="" draggable="true" data-drag="${esc(m.path)}" title="اسحبه لميتا" />`)).join('');
  return `<div class="so-card ${x.status}" data-so="${x.id}">
    ${media ? `<div class="so-media">${media}</div>` : ''}
    <div class="row"><select data-f="kind">${Object.entries(SO_KIND).map(([k, l]) => `<option value="${k}" ${x.kind === k ? 'selected' : ''}>${l}</option>`).join('')}</select><small class="muted">${x.source === 'telegram' ? '📲 من تليجرام' : x.source === 'manual' ? '✋ منك' : '🤖 كيرو'} · ${new Date(x.at).toLocaleString('ar-EG', { weekday: 'short', hour: 'numeric', minute: '2-digit' })}</small></div>
    ${compact ? `<p class="so-cap">${esc((x.caption || '⏳ كيرو بيكتب الكابشن...').slice(0, 160))}</p>` : `<textarea data-f="caption" rows="5" placeholder="⏳ كيرو بيكتب الكابشن...">${esc(x.caption || '')}</textarea>
    <input data-f="hashtags" value="${esc((x.hashtags || []).join(' '))}" placeholder="#هاشتاجات" dir="auto" />
    ${x.plan ? `<small class="hint">💡 ${esc(x.plan)}</small>` : ''}${x.note ? `<small class="hint">📝 ${esc(x.note)}</small>` : ''}`}
    <div class="btns">
      ${x.status === 'pending' ? '<button class="btn ok small" data-a="approve">✅ موافق</button>' : ''}
      <button class="btn small" data-a="copy">📋 نسخ الكابشن</button>
      ${x.media?.length ? '<button class="btn small ghost" data-a="folder">📂 فولدر الميديا</button>' : ''}
      ${x.status === 'approved' ? '<button class="btn ok small" data-a="published">✅ اتنشر</button>' : ''}
      ${compact ? '' : '<button class="btn small ghost" data-a="redraft">✍️ كيرو يكتب تاني</button>'}
      ${x.status !== 'published' ? '<button class="btn small ghost" data-a="reject">🗑️</button>' : ''}
    </div></div>`;
}
function wireSocialCards(root, after) {
  root.querySelectorAll('[data-drag]').forEach((m) => m.addEventListener('dragstart', (e) => { e.preventDefault(); office.wsDrag(m.dataset.drag); }));
  root.querySelectorAll('.so-card').forEach((card) => {
    const id = card.dataset.so;
    const it = () => (S.social || []).find((x) => x.id === id);
    const save = (patch) => office.socialUpdate({ id, patch });
    card.querySelector('[data-f="kind"]')?.addEventListener('change', (e) => save({ kind: e.target.value }));
    card.querySelector('[data-f="caption"]')?.addEventListener('change', (e) => save({ caption: e.target.value }));
    card.querySelector('[data-f="hashtags"]')?.addEventListener('change', (e) => save({ hashtags: e.target.value }));
    card.querySelectorAll('[data-a]').forEach((b) => b.addEventListener('click', async () => {
      const a = b.dataset.a;
      if (a === 'copy') {
        const cap = card.querySelector('[data-f="caption"]')?.value ?? it()?.caption ?? '';
        const tags = card.querySelector('[data-f="hashtags"]')?.value ?? (it()?.hashtags || []).join(' ');
        await navigator.clipboard.writeText([cap, tags].filter((x) => x.trim()).join('\n\n'));
        toast('الكابشن اتنسخ ✅ الصقه في ميتا'); return;
      }
      if (a === 'folder') { await office.socialFolder(id); toast('الفولدر اتفتح. اسحب الملفات لميتا 👌'); return; }
      if (a === 'redraft') { b.disabled = true; b.textContent = '⏳...'; const r = await office.socialRedraft(id); if (!r.ok) toast(r.error || 'ما نفعش', 6000); return; }
      if (a === 'reject' && b.dataset.sure !== '1') { b.dataset.sure = '1'; b.textContent = 'متأكد؟'; return; }
      const cap = card.querySelector('[data-f="caption"]'); const tg = card.querySelector('[data-f="hashtags"]');
      await save({ ...(cap ? { caption: cap.value } : {}), ...(tg ? { hashtags: tg.value } : {}), status: { approve: 'approved', published: 'published', reject: 'rejected' }[a] });
      toast({ approve: '✅ جاهز تنشره من ميتا', published: '🎉 اتسجل إنه اتنشر', reject: 'اتلغى' }[a]);
      await reload(); after?.();
    }));
  });
}
function renderMetaSide() {
  const side = $('#wsSide'); if (!side) return;
  const L = (S.social || []).filter((x) => x.status !== 'rejected');
  if (WS.focus) { const f = L.find((x) => x.id === WS.focus); if (f) WS.metaFilter = f.status; }
  const shown = L.filter((x) => x.status === WS.metaFilter).sort((a, b) => b.at - a.at);
  side.innerHTML = `
    <div class="ws-head"><img src="${face('kiro')}" alt=""><div><b>طابور كيرو</b><small class="muted">بوستات، ستوريز، ريلز</small></div></div>
    <div class="btns"><button class="btn small ghost" id="soInbox">📥 صندوق الميديا</button><button class="btn small ghost" id="soAdd">➕ ضيف صور/فيديو</button></div>
    <div class="pills">${SO_FILTERS.map(([k, l]) => `<button data-sf="${k}" class="${WS.metaFilter === k ? 'on' : ''}">${l} <small>${L.filter((x) => x.status === k).length}</small></button>`).join('')}</div>
    <div class="ws-body">${shown.map((x) => socialCard(x)).join('') || '<div class="empty">مفيش حاجة هنا. ابعت فيديوهات أو صور لبوت كيرو على تليجرام، أو دوس "ضيف".</div>'}</div>
    <p class="hint">اسحب الصورة أو الفيديو من هنا وافلته في ميتا، وانسخ الكابشن والصقه. مفيش حاجة بتتنشر لوحدها، إنت اللي بتنشر وتدوس "اتنشر".</p>`;
  side.querySelectorAll('[data-sf]').forEach((b) => b.addEventListener('click', () => { WS.metaFilter = b.dataset.sf; WS.focus = null; renderMetaSide(); }));
  $('#soInbox').onclick = () => office.socialInbox();
  $('#soAdd').onclick = async () => { const r = await office.socialAdd(); if (r.ok) { toast('اتضافت، وكيرو بيكتب الكابشن ✍️'); WS.metaFilter = 'pending'; await reload(); renderMetaSide(); } };
  wireSocialCards(side, renderMetaSide);
  if (WS.focus) side.querySelector(`[data-so="${WS.focus}"]`)?.scrollIntoView({ block: 'center' });
}

// تاب 📸 في درج كيرو
function paneKiroMeta(_c, pane) {
  const L = (S.social || []).filter((x) => x.status === 'pending' || x.status === 'approved').sort((a, b) => b.at - a.at);
  pane.innerHTML = `
    <div class="btns" style="margin-bottom:10px"><button class="btn primary" id="kmOpen">📸 افتح Meta Business Suite</button><button class="btn small ghost" id="kmInbox">📥 صندوق الميديا</button></div>
    <p class="hint">ابعت فيديوهات أو صور لبوت كيرو على تليجرام وهي هتتحفظ هنا ويتكتبلها كابشن. اعمل في 📅 الكالندر تاسك متكرر لكيرو يفكرك كل يوم الصبح.</p>
    ${L.map((x) => socialCard(x, true)).join('') || '<div class="empty">الطابور فاضي.</div>'}`;
  $('#kmOpen').onclick = () => openWorkspace('meta');
  $('#kmInbox').onclick = () => office.socialInbox();
  wireSocialCards(pane, () => paneKiroMeta(_c, pane));
}
`````

### `renderer/views/project-boq.js` (complete, 62 lines)

`````js
/* global office, $, esc, egp, toast, PS */
// ===== 🧮 حساب الكميات جوه كل مشروع =====
// كل الحسبات المربوطة بالمشروع (بالربط أو بنفس الاسم)، حسبة جديدة مربوطة، التفاصيل، وعرض سعر PDF من كل البنود أو المختار.

async function projectBoqTab(p, box) {
  if (!box) return;
  box.innerHTML = '<p class="muted">بيحمّل الحسبات...</p>';
  const r = await office.boqForProject(p.id);
  const d = (t) => new Date(t).toLocaleDateString('ar-EG', { day: 'numeric', month: 'short' });
  box.innerHTML = `
    <div class="btns" style="margin-bottom:10px">
      <input id="pbName" placeholder="اسم الحسبة، مثلًا: نقاشة الدور الأول" style="flex:1;min-width:200px" />
      <button class="btn primary small" id="pbNew">➕ حسبة جديدة للمشروع ده</button>
    </div>
    ${r.calcs.length ? r.calcs.map((c) => `<div class="card pb-calc" data-calc="${c.id}">
        <h4>🧮 ${esc(c.name)} ${c.total ? `<span class="pb-total">${egp(c.total)}</span>` : ''}</h4>
        <div class="meta">${d(c.updatedAt)}${c.by ? ` · ${esc(c.by)}` : ''}${c.project && c.project.trim() !== p.name.trim() ? ` · من "${esc(c.project)}"` : ''}${c.quoteId ? ' · 🧾 ليها عرض سعر' : ''}</div>
        <div class="btns"><button class="btn small" data-pb="open">✏️ افتح في الحاسبة</button><button class="btn small ghost" data-pb="details">📊 الإجماليات والبنود</button><button class="btn small ok" data-pb="pdf">🧾 عرض سعر PDF</button></div>
        <div class="pb-details" hidden></div></div>`).join('') : `<div class="empty">مفيش حسبات مربوطة بـ"${esc(p.name)}" لسه. دوس "حسبة جديدة" وهتفتح الحاسبة مربوطة بالمشروع.</div>`}
    ${r.unlinked.length ? `<details class="pb-link"><summary class="muted">🔗 فيه ${r.unlinked.length} مشروع في الحاسبة مش مربوط بأي مشروع، تربط واحد منهم هنا؟</summary>
      ${r.unlinked.map((u) => `<div class="row"><span style="flex:1">🧮 ${esc(u.name)} <small class="muted">(${u.calcs} حسبة)</small></span><button class="btn small ghost" data-link="${u.id}">اربطه بـ ${esc(p.name)}</button></div>`).join('')}</details>` : ''}`;
  const reloadTab = () => projectBoqTab(p, box);
  $('#pbNew').onclick = async () => {
    const r2 = await office.boqNewForProject({ id: p.id, name: $('#pbName').value.trim() });
    if (!r2.ok) { toast(r2.error); return; }
    toast('الحاسبة اتفتحت على حسبة جديدة مربوطة بالمشروع ✅'); setTimeout(reloadTab, 800);
  };
  box.querySelectorAll('[data-link]').forEach((b) => b.addEventListener('click', async () => { await office.boqLink({ boqProjectId: b.dataset.link, officeId: p.id }); reloadTab(); }));
  box.querySelectorAll('.pb-calc').forEach((card) => {
    const id = card.dataset.calc;
    const det = card.querySelector('.pb-details');
    card.querySelectorAll('[data-pb]').forEach((b) => b.addEventListener('click', async () => {
      const a = b.dataset.pb;
      if (a === 'open') { await office.boqOpenCalc(id); return; }
      if (a === 'pdf') {
        b.disabled = true; b.textContent = '⏳...';
        const q = await office.boqQuoteFrom({ id, pdf: true });
        b.disabled = false; b.textContent = '🧾 عرض سعر PDF';
        if (!q.ok) toast(q.error, 6000);
        return;
      }
      if (!det.hidden) { det.hidden = true; return; }
      det.hidden = false; det.innerHTML = '<p class="muted">بيحسب...</p>';
      const x = await office.boqDetails(id);
      if (!x.ok) { det.innerHTML = `<p class="msg err">${esc(x.error)}</p>`; return; }
      const items = x.items.filter((it) => it.cost > 0);
      det.innerHTML = `
        ${items.length ? `<table class="q-table"><thead><tr><th></th><th>البند</th><th>التكلفة</th></tr></thead><tbody>
          ${items.map((it) => `<tr><td><input type="checkbox" data-i="${it.i}" checked></td><td>${esc(it.name)}</td><td>${egp(it.cost)}</td></tr>`).join('')}
          <tr class="tot"><td></td><td><b>الإجمالي</b></td><td><b>${egp(x.total)}</b></td></tr></tbody></table>
          <div class="btns"><button class="btn small ok" data-sel="pdf">🧾 عرض سعر PDF للبنود المختارة</button><button class="btn small ghost" data-sel="edit">✏️ عرض سعر أعدّله الأول</button></div>` : '<p class="muted">الحسبة لسه مفيهاش أسعار. افتحها وحط الأسعار.</p>'}
        <details><summary class="muted">الملخص كله</summary><pre class="pb-sum">${esc(x.summary || '')}</pre></details>`;
      det.querySelectorAll('[data-sel]').forEach((sb) => sb.addEventListener('click', async () => {
        const pick = [...det.querySelectorAll('input[data-i]:checked')].map((c) => Number(c.dataset.i));
        if (!pick.length) { toast('اختار بند واحد على الأقل'); return; }
        const q = await office.boqQuoteFrom({ id, pick, pdf: sb.dataset.sel === 'pdf' });
        if (!q.ok) toast(q.error, 6000);
      }));
    }));
  });
}
`````

### `preload.js` (complete, 189 lines)

`````js
const { contextBridge, ipcRenderer } = require('electron');

const invoke = (ch) => (arg) => ipcRenderer.invoke(ch, arg);

contextBridge.exposeInMainWorld('office', {
  getState: invoke('state:get'),
  pickFiles: invoke('files:pick'),
  getChat: invoke('chat:get'),
  sendChat: invoke('chat:send'),
  voiceChat: invoke('chat:voice'),
  saveCv: invoke('cv:save'),
  tgState: invoke('tg:state'),
  tgSetToken: invoke('tg:setToken'),
  tgUnpair: invoke('tg:unpair'),
  tgForward: invoke('tg:forward'),
  tgTest: invoke('tg:test'),
  accountsGet: invoke('accounts:get'),
  accountsPull: invoke('accounts:pull'),
  accountsImport: invoke('accounts:import'),
  moodsList: invoke('moods:list'),
  moodsDelete: invoke('moods:delete'),
  moodsStart: invoke('moods:start'),
  reviewsList: invoke('reviews:list'),
  reviewsDelete: invoke('reviews:delete'),
  reviewsStart: invoke('reviews:start'),
  projectsState: invoke('projects:state'),
  projectsSave: invoke('projects:save'),
  projectsDelete: invoke('projects:delete'),
  projectsStage: invoke('projects:stage'),
  projectsFinish: invoke('projects:finish'),
  projectsContacted: invoke('projects:contacted'),
  projectsLog: invoke('projects:log'),
  projectsRules: invoke('projects:rules'),
  projectsAddPhotos: invoke('projects:addPhotos'),
  projectsRemovePhoto: invoke('projects:removePhoto'),
  projectsOpenPhoto: invoke('projects:openPhoto'),
  projectsExtras: invoke('projects:extras'),
  projectsPlanAdd: invoke('projects:planAdd'),
  projectsPlanUpdate: invoke('projects:planUpdate'),
  projectsPlanRemove: invoke('projects:planRemove'),
  projectsPlanTask: invoke('projects:planTask'),
  projectsPlanAi: invoke('projects:planAi'),
  quotesState: invoke('quotes:state'),
  quotesPrices: invoke('quotes:prices'),
  quotesDelete: invoke('quotes:delete'),
  quotesSave: invoke('quotes:save'),
  quotesDraft: invoke('quotes:draft'),
  quotesPdf: invoke('quotes:pdf'),
  quotesOpen: invoke('quotes:open'),
  quotesFolder: invoke('quotes:folder'),
  resetCv: invoke('cv:reset'),
  clearChat: invoke('chat:clear'),
  createTask: invoke('task:create'),
  runTaskNow: invoke('task:runNow'),
  taskFromLine: invoke('task:fromLine'),
  addApproval: invoke('approval:add'),
  removeApproval: invoke('approval:remove'),
  waShow: invoke('wa:show'),
  wgList: invoke('wg:list'),
  outboxNow: invoke('outbox:now'),
  wgChats: invoke('wg:chats'),
  wgSave: invoke('wg:save'),
  wgDelete: invoke('wg:delete'),
  wgPrepNow: invoke('wg:prepNow'),
  wgWeekly: invoke('wg:weekly'),
  wgPhotos: invoke('wg:photos'),
  supList: invoke('sup:list'),
  supPickImages: invoke('sup:pickImages'),
  supAddImage: invoke('sup:addImage'),
  supAddPhoto: invoke('sup:addPhoto'),
  supUpdate: invoke('sup:update'),
  supDelete: invoke('sup:delete'),
  supSearch: invoke('sup:search'),
  supOpen: invoke('sup:open'),
  groqTest: invoke('groq:test'),
  geminiTest: invoke('gemini:test'),
  liveStart: invoke('live:start'),
  liveStop: invoke('live:stop'),
  liveAudio: (buf) => ipcRenderer.send('live:audio', buf),
  openDataDir: invoke('app:openData'),
  waChats: invoke('wa:chats'),
  waCompose: invoke('wa:compose'),
  waComposeSend: invoke('wa:composeSend'),
  pcStatus: invoke('pc:status'),
  followupAdd: invoke('followup:add'),
  followupUpdate: invoke('followup:update'),
  followupRemove: invoke('followup:remove'),
  followupNow: invoke('followup:now'),
  toneGet: invoke('tone:get'),
  toneSave: invoke('tone:save'),
  collectCheck: invoke('collect:check'),
  collectAnswer: invoke('collect:answer'),
  pcOpen: invoke('pc:open'),
  addEvent: invoke('event:add'),
  updateEvent: invoke('event:update'),
  removeEvent: invoke('event:remove'),
  meetingList: invoke('meeting:list'),
  meetingGet: invoke('meeting:get'),
  meetingStart: invoke('meeting:start'),
  meetingSay: invoke('meeting:say'),
  meetingEnd: invoke('meeting:end'),
  meetingTask: invoke('meeting:task'),
  sendOutbox: invoke('outbox:send'),
  rejectOutbox: invoke('outbox:reject'),
  approveTask: invoke('task:approve'),
  feedbackTask: invoke('task:feedback'),
  retryTask: invoke('task:retry'),
  deleteTask: invoke('task:delete'),
  addRule: invoke('rules:add'),
  updateRule: invoke('rules:update'),
  deleteRule: invoke('rules:delete'),
  control: invoke('char:control'),
  saveSettings: invoke('settings:save'),
  makeReport: invoke('report:make'),
  makeWeekly: invoke('report:weekly'),
  testClaude: invoke('claude:test'),
  getGroup: invoke('group:get'),
  sendGroup: invoke('group:send'),
  clearGroup: invoke('group:clear'),
  makeBrief: invoke('brief:make'),
  speak: invoke('tts:speak'),
  installClaude: invoke('claude:install'),
  loginClaude: invoke('claude:login'),
  claudeLoggedIn: invoke('claude:loggedIn'),
  savePos: invoke('pos:save'),
  resetPos: invoke('pos:reset'),
  banter: invoke('chat:banter'),
  listFiles: invoke('library:list'),
  pickLibrary: invoke('library:pick'),
  addFiles: invoke('library:add'),
  deleteFile: invoke('library:delete'),
  openFile: invoke('library:open'),
  transcribe: invoke('voice:transcribe'),
  voicePrepare: invoke('voice:prepare'),
  boqOpenWindow: invoke('boq:window'),
  updateGet: invoke('update:get'),
  updateCheck: invoke('update:check'),
  updateInstall: invoke('update:install'),
  stopChat: invoke('chat:stop'),
  openOutput: invoke('file:open'),
  showOutput: invoke('file:show'),
  cadState: invoke('cad:state'),
  cadRun: invoke('cad:run'),
  cadStop: invoke('cad:stop'),
  cadInstall: invoke('cad:install'),
  cadDelete: invoke('cad:delete'),
  cadOpen: invoke('cad:open'),
  assetsPick: invoke('assets:pick'),
  assetsScan: invoke('assets:scan'),
  assetsOpenIndex: invoke('assets:openIndex'),
  addActivity: invoke('activity:add'),
  // 0.25: الكالندر الموحد
  updateTask: invoke('task:update'),
  scheduleTask: invoke('task:schedule'),
  fireTaskNow: invoke('task:fireNow'),
  calRange: invoke('cal:range'),
  // 0.25: الشاشة المقسومة (واتساب / ميتا)
  wsAttach: invoke('ws:attach'),
  wsBounds: (kind, bounds) => ipcRenderer.send('ws:bounds', { kind, bounds }),
  wsVisible: (kind, visible) => ipcRenderer.send('ws:visible', { kind, visible }),
  wsDetach: invoke('ws:detach'),
  wsReload: invoke('ws:reload'),
  wsPopout: invoke('ws:popout'),
  wsHome: invoke('ws:home'),
  wsDrag: (file) => ipcRenderer.send('ws:drag', file),
  waPeek: invoke('wa:peek'),
  waAssist: invoke('wa:assist'),
  waSchedule: invoke('wa:schedule'),
  socialList: invoke('social:list'),
  socialUpdate: invoke('social:update'),
  socialRemove: invoke('social:remove'),
  socialFolder: invoke('social:folder'),
  socialInbox: invoke('social:inbox'),
  socialRedraft: invoke('social:redraft'),
  socialAdd: invoke('social:add'),
  // 0.25: حساب الكميات جوه المشروع
  boqForProject: invoke('boq:forProject'),
  boqNewForProject: invoke('boq:newForProject'),
  boqLink: invoke('boq:link'),
  boqOpenCalc: invoke('boq:openCalc'),
  boqDetails: invoke('boq:details'),
  boqQuoteFrom: invoke('boq:quoteFrom'),
  on: (channel, fn) => {
    const allowed = ['tasks:changed', 'char:busy', 'rules:changed', 'report:new', 'voice:progress', 'group:msg', 'group:typing', 'library:changed', 'chat:delta', 'reviews:changed', 'moods:changed', 'cad:event', 'chat:step', 'update:state', 'approvals:changed', 'outbox:changed', 'meeting:msg', 'meeting:typing', 'events:changed', 'event:due', 'quote:open', 'projects:changed', 'followups:changed', 'collects:changed', 'suppliers:changed', 'live:event', 'ws:open', 'social:changed'];
    if (!allowed.includes(channel)) return;
    ipcRenderer.on(channel, (_e, payload) => fn(payload));
  },
});
`````

### `boq-preload.js` (complete, 29 lines)

`````js
// واجهة حاسبة الكميات: بتقرا وتحفظ الحسبة المفتوحة في البرنامج
const { contextBridge, ipcRenderer } = require('electron');

const arg = (k) => (process.argv.find((a) => a.startsWith(`--${k}=`)) || '').split('=').slice(1).join('=');
const fixedId = arg('boq-id');
let timer = null;
let pending = null;

contextBridge.exposeInMainWorld('boq', {
  headless: !!fixedId,
  load: () => ipcRenderer.sendSync('boq:load', fixedId || ''),
  save: (data) => {
    pending = JSON.parse(JSON.stringify(data));
    if (fixedId) { ipcRenderer.send('boq:save', { id: fixedId, data: pending }); return; }
    clearTimeout(timer);
    timer = setTimeout(() => { ipcRenderer.send('boq:save', { id: '', data: pending }); pending = null; }, 400);
  },
  flush: () => { if (pending) { clearTimeout(timer); ipcRenderer.send('boq:save', { id: fixedId || '', data: pending }); pending = null; } },
  list: () => ipcRenderer.invoke('boq:list'),
  open: (id) => ipcRenderer.invoke('boq:open', id),
  newProject: (name) => ipcRenderer.invoke('boq:newProject', name),
  newCalc: (projectId, name, copyFrom) => ipcRenderer.invoke('boq:newCalc', { projectId, name, copyFrom }),
  rename: (kind, id, name) => ipcRenderer.invoke('boq:rename', { kind, id, name }),
  remove: (kind, id) => ipcRenderer.invoke('boq:remove', { kind, id }),
  print: () => ipcRenderer.invoke('boq:print'),
  quote: () => ipcRenderer.invoke('boq:quote'),
});
window.addEventListener('beforeunload', () => { if (pending) ipcRenderer.send('boq:save', { id: fixedId || '', data: pending }); });
`````

### `renderer/style.css` (complete, 908 lines)

Included complete: the 0.25 dark layout (top bar, fixed dark work dock #18181d/#202027, dark drawer, split workspace, calendar) is spread through the file, so nothing is cut.

`````css
[hidden] { display: none !important; }
:root {
  --red: #cb5576;
  --red-dark: #9e3a5b;
  --wood: #c8955c;
  --wood-dark: #8a5a2b;
  --ink: #2a1f1a;
  --ink-soft: #6b5a4f;
  --paper: #fbf7f2;
  --paper-2: #f3ebe1;
  --line: #e4d6c6;
  --dark: #1c1512;
  --ok: #2f8f4e;
  --warn: #c77a12;
  --shadow: 0 10px 30px rgba(28, 21, 18, .25);
  --card: #fff;
  --pink: #e86a92;
  font-family: "Segoe UI", Tahoma, "Noto Sans Arabic", "Cairo", sans-serif;
}

* { box-sizing: border-box; }
html, body { margin: 0; height: 100%; }
body {
  background: var(--dark);
  color: var(--ink);
  display: grid;
  grid-template-rows: auto 1fr auto;
  overflow: hidden;
  font-size: 14px;
}
button { font: inherit; cursor: pointer; }
textarea, input, select { font: inherit; }

/* ===== top bar ===== */
.topbar {
  display: flex; align-items: center; gap: 16px;
  padding: 10px 18px;
  background: linear-gradient(90deg, var(--red-dark), var(--red));
  color: #fff;
  box-shadow: 0 2px 12px rgba(0,0,0,.35);
  z-index: 5;
}
.brand { display: flex; align-items: center; gap: 10px; }
.logo { background: #fff; border-radius: 10px; padding: 4px 10px; display: flex; box-shadow: 0 2px 8px rgba(0,0,0,.2); }
.logo img { height: 40px; display: block; }
.brand-sub { opacity: .85; }
.status { display: flex; align-items: center; gap: 12px; margin-inline-start: auto; }
.clock { font-variant-numeric: tabular-nums; font-weight: 700; font-size: 16px; direction: ltr; }
.pill { padding: 3px 10px; border-radius: 999px; background: rgba(255,255,255,.18); font-size: 12px; }
.pill.open { background: #2f8f4e; }
.pill.closed { background: rgba(0,0,0,.3); }
.spend { display: flex; align-items: center; gap: 6px; font-size: 12px; direction: ltr; }
.meter { width: 80px; height: 6px; border-radius: 3px; background: rgba(255,255,255,.25); overflow: hidden; }
.meter span { display: block; height: 100%; width: 0; background: #ffd166; transition: width .4s; }
.actions { display: flex; gap: 8px; }
.btn {
  border: 0; border-radius: 10px; padding: 8px 14px;
  background: rgba(255,255,255,.15); color: inherit;
  transition: background .15s;
}
.btn:hover { background: rgba(255,255,255,.28); }
.btn.icon { padding: 8px 10px; }
.btn.small { padding: 5px 10px; font-size: 12px; }
.btn.primary { background: var(--red); color: #fff; }
.btn.primary:hover { background: var(--red-dark); }
.btn.ghost { background: var(--paper-2); color: var(--ink); }
.btn.ghost:hover { background: var(--line); }
.btn.ok { background: var(--ok); color: #fff; }
.btn:disabled { opacity: .5; cursor: default; }
.count { background: #ffd166; color: var(--ink); border-radius: 999px; padding: 0 7px; font-weight: 700; margin-inline-start: 4px; }

/* ===== layout ===== */
.layout { display: flex; min-height: 0; }
.stage-wrap { flex: 1; position: relative; display: grid; place-items: center; min-width: 0; overflow: hidden; }
.stage {
  position: relative;
  aspect-ratio: 1364 / 768;
  width: min(100%, calc((100vh - 110px) * 1364 / 768));
  user-select: none;
  isolation: isolate;
}
.stage img { width: 100%; height: 100%; display: block; border-radius: 6px; }
.stage.closed img { filter: brightness(.55) saturate(.7); transition: filter 1s; }

/* ===== الشخصيات (واقفة بجسمها) ===== */
#tokens { position: absolute; inset: 0; }
.token {
  position: absolute;
  height: var(--h, 15%);
  transform: translate(-50%, -100%);
  display: flex; flex-direction: column; align-items: center;
  transition: left 2.5s ease-in-out, top 2.5s ease-in-out, opacity .8s;
  cursor: pointer;
}
.token .body {
  height: 100%; width: auto; display: block;
  filter: drop-shadow(0 3px 4px rgba(0,0,0,.35));
  transform-origin: 50% 100%;
  animation: breathe 4s ease-in-out infinite;
  animation-delay: var(--bob, 0s);
  transition: transform .2s, filter .2s;
  pointer-events: auto;
}
.token .shadow { display: none;
}
.token[data-id="simo"] .shadow {
  display: block;
  position: absolute; bottom: -3%; left: 50%; width: 60%; height: 7%;
  transform: translateX(-50%); border-radius: 50%;
  background: radial-gradient(rgba(0,0,0,.45), transparent 70%);
}
.token:hover .body { transform: translateY(-4%) scale(1.06); animation: none; }
.token.selected .body { filter: drop-shadow(0 0 6px #ffd166) drop-shadow(0 0 3px #ffd166); }
.token .tag {
  position: absolute; top: 100%; margin-top: 4px;
  display: flex; align-items: center; gap: 5px;
  padding: 1px 9px 1px 7px; border-radius: 9px;
  background: rgba(28,21,18,.85); color: #fff; font-size: 12px; white-space: nowrap;
  box-shadow: 0 2px 6px rgba(0,0,0,.3);
}
.token.real .tag { background: var(--red); }
.token .dot { width: 8px; height: 8px; border-radius: 50%; background: #9aa0a6; flex: none; }
.token.real .dot { background: #5be38a; }
.token.busy .dot { background: #ffd166; animation: pulse 1s infinite; }
.token.away { opacity: .35; }
@keyframes pulse { 50% { transform: scale(1.5); } }
@keyframes breathe { 50% { transform: scaleY(1.012) translateY(-0.6%); } }

.bubble {
  position: absolute; bottom: calc(100% + 6px); z-index: 200;
  max-width: 230px; width: max-content;
  background: #fff; color: var(--ink);
  border-radius: 14px; padding: 8px 12px;
  box-shadow: var(--shadow); font-size: 13px; line-height: 1.5;
  animation: pop .25s ease-out;
  pointer-events: none;
}
.bubble::after {
  content: ""; position: absolute; top: 100%; inset-inline-start: 50%;
  border: 7px solid transparent; border-top-color: #fff; transform: translateX(50%);
}
.bubble.busy { background: #fff8e1; }
@keyframes pop { from { scale: .7; opacity: 0; } }

.banner {
  position: absolute; top: 14px; inset-inline: 0; margin: auto; width: max-content;
  background: #fff8e1; color: var(--ink); border-radius: 12px; padding: 8px 14px;
  box-shadow: var(--shadow); display: flex; gap: 10px; align-items: center;
}

/* ===== drawer ===== */
.drawer {
  width: 460px; max-width: 46vw;
  background: var(--paper);
  position: relative;
  display: flex; flex-direction: column;
  box-shadow: -10px 0 30px rgba(0,0,0,.35);
  min-height: 0;
}
.close {
  position: absolute; top: 10px; inset-inline-end: 10px; z-index: 3;
  border: 0; background: rgba(0,0,0,.06); border-radius: 50%; width: 30px; height: 30px;
}
.close:hover { background: rgba(0,0,0,.14); }
#drawerBody { display: flex; flex-direction: column; min-height: 0; flex: 1; }
.profile {
  display: flex; gap: 14px; align-items: center;
  padding: 16px 18px 12px;
  background: linear-gradient(180deg, var(--paper-2), var(--paper));
  border-bottom: 1px solid var(--line);
}
.profile img { width: 84px; height: 84px; border-radius: 18px; object-fit: cover; box-shadow: 0 4px 12px rgba(0,0,0,.2); }
.profile h2 { margin: 0; font-size: 20px; }
.profile .sub { color: var(--ink-soft); margin-top: 2px; }
.profile .emo { margin-top: 4px; font-size: 16px; }
.badge { display: inline-block; font-size: 11px; padding: 1px 8px; border-radius: 999px; background: var(--red); color: #fff; vertical-align: middle; margin-inline-start: 6px; }
.badge.ambient { background: #9a8b80; }

.tabs { display: flex; gap: 2px; padding: 0 10px; border-bottom: 1px solid var(--line); background: var(--paper); }
.tabs button {
  border: 0; background: none; padding: 10px 10px; color: var(--ink-soft);
  border-bottom: 3px solid transparent; font-size: 13px;
}
.tabs button.active { color: var(--red); border-bottom-color: var(--red); font-weight: 700; }
.tabpane { flex: 1; overflow: auto; padding: 14px 16px; min-height: 0; }
.tabpane.chat { display: flex; flex-direction: column; padding: 0; }

/* chat */
.messages { flex: 1; overflow: auto; padding: 14px 16px; display: flex; flex-direction: column; gap: 10px; }
.msg { max-width: 88%; padding: 9px 12px; border-radius: 14px; line-height: 1.65; white-space: normal; word-wrap: break-word; }
.msg.islam { align-self: flex-start; background: var(--red); color: #fff; border-end-start-radius: 4px; }
.msg.char { align-self: flex-end; background: var(--card); border: 1px solid var(--line); border-end-end-radius: 4px; }
.msg.err { align-self: center; background: #fdecea; color: #8c1d18; font-size: 13px; }
.msg .files { font-size: 12px; opacity: .85; margin-top: 4px; }
.msg.typing { color: var(--ink-soft); font-style: italic; }
.empty { color: var(--ink-soft); text-align: center; padding: 30px 10px; line-height: 1.8; }
.composer { border-top: 1px solid var(--line); padding: 10px; display: flex; flex-direction: column; gap: 6px; background: var(--paper); }
.composer textarea {
  width: 100%; resize: none; min-height: 56px; max-height: 160px;
  border: 1px solid var(--line); border-radius: 12px; padding: 9px 11px; background: var(--card);
}
.composer .row { display: flex; gap: 6px; align-items: center; }
.chips { display: flex; flex-wrap: wrap; gap: 4px; }
.chip { background: var(--paper-2); border-radius: 999px; padding: 2px 9px; font-size: 12px; }
.chip button { border: 0; background: none; padding: 0 0 0 2px; color: var(--ink-soft); }
.spacer { flex: 1; }

/* lists, cards, forms */
.card { background: var(--card); border: 1px solid var(--line); border-radius: 12px; padding: 10px 12px; margin-bottom: 10px; }
.card h4 { margin: 0 0 4px; font-size: 14px; }
.card .meta { color: var(--ink-soft); font-size: 12px; }
.card .result { margin-top: 8px; padding-top: 8px; border-top: 1px dashed var(--line); line-height: 1.7; max-height: 340px; overflow: auto; }
.card .btns { display: flex; gap: 6px; margin-top: 8px; flex-wrap: wrap; }
.st { font-size: 11px; padding: 1px 8px; border-radius: 999px; margin-inline-start: 6px; }
.st.running { background: #fff3cd; color: #7a5400; }
.st.review { background: #e3f0ff; color: #0b4a8b; }
.st.approved { background: #e3f5e8; color: #1d6b37; }
.st.error { background: #fdecea; color: #8c1d18; }
label.field { display: block; margin-bottom: 10px; }
label.field span { display: block; font-size: 12px; color: var(--ink-soft); margin-bottom: 4px; }
.field input, .field select, .field textarea {
  width: 100%; border: 1px solid var(--line); border-radius: 10px; padding: 8px 10px; background: var(--card);
}
.hint { font-size: 12px; color: var(--ink-soft); line-height: 1.7; }
.rule { display: flex; gap: 8px; align-items: flex-start; }
.rule .n { color: var(--red); font-weight: 700; }
.rule .t { flex: 1; line-height: 1.6; }
.rule textarea { flex: 1; }
.skill { display: grid; grid-template-columns: 130px 1fr 28px; gap: 10px; align-items: center; margin-bottom: 8px; }
.skill input[type=range] { accent-color: var(--red); }
.emotions { display: flex; flex-wrap: wrap; gap: 6px; }
.emotions button { border: 1px solid var(--line); background: var(--card); border-radius: 999px; padding: 5px 12px; }
.emotions button.active { background: var(--red); color: #fff; border-color: var(--red); }
ul.plain { padding-inline-start: 18px; margin: 4px 0 12px; line-height: 1.8; }
h3.sec { font-size: 14px; color: var(--red); margin: 14px 0 6px; }

/* ===== modal ===== */
.modal { position: fixed; inset: 0; background: rgba(15,10,8,.55); display: grid; place-items: center; z-index: 20; }
.modal-card {
  position: relative; background: var(--paper); border-radius: 18px; box-shadow: var(--shadow);
  width: min(760px, 92vw); max-height: 86vh; overflow: auto; padding: 20px 22px;
}
.modal-card h2 { margin: 0 0 12px; }
.filters { display: flex; gap: 6px; margin-bottom: 12px; flex-wrap: wrap; }
.filters button { border: 1px solid var(--line); background: var(--card); border-radius: 999px; padding: 4px 12px; }
.filters button.active { background: var(--ink); color: #fff; border-color: var(--ink); }
.report { white-space: normal; line-height: 1.8; }

/* ===== ticker ===== */
.ticker {
  display: flex; gap: 12px; align-items: center; padding: 7px 16px;
  background: #120d0b; color: #e9dccd; font-size: 13px; overflow: hidden;
}
.ticker-label { color: #ffd166; white-space: nowrap; }
.ticker-items { display: flex; gap: 22px; overflow: hidden; white-space: nowrap; }
.ticker-items span b { color: #fff; }

.toast {
  position: fixed; bottom: 54px; inset-inline-start: 50%; transform: translateX(50%);
  background: var(--ink); color: #fff; padding: 10px 16px; border-radius: 12px; box-shadow: var(--shadow); z-index: 30;
}

.md p { margin: 0 0 8px; }
.md p:last-child { margin-bottom: 0; }
.md ul, .md ol { margin: 4px 0 8px; padding-inline-start: 20px; }
.md code { background: var(--paper-2); padding: 0 4px; border-radius: 4px; }
.md h1, .md h2, .md h3, .md h4 { font-size: 15px; margin: 8px 0 4px; }

/* أسئلة جاهزة في الشات */
.suggest { display: flex; flex-wrap: wrap; gap: 6px; margin-bottom: 6px; }
.suggest:empty { display: none; }
.sq { border: 1px solid var(--line); background: var(--card); color: var(--ink); border-radius: 999px; padding: 4px 10px; font-size: 12px; }
.sq:hover { background: var(--paper-2); border-color: var(--red); }

.radio { display: flex; gap: 8px; align-items: flex-start; margin: 6px 0; font-size: 13px; cursor: pointer; }
.radio input { width: auto; margin-top: 4px; }

.mic.rec { background: #e04848; color: #fff; animation: pulse-bg 1.2s infinite; }
@keyframes pulse-bg { 50% { background: #b52f2f; } }

/* جروب ابتكار */
.group-head .faces { display: grid; grid-template-columns: repeat(4, 26px); gap: 2px; }
.group-head .faces img { width: 26px; height: 26px; border-radius: 50%; object-fit: cover; border: 2px solid #fff; }
.gmsg { display: flex; gap: 6px; align-items: flex-end; align-self: flex-end; max-width: 92%; }
.gmsg img { width: 30px; height: 30px; border-radius: 50%; object-fit: cover; flex: none; }
.gmsg .msg { max-width: 100%; }
.msg .who { font-weight: 700; color: var(--red); font-size: 12px; margin-bottom: 2px; }
#mentions .sq { padding: 2px 8px; font-size: 11px; }

/* الفقاعات ما تخرجش برا الصورة */
.token .bubble { left: 50%; right: auto; transform: translateX(-50%); }
.token.near-right .bubble { left: auto; right: 0; transform: none; }
.token.near-left .bubble { left: 0; right: auto; transform: none; }

/* مكتبة الملفات */
.lib-form { background: rgba(203,85,118,.06); border-radius: 12px; padding: 12px; margin-bottom: 12px; }
.lib-form .row { display: flex; gap: 8px; align-items: center; }
.lib-list { max-height: 50vh; overflow: auto; display: grid; gap: 8px; }
.lib-item { border: 1px solid rgba(0,0,0,.08); border-radius: 10px; padding: 10px; background: var(--card); }
.lib-head { display: flex; gap: 8px; align-items: baseline; flex-wrap: wrap; }
.lib-meta { font-size: 12px; color: var(--ink-soft); flex: 1; }
.lib-actions { display: flex; gap: 4px; }
.lib-note { font-size: 12px; margin-top: 4px; color: var(--ink-soft); }
.lib-sum { font-size: 13px; margin-top: 6px; }
.btn.small { padding: 3px 8px; font-size: 12px; }
.btn[disabled] { opacity: .5; cursor: default; }
.muted { color: var(--ink-soft); font-size: 13px; }

/* تحريك الشخصيات والبار */
.token { touch-action: none; }
.token.dragging { transition: none; cursor: grabbing; z-index: 999 !important; }
.token.dragging .body { animation: none; transform: scale(1.08); filter: drop-shadow(0 10px 10px rgba(0,0,0,.45)); }
.hotspot {
  position: absolute; transform: translate(-50%, -100%);
  background: rgba(28,21,18,.82); color: #fff; border: 1px solid rgba(255,255,255,.35);
  border-radius: 12px; padding: 2px 10px; font: inherit; font-size: 12px; cursor: pointer; z-index: 40;
  box-shadow: 0 2px 8px rgba(0,0,0,.35); opacity: .8; transition: opacity .2s, transform .2s;
}
.hotspot:hover { opacity: 1; transform: translate(-50%, -110%); }
.drinks { display: grid; grid-template-columns: repeat(auto-fill, minmax(140px, 1fr)); gap: 8px; }

/* الصوت */
.msg.char { position: relative; }
.spk { float: left; margin: -2px -4px 0 0; background: none; border: 0; cursor: pointer; font-size: 14px; opacity: .45; padding: 2px 4px; border-radius: 6px; }
.spk:hover, .spk.on { opacity: 1; background: var(--paper-2); }
.spk.on { animation: pulse 1s infinite; }
.token.speaking .body { animation: talk .35s ease-in-out infinite alternate; }
@keyframes talk { from { transform: scale(1) translateY(0); } to { transform: scale(1.03) translateY(-1.5%); } }

.setup { display: grid; gap: 8px; margin: 8px 0; }
.setup .step { display: flex; gap: 8px; align-items: baseline; flex-wrap: wrap; }
.setup .step > b { background: var(--red); color: #fff; border-radius: 50%; width: 22px; height: 22px; display: inline-grid; place-items: center; flex: none; }
#sTestOut, #sSetupOut { white-space: pre-wrap; user-select: text; display: block; }

/* وضع الـ 3D */
.office3d-canvas { position: absolute; inset: 0; width: 100% !important; height: 100% !important; display: none; border-radius: inherit; }
.stage.mode-3d .office3d-canvas { display: block; }
.stage.mode-3d #officeImg { visibility: hidden; }
#tokens { pointer-events: none; }
#tokens .token, #tokens .hotspot { pointer-events: auto; }
.stage.mode-3d .token { transition: opacity .8s; }
.room-labels { position: absolute; inset: 0; pointer-events: none; display: none; }
.stage.mode-3d .room-labels { display: block; }
.room-label { position: absolute; transform: translate(-50%, -50%); pointer-events: auto; cursor: pointer;
  background: rgba(20,23,30,.72); color: #fff; border: 1px solid rgba(255,255,255,.2); border-radius: 999px;
  padding: 2px 10px; font: inherit; font-size: 11px; white-space: nowrap; z-index: 5; }
.room-label:hover { background: var(--red); }
.room-nav { position: absolute; top: 8px; left: 8px; right: 8px; display: flex; flex-wrap: wrap; gap: 6px; z-index: 1001; pointer-events: auto; }
.room-nav[hidden] { display: none; }
.room-nav .btn { background: rgba(255,255,255,.85); }
.stage.mode-3d { overflow: hidden; }

/* ===== المايك والمكالمة ===== */
.mic.rec { box-shadow: 0 0 0 calc(var(--lvl, 0) * 10px) rgba(224, 72, 72, .35); }
.btn.call { background: #e8f7ee; color: #17703f; border: 1px solid #bfe6cd; }
.btn.call.on { background: #e04848; color: #fff; border-color: #e04848; animation: pulse-bg 1.6s infinite; }
.callbar { display: flex; align-items: center; gap: 10px; margin: 6px 0; padding: 10px 12px; border-radius: 14px; background: #f4f1fb; border: 1px solid #e2dbf3; cursor: default; font-size: 13px; }
.callbar[hidden] { display: none; }
.callbar .lvl { flex: 0 0 34px; height: 34px; border-radius: 50%; background: #c9b8f0; transform: scale(calc(.75 + var(--lvl, 0) * .9)); transition: transform .08s linear; }
.callbar[data-state="listening"] .lvl { background: #2fb26a; }
.callbar[data-state="writing"] .lvl, .callbar[data-state="thinking"] .lvl { background: #f0b43c; animation: call-wait 1s infinite; }
.callbar[data-state="speaking"] { cursor: pointer; }
.callbar[data-state="speaking"] .lvl { background: #8a5cf6; animation: call-speak .7s ease-in-out infinite alternate; }
@keyframes call-speak { from { transform: scale(.8); } to { transform: scale(1.15); } }
@keyframes call-wait { 50% { opacity: .45; } }

/* ===== ملفات الموظفين عند زيكو ===== */
.cv-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(118px, 1fr)); gap: 10px; }
.cv-card { display: flex; flex-direction: column; align-items: center; gap: 3px; padding: 10px 6px; border: 1px solid var(--line); border-radius: 14px; background: var(--card); cursor: pointer; font: inherit; color: var(--ink); }
.cv-card:hover { border-color: var(--red); box-shadow: 0 4px 14px rgba(0,0,0,.08); }
.cv-card img { width: 78px; height: 78px; border-radius: 50%; object-fit: cover; object-position: top; border: 3px solid #f3e6ea; }
.cv-card b { font-size: 14px; }
.cv-card span { font-size: 12px; text-align: center; }
.cv-card small { font-size: 11px; color: #8a7c76; }
.cv { min-width: min(640px, 80vw); }
.cv-head { display: flex; gap: 18px; align-items: center; padding-bottom: 14px; border-bottom: 3px solid var(--red); margin-bottom: 6px; }
.cv-head img { width: 150px; height: 150px; border-radius: 18px; object-fit: cover; object-position: top; box-shadow: 0 6px 18px rgba(0,0,0,.15); }
.cv-head h2 { margin: 2px 0; font-size: 26px; }
.cv-head h2 small { font-size: 15px; color: #8a7c76; font-weight: 500; }
.cv-co { font-size: 12px; color: var(--red); font-weight: 700; letter-spacing: .5px; }
.cv-title { font-size: 16px; font-weight: 600; margin-bottom: 8px; }
.cv-meta { display: flex; flex-wrap: wrap; gap: 6px; }
.cv-meta span { background: #f6f1ee; border-radius: 999px; padding: 3px 10px; font-size: 12px; }
.cv-cols { display: grid; grid-template-columns: 1fr 1fr; gap: 14px; }
@media print {
  body.printing-cv > *:not(#modal) { display: none !important; }
  body.printing-cv #modal { position: static; background: none; display: block; }
  body.printing-cv .modal-card { box-shadow: none; max-height: none; overflow: visible; width: auto; }
  body.printing-cv .noprint, body.printing-cv #modalClose { display: none !important; }
}

/* ===== عروض الأسعار ===== */
.q-list { display: flex; flex-direction: column; gap: 8px; max-height: 60vh; overflow: auto; }
.q-row { display: grid; grid-template-columns: 1fr auto auto; gap: 12px; align-items: center; padding: 10px 12px; border: 1px solid var(--line); border-radius: 12px; background: var(--card); }
.q-table { width: 100%; border-collapse: collapse; margin: 8px 0; font-size: 13px; }
.q-table th { text-align: right; font-weight: 600; color: #7a6a64; padding: 4px; border-bottom: 1px solid var(--line); }
.q-table td { padding: 3px 4px; vertical-align: top; }
.q-table input { width: 100%; border: 1px solid var(--line); border-radius: 8px; padding: 5px 7px; font: inherit; }
.q-table td:nth-child(2), .q-table td:nth-child(4) { width: 90px; }
.q-table td:nth-child(3) { width: 100px; }
.q-table .qt { width: 110px; white-space: nowrap; padding-top: 9px; font-weight: 600; }
.q-note { color: #b26a00; font-size: 11px; margin-top: 2px; }
.q-sum { margin: 10px 0; padding: 10px 12px; background: #fbf4f6; border-radius: 10px; }
.q-comment { display: flex; gap: 10px; align-items: center; background: #fff8e6; border: 1px solid #f1dfae; border-radius: 12px; padding: 8px 10px; margin: 8px 0; font-size: 13px; }
.q-comment img { width: 34px; height: 34px; border-radius: 50%; object-fit: cover; }

/* ===== المشاريع ===== */
.pgrid { display: grid; grid-template-columns: repeat(auto-fill, minmax(230px, 1fr)); gap: 10px; }
.pcard { display: flex; flex-direction: column; text-align: right; padding: 0; overflow: hidden; border: 1px solid var(--line); border-radius: 14px; background: var(--card); cursor: pointer; font: inherit; color: var(--ink); }
.pcard:hover { border-color: var(--red); }
.pcard img, .pcover { width: 100%; height: 110px; object-fit: cover; background: #f3ece9; display: grid; place-items: center; font-size: 36px; }
.pbody { padding: 8px 10px 10px; display: flex; flex-direction: column; gap: 4px; }
.pbar { height: 6px; background: #f1e6e9; border-radius: 99px; overflow: hidden; }
.pbar span { display: block; height: 100%; background: var(--red); }
.pstage { font-size: 12px; }
.pflag { display: inline-block; font-size: 12px; padding: 2px 8px; border-radius: 99px; margin: 2px 0 2px 4px; }
.pflag.red { background: #fde3e3; color: #a32020; }
.pflag.amber { background: #fff1d6; color: #8a5a00; }
.pstages { display: flex; flex-wrap: wrap; gap: 6px; margin-bottom: 8px; }
.pst { border: 1px solid var(--line); background: var(--card); border-radius: 99px; padding: 5px 12px; font: inherit; font-size: 13px; cursor: pointer; }
.pst.done { background: #e8f7ee; border-color: #bfe6cd; color: #17703f; }
.pst.cur { background: var(--red); border-color: var(--red); color: #fff; font-weight: 600; }
.pphotos { display: grid; grid-template-columns: repeat(auto-fill, minmax(130px, 1fr)); gap: 8px; }
.pph { position: relative; }
.pph img { width: 100%; height: 100px; object-fit: cover; border-radius: 10px; cursor: zoom-in; }
.pph small { display: block; font-size: 11px; color: #7a6a64; }
.pph .x { position: absolute; top: 4px; left: 4px; border: 0; border-radius: 50%; width: 22px; height: 22px; background: rgba(0,0,0,.55); color: #fff; cursor: pointer; }
.plog li { font-size: 13px; }

/* ===== مراجعة اللوح ===== */
.rv-verdict { font-weight: 700; margin: 4px 0; }
.rv-issues { display: flex; flex-direction: column; gap: 6px; }
.rv-issue { border-right: 4px solid #e6c34a; background: #fffbea; padding: 6px 10px; border-radius: 8px; font-size: 13px; }
.rv-issue.high { border-color: #d64545; background: #fff0f0; }
.rv-issue.medium { border-color: #f09a3c; background: #fff6ec; }
.rv-fix { color: #17703f; margin-top: 2px; }

/* ===== مود بورد سارة ===== */
.board h3 { margin: 2px 0; font-size: 20px; }
.board h4 { margin: 12px 0 4px; }
.board { min-width: 0; max-width: 100%; }
.board.big { width: min(720px, 76vw); }
.swatches { display: grid; grid-template-columns: repeat(auto-fit, minmax(54px, 1fr)); gap: 8px; margin: 10px 0; }
.sw { display: flex; flex-direction: column; gap: 1px; font-size: 12px; }
.sw span { height: 64px; border-radius: 12px; box-shadow: inset 0 0 0 1px rgba(0,0,0,.08); }
.board.big .sw span { height: 110px; }
.sw small { color: #7a6a64; font-size: 11px; }
.moodw { display: flex; flex-wrap: wrap; gap: 6px; }
.moodw span { background: #f4f1fb; border-radius: 99px; padding: 3px 10px; font-size: 12px; }
.mat td { font-size: 12px; }
.tabpane { overflow-x: hidden; }
.tabpane .board .cv-cols { grid-template-columns: 1fr; }
.tabpane .board, .tabpane .lib-item { min-width: 0; overflow-wrap: anywhere; }
.tabpane .mat { table-layout: fixed; }

/* ===== حسابات محمود ===== */
.mtiles { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; margin: 10px 0; }
.mtiles div { background: var(--card); border: 1px solid var(--line); border-radius: 12px; padding: 8px 10px; }
.mtiles small { display: block; color: #7a6a64; font-size: 11px; }
.mtiles b { font-size: 16px; }
.pos { color: #17703f; }
.neg { color: #b3261e; }
.card.weekly { border: 2px solid var(--red); }
.tg-code { font-size: 32px; font-weight: 800; letter-spacing: 6px; text-align: center; background: #fff; border: 2px dashed var(--red); border-radius: 14px; padding: 10px; direction: ltr; }

/* كريم على الكمبيوتر */
.btn.danger { background: #c62828; color: #fff; }
.cad-apps { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; margin: 8px 0 10px; }
.cad-app { background: var(--paper-2); border-radius: 10px; padding: 6px 10px; font-size: 13px; display: flex; gap: 6px; align-items: center; opacity: .75; }
.cad-app.on { background: #e7f6ea; opacity: 1; }
.cad-app.on span { color: #1b5e20; }
#cadReq { width: 100%; box-sizing: border-box; font: inherit; border-radius: 10px; border: 1px solid rgba(0,0,0,.15); padding: 8px; resize: vertical; }
.chips button.chip { border: 0; cursor: pointer; font: inherit; font-size: 12px; }
.cad-steps { display: flex; flex-direction: column; gap: 6px; margin-top: 8px; max-height: 420px; overflow-y: auto; }
.cad-say { background: #f3f7ff; border-radius: 10px; padding: 6px 10px; font-size: 13px; white-space: pre-line; }
.cad-tool { font-size: 12.5px; color: var(--ink-soft); }
.cad-tool details { margin-top: 2px; }
.cad-tool pre { background: #1f2330; color: #e6e6e6; padding: 8px; border-radius: 8px; font-size: 11.5px; max-height: 220px; overflow: auto; white-space: pre-wrap; text-align: left; }
.cad-res.err { color: #8c1d18; font-size: 12px; background: #fdecea; border-radius: 8px; padding: 4px 8px; }
.cad-shot { border: 0; padding: 0; background: none; cursor: zoom-in; align-self: flex-start; }
.cad-shot img { max-width: 100%; max-height: 220px; border-radius: 8px; border: 1px solid rgba(0,0,0,.1); }
.cad-sum { margin-top: 8px; background: #fffaf0; border-radius: 10px; padding: 8px 10px; white-space: pre-line; font-size: 13.5px; }

/* الموظف شغال بأدواته */
.msg .live-steps, .msg details.steps-done { display: flex; flex-direction: column; gap: 3px; margin: 6px 0 2px; }
.msg details.steps-done { margin: 0 0 6px; font-size: 12px; color: var(--ink-soft); }
.msg details.steps-done summary { cursor: pointer; }
.msg .step { font-size: 12.5px; color: var(--ink-soft); }
.msg .step span { opacity: .8; }
.msg .step.err { color: #8c1d18; }
.msg .stopw { margin-top: 6px; }
.msg .outs { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 8px; }
.msg .out { border: 1px solid rgba(0,0,0,.1); background: var(--card); border-radius: 10px; padding: 4px; cursor: pointer; font: inherit; font-size: 12px; }
.msg .out.img { display: flex; flex-direction: column; gap: 3px; max-width: 220px; }
.msg .out.img img { max-width: 210px; max-height: 210px; border-radius: 8px; object-fit: cover; }
.msg .out.img span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--ink-soft); }
.msg .out.vid { display: flex; flex-direction: column; gap: 4px; max-width: 280px; }
.msg .out.vid video { max-width: 280px; border-radius: 8px; background: #000; }
.msg .out.file { padding: 6px 10px; }
.btn.update { background: #2e7d32; color: #fff; font-weight: 700; }
.btn.update:disabled { background: #6b8f6d; opacity: 1; }

/* ===== لوحة الشغل ===== */
.board { width: 290px; flex: none; background: var(--paper); border-inline-end: 1px solid var(--line); overflow: auto; display: flex; flex-direction: column; }
.board .bh { display: flex; align-items: center; padding: 10px 12px; background: var(--paper-2); border-bottom: 1px solid var(--line); position: sticky; top: 0; z-index: 1; }
.board .bh b { font-size: 15px; }
.board .bh .x { margin-inline-start: auto; border: 0; background: none; font-size: 15px; }
.board .bs { padding: 8px 10px 4px; }
.board h4 { margin: 4px 0 6px; font-size: 13px; display: flex; align-items: center; gap: 6px; }
.board h4 span { background: var(--line); border-radius: 999px; padding: 0 8px; font-size: 12px; }
.board .need h4 span { background: #ffd166; }
.board .bi { background: var(--card); border: 1px solid var(--line); border-radius: 10px; padding: 7px 9px; margin-bottom: 6px; cursor: pointer; font-size: 13px; line-height: 1.5; }
.board .need .bi { border-inline-start: 4px solid #ffd166; }
.board .run .bi { border-inline-start: 4px solid var(--red); }
.board .done .bi { border-inline-start: 4px solid var(--ok); opacity: .9; }
.board .bi small { color: var(--ink-soft); font-size: 11px; }
.board .ba { display: flex; gap: 6px; margin-top: 5px; }
.board .ba button { border: 1px solid var(--line); background: var(--paper-2); border-radius: 8px; padding: 2px 9px; font-size: 12px; }
.board .ba button[data-b="approve"] { background: var(--ok); color: #fff; border-color: var(--ok); }
.board .be { color: var(--ink-soft); font-size: 12px; padding: 2px 2px 8px; }
.board .bhint { margin-top: auto; padding: 10px; font-size: 11px; color: var(--ink-soft); border-top: 1px dashed var(--line); }
.btn.on { background: rgba(255,255,255,.32); }
/* أزرار التاسك والموافقة في الشات */
.md li .li-task { margin-inline-start: 6px; border: 1px solid var(--line); background: var(--paper-2); border-radius: 8px; font-size: 11px; padding: 0 6px; opacity: 0; transition: opacity .15s; }
.msg:hover .md li .li-task, .md li .li-task:disabled { opacity: 1; }
.msg-acts { display: flex; gap: 6px; flex-wrap: wrap; margin-top: 6px; opacity: .55; transition: opacity .15s; }
.msg:hover .msg-acts { opacity: 1; }
.msg-acts button { border: 1px solid var(--line); background: var(--paper-2); border-radius: 8px; font-size: 11px; padding: 1px 8px; }
.composer .tags { display: flex; gap: 6px; align-items: center; flex-wrap: wrap; margin: 4px 0; }
.composer .tags button { border: 1px dashed var(--red); color: var(--red-dark); background: transparent; border-radius: 10px; font-size: 12px; padding: 0 8px; }
.composer .tags span { font-size: 11px; color: var(--ink-soft); }

.board .bi.wa { border-inline-start-color: #25d366; cursor: default; }
.board .bi.wa textarea { width: 100%; margin-top: 5px; border: 1px solid var(--line); border-radius: 8px; padding: 5px 7px; font-size: 12px; resize: vertical; }
.board .bi .err { color: #b3261e; display: block; }
.board .ba button[data-w="send"] { background: #25d366; color: #fff; border-color: #25d366; }

/* ===== أوضة الاجتماعات ===== */
.meeting { position: fixed; inset: 0; z-index: 900; background: radial-gradient(circle at 50% 30%, #3b2a20, #15100c 75%); color: #f3ebe1; display: flex; }
.mt-x { border: 0; background: rgba(255,255,255,.12); color: #fff; border-radius: 10px; width: 34px; height: 34px; font-size: 15px; }
.mt-setup { margin: auto; width: min(860px, 94vw); max-height: 94vh; overflow: auto; background: rgba(28,21,18,.92); border: 1px solid #5a4636; border-radius: 18px; padding: 20px 24px; position: relative; }
.mt-setup .mt-x { position: absolute; inset-inline-end: 14px; top: 14px; }
.mt-setup h2 { margin: 0 0 14px; }
.mt-kinds { display: flex; gap: 14px; margin-bottom: 12px; font-size: 15px; }
.mt-people { display: grid; grid-template-columns: repeat(auto-fill, minmax(118px, 1fr)); gap: 8px; margin-bottom: 12px; }
.mt-p { display: flex; flex-direction: column; align-items: center; gap: 3px; padding: 8px; border-radius: 12px; border: 1px solid #4a3a2e; cursor: pointer; position: relative; }
.mt-p input { position: absolute; top: 6px; inset-inline-start: 6px; }
.mt-p img { width: 56px; height: 56px; border-radius: 50%; object-fit: cover; }
.mt-p small { opacity: .65; font-size: 11px; text-align: center; }
.mt-p:has(input:checked) { background: rgba(203,85,118,.25); border-color: var(--red); }
.mt-topic { display: flex; flex-direction: column; gap: 4px; margin-bottom: 12px; }
.mt-topic input { padding: 9px 11px; border-radius: 10px; border: 1px solid #5a4636; background: #241b16; color: #fff; }
.mt-past { display: flex; flex-direction: column; gap: 6px; }
.mt-past button { text-align: start; background: #241b16; color: #f3ebe1; border: 1px solid #4a3a2e; border-radius: 10px; padding: 8px 10px; }
.mt-past small { display: block; opacity: .6; font-size: 11px; }
.mt-room { flex: 1; display: flex; flex-direction: column; min-height: 0; width: min(1000px, 100%); margin: 0 auto; }
.mt-head { display: flex; align-items: center; gap: 12px; padding: 12px 16px; }
.mt-head small { display: block; opacity: .6; font-size: 12px; }
.mt-head .sp { flex: 1; }
.mt-table { margin: 4px 16px 10px; padding: 14px; border-radius: 80px; background: linear-gradient(#8a5a2b, #6b4420); box-shadow: inset 0 2px 10px rgba(0,0,0,.5), 0 8px 20px rgba(0,0,0,.5); display: flex; justify-content: center; gap: 18px; flex-wrap: wrap; }
.mt-seat { display: flex; flex-direction: column; align-items: center; gap: 3px; font-size: 12px; transition: transform .2s; }
.mt-seat img, .mt-av { width: 54px; height: 54px; border-radius: 50%; object-fit: cover; border: 3px solid rgba(255,255,255,.25); }
.mt-av.islam { display: grid; place-items: center; background: var(--red); font-weight: 700; font-size: 12px; }
.mt-seat.talking { transform: translateY(-4px); }
.mt-seat.talking img { border-color: #ffd166; box-shadow: 0 0 14px #ffd166; }
.mt-log { flex: 1; overflow: auto; padding: 6px 18px; display: flex; flex-direction: column; gap: 10px; }
.mt-line { display: flex; gap: 10px; align-items: flex-start; }
.mt-line img { width: 34px; height: 34px; border-radius: 50%; object-fit: cover; flex: none; }
.mt-say { background: rgba(255,255,255,.06); border: 1px solid rgba(255,255,255,.08); border-radius: 4px 14px 14px 14px; padding: 7px 12px; max-width: 80%; line-height: 1.6; }
.mt-say b { display: block; color: #ffb3c7; font-size: 12px; }
.mt-say .md p { margin: 2px 0; }
.mt-line.me { flex-direction: row-reverse; }
.mt-line.me .mt-say { background: rgba(203,85,118,.35); border-radius: 14px 4px 14px 14px; }
.mt-line.me .mt-say b { color: #fff; }
.mt-sys { align-self: center; font-size: 12px; background: rgba(47,143,78,.25); border: 1px solid rgba(47,143,78,.5); border-radius: 10px; padding: 4px 10px; }
.mt-typing { font-size: 12px; opacity: .7; font-style: italic; }
.mt-compose { padding: 8px 16px 14px; }
.mt-compose .row { display: flex; gap: 8px; align-items: flex-end; }
.mt-compose textarea { flex: 1; border-radius: 12px; border: 1px solid #5a4636; background: #241b16; color: #fff; padding: 9px 11px; resize: none; }
.mt-compose .tags { display: flex; gap: 6px; align-items: center; flex-wrap: wrap; margin-bottom: 6px; }
.mt-compose .tags button { border: 1px dashed #ffb3c7; color: #ffb3c7; background: transparent; border-radius: 10px; font-size: 12px; padding: 0 8px; }
.mt-compose .tags span { font-size: 11px; opacity: .6; }
.mt-minutes { margin: 0 16px 10px; background: #fbf7f2; color: var(--ink); border-radius: 14px; padding: 12px 16px; max-height: 42vh; overflow: auto; }
.mt-minutes h3 { margin: 0 0 6px; } .mt-minutes h3 small { font-weight: 400; color: var(--ink-soft); font-size: 12px; }
.mt-minutes h4 { margin: 10px 0 4px; }
.mt-task { display: flex; align-items: center; gap: 10px; padding: 6px 0; border-top: 1px dashed var(--line); }
.mt-task > div { flex: 1; } .mt-task small { display: block; color: var(--ink-soft); }
.mt-task .ok { color: var(--ok); font-weight: 700; }

/* ===== الكالندر ===== */
.cal-head { display: flex; align-items: center; justify-content: center; gap: 14px; margin-bottom: 8px; }
.cal-grid { display: grid; grid-template-columns: repeat(7, 1fr); gap: 4px; margin-bottom: 12px; }
.cdn { text-align: center; font-size: 12px; color: var(--ink-soft); }
.cd { min-height: 70px; border: 1px solid var(--line); border-radius: 8px; padding: 3px 4px; font-size: 11px; cursor: pointer; background: var(--card); display: flex; flex-direction: column; gap: 2px; overflow: hidden; }
.cd.empty { border: 0; background: none; cursor: default; }
.cd.today { border-color: var(--red); box-shadow: inset 0 0 0 1px var(--red); }
.cd.sel { background: #fff3f6; }
.cd b { font-size: 12px; }
.ce { background: var(--paper-2); border-radius: 5px; padding: 0 4px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.ce.meeting { background: #fde3ea; } .ce.visit { background: #e3f3e8; } .ce.deadline { background: #fff1d6; } .ce.post { background: #e6ecff; }
.ce.proposed { border: 1px dashed var(--warn); }
.cd .more { color: var(--ink-soft); }
.cal-form { display: grid; grid-template-columns: 2fr 1fr 1fr 1fr; gap: 6px; margin-bottom: 8px; }
.cal-form input, .cal-form select { padding: 7px 8px; border: 1px solid var(--line); border-radius: 8px; }
.cal-people { display: flex; flex-wrap: wrap; gap: 4px 12px; font-size: 13px; margin-bottom: 6px; }
.card.ev { display: flex; gap: 10px; align-items: center; } .card.ev > div:first-child { flex: 1; }
.board .today .bi { border-inline-start: 4px solid #6c8cff; }

/* أوضة الاجتماعات على صورة إسلام */
.meeting { background: #141012 url('../assets/meeting-room.jpg') center / cover no-repeat; }
.meeting::before { content: ''; position: absolute; inset: 0; background: rgba(10,8,9,.55); pointer-events: none; }
.meeting > * { position: relative; }
.mt-room { background: rgba(12,10,11,.55); }
.mt-stage { position: relative; aspect-ratio: 2 / 1; max-height: 46vh; margin: 0 auto 8px; width: min(100%, calc(46vh * 2)); background: url('../assets/meeting-room.jpg') center / cover no-repeat; border-radius: 14px; overflow: hidden; box-shadow: 0 10px 30px rgba(0,0,0,.6); flex: none; }
.mt-stage .mt-seat { position: absolute; transform: translate(-50%, -100%); display: block; }
.mt-stage .mt-seat img { height: 100%; width: auto; border: 0; border-radius: 0; filter: drop-shadow(0 4px 6px rgba(0,0,0,.6)) brightness(.92); }
.mt-stage .mt-seat .nm { position: absolute; bottom: -2px; left: 50%; transform: translateX(-50%); background: rgba(203,85,118,.9); color: #fff; font-size: 11px; padding: 0 7px; border-radius: 8px; white-space: nowrap; }
.mt-stage .mt-seat.talking img { filter: drop-shadow(0 0 10px #ffb3c7) drop-shadow(0 0 4px #ffd166) brightness(1.05); }
.mt-stage .mt-seat.talking { animation: talkbob .6s ease-in-out infinite alternate; }
@keyframes talkbob { to { transform: translate(-50%, -101.5%); } }
.mt-bub { position: absolute; top: -6px; left: 50%; transform: translateX(-50%); background: #fff; color: #333; border-radius: 10px; padding: 0 8px; font-weight: 700; }
.mt-bar { display: flex; align-items: center; gap: 8px; margin-bottom: 10px; } .mt-bar .sp { flex: 1; }
.mt-pm { display: block; width: 100%; text-align: start; background: rgba(36,27,22,.85); color: #f3ebe1; border: 1px solid #5a4636; border-radius: 12px; padding: 10px 12px; margin-bottom: 8px; cursor: pointer; }
.mt-pm:hover { border-color: var(--red); }
.mt-pm small { display: block; opacity: .65; font-size: 12px; margin-top: 2px; }
.mt-pm-sum { margin-top: 6px; font-size: 13px; opacity: .9; }
.mt-pm .live { background: var(--ok); color: #fff; border-radius: 8px; padding: 0 6px; font-size: 11px; }
.mt-empty { opacity: .7; padding: 20px 0; }
.mt-setup { background: rgba(20,15,13,.9); backdrop-filter: blur(4px); }

/* ===== شريط البرامج (أوتوكاد، سكتش اب، واتساب، تليجرام) ===== */
.dock { position: absolute; left: 12px; bottom: 12px; z-index: 30; display: flex; gap: 6px; padding: 6px; border-radius: 14px; background: rgba(20, 14, 20, .72); backdrop-filter: blur(6px); box-shadow: 0 6px 20px rgba(0,0,0,.35); }
.dock button { position: relative; width: 44px; height: 44px; border-radius: 11px; border: 0; cursor: pointer; color: #fff; font: 700 15px/1 system-ui, sans-serif; display: grid; place-items: center; transition: transform .15s; }
.dock button:hover { transform: translateY(-3px) scale(1.06); }
.dock button .dot { position: absolute; top: 3px; right: 3px; width: 9px; height: 9px; border-radius: 50%; border: 2px solid rgba(20,14,20,.9); }
.dock .i-acad { background: linear-gradient(135deg, #e2231a, #8f1510); }
.dock .i-skp { background: linear-gradient(135deg, #005f9e, #003a63); }
.dock .i-wa { background: linear-gradient(135deg, #25d366, #128c7e); font-size: 20px; }
.dock .i-tg { background: linear-gradient(135deg, #2aabee, #1b7fc0); font-size: 20px; }
.dock .i-ig { background: linear-gradient(45deg, #f9ce34, #ee2a7b, #6228d7); font-size: 20px; }
.light-on { background: #2bd96b; box-shadow: 0 0 6px #2bd96b; }
.light-warn { background: #ffb020; box-shadow: 0 0 6px #ffb020; }
.light-err { background: #ff4d4d; box-shadow: 0 0 6px #ff4d4d; }
.light-off { background: #8a8a8a; }
.conn { display: grid; gap: 6px; }
.conn-row { display: flex; align-items: center; gap: 10px; padding: 6px 8px; border-radius: 10px; background: rgba(0,0,0,.04); }
.conn-row .dot { width: 11px; height: 11px; border-radius: 50%; flex: none; }
.conn-row b { min-width: 86px; }
.conn-row small { flex: 1; opacity: .8; }
.tg-tabs { display: flex; gap: 6px; flex-wrap: wrap; margin-bottom: 10px; }
.tg-tabs button { display: flex; align-items: center; gap: 6px; padding: 5px 10px; border-radius: 20px; border: 1px solid rgba(0,0,0,.15); background: var(--card); cursor: pointer; font: inherit; }
.tg-tabs button.cur { background: var(--pink, #e84a8a); color: #fff; border-color: transparent; }
.tg-tabs .dot { width: 8px; height: 8px; border-radius: 50%; }

.tcount { display: inline-grid; place-items: center; min-width: 18px; height: 18px; padding: 0 5px; border-radius: 9px; background: #e84a8a; color: #fff; font-size: 11px; font-weight: 700; }
.tfilters { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; margin-bottom: 10px; }
.tfilters [data-tf] { padding: 4px 10px; border-radius: 16px; border: 1px solid rgba(0,0,0,.14); background: transparent; cursor: pointer; font: inherit; font-size: 13px; color: inherit; }
.tfilters [data-tf].cur { background: #e84a8a; color: #fff; border-color: transparent; }
.tfilters small { opacity: .75; }

/* خطة عمل المشروع */
.pwhos { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; margin: 4px 0 8px; }
.pwho { display: inline-flex; align-items: center; gap: 5px; padding: 3px 9px 3px 4px; border-radius: 16px; background: rgba(232,74,138,.09); font-size: 13px; }
.pwho img, .pl-face { width: 22px; height: 22px; border-radius: 50%; object-fit: cover; vertical-align: middle; }
.q-table.plan td { vertical-align: middle; }
.q-table.plan tr.done td { opacity: .6; }
.q-table.plan tr.done td:nth-child(2) { text-decoration: line-through; }
.q-table.plan tr.late td:nth-child(5) { color: #d33; font-weight: 700; }
.pl-st { border: 0; background: transparent; cursor: pointer; font: inherit; white-space: nowrap; }
.pl-act { white-space: nowrap; }
.pl-act .x { border: 0; background: transparent; cursor: pointer; opacity: .5; }
.pl-add { display: flex; gap: 6px; flex-wrap: wrap; margin-top: 8px; }
.pl-add select, .pl-add input { min-width: 0; }

.q-table.fu td { vertical-align: top; }
.q-table.fu .fu-text { font-size: 13px; max-width: 320px; }
.q-table.fu tr.sent td, .q-table.fu tr.skipped td { opacity: .6; }
#toneText, #fuText { width: 100%; box-sizing: border-box; font: inherit; }
.bi.col .col-to { width: 100%; box-sizing: border-box; margin: 4px 0; padding: 4px 6px; border-radius: 6px; border: 1px solid rgba(0,0,0,.15); font: inherit; font-size: 12px; }

/* خلية النحل */
.token .act { position: absolute; top: -6px; inset-inline-start: 62%; font-size: 15px; background: rgba(255,255,255,.92); border-radius: 50%; width: 24px; height: 24px; display: grid; place-items: center; box-shadow: 0 2px 6px rgba(0,0,0,.3); animation: actpop .35s ease-out, actbob 2s ease-in-out .35s infinite; pointer-events: none; }
@keyframes actpop { from { transform: scale(0); } to { transform: scale(1); } }
@keyframes actbob { 50% { transform: translateY(-3px); } }
.token.stepped-out { opacity: 0; pointer-events: none; }
.token.walking .body { animation: walk .42s ease-in-out infinite; }
@keyframes walk { 0%, 100% { transform: translateY(0) rotate(-1.5deg); } 50% { transform: translateY(-4%) rotate(1.5deg); } }
.speed-pick{display:flex;flex-wrap:wrap;gap:6px;align-items:center;margin:6px 0}
.speed-pick .chip{cursor:pointer;display:inline-flex;gap:4px;align-items:center}
.st.queued{background:#3b3f73;color:#fff}
.wg-week{display:grid;grid-template-columns:repeat(auto-fill,minmax(230px,1fr));gap:8px;margin:8px 0}
.wg-day{border:1px solid var(--line,#e6d7dd);border-radius:10px;padding:8px;display:flex;flex-direction:column;gap:6px}
.wg-day.today{border-color:#c2185b;box-shadow:0 0 0 2px #f3c1d3}
.wg-day textarea{width:100%}
.wg-it{display:flex;flex-wrap:wrap;gap:4px;align-items:center;background:rgba(0,0,0,.03);padding:6px;border-radius:8px}
.wg-it textarea{flex:1 1 100%}

/* كتالوج الموردين */
.sup-cats { display: flex; flex-wrap: wrap; gap: 6px; margin: 8px 0; }
.sup-cats .chip.on { background: var(--accent, #c9a227); color: #111; }
.sup-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(260px, 1fr)); gap: 10px; max-height: 60vh; overflow: auto; }
.sup-card { border: 1px solid rgba(128,128,128,.3); border-radius: 10px; overflow: hidden; display: flex; flex-direction: column; font-size: 13px; }
.sup-card img { width: 100%; height: 170px; object-fit: cover; cursor: zoom-in; background: #0002; }
.sup-noimg { height: 80px; display: grid; place-items: center; font-size: 34px; opacity: .5; }
.sup-info { padding: 8px 10px; display: flex; flex-direction: column; gap: 4px; }
.sup-stars span { cursor: pointer; color: #8886; font-size: 17px; }
.sup-stars span.on { color: #f5b400; }
.sup-why { background: #f5b40022; border-radius: 6px; padding: 4px 6px; }

/* الإملاء اليدوي: شريط مستوى الصوت جوه الزرار + التايمر في النص */
.mic.rec { animation: none; background: linear-gradient(90deg, #ff6b6b 0 calc(var(--lvl, 0) * 100%), #c73a3a calc(var(--lvl, 0) * 100%) 100%); color: #fff; font-variant-numeric: tabular-nums; }

/* ======================================================================
   0.25: شريط علوي على سطر واحد، لوحة شغل ثابتة غامقة، درج غامق،
   الشاشة المقسومة (واتساب / ميتا)، الكالندر الموحد، حساب الكميات في المشروع
   ====================================================================== */
.topbar { flex-wrap: nowrap; gap: 12px; padding: 8px 14px; min-width: 0; }
.brand { flex: none; }
.logo img { height: 34px; }
.status { flex: none; gap: 8px; }
.actions { display: flex; flex-wrap: nowrap; gap: 4px; flex: none; }
.actions .btn {
  display: inline-flex; align-items: center; gap: 6px; white-space: nowrap;
  padding: 7px 11px; border-radius: 10px; font-size: 13px; font-weight: 600; line-height: 1;
  background: rgba(255,255,255,.12); border: 1px solid rgba(255,255,255,.16);
}
.actions .btn:hover { background: rgba(255,255,255,.26); }
.actions .btn i { font-style: normal; font-size: 15px; line-height: 1; }
.actions .btn .count { margin: 0; padding: 2px 6px; font-size: 11px; line-height: 1; }
.actions .btn.update { background: #ffd166; color: var(--ink); border-color: #ffd166; }
@media (max-width: 1480px) { .brand-sub { display: none; } .spend { display: none; } }
@media (max-width: 1320px) { .actions .btn span { display: none; } .actions .btn { padding: 7px 9px; } .pill { display: none; } }

/* ألوان اللوحات الغامقة */
.board, .drawer, .ws-side, .ws-bar {
  --paper: #18181d; --paper-2: #202027; --card: #202027; --line: #2e2e38;
  --ink: #f4f4f6; --ink-soft: #a8a8b3; --red: #e86a92; --red-dark: #c94d77;
  color: var(--ink); color-scheme: dark;
}
.board input, .board textarea, .board select,
.drawer input, .drawer textarea, .drawer select,
.ws-side input, .ws-side textarea, .ws-side select { color: var(--ink); background: #15151a; border-color: var(--line); }
.drawer ::placeholder, .ws-side ::placeholder, .board ::placeholder { color: #6f6f7a; }
.drawer .st.running, .ws-side .st.running { background: #3a3220; color: #ffd98a; }
.drawer .st.review, .ws-side .st.review { background: #1f2e45; color: #9cc6ff; }
.drawer .st.approved { background: #1d3527; color: #8fe0aa; }
.drawer .st.error { background: #3d2023; color: #ff9b94; }
.drawer .msg.err { background: #3d2023; color: #ffb4ae; }
.drawer .btn.ghost, .ws-side .btn.ghost, .board .btn.ghost { background: #2a2a33; color: var(--ink); }
.drawer .btn.ghost:hover, .ws-side .btn.ghost:hover { background: #34343f; }
.drawer .btn:not(.primary):not(.ok):not(.ghost), .ws-side .btn:not(.primary):not(.ok):not(.ghost) { background: #2a2a33; color: var(--ink); }
.drawer .md code { background: #2a2a33; }
.drawer .chip { background: #2a2a33; }
.drawer .tfilters [data-tf] { border-color: var(--line); }

/* لوحة الشغل: ثابتة يمين */
.board { width: 260px; flex: none; background: #18181d; border-inline-end: 1px solid #2e2e38; overflow-y: auto; overflow-x: hidden; display: flex; flex-direction: column; scrollbar-width: thin; scrollbar-color: #3a3a46 transparent; }
.board .bh { display: flex; align-items: baseline; gap: 8px; padding: 12px 12px 10px; background: #18181d; border-bottom: 1px solid #2e2e38; position: sticky; top: 0; z-index: 1; }
.board .bh b { font-size: 15px; letter-spacing: .2px; }
.board .bh small { color: var(--ink-soft); font-size: 11px; margin-inline-start: auto; }
.board .bs { padding: 10px 10px 4px; border-bottom: 1px solid #23232b; }
.board h4 { margin: 0 0 8px; font-size: 12.5px; font-weight: 700; color: #e9e9ee; display: flex; align-items: center; gap: 6px; }
.board h4 span { margin-inline-start: auto; background: #2a2a33; color: var(--ink-soft); border-radius: 999px; padding: 1px 8px; font-size: 11px; }
.board .need h4 span { background: var(--red); color: #fff; }
.board .rev h4 span { background: #2a4a7a; color: #cfe2ff; }
.board .bi { background: #202027; border: 1px solid #2e2e38; border-inline-start: 3px solid #3a3a46; border-radius: 10px; padding: 8px 9px; margin-bottom: 7px; cursor: pointer; font-size: 12.5px; line-height: 1.55; color: var(--ink); transition: background .15s, border-color .15s; overflow-wrap: anywhere; }
.board .bi:hover { background: #262630; }
.board .bi b { color: #fff; }
.board .bi small { color: var(--ink-soft); font-size: 11px; display: block; }
.board .need .bi { border-inline-start-color: var(--red); }
.board .run .bi { border-inline-start-color: #ffb547; }
.board .rev .bi { border-inline-start-color: #6aa3ff; }
.board .rev .bi.late { border-inline-start-color: #ff6b6b; }
.board .today .bi { border-inline-start-color: #8b7bff; }
.board .done .bi { border-inline-start-color: #3fbf73; opacity: .85; }
.board .bi.wa { border-inline-start-color: #25d366; cursor: default; }
.board .bi.so { cursor: default; }
.board .bi.so .dk-thumb { float: left; width: 42px; height: 42px; object-fit: cover; border-radius: 8px; margin: 0 0 4px 6px; background: #2a2a33; display: grid; place-items: center; font-size: 18px; }
.board .bi textarea, .board .bi input { width: 100%; margin-top: 6px; border: 1px solid #2e2e38; border-radius: 8px; padding: 5px 7px; font-size: 12px; resize: vertical; }
.board .ba { display: flex; flex-wrap: wrap; gap: 5px; margin-top: 6px; clear: both; }
.board .ba button { border: 1px solid #3a3a46; background: #2a2a33; color: var(--ink); border-radius: 8px; padding: 3px 9px; font-size: 11.5px; }
.board .ba button:hover { background: #34343f; }
.board .ba button[data-b="approve"], .board .ba button[data-pe="ok"], .board .ba button[data-pt="ok"], .board .ba button[data-s="ok"], .board .ba button[data-s="pub"] { background: #2f8f4e; border-color: #2f8f4e; color: #fff; }
.board .ba button[data-w="send"] { background: #25d366; color: #08210f; border-color: #25d366; font-weight: 700; }
.board .be { color: var(--ink-soft); font-size: 12px; padding: 0 2px 8px; }
.board details.done summary { list-style: none; cursor: pointer; }
.board details.done summary::-webkit-details-marker { display: none; }
.board details.done summary h4::before { content: '▸'; color: var(--ink-soft); }
.board details.done[open] summary h4::before { content: '▾'; }
.board .bhint { margin-top: auto; padding: 10px 12px; font-size: 11px; color: var(--ink-soft); border-top: 1px dashed #2e2e38; }
.board .bhint b { color: var(--red); }
.board .bi .err { color: #ff9b94; }

/* الدرج الشمال: غامق */
.drawer { background: #18181d; box-shadow: 10px 0 30px rgba(0,0,0,.45); border-inline-start: 1px solid #2e2e38; }
.drawer .profile { background: linear-gradient(180deg, #202027, #18181d); border-bottom-color: #2e2e38; }
.drawer .profile .sub { color: var(--ink-soft); }
.drawer .tabs { background: #18181d; border-bottom-color: #2e2e38; overflow-x: auto; scrollbar-width: thin; }
.drawer .tabs button { color: var(--ink-soft); white-space: nowrap; }
.drawer .tabs button.active { color: #fff; border-bottom-color: var(--red); }
.drawer .close { background: #2a2a33; color: var(--ink); }
.drawer .close:hover { background: #34343f; }
.drawer .msg.char { background: #202027; border-color: #2e2e38; color: var(--ink); }
.drawer .msg.islam { background: var(--red); }
.drawer .composer { background: #18181d; border-top-color: #2e2e38; }
.drawer .card { background: #202027; border-color: #2e2e38; }
.drawer .card h4 { color: #fff; }
.drawer .card .meta, .drawer .hint, .drawer .muted { color: var(--ink-soft); }
.drawer .sq { background: #202027; color: var(--ink); border-color: #2e2e38; }
.drawer .sq:hover { background: #2a2a33; border-color: var(--red); }
.drawer h3.sec { color: var(--red); }
.drawer table, .drawer td, .drawer th { border-color: #2e2e38 !important; }

/* تاجات التاسك (ميعاد/تكرار) */
.tags { display: flex; flex-wrap: wrap; gap: 4px; margin: 2px 0 4px; }
.tags .tag { font-size: 11px; padding: 1px 8px; border-radius: 999px; background: var(--paper-2); color: var(--ink-soft); border: 1px solid var(--line); }
.tags .tag.rec { background: rgba(139,123,255,.16); color: #8b7bff; border-color: rgba(139,123,255,.35); }
.tags .tag.late { background: rgba(255,107,107,.15); color: #ff6b6b; border-color: rgba(255,107,107,.35); }
.st.scheduled { background: #ece9ff; color: #4a3db0; }
.st.proposed { background: #fff1d6; color: #7a5400; }
.drawer .st.scheduled { background: #2a2550; color: #c3bbff; }
.drawer .st.proposed { background: #3a3220; color: #ffd98a; }

/* الشاشة المقسومة */
.ws { flex: 1; min-width: 0; display: grid; grid-template-columns: minmax(0, 2fr) minmax(300px, 1fr); background: #111116; }
.ws-main { display: flex; flex-direction: column; min-width: 0; min-height: 0; }
.ws-bar { display: flex; align-items: center; gap: 6px; padding: 7px 10px; background: #18181d; border-bottom: 1px solid #2e2e38; }
.ws-bar b { font-size: 14px; }
.ws-slot { flex: 1; position: relative; min-height: 0; background: #0e0e12; }
.ws-loading { position: absolute; inset: 0; display: grid; place-items: center; color: #a8a8b3; font-size: 14px; padding: 20px; text-align: center; }
.ws-side { background: #18181d; border-inline-start: 1px solid #2e2e38; display: flex; flex-direction: column; min-height: 0; overflow-y: auto; padding: 10px 12px; gap: 8px; scrollbar-width: thin; }
.ws-tabs, .pills, .seg, .ptabs { display: flex; gap: 4px; flex-wrap: wrap; }
.ws-tabs button, .pills button, .seg button, .ptabs button { border: 1px solid var(--line); background: transparent; color: var(--ink-soft); border-radius: 999px; padding: 5px 12px; font-size: 12.5px; display: inline-flex; gap: 5px; align-items: center; }
.ws-tabs button.on, .pills button.on, .seg button.on, .ptabs button.on { background: var(--red); border-color: var(--red); color: #fff; }
.pills button.hot:not(.on) { border-color: var(--red); color: var(--red); }
.pills small { opacity: .8; }
.ws-body { display: flex; flex-direction: column; gap: 8px; }
.who-pick { display: flex; gap: 8px; }
.who-pick button { flex: 1; display: flex; align-items: center; gap: 8px; padding: 6px 8px; border-radius: 12px; border: 1px solid var(--line); background: #202027; color: var(--ink); }
.who-pick button img { width: 34px; height: 34px; border-radius: 50%; object-fit: cover; }
.who-pick button.on { border-color: var(--red); box-shadow: inset 0 0 0 1px var(--red); }
.wa-chat { background: #202027; border: 1px solid #2e2e38; border-radius: 12px; padding: 8px 10px; }
.wa-chat .row { display: flex; align-items: center; gap: 6px; }
.wa-chat b { font-size: 14px; color: #fff; }
.wa-l { font-size: 12px; color: var(--ink-soft); margin-top: 4px; line-height: 1.5; }
.wa-l b { font-size: 11px; color: #9cc6ff; }
.wa-l.me b { color: #8fe0aa; }
.wa-sched { display: flex; gap: 6px; margin-top: 6px; }
.wa-sched input { flex: 1; border-radius: 8px; padding: 4px 6px; border: 1px solid var(--line); }
.ws-h { margin: 6px 0 2px; font-size: 13px; }
.ws-card, .so-card { background: #202027; border: 1px solid #2e2e38; border-radius: 12px; padding: 8px 10px; display: flex; flex-direction: column; gap: 5px; font-size: 12.5px; }
.ws-card textarea, .so-card textarea, .so-card input, .so-card select { width: 100%; border-radius: 8px; padding: 6px 8px; border: 1px solid var(--line); font-size: 12.5px; }
.so-card select { width: auto; }
.so-card .row { display: flex; align-items: center; gap: 8px; justify-content: space-between; }
.so-card.approved { border-color: #2f8f4e; }
.so-card.published { opacity: .7; }
.so-media { display: flex; gap: 6px; overflow-x: auto; padding-bottom: 2px; }
.so-media img, .so-media video { height: 92px; max-width: 140px; border-radius: 8px; object-fit: cover; background: #0e0e12; cursor: grab; flex: none; }
.so-cap { margin: 0; color: var(--ink-soft); line-height: 1.5; }
.ws-head { display: flex; align-items: center; gap: 10px; }
.ws-head img { width: 40px; height: 40px; border-radius: 50%; object-fit: cover; }
.ws-head div { display: flex; flex-direction: column; }
.ws-side .btns { display: flex; gap: 6px; flex-wrap: wrap; align-items: center; }
.ws-side label.field { margin-bottom: 4px; }
.ws-side .count { background: var(--red); color: #fff; }
body.ws-open .toast { inset-inline-start: auto; left: 18px; transform: none; bottom: 46px; max-width: 30vw; }
.drawer .so-card { margin-bottom: 8px; }

/* الكالندر الموحد */
.modal-card.wide { width: min(1080px, 95vw); max-height: 90vh; }
.cal-top { display: flex; align-items: center; gap: 10px; margin-bottom: 8px; flex-wrap: wrap; }
.cal-top h2 { margin: 0; }
.cal-top .seg button, .pills button, .ptabs button { color: var(--ink-soft); }
#calRoot .pills { margin-bottom: 10px; }
.cd.fri, .wk-col.fri { background: #faf6f0; }
.ce { cursor: pointer; font-size: 11px; line-height: 1.6; }
.ce.tk { background: #eef3ff; } .ce.tk.review { background: #e3f0ff; color: #0b4a8b; } .ce.tk.approved { background: #e3f5e8; opacity: .75; }
.ce.tk.late { background: #fde3e3; color: #8c1d18; }
.ce.rec { background: #ece9ff; color: #3a2f99; } .ce.rec.proposed { border: 1px dashed #7a5400; }
.ce.ev { background: var(--paper-2); }
.wk-grid { display: grid; grid-template-columns: repeat(7, minmax(0, 1fr)); gap: 6px; margin-bottom: 12px; }
.wk-col { border: 1px solid var(--line); border-radius: 10px; padding: 6px; min-height: 260px; display: flex; flex-direction: column; gap: 4px; background: var(--card); cursor: pointer; }
.wk-col.today { border-color: var(--red); box-shadow: inset 0 0 0 1px var(--red); }
.wk-col .ce { white-space: normal; }
.wk-h { font-weight: 700; font-size: 12px; text-align: center; padding-bottom: 4px; border-bottom: 1px dashed var(--line); margin-bottom: 2px; }
.agenda { display: flex; flex-direction: column; gap: 10px; margin-bottom: 12px; max-height: 46vh; overflow: auto; }
.ag-day h4 { margin: 0 0 4px; font-size: 13px; color: var(--red); }
.ag-row { padding: 2px 0; }
.ag-row .ce { white-space: normal; display: inline; padding: 2px 6px; }
.cf-grid { display: grid; grid-template-columns: 1fr 2fr; gap: 8px; }
.cf-grid3 { display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 8px; }
.cf-days { display: flex; flex-wrap: wrap; gap: 4px 12px; margin-bottom: 8px; font-size: 13px; }
.cf-days .fri { color: var(--warn); }
.cal-form-card { border-color: var(--red); }
.card.task h4 { display: flex; flex-wrap: wrap; align-items: center; gap: 4px; }

/* حساب الكميات جوه المشروع */
.ptabs { margin: -4px 0 12px; }
.pb-calc h4 { display: flex; align-items: center; gap: 8px; }
.pb-total { margin-inline-start: auto; color: var(--ok); font-size: 15px; }
.pb-details { margin-top: 8px; }
.pb-details tr.tot td { border-top: 2px solid var(--line); }
.pb-sum { white-space: pre-wrap; font-size: 12px; background: var(--paper-2); border-radius: 8px; padding: 8px; max-height: 260px; overflow: auto; }
.pb-link { margin-top: 10px; }
.pb-link .row { display: flex; align-items: center; gap: 8px; margin: 4px 0; }
.cal-top { padding-inline-end: 44px; }
.modal-card.wide h2 { padding-inline-end: 0; }
`````

### `main.js` lines 1550–1683: split-screen workspace IPC (ws:attach/bounds/visible/detach/reload/popout/home/drag), WhatsApp assistant (wa:peek/assist/schedule), Kiro media inbox (kiroMediaIn), social:* IPC

`````js
/*1550*/ // ===== الشاشة المقسومة: واتساب أو Meta Business Suite (ثلثين) + لوحة الموظف (ثلث) =====
/*1551*/ const pageOf = (kind) => (kind === 'meta' ? meta : wa.page);
/*1552*/ let wsKind = null;
/*1553*/ function openWorkspace(kind) {
/*1554*/   if (!win || win.isDestroyed()) return;
/*1555*/   if (win.isMinimized()) win.restore();
/*1556*/   win.show(); win.focus();
/*1557*/   send('ws:open', { kind });
/*1558*/ }
/*1559*/ function registerWorkspaceIpc() {
/*1560*/   ipcMain.handle('ws:attach', (_e, { kind, bounds }) => {
/*1561*/     const k = kind === 'meta' ? 'meta' : 'wa';
/*1562*/     if (k === 'wa') { store.data.settings.waOn = true; store.save(); }
/*1563*/     for (const other of ['wa', 'meta']) if (other !== k) pageOf(other)?.detach();
/*1564*/     pageOf(k).attach(win, bounds);
/*1565*/     wsKind = k;
/*1566*/     return { ok: true };
/*1567*/   });
/*1568*/   ipcMain.on('ws:bounds', (_e, { kind, bounds }) => { if (kind === wsKind) pageOf(kind)?.setBounds(bounds); });
/*1569*/   ipcMain.on('ws:visible', (_e, { kind, visible }) => { if (kind === wsKind) pageOf(kind)?.setVisible(visible); });
/*1570*/   ipcMain.handle('ws:detach', (_e, kind) => { pageOf(kind)?.detach(); if (wsKind === kind) wsKind = null; return true; });
/*1571*/   ipcMain.handle('ws:reload', (_e, kind) => { pageOf(kind)?.reload(); return true; });
/*1572*/   ipcMain.handle('ws:popout', (_e, kind) => { pageOf(kind)?.popout(); if (wsKind === kind) wsKind = null; return true; });
/*1573*/   ipcMain.handle('ws:home', (_e, kind) => { const p = pageOf(kind); if (p) p.loadURL(p.url, p.ua ? { userAgent: p.ua } : undefined); return true; });
/*1574*/   // سحب ملف من لوحة كيرو وإفلاته جوه Meta Business Suite
/*1575*/   ipcMain.on('ws:drag', (e, file) => {
/*1576*/     if (typeof file !== 'string' || !fs.existsSync(file) || !SOCIAL_MEDIA.test(file)) return;
/*1577*/     const { nativeImage } = require('electron');
/*1578*/     let icon = /\.(jpe?g|png|webp)$/i.test(file) ? nativeImage.createFromPath(file) : null;
/*1579*/     if (!icon || icon.isEmpty()) icon = nativeImage.createFromPath(path.join(__dirname, 'assets', 'icon.png'));
/*1580*/     e.sender.startDrag({ file, icon: icon.resize({ width: 64 }) });
/*1581*/   });
/*1582*/ 
/*1583*/   // مساعد الواتساب: الشات المفتوح + الموظف يكتب الرد + ابعت أو جدول
/*1584*/   ipcMain.handle('wa:peek', async () => { try { return { ok: true, ...(await wa.peek(20)) }; } catch (err) { return { ok: false, error: friendlyError(err) }; } });
/*1585*/   ipcMain.handle('wa:assist', async (_e, { charId, chat, messages, instruction, previous }) => {
/*1586*/     const who = ['mohra', 'kiro'].includes(charId) ? charId : 'mohra';
/*1587*/     try {
/*1588*/       const tone = toneOf(who) || toneOf('mohra');
/*1589*/       const convo = (messages || []).slice(-15).map((m) => `${m.from || '؟'}${m.at ? ` (${m.at})` : ''}: ${m.text || (m.image ? '[صورة]' : '')}`).join('\n');
/*1590*/       const prompt = [
/*1591*/         `إسلام فاتح شات الواتساب "${chat || 'شات'}" وعايزك تكتبي/تكتب الرد.`,
/*1592*/         convo ? `## آخر الكلام في الشات\n${convo}` : '',
/*1593*/         `## تعليمات إسلام\n${instruction}`,
/*1594*/         previous ? `## الصيغة اللي فاتت (إسلام عايز صيغة تانية)\n${previous}` : '',
/*1595*/         '', '## أسلوبك في الواتساب (التزم بيه)', tone,
/*1596*/         '', 'اكتب الرد جاهز يتبعت زي ما هو، بالمصري، بأسلوبك وشخصيتك ومن غير توقيع (التوقيع بيتحط لوحده). من غير ملاحظات ولا أقواس ولا أسعار أو مواعيد إسلام ما قالهاش.',
/*1597*/       ].filter(Boolean).join('\n');
/*1598*/       const r = await brain.structured(who, prompt, { type: 'object', properties: { text: { type: 'string' } }, required: ['text'] }, { effort: 'low', timeoutMs: 3 * 60 * 1000 });
/*1599*/       return { ok: true, text: String(r.text || '').trim(), sign: waSign(who) };
/*1600*/     } catch (err) { return { ok: false, error: friendlyError(err) }; }
/*1601*/   });
/*1602*/   ipcMain.handle('wa:schedule', (_e, { charId, to, text, sendAt }) => {
/*1603*/     const d = new Date(sendAt);
/*1604*/     if (!to || !String(text || '').trim() || isNaN(d)) return { ok: false, error: 'لازم الشات والرسالة والميعاد' };
/*1605*/     const o = queueOutbox({ charId, chat: to, text, why: '🕒 جدولتها من شاشة الواتساب' });
/*1606*/     o.sendAt = d.getTime(); o.status = 'scheduled'; store.save(); send('outbox:changed', o);
/*1607*/     return { ok: true, id: o.id };
/*1608*/   });
/*1609*/ 
/*1610*/   // طابور ميتا بتاع كيرو
/*1611*/   ipcMain.handle('social:list', () => social.publicList());
/*1612*/   ipcMain.handle('social:update', (_e, { id, patch }) => { const it = social.update(id, patch || {}); send('social:changed', {}); if (it && patch?.status === 'published') store.addActivity('kiro', `إسلام نشر ${it.kind === 'story' ? 'الستوري' : it.kind === 'reel' ? 'الريلز' : 'البوست'} ✅`); return !!it; });
/*1613*/   ipcMain.handle('social:remove', (_e, id) => { social.remove(id); send('social:changed', {}); return true; });
/*1614*/   ipcMain.handle('social:folder', (_e, id) => { const it = social.get(id); if (!it) return false; const dir = social.folder(it); if (!process.env.IBTKAR_NO_OPEN) shell.openPath(dir); return dir; });
/*1615*/   ipcMain.handle('social:inbox', () => { fs.mkdirSync(social.inbox, { recursive: true }); if (!process.env.IBTKAR_NO_OPEN) shell.openPath(social.inbox); return social.inbox; });
/*1616*/   ipcMain.handle('social:redraft', async (_e, id) => { const it = social.get(id); if (!it) return { ok: false }; try { await kiroCaption(it); return { ok: true }; } catch (err) { return { ok: false, error: friendlyError(err) }; } });
/*1617*/   ipcMain.handle('social:add', async () => {
/*1618*/     const r = await dialog.showOpenDialog(win, { title: 'صور أو فيديوهات لإنستجرام', properties: ['openFile', 'multiSelections'], filters: [{ name: 'ميديا', extensions: ['jpg', 'jpeg', 'png', 'webp', 'mp4', 'mov', 'm4v', 'webm'] }] });
/*1619*/     if (r.canceled || !r.filePaths.length) return { ok: false };
/*1620*/     const it = social.add({ media: r.filePaths.map((f) => social.keep(f)), source: 'manual', note: 'ضافها إسلام من البرنامج' });
/*1621*/     send('social:changed', {});
/*1622*/     kiroCaption(it).catch(() => {});
/*1623*/     return { ok: true, id: it.id };
/*1624*/   });
/*1625*/ }
/*1626*/ 
/*1627*/ // كيرو يكتب الكابشن والخطة لميديا وصلت (من غير ما ينشر حاجة)
/*1628*/ async function kiroCaption(it, islamNote = '') {
/*1629*/   send('char:busy', { charId: 'kiro', busy: true, label: 'بيكتب كابشن لإنستجرام' });
/*1630*/   try {
/*1631*/     const imgs = it.media.filter((f) => /\.(jpe?g|png|webp)$/i.test(f)).slice(0, 4);
/*1632*/     const vids = it.media.filter((f) => !imgs.includes(f));
/*1633*/     const prompt = [
/*1634*/       'إسلام بعتلك ميديا علشان تتنشر على إنستجرام/فيسبوك (هو اللي هينشر بإيده من Meta Business Suite).',
/*1635*/       imgs.length ? `صور (افتحها وشوفها): ${imgs.join(' ، ')}` : '',
/*1636*/       vids.length ? `فيديوهات (مش هتقدر تشوفها، اعتمد على كلام إسلام وأسماء الملفات): ${vids.map((f) => path.basename(f)).join('، ')}` : '',
/*1637*/       islamNote || it.note ? `كلام إسلام معاها: ${islamNote || it.note}` : '',
/*1638*/       'قرر هي ستوري ولا ريلز ولا بوست (الفيديو القصير غالبًا ستوري أو ريلز)، واكتب كابشن بالمصري بأسلوب ابتكار، وهاشتاجات مناسبة (٥-١٢)، وخطة نشر قصيرة (أحسن وقت، ستيكرز للستوري، الكافر للريلز).',
/*1639*/     ].filter(Boolean).join('\n');
/*1640*/     const r = await brain.structured('kiro', prompt, { type: 'object', properties: { kind: { type: 'string', enum: ['post', 'story', 'reel'] }, caption: { type: 'string' }, hashtags: { type: 'array', items: { type: 'string' } }, plan: { type: 'string' } }, required: ['kind', 'caption'] }, { effort: 'low', files: imgs.map((p) => ({ path: p, name: path.basename(p) })), timeoutMs: 4 * 60 * 1000 });
/*1641*/     social.update(it.id, { kind: r.kind, caption: r.caption, hashtags: r.hashtags || [], plan: r.plan || '' });
/*1642*/     store.addActivity('kiro', 'كتب كابشن لميديا إنستجرام ومستني موافقتك');
/*1643*/     return it;
/*1644*/   } finally {
/*1645*/     send('char:busy', { charId: 'kiro', busy: false });
/*1646*/     send('social:changed', {});
/*1647*/   }
/*1648*/ }
/*1649*/ // ميديا من بوت كيرو على تليجرام: الألبوم بيتجمع في كارت واحد
/*1650*/ const kiroBatches = new Map();
/*1651*/ function kiroMediaIn(file, caption, group) {
/*1652*/   const kept = social.keep(file);
/*1653*/   const key = group || `one-${Date.now()}`;
/*1654*/   const b = kiroBatches.get(key) || { files: [], caption: '' };
/*1655*/   b.files.push(kept); if (caption) b.caption = caption;
/*1656*/   clearTimeout(b.timer);
/*1657*/   b.timer = setTimeout(() => {
/*1658*/     kiroBatches.delete(key);
/*1659*/     const it = social.add({ media: b.files, note: b.caption, source: 'telegram' });
/*1660*/     store.addActivity('kiro', `استلم ${b.files.length} ملف من تليجرام لإنستجرام`);
/*1661*/     send('social:changed', {});
/*1662*/     notify('📲 ميديا جديدة لإنستجرام', `كيرو استلم ${b.files.length} ملف وبيكتب الكابشن`, { telegram: false });
/*1663*/     kiroCaption(it, b.caption).then(() => tgBots.kiro?.send(`✍️ جهزت الكابشن. هتلاقيه في لوحة الشغل وشاشة ميتا مستني موافقتك.`)).catch((err) => tgBots.kiro?.send(`الملفات اتحفظت، بس الكابشن ما اتكتبش دلوقتي: ${friendlyError(err)}`));
/*1664*/   }, group ? 5000 : 1500);
/*1665*/   kiroBatches.set(key, b);
/*1666*/ }
/*1667*/ 
/*1668*/ function registerIpc() {
/*1669*/   registerBoqIpc();
/*1670*/   registerWorkspaceIpc();
/*1671*/   ipcMain.handle('state:get', () => publicState());
/*1672*/   ipcMain.handle('update:get', () => updateInfo);
/*1673*/ 
/*1674*/   ipcMain.handle('files:pick', async () => {
/*1675*/     const r = await dialog.showOpenDialog(win, {
/*1676*/       properties: ['openFile', 'multiSelections'],
/*1677*/       filters: [{ name: 'صور أو PDF', extensions: ['png', 'jpg', 'jpeg', 'webp', 'gif', 'pdf'] }],
/*1678*/     });
/*1679*/     if (r.canceled) return [];
/*1680*/     return copyIn(r.filePaths);
/*1681*/   });
/*1682*/ 
/*1683*/   // ===== مكتبة الملفات =====
`````

### `src/embed.js` (complete, 95 lines)

WebContentsView wrapper shared by WhatsApp (persist:whatsapp) and Meta Business Suite (persist:meta-suite): attach/detach/setBounds/setVisible/popout.

`````js
// موقع ويب جوه البرنامج (واتساب ويب، Meta Business Suite) بجلسة دايمة.
// الصفحة عايشة في WebContentsView: لما الشاشة المقسومة مقفولة بتفضل شغالة في شباك مستخبي،
// ولما إسلام يفتحها بتتنقل لشباك البرنامج نفسه (ثلثين الشاشة). نفس الجلسة ونفس تسجيل الدخول.
const { BrowserWindow, WebContentsView, shell } = require('electron');

class EmbedView {
  // allowPopup(url) => true لو الصفحة محتاجة تفتح شباك صغير جوه نفس الجلسة (تسجيل دخول مثلًا)
  constructor({ url, partition, ua, title, icon, allowPopup }) {
    this.url = url;
    this.partition = partition;
    this.ua = ua;
    this.title = title;
    this.icon = icon;
    this.allowPopup = allowPopup || (() => false);
    this.view = null;
    this.host = null;   // شباك مستخبي بيشيل الصفحة وهي مش ظاهرة
    this.parent = null; // الشباك اللي الصفحة متركبة فيه دلوقتي
    this.bounds = { x: 0, y: 0, width: 1100, height: 800 };
    this.quitting = false;
  }

  get alive() { return !!(this.view && !this.view.webContents.isDestroyed()); }
  get webContents() { return this.ensure().webContents; }
  get embedded() { return !!(this.parent && this.parent !== this.host); }

  ensure() {
    if (this.alive) return this.view;
    this.view = new WebContentsView({ webPreferences: { partition: this.partition, contextIsolation: true, sandbox: true, backgroundThrottling: false } });
    const wc = this.view.webContents;
    if (this.ua) wc.setUserAgent(this.ua);
    wc.setWindowOpenHandler(({ url }) => {
      if (this.allowPopup(url)) return { action: 'allow', overrideBrowserWindowOptions: { autoHideMenuBar: true, icon: this.icon, webPreferences: { partition: this.partition } } };
      shell.openExternal(url);
      return { action: 'deny' };
    });
    this.host = new BrowserWindow({ width: 1100, height: 800, show: false, title: this.title, icon: this.icon, autoHideMenuBar: true });
    this.host.on('close', (e) => { if (!this.quitting) { e.preventDefault(); this.host.hide(); } });
    this.host.on('resize', () => { if (this.parent === this.host) this._fitHost(); });
    this._mount(this.host);
    this._fitHost();
    wc.loadURL(this.url, this.ua ? { userAgent: this.ua } : undefined);
    return this.view;
  }

  _fitHost() { const [w, h] = this.host.getContentSize(); this.view.setBounds({ x: 0, y: 0, width: w, height: h }); }

  _mount(win) {
    if (this.parent === win) return;
    if (this.parent && !this.parent.isDestroyed()) { try { this.parent.contentView.removeChildView(this.view); } catch { /* ignore */ } }
    win.contentView.addChildView(this.view);
    this.parent = win;
  }

  // يتركب جوه شباك البرنامج في المستطيل ده (بالبكسل جوه الصفحة)
  attach(win, bounds) {
    this.ensure();
    if (this.host.isVisible()) this.host.hide();
    this._mount(win);
    if (bounds) this.setBounds(bounds);
    this.view.setVisible(true);
  }

  setBounds(b) {
    if (!this.alive) return;
    const r = { x: Math.round(b.x), y: Math.round(b.y), width: Math.max(1, Math.round(b.width)), height: Math.max(1, Math.round(b.height)) };
    this.bounds = r;
    if (this.embedded) this.view.setBounds(r);
  }

  // تغطية مؤقتة (لما شباك حوار يفتح فوقه)
  setVisible(v) { if (this.alive && this.embedded) this.view.setVisible(!!v); }

  // يرجع للشباك المستخبي ويفضل شغال في الخلفية
  detach() {
    if (!this.alive || !this.embedded) return;
    this._mount(this.host);
    this._fitHost();
    this.view.setVisible(true);
  }

  // شباك لوحده (الطريقة القديمة)
  popout() { this.ensure(); this.detach(); this.host.show(); this.host.focus(); }

  reload() { if (this.alive) this.view.webContents.reload(); }
  loadURL(url, opts) { return this.ensure().webContents.loadURL(url, opts); }

  quit() {
    this.quitting = true;
    try { if (this.host && !this.host.isDestroyed()) this.host.destroy(); } catch { /* ignore */ }
    try { if (this.alive) this.view.webContents.close(); } catch { /* ignore */ }
  }
}

module.exports = { EmbedView };
`````

### `src/whatsapp.js` (complete, 246 lines)

WhatsApp Web automation, now hosted in EmbedView (compatibility with the old popup window path).

`````js
// واتساب الشركة جوه البرنامج: واتساب ويب في شباك لوحده بجلسة دايمة (إسلام بيعمل سكان مرة واحدة).
// كيرو ومهرة بيقروا الشاتات، ويجهزوا ردود. مفيش رسالة بتطلع غير لما إسلام يوافق (outbox).
const { EmbedView } = require('./embed');

const URL_WA = process.env.IBTKAR_WA_URL || 'https://web.whatsapp.com/';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36';
const sleep = (ms) => new Promise((ok) => setTimeout(ok, ms));

// كود بيتنفذ جوه صفحة واتساب ويب. بنجرب كذا selector لأن واتساب بيغير شكله كل شوية.
const PAGE_HELPERS = `
(() => {
  if (window.__ibk) return;
  const q = (sel, root = document) => { for (const s of sel.split('||')) { const e = root.querySelector(s.trim()); if (e) return e; } return null; };
  const qa = (sel, root = document) => { for (const s of sel.split('||')) { const e = root.querySelectorAll(s.trim()); if (e.length) return [...e]; } return []; };
  const S = {
    side: '#pane-side',
    rows: '#pane-side [role="listitem"]||#pane-side [role="row"]||#pane-side > div > div > div > div',
    title: 'span[title][dir="auto"]||span[title]',
    main: '#main',
    msgRows: '#main [role="row"]||#main .message-in, #main .message-out',
    compose: '#main footer div[contenteditable="true"]||footer div[contenteditable="true"][role="textbox"]',
    search: '#side div[contenteditable="true"]||#side input[type="text"]||div[contenteditable="true"][data-tab="3"]',
    header: '#main header span[dir="auto"][title]||#main header span[dir="auto"]',
    qr: 'canvas[aria-label]||div[data-ref] canvas||[data-testid="qrcode"]',
  };
  const fire = (el) => { for (const t of ['mousedown', 'mouseup', 'click']) el.dispatchEvent(new MouseEvent(t, { bubbles: true, cancelable: true, view: window })); };
  window.__ibk = {
    state() {
      if (q(S.side)) return { state: 'ready' };
      if (q(S.qr)) return { state: 'qr' };
      return { state: 'loading' };
    },
    chats(limit = 30) {
      return qa(S.rows).slice(0, limit).map((r) => {
        const t = q(S.title, r);
        const spans = [...r.querySelectorAll('span[title]')].map((s) => s.getAttribute('title')).filter(Boolean);
        const badge = [...r.querySelectorAll('span[aria-label]')].map((s) => s.getAttribute('aria-label')).find((a) => /unread|غير مقروء/i.test(a || '')) || '';
        const unread = Number((/\\d+/.exec(badge) || [0])[0]) || (badge ? 1 : 0);
        const txt = (r.innerText || '').split('\\n').map((x) => x.trim()).filter(Boolean);
        return { name: t ? t.getAttribute('title') : (txt[0] || ''), last: spans[1] || txt.slice(2).join(' ').slice(0, 160), time: txt[1] || '', unread };
      }).filter((c) => c.name);
    },
    open(name) {
      const row = qa(S.rows).find((r) => { const t = q(S.title, r); return t && t.getAttribute('title').trim() === String(name).trim(); })
        || qa(S.rows).find((r) => { const t = q(S.title, r); return t && t.getAttribute('title').includes(name); });
      if (!row) return false;
      fire(q('[role="gridcell"]||div[tabindex]', row) || row);
      return true;
    },
    current() { const h = q(S.header); return h ? (h.getAttribute('title') || h.textContent || '').trim() : ''; },
    messages(limit = 30) {
      const out = [];
      for (const r of qa(S.msgRows)) {
        const c = r.querySelector('.copyable-text[data-pre-plain-text]');
        const meta = c ? c.getAttribute('data-pre-plain-text') : '';
        const m = /^\\[([^\\]]+)\\]\\s*([^:]*):/.exec(meta || '');
        const body = c ? (c.querySelector('span.selectable-text') || c).innerText : '';
        const mine = !!r.querySelector('.message-out') || r.classList.contains('message-out');
        const img = !!r.querySelector('img[src^="blob:"]');
        if (!body && !img) continue;
        out.push({ at: m ? m[1] : '', from: mine ? 'إحنا' : (m ? m[2].trim() : ''), text: (body || '').trim(), image: img || undefined });
      }
      return out.slice(-limit);
    },
    focusCompose() { const c = q(S.compose); if (!c) return false; c.focus(); return true; },
    focusSearch() { const s = q(S.search); if (!s) return false; s.focus(); fire(s); return true; },
    firstResult() { const r = qa(S.rows)[0]; if (!r) return false; fire(q('[role="gridcell"]||div[tabindex]', r) || r); return true; },
    composeText() { const c = q(S.compose); return c ? c.innerText.trim() : null; },
    // شباك معاينة الصورة بعد اللصق: خانة الكابشن
    captionBox() { const c = q('div[contenteditable="true"][data-tab="10"]||div[role="dialog"] div[contenteditable="true"]||span[data-icon="send"]'); if (!c) return false; if (c.isContentEditable) c.focus(); return true; },
    mediaSend() { const b = q('span[data-icon="send"]||div[role="button"][aria-label="Send"]||div[role="button"][aria-label="إرسال"]'); if (!b) return false; fire(b.closest('div[role="button"]') || b); return true; },
    clearSearch() { const s = q(S.search); if (!s) return; s.focus(); document.execCommand('selectAll'); document.execCommand('delete'); },
  };
})();
`;

class WhatsApp {
  constructor({ icon, onState } = {}) {
    this.icon = icon;
    this.onState = onState;
    this.lock = Promise.resolve();
    this.page = new EmbedView({ url: URL_WA, partition: 'persist:whatsapp', ua: UA, title: 'واتساب الشركة · مكتب ابتكار', icon });
    this.onShow = null; // main.js بيحطها: تفتح الشاشة المقسومة جوه البرنامج
  }

  // متوافق مع الكود القديم: wa.win.webContents / wa.win.isDestroyed()
  get win() {
    if (!this.page.alive) return null;
    const p = this.page;
    return { webContents: p.view.webContents, isDestroyed: () => !p.alive, loadURL: (u, o) => p.loadURL(u, o) };
  }

  ensure(show = false) {
    this.page.ensure();
    if (show) { if (this.onShow) this.onShow(); else this.page.popout(); }
    return this.win;
  }

  show() { this.ensure(true); }
  quit() { this.page.quit(); }

  // الشات المفتوح دلوقتي في الواتساب (من غير ما نفتح شات تاني)
  peek(limit = 20) {
    return this.serial(async () => {
      await this.ready();
      return this.js(`({ chat: __ibk.current(), messages: __ibk.messages(${Number(limit) || 20}) })`);
    });
  }

  async js(code) {
    const w = this.ensure(false);
    if (w.webContents.isLoading()) await new Promise((ok) => { w.webContents.once('did-stop-loading', ok); setTimeout(ok, 20000); });
    await w.webContents.executeJavaScript(PAGE_HELPERS, true);
    return w.webContents.executeJavaScript(code, true);
  }

  // كل عمليات الواتساب ورا بعض علشان ما يفتحوش شاتين في نفس الوقت
  serial(fn) { const run = this.lock.then(fn, fn); this.lock = run.catch(() => {}); return run; }

  async state() {
    try { return await this.js('__ibk.state()'); } catch (e) { return { state: 'error', error: e.message }; }
  }

  async ready() {
    for (let i = 0; i < 40; i++) {
      const s = await this.state();
      if (s.state === 'ready') return true;
      if (s.state === 'qr') { const e = new Error('الواتساب محتاج سكان: افتح زرار 💬 واتساب في البرنامج واعمل سكان من الموبايل (مرة واحدة بس).'); e.code = 'WA_QR'; throw e; }
      await sleep(500);
    }
    const e = new Error('الواتساب لسه بيحمّل أو مش فاتح. جرب كمان شوية.'); e.code = 'WA_LOADING'; throw e;
  }

  chats(limit = 30) {
    return this.serial(async () => { await this.ready(); return this.js(`__ibk.chats(${Number(limit) || 30})`); });
  }

  async _open(name) {
    if (await this.js(`__ibk.open(${JSON.stringify(name)})`)) { await sleep(900); return true; }
    // مش في أول القايمة: ندور عليه
    if (!(await this.js('__ibk.focusSearch()'))) return false;
    await sleep(200);
    this.win.webContents.insertText(String(name));
    await sleep(1500);
    const ok = await this.js(`__ibk.open(${JSON.stringify(name)}) || __ibk.firstResult()`);
    await sleep(900);
    return ok;
  }

  // بحث باسم الجروب: بيرجع الأسماء اللي ظهرت
  search(name) {
    return this.serial(async () => {
      await this.ready();
      if (!(await this.js('__ibk.focusSearch()'))) return [];
      await sleep(200);
      this.win.webContents.insertText(String(name));
      await sleep(1500);
      const list = await this.js('__ibk.chats(20)');
      await this.js('__ibk.clearSearch()');
      return list;
    });
  }

  // صور + كلام: الصورة بتتلصق من الكليببورد، والكلام بيتكتب كابشن على أول صورة
  sendImages({ chat, files, caption }) {
    return this.serial(async () => {
      const { clipboard, nativeImage } = require('electron');
      await this.ready();
      if (!(await this._open(chat))) throw new Error(`مش لاقي شات باسم "${chat}" في الواتساب.`);
      const target = await this.js('__ibk.current()');
      if (target && !target.includes(chat) && !String(chat).includes(target)) throw new Error(`الشات اللي اتفتح "${target}" مش هو "${chat}"، فما بعتش.`);
      const w = this.win;
      let i = 0;
      for (const f of files) {
        const img = nativeImage.createFromPath(f);
        if (img.isEmpty()) throw new Error(`الصورة مش بتفتح: ${f}`);
        if (!(await this.js('__ibk.focusCompose()'))) throw new Error('مش لاقي خانة الكتابة في الشات.');
        clipboard.writeImage(img);
        w.webContents.paste();
        let ok = false;
        for (let k = 0; k < 20 && !(ok = await this.js('__ibk.captionBox()')); k++) await sleep(300);
        if (!ok) throw new Error('شباك الصورة ما فتحش في الواتساب.');
        if (i === 0 && caption) {
          const lines = String(caption).split('\n');
          for (let j = 0; j < lines.length; j++) {
            if (lines[j]) w.webContents.insertText(lines[j]);
            if (j < lines.length - 1) { w.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Enter', modifiers: ['shift'] }); w.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Enter', modifiers: ['shift'] }); }
            await sleep(40);
          }
        }
        await sleep(400);
        if (!(await this.js('__ibk.mediaSend()'))) { w.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Enter' }); w.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Enter' }); }
        await sleep(2500);
        i++;
      }
      return { ok: true, chat: target || chat, images: i };
    });
  }

  read(name, limit = 30) {
    return this.serial(async () => {
      await this.ready();
      if (!(await this._open(name))) throw new Error(`مش لاقي شات باسم "${name}" في الواتساب.`);
      const chat = await this.js('__ibk.current()');
      const msgs = await this.js(`__ibk.messages(${Number(limit) || 30})`);
      return { chat, messages: msgs };
    });
  }

  // الإرسال الفعلي: بيتنادى بس بعد موافقة إسلام
  send({ chat, phone, text }) {
    return this.serial(async () => {
      await this.ready();
      const w = this.win;
      if (phone) {
        const p = String(phone).replace(/[^\d]/g, '').replace(/^0(?=1\d{9}$)/, '20');
        await w.loadURL(`${URL_WA.replace(/\/$/, '')}/send?phone=${p}`, { userAgent: UA });
        await this.ready();
        for (let i = 0; i < 30 && !(await this.js('__ibk.focusCompose()')); i++) await sleep(500);
      } else if (!(await this._open(chat))) throw new Error(`مش لاقي شات باسم "${chat}" في الواتساب.`);
      const target = await this.js('__ibk.current()');
      if (chat && !phone && target && !target.includes(chat) && !String(chat).includes(target)) throw new Error(`الشات اللي اتفتح "${target}" مش هو "${chat}"، فما بعتش.`);
      if (!(await this.js('__ibk.focusCompose()'))) throw new Error('مش لاقي خانة الكتابة في الشات.');
      const lines = String(text).split('\n');
      for (let i = 0; i < lines.length; i++) {
        if (lines[i]) w.webContents.insertText(lines[i]);
        if (i < lines.length - 1) {
          w.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Enter', modifiers: ['shift'] });
          w.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Enter', modifiers: ['shift'] });
        }
        await sleep(40);
      }
      await sleep(300);
      w.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Enter' });
      w.webContents.sendInputEvent({ type: 'char', keyCode: '\r' });
      w.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Enter' });
      await sleep(1200);
      const left = await this.js('__ibk.composeText()');
      if (left) throw new Error('الرسالة اتكتبت بس ما اتبعتتش، افتح الواتساب وشوفها.');
      return { ok: true, chat: target || chat || phone };
    });
  }
}

module.exports = { WhatsApp };
`````

### `src/social.js` (complete, 82 lines)

Kiro Instagram/Meta media queue (workspace/kiro/instagram-inbox).

`````js
// طابور السوشيال بتاع كيرو (بوستات، ستوريز، ريلز) + صندوق الميديا اللي بتوصل من تليجرام.
// مفيش أي نشر أوتوماتيك: إسلام بينشر بإيده من Meta Business Suite ويدوس "اتنشر".
const fs = require('fs');
const path = require('path');

const KINDS = { post: '🖼️ بوست', story: '⏱️ ستوري', reel: '🎬 ريلز' };
const STATUS = { pending: 'مستني موافقتك', approved: 'جاهز للنشر', published: 'اتنشر', rejected: 'اتلغى' };
const MEDIA = /\.(jpe?g|png|webp|gif|heic|mp4|mov|m4v|webm|3gp)$/i;
const isVideo = (f) => /\.(mp4|mov|m4v|webm|3gp)$/i.test(f);

class Social {
  constructor(store, inboxDir) {
    this.store = store;
    this.inbox = inboxDir;
    if (!Array.isArray(store.data.social)) store.data.social = [];
  }

  get list() { return this.store.data.social; }
  get(id) { return this.list.find((x) => x.id === id); }

  // ملف وصل من تليجرام: يتنقل لصندوق الميديا
  keep(file) {
    fs.mkdirSync(this.inbox, { recursive: true });
    const out = path.join(this.inbox, path.basename(file));
    if (path.resolve(out) !== path.resolve(file)) fs.copyFileSync(file, out);
    return out;
  }

  add({ kind, caption, hashtags, media, plan, source, note, by }) {
    const it = {
      id: `so${Date.now()}${Math.random().toString(36).slice(2, 5)}`,
      kind: KINDS[kind] ? kind : (media || []).some(isVideo) ? 'reel' : 'post',
      caption: String(caption || '').trim().slice(0, 4000),
      hashtags: (Array.isArray(hashtags) ? hashtags : String(hashtags || '').split(/[\s,،]+/)).map((h) => String(h).trim()).filter(Boolean).map((h) => (h.startsWith('#') ? h : `#${h}`)).slice(0, 30),
      media: (media || []).filter((f) => f && fs.existsSync(f)),
      plan: String(plan || '').slice(0, 1500),
      note: String(note || '').slice(0, 500),
      source: source || 'agent',
      by: by || 'kiro',
      status: 'pending',
      at: Date.now(),
      updatedAt: Date.now(),
    };
    this.list.push(it);
    if (this.list.length > 300) this.list.splice(0, this.list.length - 300);
    this.store.save();
    return it;
  }

  update(id, patch = {}) {
    const it = this.get(id);
    if (!it) return null;
    for (const k of ['kind', 'caption', 'plan', 'note']) if (patch[k] !== undefined) it[k] = String(patch[k]);
    if (patch.hashtags !== undefined) it.hashtags = (Array.isArray(patch.hashtags) ? patch.hashtags : String(patch.hashtags).split(/[\s,،]+/)).map((h) => h.trim()).filter(Boolean).map((h) => (h.startsWith('#') ? h : `#${h}`));
    if (patch.status && STATUS[patch.status]) {
      it.status = patch.status;
      if (patch.status === 'published') it.publishedAt = Date.now();
    }
    it.updatedAt = Date.now();
    this.store.save();
    return it;
  }

  remove(id) { this.store.data.social = this.list.filter((x) => x.id !== id); this.store.save(); }

  // الكابشن جاهز للنسخ
  text(it) { return [it.caption, it.hashtags.join(' ')].filter(Boolean).join('\n\n'); }

  // فولدر للبوست ده بس فيه الميديا بتاعته (علشان السحب والإفلات في Meta يبقى سهل)
  folder(it) {
    const dir = path.join(this.inbox, '..', 'ready', it.id);
    fs.mkdirSync(dir, { recursive: true });
    for (const f of it.media) { const out = path.join(dir, path.basename(f)); if (!fs.existsSync(out) && fs.existsSync(f)) fs.copyFileSync(f, out); }
    fs.writeFileSync(path.join(dir, 'caption.txt'), this.text(it), 'utf8');
    return dir;
  }

  publicList() { return this.list.slice(-120).map((x) => ({ ...x, media: x.media.map((f) => ({ path: f, video: isVideo(f), url: `file:///${f.replace(/\\/g, '/')}` })) })); }
}

module.exports = { Social, KINDS, STATUS, MEDIA, isVideo };
`````

### `src/recur.js` (complete, 99 lines)

Recurrence engine for the unified calendar.

`````js
// التاسكات المتكررة: حساب الميعاد الجاي. الجمعة متشالة إلا لو إسلام اختارها.
// recurrence = { type: none|daily|weekdays|weekly|monthly, time: '10:00', daysOfWeek: [0..6], dayOfMonth, includeFriday }
// daily = كل يوم (من غير الجمعة)، weekdays = الحد للخميس، weekly = الأيام المختارة، monthly = نفس اليوم من كل شهر
const TYPES = ['none', 'daily', 'weekdays', 'weekly', 'monthly'];
const FRI = 5;
const DAY_NAMES = ['الحد', 'الاتنين', 'التلات', 'الأربع', 'الخميس', 'الجمعة', 'السبت'];

function clean(r) {
  if (!r) return null;
  if (typeof r === 'string') r = { type: r };
  const type = TYPES.includes(r.type) ? r.type : 'none';
  if (type === 'none') return null;
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(r.time || '').trim());
  const time = m && +m[1] < 24 && +m[2] < 60 ? `${m[1].padStart(2, '0')}:${m[2]}` : '10:00';
  const days = [...new Set((Array.isArray(r.daysOfWeek) ? r.daysOfWeek : []).map(Number).filter((d) => d >= 0 && d <= 6))].sort();
  const out = { type, time, includeFriday: !!r.includeFriday || days.includes(FRI) };
  if (type === 'weekly') out.daysOfWeek = days.length ? days : [new Date().getDay() === FRI ? 6 : new Date().getDay()];
  if (type === 'monthly') out.dayOfMonth = Math.min(28, Math.max(1, Number(r.dayOfMonth) || new Date().getDate()));
  return out;
}

// اليوم ده فيه ميعاد؟
function onDay(r, d) {
  const dow = d.getDay();
  if (dow === FRI && !r.includeFriday) return false;
  if (r.type === 'daily') return true;
  if (r.type === 'weekdays') return dow >= 0 && dow <= 4;
  if (r.type === 'weekly') return (r.daysOfWeek || []).includes(dow);
  if (r.type === 'monthly') {
    // لو يوم الشهر جه جمعة يتأجل للسبت
    if (d.getDate() === r.dayOfMonth) return true;
    if (!r.includeFriday && dow === 6 && d.getDate() === r.dayOfMonth + 1) {
      const prev = new Date(d); prev.setDate(d.getDate() - 1);
      return prev.getDay() === FRI;
    }
    return false;
  }
  return false;
}

function at(d, time) {
  const [h, m] = String(time || '10:00').split(':').map(Number);
  const x = new Date(d); x.setHours(h || 0, m || 0, 0, 0);
  return x.getTime();
}

const dayKey = (t) => { const d = new Date(t); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

// أول ميعاد من الوقت ده أو بعده
function next(r, from = Date.now()) {
  r = clean(r);
  if (!r) return null;
  const d = new Date(from); d.setHours(0, 0, 0, 0);
  for (let i = 0; i < 400; i++) {
    if (onDay(r, d)) { const t = at(d, r.time); if (t >= from) return t; }
    d.setDate(d.getDate() + 1);
  }
  return null;
}

// كل المواعيد بين وقتين (للكالندر)
function between(r, from, to) {
  r = clean(r);
  if (!r) return [];
  const out = [];
  const d = new Date(from); d.setHours(0, 0, 0, 0);
  while (d.getTime() < to && out.length < 400) {
    if (onDay(r, d)) { const t = at(d, r.time); if (t >= from && t < to) out.push(t); }
    d.setDate(d.getDate() + 1);
  }
  return out;
}

// ميعاد النهارده لو جه وقته وما اتنفذش (لو الكمبيوتر كان مقفول بنسامح لحد ٦ ساعات)
function dueNow(r, lastFire, now = Date.now(), graceMs = 6 * 3600e3) {
  r = clean(r);
  if (!r) return null;
  const d = new Date(now); d.setHours(0, 0, 0, 0);
  if (!onDay(r, d)) return null;
  const t = at(d, r.time);
  if (t > now || now - t > graceMs) return null;
  if (lastFire && dayKey(lastFire) === dayKey(t)) return null;
  return t;
}

function label(r) {
  r = clean(r);
  if (!r) return '';
  const t = r.time;
  const fri = r.includeFriday ? '' : ' (من غير الجمعة)';
  if (r.type === 'daily') return `كل يوم ${t}${fri}`;
  if (r.type === 'weekdays') return `الحد للخميس ${t}`;
  if (r.type === 'weekly') return `كل ${r.daysOfWeek.map((x) => DAY_NAMES[x]).join(' و')} ${t}`;
  if (r.type === 'monthly') return `كل شهر يوم ${r.dayOfMonth} ${t}`;
  return '';
}

module.exports = { TYPES, clean, next, between, dueNow, label, dayKey, DAY_NAMES };
`````

### `main.js` lines 450–626: tasks: night queue, taskFields, newTask, Telegram-from-employee (tgFrom), fireTemplate, checkRecurring, checkDeadlines, agent task timing

`````js
/* 450*/ // ===== التاسكات =====
/* 451*/ // from: منين جه التاسك (manual يدوي، chat هاشتاج في الشات، meeting اجتماع، boussy بوسي وزعته، schedule شغل مجدول)
/* 452*/ // السرعة: بطيء = يستنى لبالليل (أرخص وما يزاحمش إسلام)، متوسط ١ و٢، سريع جدًا
/* 453*/ const SPEEDS = {
/* 454*/   slow: { label: '🐢 بطيء (بالليل)', model: 'sonnet', effort: 'low' },
/* 455*/   mid1: { label: '🚶 متوسط ١', model: 'sonnet', effort: 'low' },
/* 456*/   mid2: { label: '🏃 متوسط ٢', model: 'sonnet', effort: 'medium' },
/* 457*/   fast: { label: '🚀 سريع جدًا', model: '', effort: 'high' },
/* 458*/ };
/* 459*/ function isNight(d = new Date()) {
/* 460*/   const { nightStart = 1, nightEnd = 7 } = store.data.settings;
/* 461*/   const h = d.getHours();
/* 462*/   return nightStart <= nightEnd ? h >= nightStart && h < nightEnd : h >= nightStart || h < nightEnd;
/* 463*/ }
/* 464*/ // التاسكات البطيئة بتشتغل واحدة واحدة بالليل
/* 465*/ let nightBusy = false;
/* 466*/ function runNightQueue() {
/* 467*/   if (nightBusy || !isNight()) return;
/* 468*/   const t = store.data.tasks.find((x) => x.status === 'queued');
/* 469*/   if (!t) return;
/* 470*/   nightBusy = true;
/* 471*/   runTask(t).finally(() => { nightBusy = false; });
/* 472*/ }
/* 473*/ // التاسك في الكالندر: dueAt (ميعاد تسليم) و/أو recurrence (متكرر). التاسك المتكرر "قالب" ما بيشتغلش بنفسه:
/* 474*/ // في ميعاده بيبعت رسالة تليجرام لإسلام من بوت الموظف و/أو بينزّل نسخة تاسك تشتغل (action: remind | run | both)
/* 475*/ const ACTIONS = ['remind', 'run', 'both'];
/* 476*/ function taskFields(src = {}) {
/* 477*/   const out = {};
/* 478*/   if (src.dueAt !== undefined) { const d = src.dueAt ? new Date(src.dueAt) : null; out.dueAt = d && !isNaN(d) ? d.getTime() : null; }
/* 479*/   if (src.recurrence !== undefined) out.recurrence = recur.clean(src.recurrence);
/* 480*/   if (src.notifyTelegram !== undefined) out.notifyTelegram = !!src.notifyTelegram;
/* 481*/   if (src.telegramPrompt !== undefined) out.telegramPrompt = String(src.telegramPrompt || '').slice(0, 2000);
/* 482*/   if (src.action !== undefined) out.action = ACTIONS.includes(src.action) ? src.action : 'run';
/* 483*/   if (src.projectId !== undefined) out.projectId = String(src.projectId || '');
/* 484*/   return out;
/* 485*/ }
/* 486*/ const isTemplate = (t) => !!(t && t.recurrence && t.recurrence.type);
/* 487*/ function newTask({ charId, title, details, files, by, from, speed, ...extra }) {
/* 488*/   const task = {
/* 489*/     id: `t${Date.now()}${Math.random().toString(36).slice(2, 6)}`,
/* 490*/     charId, title, details: details || '', files: files || [], by: by || 'islam', from: from || (by === 'boussy' ? 'boussy' : 'manual'),
/* 491*/     speed: SPEEDS[speed] ? speed : (store.data.settings.defaultSpeed || 'mid2'),
/* 492*/     status: 'running', result: '', feedback: [], createdAt: Date.now(), updatedAt: Date.now(),
/* 493*/     ...taskFields(extra),
/* 494*/   };
/* 495*/   if (extra.parentId) task.parentId = extra.parentId;
/* 496*/   store.data.tasks.push(task);
/* 497*/   if (isTemplate(task)) {
/* 498*/     // متكرر: إسلام بيعمله على طول، والموظفين بيقترحوه ويستنى موافقته
/* 499*/     task.action = task.action || (task.notifyTelegram ? 'remind' : 'run');
/* 500*/     task.status = task.by === 'islam' ? 'scheduled' : 'proposed';
/* 501*/     task.nextAt = recur.next(task.recurrence);
/* 502*/     store.save();
/* 503*/     store.addActivity(charId, `${task.status === 'proposed' ? 'اقترح' : 'اتجدول له'} تاسك متكرر: ${title} (${recur.label(task.recurrence)})`);
/* 504*/     if (task.status === 'proposed') notify(`${charName(charId)} اقترح تاسك متكرر`, `${title} · ${recur.label(task.recurrence)}`);
/* 505*/     send('tasks:changed', task);
/* 506*/     return task;
/* 507*/   }
/* 508*/   if (task.speed === 'slow' && !isNight()) {
/* 509*/     task.status = 'queued';
/* 510*/     store.save();
/* 511*/     store.addActivity(charId, `تاسك مستنية لبالليل: ${title}`);
/* 512*/     send('tasks:changed', task);
/* 513*/     return task;
/* 514*/   }
/* 515*/   store.save();
/* 516*/   store.addActivity(charId, `بدأ في تاسك: ${title}`);
/* 517*/   runTask(task); // runTask بيبعت tasks:changed للواجهة
/* 518*/   return task;
/* 519*/ }
/* 520*/ 
/* 521*/ // رسالة تليجرام لإسلام من بوت الموظف نفسه، ولو مالوش بوت متربط من بوت بوسي
/* 522*/ function tgFrom(charId, text) {
/* 523*/   const own = charId && charId !== 'boussy' ? tgBots[charId] : null;
/* 524*/   if (own && own.state().paired && own.state().hasToken) return own.send(text).then(() => 'own');
/* 525*/   if (tg && tg.state().paired) return tg.send(charId && charId !== 'boussy' ? `${charName(charId)}: ${text}` : text).then(() => 'boussy');
/* 526*/   return Promise.resolve('');
/* 527*/ }
/* 528*/ function fillPrompt(t, when = Date.now()) {
/* 529*/   const d = new Date(when);
/* 530*/   return String(t.telegramPrompt || '').trim()
/* 531*/     .replace(/\{(اليوم|day)\}/g, d.toLocaleDateString('ar-EG', { weekday: 'long' }))
/* 532*/     .replace(/\{(التاريخ|date)\}/g, d.toLocaleDateString('ar-EG', { day: 'numeric', month: 'long' }))
/* 533*/     || `⏰ ${t.title}`;
/* 534*/ }
/* 535*/ // تنفيذ ميعاد تاسك متكرر
/* 536*/ function fireTemplate(t, when = Date.now()) {
/* 537*/   t.lastFire = when;
/* 538*/   t.fires = (t.fires || 0) + 1;
/* 539*/   t.nextAt = recur.next(t.recurrence, when + 60000);
/* 540*/   store.save();
/* 541*/   const act = t.action || 'run';
/* 542*/   if (t.notifyTelegram || act === 'remind' || act === 'both') {
/* 543*/     const msg = fillPrompt(t, when);
/* 544*/     tgFrom(t.charId, msg).then((via) => {
/* 545*/       store.chat(t.charId).push({ role: 'char', text: `${msg}${via ? '\n\n_(اتبعتت على تليجرام)_' : ''}`, at: Date.now(), via: 'schedule' });
/* 546*/       store.save();
/* 547*/     }).catch(() => {});
/* 548*/     if (!t.notifyTelegram || !tgOf(t.charId)?.state().paired) notify(`${charName(t.charId)}: ${t.title}`, msg.slice(0, 120), { telegram: false });
/* 549*/     store.addActivity(t.charId, `فكّر إسلام: ${t.title}`);
/* 550*/   }
/* 551*/   if (act === 'run' || act === 'both') {
/* 552*/     newTask({ charId: t.charId, title: `${t.title} (${new Date(when).toLocaleDateString('ar-EG', { weekday: 'short', day: 'numeric', month: 'short' })})`, details: t.details, files: t.files || [], by: t.by === 'islam' ? 'islam' : 'boussy', from: 'schedule', speed: t.speed, parentId: t.id, dueAt: when + 8 * 3600e3 });
/* 553*/   }
/* 554*/   send('tasks:changed', t);
/* 555*/ }
/* 556*/ function checkRecurring(now = Date.now()) {
/* 557*/   for (const t of store.data.tasks) {
/* 558*/     if (!isTemplate(t) || t.status !== 'scheduled' || t.paused) continue;
/* 559*/     const due = recur.dueNow(t.recurrence, t.lastFire, now);
/* 560*/     if (due) { try { fireTemplate(t, due); } catch (err) { store.addActivity(t.charId, `التاسك المتكرر "${t.title}" ما اشتغلش: ${friendlyError(err)}`); } }
/* 561*/   }
/* 562*/ }
/* 563*/ // ميعاد التسليم: تنبيه مرة لما ييجي ومحدش وافق على التاسك
/* 564*/ function checkDeadlines(now = Date.now()) {
/* 565*/   for (const t of store.data.tasks) {
/* 566*/     if (isTemplate(t) || !t.dueAt || t.dueWarned || ['approved'].includes(t.status)) continue;
/* 567*/     if (t.dueAt <= now && now - t.dueAt < 2 * 864e5) {
/* 568*/       t.dueWarned = true; store.save();
/* 569*/       const msg = `⏰ ميعاد تسليم "${t.title}" جه${t.status === 'review' ? ' والتاسك مستني مراجعتك' : t.status === 'error' ? ' والتاسك متعطل' : ''}.`;
/* 570*/       notify(`${charName(t.charId)}: ميعاد تسليم`, t.title, { telegram: false });
/* 571*/       if (t.notifyTelegram) tgFrom(t.charId, msg).catch(() => {});
/* 572*/       send('tasks:changed', t);
/* 573*/     }
/* 574*/   }
/* 575*/ }
/* 576*/ 
/* 577*/ async function runTask(task) {
/* 578*/   task.status = 'running';
/* 579*/   task.updatedAt = Date.now();
/* 580*/   send('tasks:changed', task);
/* 581*/   send('char:busy', { charId: task.charId, busy: true, label: task.title });
/* 582*/   try {
/* 583*/     let text;
/* 584*/     if (useAgent(task.charId)) {
/* 585*/       const sp = SPEEDS[task.speed] || SPEEDS.mid2;
/* 586*/       const r = await agentChat(task.charId, brain.taskPrompt(task), task.files || [], { session: false, model: sp.model, effort: sp.effort });
/* 587*/       text = r.text;
/* 588*/       task.outputs = r.outputs;
/* 589*/     } else ({ text } = await brain.runTask(task));
/* 590*/     task.result = text;
/* 591*/     task.status = 'review';
/* 592*/     task.error = null;
/* 593*/     store.addActivity(task.charId, `خلّص "${task.title}" ومستني مراجعتك`);
/* 594*/     notify(`${charName(task.charId)} خلّص تاسك`, task.title);
/* 595*/   } catch (err) {
/* 596*/     task.status = 'error';
/* 597*/     task.error = friendlyError(err);
/* 598*/     store.addActivity(task.charId, `اتعطل في "${task.title}"`);
/* 599*/   }
/* 600*/   task.updatedAt = Date.now();
/* 601*/   store.save();
/* 602*/   send('tasks:changed', task);
/* 603*/   send('char:busy', { charId: task.charId, busy: false });
/* 604*/ }
/* 605*/ 
/* 606*/ function onToolEvent(ev) {
/* 607*/   if (ev.type === 'rule') {
/* 608*/     store.addActivity(ev.charId, `حفظ قاعدة جديدة في دليل الشغل`);
/* 609*/     send('rules:changed', { charId: ev.charId });
/* 610*/   } else if (ev.type === 'assign') {
/* 611*/     newTask({ charId: ev.to, title: ev.title, details: ev.details, by: 'boussy', ...agentTaskTime(ev) });
/* 612*/     store.addActivity('boussy', `وزّعت تاسك على ${charName(ev.to)}: ${ev.title}`);
/* 613*/   }
/* 614*/ }
/* 615*/ 
/* 616*/ // التاسك اللي بوسي بتوزعه لازم يبقى ليه ميعاد تسليم أو تكرار. لو نسيت، بنحط آخر اليوم الشغل بكرة.
/* 617*/ function agentTaskTime(ev) {
/* 618*/   const r = recur.clean(ev.recurrence ? { ...(typeof ev.recurrence === 'object' ? ev.recurrence : { type: ev.recurrence }), time: ev.time || ev.recurrence?.time, daysOfWeek: ev.days_of_week || ev.recurrence?.daysOfWeek } : null);
/* 619*/   const d = ev.due_at || ev.dueAt ? new Date(ev.due_at || ev.dueAt) : null;
/* 620*/   const out = {};
/* 621*/   if (r) { out.recurrence = r; out.notifyTelegram = !!ev.notify_telegram; out.telegramPrompt = ev.telegram_message || ''; out.action = ev.notify_telegram ? 'both' : 'run'; }
/* 622*/   if (d && !isNaN(d)) out.dueAt = d.getTime();
/* 623*/   if (!r && !out.dueAt) { const x = new Date(Date.now() + 864e5); x.setHours(store.data.settings.workEnd || 17, 0, 0, 0); out.dueAt = x.getTime(); }
/* 624*/   return out;
/* 625*/ }
/* 626*/ 
`````

### `main.js` lines 1078–1115: startScheduler(): the 60 s tick that drives recurring tasks, deadlines, reminders and daily jobs

`````js
/*1078*/ function startScheduler() {
/*1079*/   setInterval(() => {
/*1080*/     const now = new Date();
/*1081*/     const { workEnd, workStart } = store.data.settings;
/*1082*/     // صباح الخير: أول ما المكتب يفتح (ولو الكمبيوتر اتفتح متأخر، لحد الضهر)
/*1083*/     if (now.getHours() >= workStart && now.getHours() < Math.min(workEnd, workStart + 4) && store.data.settings.morningBrief !== false) {
/*1084*/       runJob('brief', () => makeMorningBrief()).catch(() => {});
/*1085*/     }
/*1086*/     checkEventReminders();
/*1087*/     try { checkRecurring(); } catch { /* ignore */ }
/*1088*/     try { checkDeadlines(); } catch { /* ignore */ }
/*1089*/     try { runNightQueue(); } catch { /* ignore */ }
/*1090*/     try { checkScheduledOutbox(); } catch { /* ignore */ }
/*1091*/     if (now.getHours() >= workStart && now.getHours() < workEnd && now.getDay() !== 5 && store.data.wgDay !== dayStr(now)) {
/*1092*/       store.data.wgDay = dayStr(now); store.save();
/*1093*/       runJob('wgMorning', () => wgMorning()).catch(() => {});
/*1094*/     }
/*1095*/     if (now.getDay() === 4 && now.getHours() >= Math.max(workStart, workEnd - 2) && store.data.wgWeek !== dayStr(now)) {
/*1096*/       store.data.wgWeek = dayStr(now); store.save();
/*1097*/       runJob('wgWeekly', () => wgWeekly()).catch(() => {});
/*1098*/     }
/*1099*/     try { checkFollowups(); } catch { /* ignore */ }
/*1100*/     const dk = now.toISOString().slice(0, 10);
/*1101*/     if (now.getHours() >= workStart + 2 && now.getHours() < workEnd && store.data.collectDay !== dk && now.getDay() !== 5 && store.data.settings.collectCheck !== false) {
/*1102*/       store.data.collectDay = dk; store.save();
/*1103*/       runJob('collect', () => checkCollections()).catch(() => {});
/*1104*/     }
/*1105*/     if (now.getHours() >= workStart + 1 && now.getHours() < Math.min(workEnd, workStart + 6)) {
/*1106*/       try { autoMarketing(now); } catch (err) { store.addActivity('kiro', `البوست اليومي ما اتعملش: ${friendlyError(err)}`); }
/*1107*/     }
/*1108*/     if (now.getHours() >= workEnd && now.getHours() < 23) {
/*1109*/       runJob('daily', () => makeDailyReport())
/*1110*/         .catch((err) => store.addActivity('boussy', `التقرير ما اتعملش: ${friendlyError(err)}`))
/*1111*/         .then(() => (now.getDay() === 4 ? runJob('weekly', () => makeWeeklyReport()) : null))
/*1112*/         .catch((err) => store.addActivity('boussy', `التقرير الأسبوعي ما اتعملش: ${friendlyError(err)}`));
/*1113*/     }
/*1114*/   }, 60 * 1000);
/*1115*/ }
`````

### `main.js` lines 2299–2339: IPC: task:update / task:schedule / task:fireNow / cal:range (calendar)

`````js
/*2299*/   ipcMain.handle('task:create', (_e, payload) => newTask({ ...payload, by: 'islam' }));
/*2300*/   // تعديل تاسك من الكالندر (العنوان، الموظف، ميعاد التسليم، التكرار، تليجرام)
/*2301*/   ipcMain.handle('task:update', (_e, { id, ...patch }) => {
/*2302*/     const t = store.data.tasks.find((x) => x.id === id);
/*2303*/     if (!t) return { ok: false, error: 'التاسك مش موجود' };
/*2304*/     const wasTpl = isTemplate(t);
/*2305*/     if (patch.title !== undefined && String(patch.title).trim()) t.title = String(patch.title).trim().slice(0, 140);
/*2306*/     if (patch.details !== undefined) t.details = String(patch.details);
/*2307*/     if (patch.charId && CHARACTERS.some((c) => c.id === patch.charId)) t.charId = patch.charId;
/*2308*/     if (patch.speed && SPEEDS[patch.speed]) t.speed = patch.speed;
/*2309*/     if (patch.paused !== undefined) t.paused = !!patch.paused;
/*2310*/     Object.assign(t, taskFields(patch));
/*2311*/     if (isTemplate(t)) {
/*2312*/       if (!wasTpl) t.status = 'scheduled';
/*2313*/       t.action = t.action || 'run';
/*2314*/       t.nextAt = recur.next(t.recurrence);
/*2315*/     } else if (wasTpl) { t.status = 'approved'; t.nextAt = null; }
/*2316*/     if (patch.dueAt !== undefined) t.dueWarned = false;
/*2317*/     t.updatedAt = Date.now();
/*2318*/     store.save(); send('tasks:changed', t);
/*2319*/     return { ok: true, task: t };
/*2320*/   });
/*2321*/   // موافقة على تاسك متكرر اقترحه حد من الفريق
/*2322*/   ipcMain.handle('task:schedule', (_e, { id, ok }) => {
/*2323*/     const t = store.data.tasks.find((x) => x.id === id);
/*2324*/     if (!t || !isTemplate(t)) return { ok: false };
/*2325*/     t.status = ok ? 'scheduled' : 'rejected'; t.nextAt = ok ? recur.next(t.recurrence) : null; t.updatedAt = Date.now();
/*2326*/     store.save(); send('tasks:changed', t);
/*2327*/     store.addActivity(t.charId, ok ? `إسلام وافق على التاسك المتكرر "${t.title}"` : `إسلام رفض التاسك المتكرر "${t.title}"`);
/*2328*/     return { ok: true };
/*2329*/   });
/*2330*/   ipcMain.handle('task:fireNow', (_e, id) => { const t = store.data.tasks.find((x) => x.id === id); if (!t || !isTemplate(t)) return { ok: false }; fireTemplate(t, Date.now()); return { ok: true }; });
/*2331*/   // مواعيد التاسكات المتكررة في فترة (للكالندر)
/*2332*/   ipcMain.handle('cal:range', (_e, { from, to }) => {
/*2333*/     const out = [];
/*2334*/     for (const t of store.data.tasks) {
/*2335*/       if (!isTemplate(t) || !['scheduled', 'proposed'].includes(t.status) || t.paused) continue;
/*2336*/       for (const at of recur.between(t.recurrence, Math.max(from, t.createdAt - 864e5), to)) out.push({ taskId: t.id, at });
/*2337*/     }
/*2338*/     return out;
/*2339*/   });
`````

### `main.js` lines 1196–1307: BOQ window + project BOQ IPC (boq:forProject/newForProject/link/openCalc/details/quoteFrom, boq:* for the calculator window)

`````js
/*1196*/ // ===== حساب الكميات (شباك لوحده) =====
/*1197*/ function openBoqWindow() {
/*1198*/   if (boqWin && !boqWin.isDestroyed()) { if (boqWin.isMinimized()) boqWin.restore(); boqWin.focus(); return; }
/*1199*/   boqWin = new BrowserWindow({
/*1200*/     width: 1280, height: 860, title: 'حساب الكميات - ابتكار', icon: path.join(__dirname, 'assets', 'icon.png'), autoHideMenuBar: true,
/*1201*/     webPreferences: { preload: path.join(__dirname, 'boq-preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: false },
/*1202*/   });
/*1203*/   boqWin.loadFile(path.join(__dirname, 'renderer', 'boq', 'calc.html'));
/*1204*/   boqWin.on('closed', () => { boqWin = null; });
/*1205*/ }
/*1206*/ 
/*1207*/ // بنفتح الحاسبة في شباك مخفي ونقرا الإجمالي منها (نفس الحسبة بالظبط اللي إسلام بيشوفها)
/*1208*/ const boqTemp = new Map();
/*1209*/ async function boqCompute(data) {
/*1210*/   const id = `tmp${Date.now()}${Math.random().toString(36).slice(2, 5)}`;
/*1211*/   boqTemp.set(id, JSON.parse(JSON.stringify(data || {})));
/*1212*/   const w = new BrowserWindow({ show: false, webPreferences: { preload: path.join(__dirname, 'boq-preload.js'), contextIsolation: true, sandbox: false, additionalArguments: [`--boq-id=${id}`] } });
/*1213*/   try {
/*1214*/     await w.loadFile(path.join(__dirname, 'renderer', 'boq', 'calc.html'));
/*1215*/     await new Promise((ok) => setTimeout(ok, 300));
/*1216*/     const r = await w.webContents.executeJavaScript(`(() => { document.querySelector('#t-sum').click(); const v = document.querySelector('#v-sum');
/*1217*/       const t = v.querySelector('table'); const items = t ? [...t.querySelectorAll('tr')].map((tr) => [...tr.querySelectorAll('td')].map((td) => td.innerText.trim())).filter((c) => c.length >= 2) : [];
/*1218*/       return { text: v.innerText, items }; })()`);
/*1219*/     const text = r.text;
/*1220*/     const nums = [...String(text).matchAll(/الإجمالي[^\d\n]*([\d,]+)/g)];
/*1221*/     const total = nums.length ? Number(nums[nums.length - 1][1].replace(/,/g, '')) : 0;
/*1222*/     const items = (r.items || []).map(([name, cost]) => ({ name, cost: Number(String(cost).replace(/[^\d.]/g, '')) || 0 })).filter((x) => x.name);
/*1223*/     return { data: boqTemp.get(id), summary: String(text).trim(), total, items };
/*1224*/   } finally {
/*1225*/     boqTemp.delete(id);
/*1226*/     w.destroy();
/*1227*/   }
/*1228*/ }
/*1229*/ 
/*1230*/ function boqAutoLink() { return boq.linkAll(projects.list().map((p) => ({ id: p.id, name: p.name }))); }
/*1231*/ // عرض سعر من حسبة (كل البنود أو المختار بس)
/*1232*/ async function boqQuote(calcId, pick = null) {
/*1233*/   const c = boq.calc(calcId);
/*1234*/   if (!c) return { ok: false, error: 'الحسبة دي مش موجودة.' };
/*1235*/   const p = boq.project(c.projectId);
/*1236*/   const r = await boqCompute(c.data);
/*1237*/   let items = r.items.map((x, i) => ({ ...x, i })).filter((x) => x.cost > 0);
/*1238*/   if (Array.isArray(pick) && pick.length) items = items.filter((x) => pick.includes(x.i));
/*1239*/   items = items.map((x) => ({ description: x.name, qty: 1, unit: 'مقطوعية', unitPrice: Math.round(x.cost) }));
/*1240*/   if (!items.length) return { ok: false, error: 'الحسبة لسه مفيهاش أسعار. حط الأسعار في التابات الأول.' };
/*1241*/   const officeId = p?.officeProjectId || (p && projects.find(p.name)?.id) || '';
/*1242*/   const op = officeId ? projects.get(officeId) : null;
/*1243*/   const q = quotes.save({ client: op?.client || p?.name || '', title: `${p?.name || ''} · ${c.name}${pick?.length ? ' (بنود مختارة)' : ''}`, description: `من حسبة الكميات "${c.name}"`, items, boqCalc: c.id, projectId: officeId });
/*1244*/   c.quoteId = q.id; store.save();
/*1245*/   store.addActivity('mahmoud', `طلّع عرض سعر من حسبة "${c.name}"`);
/*1246*/   return { ok: true, id: q.id };
/*1247*/ }
/*1248*/ function registerBoqIpc() {
/*1249*/   // تاب 🧮 جوه المشروع
/*1250*/   ipcMain.handle('boq:forProject', (_e, id) => {
/*1251*/     boqAutoLink();
/*1252*/     const calcs = boq.calcsOfOffice(id).map(({ data, ...c }) => ({ ...c, project: boq.project(c.projectId)?.name || '' })).sort((a, b) => b.updatedAt - a.updatedAt);
/*1253*/     const unlinked = boq.d.projects.filter((x) => !x.officeProjectId).map((x) => ({ id: x.id, name: x.name, calcs: boq.d.calcs.filter((c) => c.projectId === x.id).length }));
/*1254*/     return { calcs, unlinked };
/*1255*/   });
/*1256*/   ipcMain.handle('boq:newForProject', (_e, { id, name }) => {
/*1257*/     const op = projects.get(id);
/*1258*/     if (!op) return { ok: false, error: 'المشروع مش موجود' };
/*1259*/     const bp = boq.forOffice(op, true);
/*1260*/     const c = boq.newCalc(bp.id, name);
/*1261*/     boq.setCurrent(c.id); openBoqWindow(); boqWin?.webContents.reload();
/*1262*/     return { ok: true, id: c.id };
/*1263*/   });
/*1264*/   ipcMain.handle('boq:link', (_e, { boqProjectId, officeId }) => { const bp = boq.project(boqProjectId); if (!bp) return false; if (officeId) bp.officeProjectId = officeId; else delete bp.officeProjectId; store.save(); return true; });
/*1265*/   ipcMain.handle('boq:openCalc', (_e, id) => { boq.setCurrent(id); openBoqWindow(); boqWin?.webContents.reload(); return true; });
/*1266*/   ipcMain.handle('boq:details', async (_e, id) => {
/*1267*/     const c = boq.calc(id);
/*1268*/     if (!c) return { ok: false, error: 'الحسبة مش موجودة' };
/*1269*/     const r = await boqCompute(c.data);
/*1270*/     c.total = r.total; store.save();
/*1271*/     return { ok: true, total: r.total, summary: r.summary, items: r.items.map((x, i) => ({ i, name: x.name, cost: x.cost })) };
/*1272*/   });
/*1273*/   ipcMain.handle('boq:quoteFrom', async (_e, { id, pick, pdf }) => {
/*1274*/     const r = await boqQuote(id, pick);
/*1275*/     if (!r.ok) return r;
/*1276*/     if (pdf) send('quote:open', { id: r.id, pdf: true }); else send('quote:open', { id: r.id });
/*1277*/     return r;
/*1278*/   });
/*1279*/   ipcMain.handle('boq:window', () => { openBoqWindow(); return true; });
/*1280*/   ipcMain.on('boq:load', (e, id) => {
/*1281*/     if (id && boqTemp.has(id)) { e.returnValue = boqTemp.get(id); return; }
/*1282*/     e.returnValue = boq.calc(id || boq.d.current)?.data || {};
/*1283*/   });
/*1284*/   ipcMain.on('boq:save', (_e, { id, data }) => {
/*1285*/     if (id && boqTemp.has(id)) { boqTemp.set(id, data); return; }
/*1286*/     boq.save(id || boq.d.current, data);
/*1287*/   });
/*1288*/   ipcMain.handle('boq:list', () => boq.list());
/*1289*/   // عرض سعر من الحسبة: كل بند في الحسبة سطر في العرض بتكلفته
/*1290*/   ipcMain.handle('boq:quote', async () => {
/*1291*/     if (!boq.calc(boq.d.current)) return { ok: false, error: 'افتح حسبة الأول.' };
/*1292*/     const r = await boqQuote(boq.d.current);
/*1293*/     if (r.ok && win && !win.isDestroyed()) { win.show(); win.focus(); send('quote:open', { id: r.id }); }
/*1294*/     return r;
/*1295*/   });
/*1296*/   ipcMain.handle('boq:open', (_e, id) => { boq.setCurrent(id); boqWin?.webContents.reload(); return true; });
/*1297*/   ipcMain.handle('boq:newProject', (_e, name) => boq.newProject(name));
/*1298*/   ipcMain.handle('boq:newCalc', (_e, { projectId, name, copyFrom }) => { const c = boq.newCalc(projectId, name, { copyFrom }); return { id: c.id }; });
/*1299*/   ipcMain.handle('boq:rename', (_e, { kind, id, name }) => { boq.rename(kind, id, name); return true; });
/*1300*/   ipcMain.handle('boq:remove', (_e, { kind, id }) => {
/*1301*/     const r = boq.remove(kind, id);
/*1302*/     if (r.wasCurrent) { boqWin?.webContents.reload(); return { reload: true }; }
/*1303*/     return { reload: false };
/*1304*/   });
/*1305*/   ipcMain.handle('boq:print', () => { boqWin?.webContents.print({}); return true; });
/*1306*/ }
/*1307*/ 
`````

### `main.js` lines 2866–2963: startup: permissions, Telegram (Boussy + per-employee bots incl. Kiro media → instagram-inbox), WhatsApp + Meta EmbedView (persist:meta-suite), Social, main window, scheduler

`````js
/*2866*/   }
/*2867*/   // نسمح للبرنامج يستخدم المايك
/*2868*/   session.defaultSession.setPermissionRequestHandler((_wc, permission, cb) => cb(permission === 'media'));
/*2869*/   session.defaultSession.setPermissionCheckHandler((_wc, permission) => permission === 'media');
/*2870*/   library = new Library(store);
/*2871*/   quotes = new Quotes(store);
/*2872*/   projects = new Projects(store);
/*2873*/   accounts = new Accounts(store);
/*2874*/   boq = new Boq(store);
/*2875*/   suppliers = new Suppliers(store);
/*2876*/   tg = new Telegram({
/*2877*/     store,
/*2878*/     getToken: getTgToken,
/*2879*/     log: (t) => store.addActivity('boussy', t),
/*2880*/     onText: (text) => telegramText(text),
/*2881*/     onVoice: async (buf) => (await stt(buf, 'audio/ogg')).text,
/*2882*/     onFile: async (p, name, caption) => {
/*2883*/       if (isSupCaption(caption)) return supplierFromImage(p, caption, 'telegram');
/*2884*/       const f = library.add(p, { category: 'other', note: caption || 'اتبعت من تليجرام' });
/*2885*/       send('library:changed', {});
/*2886*/       try {
/*2887*/         const { text } = await brain.readFile(f.by, f);
/*2888*/         f.summary = text; store.save();
/*2889*/         return `📁 استلمت "${name}" وحطيته في ملفات الشركة:\n${text}`;
/*2890*/       } catch (err) {
/*2891*/         return `📁 استلمت "${name}" وحطيته في ملفات الشركة، بس مش قادرة أقراه دلوقتي: ${friendlyError(err)}`;
/*2892*/       }
/*2893*/     },
/*2894*/   });
/*2895*/   tg.start();
/*2896*/   for (const id of TG_BOTS) {
/*2897*/     const c = CHARACTERS.find((x) => x.id === id);
/*2898*/     tgBots[id] = new Telegram({
/*2899*/       store,
/*2900*/       getCfg: () => tgCfgOf(id),
/*2901*/       getToken: () => getTgToken(id),
/*2902*/       charName: c?.name || id,
/*2903*/       trustChat: () => store.data.telegram?.chatId || null,
/*2904*/       log: (t) => store.addActivity(id, t),
/*2905*/       onText: (text) => telegramText(text, id),
/*2906*/       onVoice: async (buf) => (await stt(buf, 'audio/ogg')).text,
/*2907*/       onFile: async (p, name, caption, info = {}) => {
/*2908*/         // كيرو: الصور والفيديوهات بتروح صندوق ميديا إنستجرام (مش ملفات الشركة)
/*2909*/         if (id === 'kiro' && SOCIAL_MEDIA.test(p) && !/#ملف/.test(caption || '')) {
/*2910*/           kiroMediaIn(p, caption, info.group);
/*2911*/           return info.first === false ? '' : '📥 استلمت، وحطيتها في صندوق ميديا إنستجرام. هكتب الكابشن وأبعتلك أول ما يخلص ✍️';
/*2912*/         }
/*2913*/         library.add(p, { category: 'other', note: caption || `اتبعت لـ${c?.name || id} من تليجرام` });
/*2914*/         send('library:changed', {});
/*2915*/         return charTelegram(id, `بعتلك ملف "${name}" في ملفات الشركة${caption ? `: ${caption}` : ''}. بص عليه.`);
/*2916*/       },
/*2917*/     });
/*2918*/     tgBots[id].start();
/*2919*/   }
/*2920*/   wa = new WhatsApp({ icon: path.join(__dirname, 'assets', 'icon.png') });
/*2921*/   wa.onShow = () => openWorkspace('wa');
/*2922*/   meta = new EmbedView({
/*2923*/     url: process.env.IBTKAR_META_URL || 'https://business.facebook.com/', partition: 'persist:meta-suite', title: 'Meta Business Suite · مكتب ابتكار', icon: path.join(__dirname, 'assets', 'icon.png'),
/*2924*/     ua: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36',
/*2925*/     allowPopup: (u) => { try { return /(^|\.)(facebook|instagram|fb|meta)\.com$/i.test(new URL(u).hostname); } catch { return false; } },
/*2926*/   });
/*2927*/   if (store.data.settings.waOn) setTimeout(() => wa.ensure(false), 4000); // نفتح الجلسة في الخلفية علشان تفضل شغالة
/*2928*/   brain = new Brain({ store, getApiKey, getClaudeCli, characters: CHARACTERS, onToolEvent, library, projects, accounts, boq, suppliers });
/*2929*/   social = new Social(store, path.join(store.dir, 'workspace', 'kiro', 'instagram-inbox'));
/*2930*/   try { boqAutoLink(); } catch { /* ignore */ }
/*2931*/   startOfficeApi();
/*2932*/   // أي تاسك كان شغال والبرنامج اتقفل، نرجّعه "اتعطل" علشان إسلام يعيده
/*2933*/   for (const t of store.data.tasks) if (t.status === 'running') { t.status = 'error'; t.error = 'البرنامج اتقفل والتاسك شغال، دوس "إعادة".'; }
/*2934*/   store.save();
/*2935*/   registerIpc();
/*2936*/ 
/*2937*/   // الكمبيوتر يفضل صاحي علشان المكتب شغال على طول
/*2938*/   try { powerSaveBlocker.start('prevent-app-suspension'); } catch { /* ignore */ }
/*2939*/   applyAutoStart();
/*2940*/ 
/*2941*/   win = new BrowserWindow({
/*2942*/     width: 1500,
/*2943*/     height: 900,
/*2944*/     minWidth: 1100,
/*2945*/     minHeight: 700,
/*2946*/     backgroundColor: '#1c1512',
/*2947*/     title: 'مكتب ابتكار',
/*2948*/     icon: path.join(__dirname, 'assets', 'icon.png'),
/*2949*/     autoHideMenuBar: true,
/*2950*/     webPreferences: {
/*2951*/       preload: path.join(__dirname, 'preload.js'),
/*2952*/       contextIsolation: true,
/*2953*/       nodeIntegration: false,
/*2954*/       sandbox: true,
/*2955*/     },
/*2956*/   });
/*2957*/   win.loadFile(path.join(__dirname, 'renderer', 'index.html'));
/*2958*/   startScheduler();
/*2959*/   setupUpdates();
/*2960*/ });
/*2961*/ 
/*2962*/ app.on('before-quit', () => { try { wa?.quit(); } catch { /* ignore */ } try { meta?.quit(); } catch { /* ignore */ } try { store?.saveNow(); } catch { /* ignore */ } });
/*2963*/ app.on('window-all-closed', () => { if (!process.env.IBTKAR_SELFTEST) app.quit(); });
`````

### `src/telegram.js` (complete, 208 lines)

Per-employee Telegram bots (reminders from each employee, voice notes → stt(), Kiro media groups).

`````js
// بوسي على تليجرام: إسلام يكلم المكتب من الموبايل وهو برا.
// البوت بيرد على تليفون إسلام بس (بعد ما يبعت كود الربط اللي ظاهر في البرنامج).
const fs = require('fs');
const path = require('path');

const API = process.env.IBTKAR_TG_API || 'https://api.telegram.org';

class Telegram {
  // handlers: { onText(text, who) => reply, onVoice(buffer) => text, onFile(localPath, name, caption) => reply, getToken, store, log }
  // getCfg: مكان إعدادات البوت ده (بوسي في store.data.telegram، والباقي في store.data.tgBots[id])
  // trustChat: لو إسلام رابط بوت بوسي، أي بوت تاني يتربط لوحده أول ما يكلمه من نفس الحساب
  constructor({ store, getToken, onText, onVoice, onFile, log, getCfg, charName, trustChat }) {
    this.store = store;
    this.getCfg = getCfg;
    this.charName = charName || 'بوسي';
    this.trustChat = trustChat;
    this.getToken = getToken;
    this.onText = onText;
    this.onVoice = onVoice;
    this.onFile = onFile;
    this.log = log || (() => {});
    this.running = false;
    this.offset = 0;
    this.status = 'off';
    this.lastError = '';
    this.me = null;
  }

  get cfg() {
    if (this.getCfg) return this.getCfg();
    if (!this.store.data.telegram) this.store.data.telegram = { chatId: null, pairCode: String(Math.floor(100000 + Math.random() * 900000)) };
    return this.store.data.telegram;
  }

  async call(method, body, { timeoutMs = 20000 } = {}) {
    const { net } = require('electron');
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      const res = await net.fetch(`${API}/bot${this.getToken()}/${method}`, {
        method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body || {}), signal: ctrl.signal,
      });
      const j = await res.json().catch(() => ({}));
      if (!j.ok) {
        const e = new Error(j.description || `Telegram ${res.status}`);
        e.status = res.status;
        throw e;
      }
      return j.result;
    } finally {
      clearTimeout(t);
    }
  }

  async download(fileId, dir) {
    const { net } = require('electron');
    const f = await this.call('getFile', { file_id: fileId });
    const res = await net.fetch(`${API}/file/bot${this.getToken()}/${f.file_path}`);
    if (!res.ok) throw new Error('ما قدرتش أنزّل الملف');
    const buf = Buffer.from(await res.arrayBuffer());
    fs.mkdirSync(dir, { recursive: true });
    const out = path.join(dir, `${Date.now()}-${path.basename(f.file_path)}`);
    fs.writeFileSync(out, buf);
    return { path: out, buf };
  }

  async send(text) {
    if (!this.cfg.chatId || !this.getToken()) return;
    const chunks = String(text || '').match(/[\s\S]{1,3800}/g) || [];
    for (const c of chunks) await this.call('sendMessage', { chat_id: this.cfg.chatId, text: c }).catch((e) => this.log(`تليجرام: ${e.message}`));
  }

  // صورة من الجهاز + كابشن (للكتالوج)
  async sendPhoto(file, caption = '') {
    if (!this.cfg.chatId || !this.getToken()) return;
    const { net } = require('electron');
    try {
      const fd = new FormData();
      fd.append('chat_id', String(this.cfg.chatId));
      if (caption) fd.append('caption', String(caption).slice(0, 1000));
      fd.append('photo', new Blob([fs.readFileSync(file)]), path.basename(file));
      const res = await net.fetch(`${API}/bot${this.getToken()}/sendPhoto`, { method: 'POST', body: fd });
      const j = await res.json().catch(() => ({}));
      if (!j.ok) throw new Error(j.description || `Telegram ${res.status}`);
    } catch (e) {
      this.log(`تليجرام: ${e.message}`);
      if (caption) await this.send(caption);
    }
  }

  async start() {
    if (this.running || !this.getToken()) return;
    this.running = true;
    this.status = 'connecting';
    try {
      this.me = await this.call('getMe');
      this.status = 'on';
      this.lastError = '';
    } catch (err) {
      this.running = false;
      this.status = 'error';
      this.lastError = err.status === 401 || err.status === 404 ? 'التوكن غلط. انسخه تاني من BotFather.' : `مش قادر أوصل لتليجرام: ${err.message}`;
      return;
    }
    this.loop();
  }

  stop() { this.running = false; this.status = 'off'; }

  async loop() {
    while (this.running) {
      try {
        const ups = await this.call('getUpdates', { offset: this.offset, timeout: 50, allowed_updates: ['message'] }, { timeoutMs: 65000 });
        for (const u of ups) {
          this.offset = u.update_id + 1;
          if (u.message) await this.handle(u.message).catch((e) => this.log(`تليجرام: ${e.message}`));
        }
        this.status = 'on';
      } catch (err) {
        if (!this.running) break;
        if (err.status === 401) { this.status = 'error'; this.lastError = 'التوكن اتلغى أو غلط.'; this.running = false; break; }
        this.status = 'retrying';
        await new Promise((ok) => setTimeout(ok, 10000));
      }
    }
  }

  async handle(m) {
    const chat = m.chat?.id;
    const text = (m.text || m.caption || '').trim();
    const cfg = this.cfg;
    // الربط: أول مرة لازم الكود اللي في البرنامج
    if (!cfg.chatId) {
      const trusted = this.trustChat && chat && this.trustChat() === chat;
      if (trusted || text.replace(/^\/start\s*/, '').trim() === cfg.pairCode) {
        cfg.chatId = chat;
        cfg.name = [m.from?.first_name, m.from?.last_name].filter(Boolean).join(' ');
        this.store.save();
        const hi = this.getCfg
          ? `أهلًا يا باشمهندس 🤍 أنا ${this.charName}. ده الشات بتاعي، أي حاجة تكتبها هنا هتوصلني على طول.\nتقدر تبعت صور أو ملفات أو فويس.`
          : 'أهلًا يا باشمهندس 🤍 أنا بوسي. البوت اتربط بتليفونك، وأي حاجة تكتبها هنا هتوصل المكتب.\n\nتقدر تكلم أي حد بإنك تبدأ باسمه، زي: "كيرو فكرة بوست للجمعة".\nوتبعت صور أو ملفات أو فويس.';
        await this.call('sendMessage', { chat_id: chat, text: hi });
        if (trusted && text && !/^\/start/.test(text)) await this.send(await this.onText(text));
        return;
      }
      await this.call('sendMessage', { chat_id: chat, text: 'البوت ده خاص بمكتب ابتكار. ابعت كود الربط اللي ظاهر في إعدادات البرنامج.' });
      return;
    }
    if (chat !== cfg.chatId) {
      await this.call('sendMessage', { chat_id: chat, text: 'البوت ده خاص.' }).catch(() => {});
      return;
    }
    await this.call('sendChatAction', { chat_id: chat, action: 'typing' }).catch(() => {});
    const dir = path.join(this.store.dir, 'telegram');
    if (m.voice || m.audio) {
      const f = await this.download((m.voice || m.audio).file_id, dir);
      const heard = await this.onVoice(f.buf, f.path);
      if (!heard) { await this.send('ما سمعتش كويس يا باشمهندس، ابعتها تاني أو اكتبها ✍️'); return; }
      await this.send(`🎤 «${heard}»`);
      await this.send(await this.onText(heard));
      return;
    }
    const doc = m.document || m.video || m.animation || m.video_note || (m.photo ? m.photo[m.photo.length - 1] : null);
    if (doc) {
      // ألبوم صور: الكابشن بييجي مع أول صورة بس، فبنفتكره لباقي الألبوم
      let cap = text;
      if (m.media_group_id) {
        this.groupCaps = this.groupCaps || {};
        if (cap) this.groupCaps[m.media_group_id] = cap;
        else cap = this.groupCaps[m.media_group_id] || '';
      }
      // البوتات بتنزّل لحد 20MB بس (حد تليجرام نفسه)
      if (doc.file_size && doc.file_size > 20 * 1024 * 1024) { await this.send('الملف ده أكبر من 20MB وتليجرام مش بيسمح للبوت ينزّله 😕 ابعته مضغوط شوية، أو حطه في فولدر instagram-inbox على الكمبيوتر.'); return; }
      let f;
      try { f = await this.download(doc.file_id, dir); } catch (err) {
        await this.send(/too big/i.test(err.message) ? 'الملف أكبر من 20MB وتليجرام مش بيسمح للبوت ينزّله 😕' : `ما قدرتش أنزّل الملف: ${err.message}`);
        return;
      }
      const name = m.document?.file_name || m.video?.file_name || path.basename(f.path);
      await this.send(await this.onFile(f.path, name, cap, { group: m.media_group_id || '', first: !m.media_group_id || !this._seenGroup(m.media_group_id), video: !!(m.video || m.animation || m.video_note) }));
      return;
    }
    if (text) await this.send(await this.onText(text));
  }

  _seenGroup(id) {
    this.groups = this.groups || new Set();
    if (this.groups.has(id)) return true;
    this.groups.add(id);
    if (this.groups.size > 50) this.groups = new Set([...this.groups].slice(-20));
    return false;
  }

  state() {
    const c = this.cfg;
    return { hasToken: !!this.getToken(), status: this.status, error: this.lastError, bot: this.me?.username || '', paired: !!c.chatId, pairName: c.name || '', pairCode: c.pairCode, forward: c.forward !== false };
  }

  unpair() {
    this.cfg.chatId = null;
    this.cfg.name = '';
    this.cfg.pairCode = String(Math.floor(100000 + Math.random() * 900000));
    this.store.save();
  }
}

module.exports = { Telegram };
`````
