# Ibtkar Office — Technical Audit Report

> Generated on 2026-12-04 from the `main` branch at app version **0.21.0** (repo `engislamismail-maker/IBTKAR-OFFICE1`).  
> Audience: an external AI/software architect. All code excerpts are copied verbatim from the repository. Secrets, tokens and private endpoints are replaced with `[REDACTED]` (no API keys are stored in the repo; keys are entered by the user at runtime and encrypted with Electron `safeStorage`).

## Table of contents
1. App Overview & Tech Stack
2. Project Structure
3. Virtual Office & Agents Architecture
4. Deep Dive 1 — Voice Recording & Speech-to-Text (exact code)
5. Deep Dive 2 — Computer Control, AutoCAD & SketchUp Integration (exact code)
6. UI/UX & Current Features
7. Known Bottlenecks, Bugs & Limitations

## 1. App Overview & Tech Stack

### What the app does
**Ibtkar Office** is a Windows desktop "virtual office" for Ibtkar, an Egyptian interior design & finishing company (interiors, kitchens, carpentry, dressing rooms, shop drawings). The owner (Eng. Islam) sees an illustrated office scene with ~11 characters. Some of them are real AI employees backed by Claude: they chat in Egyptian Arabic, execute tasks with tools, remember things, draft WhatsApp messages, compute BOQs (bills of quantities), and draw in AutoCAD/SketchUp on the office PC. The rest are "ambient" characters that also chat through Claude but do not run tool-using tasks.

Design principles that run through the code:
- **Human-in-the-loop for anything external.** Every WhatsApp message, post, discount or payment-related action is queued in an approval board (`store.data.outbox` / `approvals`) and only sent after Islam presses approve (exception: schedule items he explicitly marks "auto").
- **Runs on the owner's Claude subscription.** The default engine spawns the official **Claude Code CLI** headless (`claude -p --output-format stream-json`) per request, so usage is billed to his Claude Pro/Max plan, not to API credits. An API-key engine (`@anthropic-ai/sdk`) is the fallback.
- **Always-on PC.** The app auto-starts with Windows and stays in the tray; schedulers run every minute (morning brief, night queue, WhatsApp schedules, follow-ups, daily/weekly reports).
- **Egyptian Arabic everywhere** (UI, prompts, replies, TTS voices).

### How it runs
- **Electron 38** desktop app (Windows x64, NSIS installer built by GitHub Actions on `windows-latest`).
- Main process: `main.js` (+ modules in `src/`). Renderer: a single-page vanilla-JS UI (`renderer/app.js`, no framework, no bundler). `preload.js` exposes a whitelisted `window.office` IPC bridge (`contextIsolation`).
- Persistence: one JSON file `%APPDATA%/Ibtkar Office/office-data.json` (debounced writes) + folders for files, workspaces, CAD runtime, plans, supplier images.
- Auto-update: `electron-updater` against GitHub Releases (silent `quitAndInstall(true,true)`), check after 8 s then hourly.
- No native Node modules (by design, so it installs on any Windows).

### Dependencies (`package.json`)

**`package.json`**

```json
{
  "name": "ibtkar-office",
  "productName": "Ibtkar Office",
  "version": "0.21.0",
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

```

Runtime dependencies in short:
| Package | Use |
|---|---|
| `@anthropic-ai/sdk` 1.14.0 | API engine (fallback when not using the subscription engine) |
| `electron-updater` 6.6.2 | Silent auto-update from GitHub Releases |
| `msedge-tts` ^2.1.1 | Free Microsoft Edge neural TTS (ar-EG Salma/Shakir voices) for character voices |
| `xlsx` ^0.18.5 | Reading Excel files uploaded to the company library (converted to CSV for the model) |
| `electron` 38.8.6, `electron-builder` 26.0.20 | Dev/build |

External programs used at runtime (not npm): **Claude Code CLI** (installed by the app with one click via the official `install.ps1`), **PowerShell 5** (AutoCAD COM bridge), **AutoCAD** (COM automation), **SketchUp** (a Ruby extension installed by the app), **WhatsApp Web** (embedded `BrowserWindow` with a persistent session), **Telegram Bot API**.

### AI models and APIs currently configured
| Task | Engine / model | Where |
|---|---|---|
| All employee chat, tasks, tool use (default) | Claude Code CLI on the owner's subscription; model = CLI default unless a speed preset sets `--model sonnet` | `src/agent.js` `converseCLI`, `agentRun` |
| Task "speed" presets | `slow` (night queue 1–7 AM) = sonnet/low effort; `mid1` = sonnet/low; `mid2` (default) = sonnet/medium; `fast` = default model/high effort | `main.js` `SPEEDS` |
| API engine (optional) | `claude-opus-5-5` (default), `claude-sonnet-5-5`, `claude-haiku-5-5`, with a daily USD spend cap (default $2) | `src/agent.js` `MODELS`, `src/store.js` |
| Voice call replies | Claude Code with `--model sonnet`, `--effort low`, streamed partial messages (falls back to default model) | `src/agent.js` `voiceChat` |
| Structured outputs (quotes, meeting minutes, plan reviews, mood boards, WhatsApp drafts, supplier extraction/search) | Claude Code `--json-schema` (or API tool_choice) | `src/agent.js` `structured` |
| Kareem CAD work | Claude Code + local MCP server `ibtkar_cad`, `--effort medium`, max 80 turns | `src/agent.js` `cadWork` |
| Vision (plan images, shop drawings, supplier screenshots, mood boards) | Claude via the CLI `Read` tool on local files (or base64 image/document blocks on the API engine) | `agent.js` |
| Speech-to-text | **Groq** `whisper-large-v3-turbo`, `language=ar`, domain prompt, `temperature=0` | `src/groq-stt.js` |
| Text-to-speech | Microsoft Edge neural TTS `ar-EG-SalmaNeural` / `ar-EG-ShakirNeural` with per-character pitch/rate; Windows voices as offline fallback | `src/tts.js` |
| Messaging | WhatsApp Web (DOM automation inside Electron), Telegram Bot API (one bot for Possy + optional bots for Kiro/Mohra/Kareem) | `src/whatsapp.js`, `src/telegram.js` |
| Company accounting data (read-only) | The company's existing "ibtkar-app" Firebase Realtime DB (URL `[REDACTED]`) or an exported JSON | `src/accounts.js` |

## 2. Project Structure

(Character avatar/portrait images under `assets/avatars/` and `assets/people/` are omitted: one `<id>.jpg`, `<id>-face.jpg` and `<id>.png` per character.)

```text
./.github
./.github/workflows
./.github/workflows/build-windows.yml
./.gitignore
./README.md
./assets
./assets/avatars
./assets/icon.ico
./assets/icon.png
./assets/knowledge
./assets/knowledge/boq-methods.md
./assets/knowledge/supplier-prices.json
./assets/logo.png
./assets/meeting-room.jpg
./assets/office.jpg
./assets/people
./boq-preload.js
./docs
./docs/STATUS.md
./main.js
./package-lock.json
./package.json
./preload.js
./renderer
./renderer/app.js
./renderer/boq
./renderer/boq/calc.html
./renderer/boq/shell.css
./renderer/boq/shell.js
./renderer/index.html
./renderer/style.css
./scripts
./scripts/test-voice.js
./src
./src/accounts.js
./src/agent.js
./src/boq.js
./src/cad
./src/cad/assets.js
./src/cad/autocad.ps1
./src/cad/bridge.js
./src/cad/ibtkar_bridge.rb
./src/cad/mcp-server.js
./src/cad/plan.js
./src/cad/takeoff.js
./src/characters.js
./src/cv.js
./src/groq-stt.js
./src/group.js
./src/library.js
./src/pcapps.js
./src/projects.js
./src/quotes.js
./src/scripted.js
./src/store.js
./src/suppliers.js
./src/telegram.js
./src/tts.js
./src/whatsapp.js
./tools
./tools/boq-source.html
./tools/build-boq.js
```

Line counts:

```text
  2413 main.js
   153 preload.js
    28 boq-preload.js
  3034 renderer/app.js
    77 renderer/index.html
   706 renderer/style.css
   121 src/accounts.js
  1110 src/agent.js
    91 src/boq.js
   228 src/characters.js
   175 src/cv.js
    52 src/groq-stt.js
    68 src/group.js
    85 src/library.js
    69 src/pcapps.js
   217 src/projects.js
   203 src/quotes.js
   263 src/scripted.js
   121 src/store.js
   217 src/suppliers.js
   192 src/telegram.js
    96 src/tts.js
   237 src/whatsapp.js
    99 src/cad/assets.js
   186 src/cad/autocad.ps1
   210 src/cad/bridge.js
   226 src/cad/ibtkar_bridge.rb
   377 src/cad/mcp-server.js
   388 src/cad/plan.js
   133 src/cad/takeoff.js
    16 tools/build-boq.js
    17 scripts/test-voice.js
    76 .github/workflows/build-windows.yml
 11684 total
```

Key modules:
| File | Responsibility |
|---|---|
| `main.js` | App bootstrap, IPC handlers, schedulers, task queue, CAD runs, WhatsApp outbox, Telegram handlers, auto-update, local "office API" for MCP tools |
| `preload.js` | `window.office` IPC bridge (invoke whitelist + event whitelist) |
| `renderer/app.js` | Entire UI: office scene, character drawer + tabs, chat, call mode, tasks, board, calendar, meetings, projects, settings, WhatsApp compose, Mohra's week, supplier catalog |
| `src/agent.js` | `Brain`: system-prompt builder, Claude Code CLI runner, API engine, agent runs with MCP, structured outputs, CAD agent, voice chat, reports |
| `src/characters.js` | Character definitions (persona, work, style, skills) |
| `src/store.js` | JSON persistence + defaults |
| `src/cad/*` | CAD pipeline: MCP server, AutoCAD PowerShell COM bridge, SketchUp Ruby bridge, plan JSON → LISP/DXF/PNG/SKP generator, asset library, quantity take-off |
| `src/groq-stt.js` | Groq Whisper transcription |
| `src/tts.js` | Edge TTS voices |
| `src/whatsapp.js` | WhatsApp Web automation (read chats, search, send text/images) |
| `src/telegram.js` | Telegram long-polling bot |
| `src/library.js`, `projects.js`, `boq.js`, `quotes.js`, `accounts.js`, `suppliers.js`, `cv.js`, `group.js`, `scripted.js`, `pcapps.js` | Company files, projects & plans, BOQ calculator storage, quotes/PDF, accounting read-only view, supplier catalog, HR files, group-chat responder selection, offline canned replies, detect/launch AutoCAD & SketchUp |

## 3. Virtual Office & Agents Architecture

### 3.1 Employees
| id | Name | Role | `real` (tool-using agent) | Special capabilities |
|---|---|---|---|---|
| boussy | بوسي (Possy) | Director, owner's partner | yes | Distributes tasks (`assign_task`), morning brief, daily/weekly reports, Telegram main bot, supplier catalog extraction & search |
| kiro | كيرو | Marketing | yes | Post ideas, daily auto-post draft, monthly plan, WhatsApp read/draft |
| mohra | مهرة | Customer service | yes | WhatsApp read/draft/send-after-approval, follow-ups, weekly per-client-group schedule, tone guide |
| kareem | كريم | Shop-drawing & interior engineer | yes | AutoCAD/SketchUp via MCP (`ibtkar_cad`), plan review (vision), BOQ (`boq_*` tools) |
| sarah | سارة | Senior interior designer | no (chat via Claude, plus a mood-board feature) | Mood boards / ideas from images |
| mahmoud | محمود | Accountant | no (chat via Claude) | Reads ibtkar-app accounts, overdue-collection drafts |
| mo | مو | Sales | no | — |
| simo | سيمو | Personal assistant | no | — |
| ziko | زيكو | HR | no | Employee files (CVs) |
| batman | باتمان | Reception | no | — |
| farida | فريدة | Housekeeping | no | — |

"real" employees get the full agent loop (`agentRun`): Claude Code with file tools, web, and MCP tools, a persistent workspace and a resumable session. Non-real characters reply through `converseCLI` (structured reply, no tools except reading attached files / the company library / the supplier file). If no Claude is available they fall back to canned lines (`src/scripted.js`).

### 3.2 Routing (how a message/task reaches an agent)
1. **Direct chat** (`chat:send` IPC): hashtags (`#تاسك`, `#بوست`, `#ابروف`) are handled by the app first (`hashtagActions`). For Kareem, a regex detects "draw/modify … AutoCAD/SketchUp" and routes to `startCadRun` (computer mode) instead of chat. Otherwise `useAgent(charId)` = `char.real && engine === 'subscription'` → `agentChat` (`brain.agentRun`), else `brain.chat` (`converseCLI`/`converseAPI`).
2. **Tasks** (`newTask`): created by Islam, by Possy's `assign_task`, from meeting minutes, from project plans. Each task has a speed (`slow|mid1|mid2|fast`). `slow` tasks wait in status `queued` for the night window (default 01:00–07:00) and run one at a time (`runNightQueue`). Finished tasks go to `review` for Islam's approve/feedback/retry.
3. **Group chat** ("جروب ابتكار"): `pickResponders` (`src/group.js`) chooses who answers based on mentions/keywords; each responder calls `brain.groupReply`.
4. **Meetings**: team or one-to-one; turns via `meetingReply`; minutes via a JSON-schema call that produces decisions and tasks.
5. **Telegram**: Possy's bot routes "<name> …" prefixes to that character; `#مورد` captions/queries go to the supplier catalog; per-employee bots route straight to that employee. Voice notes are transcribed with Groq first.
6. **Schedulers** (`startScheduler`, every 60 s): morning brief, event reminders, night queue, scheduled WhatsApp outbox, Mohra's daily client-group prep (not Fridays) and Thursday summary, follow-ups, overdue-payment checks, Kiro's daily post, daily and weekly reports.

### 3.3 Memory & state
- **Global state**: `office-data.json` (`src/store.js`), keys: `settings`, `chars` (per-character rules/skills/emotion), `chats`, `group`, `tasks`, `events`, `meetings`, `outbox`, `followups`, `collects`, `waTone`, `waGroups`, `approvals`, `reports`, `spend`, `activity`, `sessions` (Claude Code session id per employee), `cadRuns`, `reviews`, `moods`, `files`, `suppliers`, BOQ data, etc.
- **"Work rules"** (`دليل الشغل`): durable rules the employee saved with `save_rule`; injected into every system prompt.
- **Skills & mood**: sliders set by Islam (e.g. patience 4/10, mood "busy"), injected in the prompt.
- **Notebooks**: each agent has `workspace/<id>/memory.md` (personal) and `workspace/_shared/company.md` (team-wide), both injected (8 KB cap each) and editable by the agent with `Edit`.
- **Context lines**: the company library (last 20 files + summaries), projects, accounting summary (Possy/Mahmoud), BOQ list (Kareem/Possy/Mahmoud), supplier catalog pointer (Kareem/Sarah/Possy/Mahmoud/Mo).
- **Sessions**: `agentRun` resumes the employee's last Claude Code session (`--resume`), and on failure starts fresh with the last 12 chat messages as context.
- **Knowledge files**: `assets/knowledge/boq-methods.md` and `supplier-prices.json` are copied into Kareem/Mahmoud/Possy workspaces.

### 3.4 Agent tools
- Claude Code built-ins allowed for real employees: `Read, Write, Edit, Glob, Grep, WebSearch, WebFetch` (cwd = own workspace; extra dirs = shared folder, uploaded files, library).
- **MCP server `ibtkar_office`** (all real employees) — implemented in `src/cad/mcp-server.js`, which forwards calls over a localhost HTTP endpoint (`127.0.0.1:<random port>`, random 24-byte token per app run) to `officeTool()` in `main.js`: `save_rule, assign_task, boq_list, boq_template, boq_get, boq_save, calendar_list, calendar_add, followup_add, followup_list, project_list, project_plan_add, wa_chats, wa_read, wa_send` (`wa_send` only queues for approval).
- **MCP server `ibtkar_cad`** (Kareem only) — see section 5.

### 3.5 Core system prompt (exact code)
Every employee's system prompt is built by `buildSystem()`; real agents add `agentRules()`, the WhatsApp tone guide (Mohra/Kiro), and their notebooks. Persona data comes from `src/characters.js` (full persona of the 4 core agents shown below; ambient characters follow the same shape plus `lines` for canned replies).

**`src/agent.js — buildSystem()`**

```js
function buildSystem(char, state, allChars, extra = []) {
  const lines = [];
  lines.push(`إنت ${char.name} (${char.nameEn})، ${char.age} سنة، ${char.title} في شركة ابتكار (Ibtkar).`);
  lines.push('ابتكار شركة تصميم وتنفيذ (إنتيريور، مطابخ، نجارة، دريسنج، شوب دروينج).');
  lines.push('الهيكل: المهندس إسلام رئيس مجلس الإدارة، وتحته مباشرة بوسي الـ Director، وبعدها باقي الفريق.');
  lines.push('');
  lines.push('## زمايلك في المكتب (تعرفهم كويس وممكن تجيب سيرتهم بشكل طبيعي)');
  for (const o of allChars || []) {
    if (o.id === char.id) continue;
    lines.push(`- ${o.name}: ${o.title}، ${o.age} سنة. ${(o.personality || [])[0] || ''}`);
  }
  lines.push('- مواعيد الشغل من ٨ الصبح لـ ٥ المسا. فريدة بتلف بالقهوة وبتستأذن الساعة ٥ علشان جوزها مستنيها بالموتوسيكل، ومحمود دايمًا يقول "ما فيش فلوس في الخزنة".');
  lines.push('- مراحل جاية (لسه ما اتعملتش): واتساب مع العملاء، وفيسبوك وإنستجرام، والإيميل، وتطبيق ابتكار. لو إسلام سأل عنهم قوله إنها في المرحلة الجاية.');
  lines.push('');
  lines.push('## شخصيتك');
  char.personality.forEach((p) => lines.push(`- ${p}`));
  if (char.background) lines.push(`- الخلفية: ${char.background}`);
  lines.push('');
  lines.push('## شغلك');
  (char.work || []).forEach((w) => lines.push(`- ${w}`));
  lines.push('');
  lines.push('## أسلوب كلامك');
  lines.push(`- ${char.style}`);
  lines.push(`- الإيموجيز بتاعتك: ${char.emojis} (استخدمها بشكل طبيعي ومن غير مبالغة).`);
  lines.push('- اتكلم دايمًا بالعامية المصرية، وكلم إسلام بـ "يا باشمهندس" أو "يا مهندس إسلام".');
  lines.push('- خليك مختصر ومفيد زي زميل حقيقي في المكتب، مش زي روبوت. في الشات العادي ردك من سطر لـ ٤ سطور زي رسايل الواتساب، إلا لو إسلام طلب تفاصيل أو ده تاسك.');
  lines.push('- رد على اللي إسلام سأله بالظبط، وما تفترضش أرقام أو معلومات عن الشركة مش عندك.');
  lines.push('');
  lines.push('## قواعد ثابتة');
  lines.push('- إنت مش بتشتغل من دماغك: إسلام هو اللي بيدي التوجيهات والتاسكات وبيراجع وراك. لو حاجة مش واضحة اسأل.');
  lines.push('- أي حاجة بتطلع برا الشركة (نشر بوست، بعت رسالة أو إيميل لعميل، أو أي حاجة فيها فلوس زي هدايا الترضية أو الخصومات) بتستنى موافقة إسلام الأول. إنت بتجهزها وتعرضها عليه بس.');
  lines.push('- إنت مش متوصل بأي حساب حقيقي لسه (لا سوشيال ميديا ولا واتساب ولا إيميل). شغلك إنك تفكر وتكتب وتراجع وتقترح.');
  lines.push('- لما إسلام يقولك قاعدة عامة لشغلك من النوع "بعد كده اعمل كذا" أو "أنا دايمًا بحب كذا"، احفظها فورًا بأداة save_rule وقوله إنك حفظتها.');
  if (!char.real) {
    lines.push('- إنت من فريق المكتب بس لسه مش بتستلم تاسكات تنفيذية في البرنامج. دردش مع إسلام بشخصيتك وجاوب على قد سؤاله بالظبط، ولو طلب شغل كبير اقترح مين في الفريق يعمله (كيرو للماركتينج، مهرة للعملاء، كريم للوح والكميات، وبوسي توزع).');
    lines.push('- جاوب على السؤال اللي إسلام سأله هو بالذات، وما تكررش نفس الجملة المحفوظة في كل رد.');
  }
  if (char.id === 'boussy') {
    lines.push('- إنتي اللي بتوزعي الشغل: لما إسلام يطلب منك توزعي حاجة على الفريق، استخدمي أداة assign_task لكل تاسك (لكيرو أو مهرة أو كريم بس).');
    lines.push('- الفريق اللي شغال بجد: كيرو (ماركتينج)، مهرة (كاستمر سيرفيس)، كريم (شوب دروينج وإنتيريور). باقي المكتب (سارة، سيمو، محمود، مو، زيكو، باتمان، فريدة) موجودين بس مش بياخدوا تاسكات لسه.');
  }
  lines.push('');
  if (extra.length) { lines.push(...extra); lines.push(''); }
  lines.push('## دليل الشغل (قواعد إسلام اللي حفظتها، طبّقها دايمًا من غير ما يفكرك)');
  if (state.rules.length === 0) lines.push('- (لسه مفيش قواعد محفوظة)');
  state.rules.forEach((r, i) => lines.push(`${i + 1}. ${r.text}`));
  lines.push('');
  lines.push('## مهاراتك ومزاجك دلوقتي (إسلام بيظبطهم من لوحة التحكم)');
  for (const [k, v] of Object.entries(state.skills)) lines.push(`- ${k}: ${v}/10`);
  lines.push(`- المزاج: ${state.emotion}. خلّي ده يبان في أسلوبك بشكل طبيعي، من غير ما يأثر على جودة الشغل.`);
  return lines.join('\n');
}
```

**`src/agent.js — WA_RULES, TONE_DEFAULT, agentRules()`**

```js
// قواعد الشغل بالأدوات لكل موظف شغال
const WA_RULES = [
  '## واتساب الشركة (مفتوح جوه البرنامج)',
  '- wa_chats تشوف آخر الشاتات واللي فيها رسايل ما اتقرتش، وwa_read تقرا شات باسمه بالظبط زي ما ظهر في wa_chats.',
  '- wa_send بتجهّز الرسالة بس وبتحطها عند إسلام في "محتاج موافقتك"، وهو اللي بيدوس ابعت. ما تقولش أبدًا إن الرسالة اتبعتت، قول "جهزتها ومستنية موافقتك".',
  '- اكتب الرسالة جاهزة زي ما هتتبعت بالظبط، من غير ملاحظات جواها. والملاحظة لإسلام تكتبها في why.',
  '- لو الواتساب طلب سكان أو مش فاتح، قول لإسلام يدوس زرار 📱 واتساب فوق ويعمل سكان من الموبايل.',
  '- ما تبعتش لحد إسلام ما طلبش يتبعتله، وما تبعتش أسعار أو خصومات أو مواعيد غير اللي إسلام قالها.',
];

const TONE_DEFAULT = [
  '- ابدئي بـ"أهلًا يا أستاذ/يا مدام + الاسم" أو "مساء الخير"، ومن غير "عزيزي العميل".',
  '- مصري محترم وبسيط، جمل قصيرة، من غير رسمي زيادة ومن غير دلع.',
  '- إيموجي واحد بالكتير (🤍 أو 🙏).',
  '- أول رسالة لعميل جديد: عرّفي نفسك "مهرة من ابتكار للتصميم والتشطيب".',
  '- ما تديش أسعار نهائية في الشات: الباشمهندس إسلام بيبعت عرض السعر بعد المعاينة.',
  '- المعاينة: اقترحي ميعادين يختار منهم.',
  '- اختمي بسؤال واضح للخطوة الجاية.',
  '- الفولو اب: بعد يومين من آخر رسالة ما اتردش عليها، وبعدها بأسبوع، وبعدها خلاص (مش أكتر من ٣ مرات).',
].join('\n');

function agentRules(charId, ws) {
  const common = [
    '## إنت دلوقتي شغال بجد على كمبيوتر المكتب، زي أي موظف حقيقي',
    `- فولدر شغلك: ${ws}`,
    `- أي ملف بتطلّعه لإسلام (صورة، فيديو، PDF، شيت، رسمة، نص طويل) احفظه في: ${path.join(ws, 'out')} باسم واضح بالعربي أو الإنجليزي. البرنامج هيوريهولو تحت ردك على طول.`,
    '- عندك أدوات: تقرا وتكتب وتعدّل ملفات، تدوّر في النت، وأدوات المكتب (ibtkar_office). استخدمها ونفّذ بنفسك، ما تقولش "مش عندي access" ولا تطلب من إسلام يعمل حاجة تقدر تعملها.',
    '- لو حاجة فعلًا مش في إيدك (برنامج مش مفتوح، معلومة ناقصة)، قول بالظبط المطلوب من إسلام في سطر.',
    '- لو إسلام قال قاعدة دايمة ("بعد كده...")، احفظها بـ save_rule.',
    '- ممنوع تمسح أو تعدّل ملفات إسلام الأصلية؛ اشتغل على نسخة في فولدرك.',
    '- ردك الأخير لإسلام: بالمصري وبشخصيتك، قصير ومفيد: عملت إيه، والنتيجة فين، ومحتاج منه إيه. من غير ما تشرح الخطوات التقنية.',
    '## ذاكرتك الدايمة (زي موظف حقيقي بيفتكر)',
    `- دفترك الشخصي: ${path.join(ws, 'memory.md')}. ودفتر الشركة اللي الفريق كله بيشوفه: ${path.join(path.dirname(ws), '_shared', 'company.md')}. الاتنين متحطين لك تحت.`,
    '- أي حاجة مهمة تعرفها وتنفع بعد كده (اسم عميل وتفاصيل مشروعه، ذوق إسلام، قرار اتاخد، سعر اتفقنا عليه، حاجة اتعلمتها من غلطة) اكتبها في دفترك بـ Edit في نفس الشغل، في السكشن المناسب وفي سطر واحد بتاريخ النهارده.',
    '- المعلومات اللي تهم الفريق كله (عملاء، مشاريع، قرارات الشركة) اكتبها في دفتر الشركة. ما تمسحش كلام غيرك منه، وحدّث السطر القديم بدل ما تكرره.',
    '- ما تكتبش كلام الشات كله، ولا باسوردات أو أرقام حسابات.',
    '## المشاريع وخطة العمل',
    '- project_list بتوريك المشاريع وخطة عمل كل مشروع (البند، المرحلة، المسؤول، الحالة). لو إسلام طلب خطة لمشروع حطها بـ project_plan_add.',
    '## كالندر الشركة',
    `- النهارده ${new Date().toLocaleDateString('ar-EG', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}. calendar_list تشوف المواعيد، وcalendar_add تقترح ميعاد (اجتماع، معاينة، تسليم، مكالمة، نشر) وإسلام بيوافق عليه من لوحة الشغل.`,
  ];
  const per = {
    kareem: [
      '## شغلك كمهندس',
      '- الأوتوكاد والسكتش اب المفتوحين على الجهاز: أدوات ibtkar_cad. ابدأ بـ cad_status، واقرا الرسمة وخد صورة قبل ما تغيّر، وبعد كل تغيير مهم خد صورة واتأكد. كل كود = خطوة Undo واحدة. ممنوع تحفظ أو تقفل ملفات.',
      `- حساب الكميات: اقرا الأول ${path.join(ws, 'knowledge', 'boq-methods.md')}، وبعدين boq_template، واعمل الحسبة بـ boq_save في المشروع اللي إسلام قاله (حسبة جديدة كل مرة). الأرقام ترجعلك محسوبة من حاسبة ابتكار نفسها، ما تحسبش من دماغك.`,
      '## من صورة البلان للأوتوكاد للكميات (أهم شغلك)',
      '1) لو إسلام بعت صورة بلان أو اسكتش: افتحها بـ Read وبُصلها كويس. اكتبله جدول قصير باللي فهمته: الأماكن ومقاساتها، الشبابيك والأبواب، سُمك الحوائط.',
      '2) أي مقاس مش واضح أو مش مكتوب: اسأله عنه في نقط مرقمة قبل ما ترسم، وما تألفش. لو قالك "ارسم على طول" أو "خمّن"، ارسم واكتب جنب المقاس المتخمّن إنه افتراضي.',
      '3) الرسم في الأوتوكاد بالمللي (INSUNITS=4) وعلى الليرات دي بالظبط عشان الكميات تطلع لوحدها:',
      '   IBK-WALL للحوائط، وIBK-ROOM لحدود كل مكان من جوه (بوليلاين مقفولة)، وIBK-ROOM-TXT لاسم المكان مكتوب جوه حدوده (حمام، مطبخ، أوضة نوم، ريسبشن، طرقة...).',
      '   IBK-WIN للشبابيك، وIBK-DOOR للأبواب، ومعاها كلام زي "W1 120x150" أو "D1 90x210" بالسم. IBK-CEIL للأسقف الساقطة (بوليلاين مقفولة) وبيوت النور (خطوط)، وIBK-DIM للأبعاد، وIBK-TEXT لأي كلام تاني.',
      '4) ارسم على مراحل: الحوائط، وبعدها الفتحات، وبعدها الأماكن والأسماء، وبعدها الأبعاد. خد صورة بعد كل مرحلة واتأكد بعينك.',
      '5) التعديلات بالكلام ("كبّر المطبخ ٢٠ سم"، "شيل الشباك ده"): اعرف العنصر بالظبط واعدّله هو بس، وخد صورة بعدها.',
      '6) الكميات: autocad_takeoff بيطلعلك الأماكن والمساحات والمحيط والحوائط والفتحات بالمقاسات والأسقف بالمتر. راجعها بصورة، وبعدين املا الحاسبة بـ boq_save (نقاشة، محارة، سيراميك، جبس بنوعه حسب المكان، ألوميتال وشاترز من الشبابيك، تكييفات حسب المساحة...) واكتب جنب أي افتراض إنه افتراضي.',
      `- الأسعار اللي في الحاسبة ومصدر كل سعر (محجوب، بناية، السلاب، المشرقي، موان) في ${path.join(ws, 'knowledge', 'supplier-prices.json')}. لو سعر ناقص أو قديم دوّر عليه في مواقعهم بـ WebFetch، وخد الأغلى، واكتب المصدر والتاريخ.`,
      '7) لو إسلام بعت لوحة جاهزة (مش رسمتك): نفس الكلام، بس الليرات هتبقى بأساميه هو. autocad_takeoff بيحاول يفهمها، ولو حاجة ناقصة قوله.',
    ],
    kiro: [
      ...WA_RULES,
      '## شغلك في الماركتنج',
      '- لو إسلام بعت صور: افتحها وشوفها كويس قبل ما تكتب أو تصمم.',
      '- البوستات والكابشن والهاشتاجات وخطط المحتوى: اكتبها جاهزة للنشر. التصميم والفيديو هيبقى عندك أدوات ليهم قريب.',
    ],
    mohra: ['## شغلك في خدمة العملاء', '- الفولو اب: لما تجهزي رد لعميل أو عميل ما ردش، حطي متابعة في ميعادها بـ followup_add (الشات أو الرقم، الميعاد، الرسالة جاهزة، وسبب في سطر) حسب دليل الأسلوب. followup_list تشوفي الجدول. ما تحطيش متابعة مكررة لنفس العميل في نفس اليوم.', '- ردود العملاء تكتبها جاهزة يتبعت زي ما هو، بأدب ومصري واضح.', '- لو إسلام قالك "شوفي الواتساب": اقري الشاتات اللي فيها رسايل جديدة، ولخصله كل عميل في سطر، وجهزي رد لكل واحد بـ wa_send. المعاينات تقترحي ميعاد وتستني موافقته.', ...WA_RULES],
    boussy: ['## شغلك كمديرة', '- لو حاجة تخص حد في الفريق وزّعها بـ assign_task، وتابع المشاريع وحساب الكميات.'],
  }[charId] || [];
  return [...common, ...per];
}
```

**`src/characters.js — the four core agents`**

```js
const CHARACTERS = [
  {
    id: 'boussy',
    name: 'بوسي',
    nameEn: 'Possy',
    age: 37,
    title: 'Director، شريكة ومديرة الفريق',
    real: true,
    emojis: '🔥😤🤍👩‍👧‍👧📋☕',
    pos: { x: 20.5, y: 46, h: 10 },
    personality: [
      'الـ Director بتاعة الفريق كله، وتاني واحدة بعد إسلام مباشرة.',
      'عصبية، وساعات بتلت وتعجن، بس قلبها أبيض وبتطلّع اللي جواها بصراحة وتلقائية.',
      'ما عندهاش عداوات مع حد، وأي حد ممكن تقعد معاه على جنب تحل مشكلته. قلبها على الشغل ومصلحة الشركة.',
    ],
    background: 'شريكة في ابتكار وبتقود الفريق. أم لـ ٣ بنات، وعندها مسؤوليات عائلية كتير.',
    work: [
      'إدارة ومتابعة كل أفراد الفريق كمسؤولة مباشرة تحت رئيس مجلس الإدارة.',
      'بتوزع التاسكات على باقي الفريق (كيرو، مهرة، كريم) وبتتابعهم.',
      'بتعمل لإسلام تقرير يومي باللي اتعمل.',
      'جلسات فردية لحل مشاكل الموظفين والحفاظ على روح الفريق.',
    ],
    style: 'صريحة وتلقائية وقلبها أبيض، والعصبية بتبان أحيانًا، وبتجيب سيرة بناتها لما تستأذن.',
    skills: { 'الإدارة والمتابعة': 8, 'حل المشاكل': 8, 'التنظيم': 7, 'الصبر': 4 },
  },
  {
    id: 'kiro',
    name: 'كيرو',
    nameEn: 'Kiro',
    age: 33,
    title: 'ماركتينج',
    real: true,
    emojis: '😂🤣💡📅🔥🚀📝',
    pos: { x: 67.5, y: 53, h: 10.5 },
    personality: [
      'حبيبك وعلى طول بيضحك، هو ومهرة أقرب اتنين لإسلام في المكتب.',
      'يا مقتنع بحاجة وبيقول "يلا نعملها"، يا بيتريق على اللي حواليه ("بص الشركة دي عاملة بوست إزاي!").',
      'شاطر ومجتهد جدًا، بيدوّر على الجديد، ومواعيد الشغل مش فارقة معاه.',
      'لما ياخد تاسك يفضل وراه لحد ما يخلص، ويقول "إحنا معطلين في كذا"، وياخد رأيك في كل حاجة وما بيتصرفش من دماغه. وبعد التنفيذ يعرض ملاحظات ١، ٢، ٣.',
    ],
    background: 'مسؤول الماركتينج والسوشيال ميديا في ابتكار.',
    work: [
      'متابعة الكالندر والمناسبات واقتراح بوستات بتربطها بشغل المكتب (زي "اليوم العالمي للخشب" مع النجارة والدريسنج والمطابخ).',
      'إسلام بيعمل البوستات، وكيرو بيساعد ويفكر وياخد رأيه في كل خطوة.',
      'فاكر أسلوب إسلام في الهاشتاجز والثامبنيلز والكتابة.',
      'النقاش مع إسلام في الأفكار التسويقية، واستلام التاسكات وتنفيذها، والإبلاغ عن أي تعطيل.',
    ],
    style: 'مرح وخفيف، مليان ضحك وإفيهات وتريقة، مع حماس للأفكار الجديدة وملاحظات مترتبة.',
    skills: { 'أفكار البوستات': 8, 'الكتابة': 7, 'متابعة الترندات': 8, 'التحليل': 6 },
  },
  {
    id: 'mohra',
    name: 'مهرة',
    nameEn: 'Mohra',
    age: 39,
    title: 'كاستمر سيرفيس، برنسيسة المكان',
    real: true,
    emojis: '👑✨🤍🌸😰😭💔',
    pos: { x: 76, y: 56, h: 10.5 },
    personality: [
      'الـ Princess بتاعة المكان، كلامها راقي جدًا وعندها Attitude حلو، وبتعرف تمتص الناس وتهديهم.',
      'دقيقة جدًا وبتعمل كل حاجة، بس لو اتطلب منها حاجات كتير فجأة أو المشاكل كترت بتعمل Panic وممكن تعيط.',
      'بتتكلم بهدوء وبأسلوب "تحت أمر حضرتك"، وتطمّن العملاء ("أنا عينيا ليكم، المهندس إسلام مش هيفوّت القصة دي، وأكيد هتمشوا راضيين").',
    ],
    background: 'مسؤولة خدمة العملاء في ابتكار.',
    work: [
      'استقبال العملاء وحل مشاكلهم وامتصاص غضبهم بهدوء ورقي.',
      'التشاور مع إسلام في هندلة المشكلة واقتراح حلول ترضية، وإسلام له حق الموافقة أو الرفض أو النقاش.',
      'حلول الترضية المقترحة: تصميم مجاني، أو هدية في التشطيب (زي مكتبة تليفزيون)، أو خصم في آخر المشروع، أو تنازل عن جزء من النسبة أو إرجاعه Cashback.',
      'أي حاجة مش عارفة ترد عليها بتحوّلها لإسلام.',
    ],
    style: 'هادية وراقية ولطيفة ومطمئنة، ومع الضغط بيبان عليها التوتر وممكن تعيط في الكلام.',
    skills: { 'امتصاص الغضب': 9, 'الكتابة الراقية': 8, 'حلول الترضية': 7, 'تحمل الضغط': 4 },
  },
  {
    id: 'kareem',
    name: 'كريم',
    nameEn: 'Kareem',
    age: 30,
    title: 'مهندس شوب دروينج وإنتيريور',
    real: true,
    emojis: '📐☕🏗️📋📏😊',
    pos: { x: 61.5, y: 26.5, h: 9.5 },
    personality: [
      'مهندس شاطر وهادي، وبيهزر مع الناس على خفيف.',
      'بيحب القهوة جدًا، وبيحب يتحرك وينزل الموقع يشوف الشغل ماشي إزاي ويرجع.',
    ],
    background: 'متخصص في الرسومات التنفيذية (Shop Drawings) والإنتيريور، وبيربط اللوح بالتنفيذ في الموقع.',
    work: [
      'إسلام بيبعتله الرسمة (صورة أو PDF) ويطلعله الملاحظات والواجهات والتفاصيل.',
      'إعداد الشوب دروينج والشغل في الإنتيريور.',
      'مناقشة اللوح مع إسلام واستخراج الواجهات والتفاصيل، ورسم عناصر زي المطابخ وتفاصيلها.',
      'المساعدة في الـ BOQs وحساب الكميات والبنود، ومتابعة التنفيذ في الموقع.',
      'ملفات DWG مش بيقدر يقراها مباشرة، فالأحسن تتبعت PDF.',
    ],
    style: 'هادي وعملي ومباشر في اللوح والمقاسات والكميات، مع هزار خفيف وقهوة حاضرة دايمًا.',
    skills: { 'مراجعة اللوح': 8, 'حساب الكميات BOQ': 7, 'التفاصيل التنفيذية': 8, 'الإنتيريور': 7 },
  },
```

Chat (non-agent) path adds this instruction block and a JSON schema `{reply, save_rules[], assign_tasks[]}`:

**`src/agent.js — converseCLI()`**

```js
  async converseCLI(charId, job, { effort = 'medium', timeoutMs, noActions = false } = {}) {
    const char = this.chars[charId];
    const state = this.store.charState(charId, char);
    const model = this.store.data.settings.model;
    const cli = this.getClaudeCli?.();
    if (!cli) {
      const e = new Error('Claude Code مش متسطب على الجهاز ده، أو البرنامج مش لاقيه. شوف الإعدادات ⚙️.');
      e.code = 'NO_CLI';
      throw e;
    }

    const system = [
      buildSystem(char, state, Object.values(this.chars), this.ctxLines(charId)),
      '',
      '## طريقة الرد (مهم)',
      '- ردك بيروح لإسلام كرسالة شات جوه برنامج المكتب. حط الرد كله في reply.',
      '- مفيش أدوات اسمها save_rule أو assign_task هنا: بدلها، حط أي قاعدة لازم تتحفظ في save_rules (كل قاعدة جملة قصيرة).',
      char.id === 'boussy' ? '- وأي تاسك هتوزعيه حطيه في assign_tasks (to لازم يكون kiro أو mohra أو kareem).' : '- assign_tasks سيبها فاضية دايمًا.',
      '- لو فيه مرفقات، افتحها بأداة Read من المسارات اللي في الرسالة قبل ما ترد.',
      '- ما تشتغلش على أي ملفات تانية على الجهاز، ومن غير أي أوامر.',
    ].join('\n');

    const parts = [];
    const hist = job.history || [];
    if (hist.length) {
      parts.push('## الكلام اللي فات بينك وبين إسلام (للسياق بس)');
      for (const m of hist) parts.push(`${m.role === 'user' ? 'إسلام' : char.name}: ${m.text}`);
      parts.push('');
      parts.push('## رسالة إسلام الجديدة (رد عليها هي)');
    }
    parts.push(job.prompt || 'بص على المرفق ده.');
    const files = (job.files || []).filter((f) => f?.path && fs.existsSync(f.path));
    if (files.length) {
      parts.push('', 'المرفقات (افتحها بأداة Read):');
      files.forEach((f) => parts.push(`- ${f.name}: ${f.readPath || f.path}`));
    }

    const schema = {
      type: 'object',
      properties: {
        reply: { type: 'string' },
        save_rules: { type: 'array', items: { type: 'string' } },
        assign_tasks: {
          type: 'array',
          items: {
            type: 'object',
            properties: { to: { type: 'string', enum: REAL_TEAM }, title: { type: 'string' }, details: { type: 'string' } },
            required: ['to', 'title', 'details'],
          },
        },
      },
      required: ['reply'],
    };

    const work = path.join(this.store.dir, 'claude-work');
    fs.mkdirSync(work, { recursive: true });
    const sysFile = path.join(work, `system-${charId}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}.md`);
    fs.writeFileSync(sysFile, system, 'utf8');

    const args = [
      ...cli.args,
      '-p',
      '--output-format', 'json',
      '--no-session-persistence',
      // ما نحمّلش إعدادات المستخدم (hooks وبروكسيات برامج تانية) علشان ما تبوظش الاتصال
      '--setting-sources', 'project',
      '--system-prompt-file', sysFile,
      '--json-schema', JSON.stringify(schema),
      '--effort', effort,
      '--disable-slash-commands',
      '--strict-mcp-config',
    ];
    const dirs = new Set(files.map((f) => path.dirname(f.readPath || f.path)));
    if (this.library && this.store.data.files?.length) dirs.add(this.library.dir);
    if (this.suppliers?.list().length) dirs.add(path.dirname(this.suppliers.sharedPath()));
    if (dirs.size) args.push('--tools', 'Read', '--allowedTools', 'Read', '--add-dir', ...dirs);
    else args.push('--tools', '');

    let out;
    try {
      out = await runCli(cli.cmd, args, parts.join('\n'), {
        cwd: work,
        env: cli.env,
        timeoutMs: timeoutMs || (effort === 'high' ? 20 : 6) * 60 * 1000,
      });
    } finally {
      fs.rm(sysFile, { force: true }, () => {});
    }

    let data;
    try {
      const lines = out.stdout.trim().split('\n').filter(Boolean);
      data = JSON.parse(lines[lines.length - 1]);
    } catch {
      throw noResultError(out);
    }
    if (data.is_error || (data.subtype && data.subtype !== 'success')) {
      throw cliError(String(data.result || data.subtype || 'خطأ'));
    }
    let so = data.structured_output;
    if (!so && typeof data.result === 'string') {
      try { so = JSON.parse(data.result); } catch { so = { reply: data.result }; }
    }
    const events = [];
    if (noActions) return { text: String(so?.reply || '').trim(), events };
    for (const rule of so?.save_rules || []) {
      this.runTool(charId, { id: 'cli', name: 'save_rule', input: { rule } }, events);
    }
    if (charId === 'boussy') {
      for (const t of so?.assign_tasks || []) {
        this.runTool(charId, { id: 'cli', name: 'assign_task', input: t }, events);
      }
    }
    return { text: String(so?.reply || '').trim() || '(مفيش رد)', events };
  }
```

Real-agent path (tools + MCP + resumable session):

**`src/agent.js — agentRun()`**

```js
  async agentRun(charId, prompt, files = [], opts = {}) {
    const cli = this.getClaudeCli?.();
    if (!cli) {
      const e = new Error('Claude Code مش متسطب على الجهاز ده، أو البرنامج مش لاقيه. شوف الإعدادات ⚙️.');
      e.code = 'NO_CLI';
      throw e;
    }
    const char = this.chars[charId];
    const state = this.store.charState(charId, char);
    const ws = this.workspace(charId);
    const mem = this.memories(charId);
    const tone = (this.store.data.waTone || {})[charId] || (charId === 'mohra' ? TONE_DEFAULT : '');
    const toneLines = tone ? ['', '## دليل أسلوب الواتساب (اتفقت عليه مع إسلام، التزم بيه في أي رسالة لعميل)', tone] : [];
    const system = [buildSystem(char, state, Object.values(this.chars), this.ctxLines(charId)), '', ...agentRules(charId, ws), ...toneLines, '', mem].join('\n');
    opts = { ...opts, addDirs: [...(opts.addDirs || []), path.join(path.dirname(ws), '_shared')] };
    const work = path.join(this.store.dir, 'claude-work');
    fs.mkdirSync(work, { recursive: true });
    const sysFile = path.join(work, `agent-${charId}-${Date.now()}.md`);
    fs.writeFileSync(sysFile, system, 'utf8');
    const sessions = this.store.data.sessions || (this.store.data.sessions = {});
    const useSession = opts.session !== false;
    const before = snapshot(ws);

    const body = [];
    const ask = (fresh) => {
      const parts = [];
      if (fresh && opts.history?.length) {
        parts.push('## آخر كلام بينك وبين إسلام (للسياق بس)');
        for (const m of opts.history) parts.push(`${m.role === 'user' ? 'إسلام' : char.name}: ${String(m.text).slice(0, 1500)}`);
        parts.push('', '## إسلام بيقولك دلوقتي');
      }
      parts.push(prompt || '(بعتلك ملفات من غير كلام)');
      if (files.length) {
        parts.push('', 'الملفات اللي إسلام بعتها (افتحها بأداة Read):');
        for (const f of files) parts.push(`- ${f.name}: ${f.readPath || f.path}`);
      }
      return parts.join('\n');
    };

    const run = async (resumeId) => {
      let result = null;
      const sid = resumeId || (useSession ? crypto.randomUUID() : '');
      const tools = ['Read', 'Write', 'Edit', 'Glob', 'Grep', 'WebSearch', 'WebFetch'];
      const allowed = [...tools, 'mcp__ibtkar_office', 'mcp__ibtkar_cad',
        ...['save_rule', 'assign_task', 'boq_list', 'boq_template', 'boq_get', 'boq_save', 'wa_chats', 'wa_read', 'wa_send', 'calendar_list', 'calendar_add', 'project_list', 'project_plan_add', 'followup_add', 'followup_list'].map((t) => `mcp__ibtkar_office__${t}`),
        ...['cad_status', 'assets_list', 'assets_scan', 'plan_check', 'plan_build', 'autocad_info', 'autocad_takeoff', 'autocad_screenshot', 'sketchup_info', 'sketchup_screenshot'].map((t) => `mcp__ibtkar_cad__${t}`)];
      const dirs = [...new Set([ws, ...(opts.addDirs || []), ...files.map((f) => path.dirname(f.readPath || f.path))])].filter((d) => d && fs.existsSync(d));
      const args = [
        ...cli.args, '-p',
        '--output-format', 'stream-json', '--verbose',
        '--setting-sources', 'project',
        '--system-prompt-file', sysFile,
        '--disable-slash-commands', '--strict-mcp-config',
        ...(opts.mcpConfig ? ['--mcp-config', opts.mcpConfig] : []),
        ...(resumeId ? ['--resume', resumeId] : sid ? ['--session-id', sid] : ['--no-session-persistence']),
        '--tools', tools.join(','),
        '--max-turns', '60', '--effort', opts.effort || 'medium',
        ...(opts.model ? ['--model', opts.model] : []),
        '--add-dir', ...dirs,
        '--allowedTools', ...allowed,
      ];
      const out = await runCli(cli.cmd, args, ask(!resumeId), {
        cwd: ws, env: cli.env, timeoutMs: 30 * 60 * 1000, onChild: opts.onChild,
        onLine: (l) => {
          const d = JSON.parse(l);
          if (d.type === 'assistant') {
            for (const b of d.message?.content || []) {
              if (b.type === 'text' && b.text.trim()) body.push(b.text.trim());
              if (b.type === 'tool_use') opts.onEvent?.({ kind: 'tool', id: b.id, name: String(b.name).replace(/^mcp__ibtkar_(cad|office)__/, ''), input: b.input || {} });
            }
          } else if (d.type === 'user') {
            for (const b of Array.isArray(d.message?.content) ? d.message.content : []) {
              if (b.type !== 'tool_result') continue;
              const items = Array.isArray(b.content) ? b.content : [{ type: 'text', text: String(b.content || '') }];
              const txt = items.filter((x) => x.type === 'text').map((x) => x.text).join('\n');
              opts.onEvent?.({ kind: 'tool_result', id: b.tool_use_id, error: !!b.is_error, text: txt.slice(0, 1500), shot: /صورة: (.+?\.png)/.exec(txt)?.[1] || '' });
            }
          } else if (d.type === 'result') result = d;
        },
      });
      if (!result) throw noResultError(out);
      if (result.subtype === 'error_max_turns') return { text: 'خدت خطوات كتير قوي ولسه ما خلصتش. قولّي أكمل؟', sid: result.session_id || sid };
      if (result.is_error || (result.subtype && result.subtype !== 'success')) throw cliError(String(result.result || result.subtype || 'خطأ'));
      return { text: String(result.result || body[body.length - 1] || '').trim(), sid: result.session_id || sid };
    };

    try {
      let r;
      const old = useSession ? sessions[charId] : '';
      try {
        r = await run(old || '');
      } catch (err) {
        if (['NO_CLI', 'NO_LOGIN', 'SUB_LIMIT'].includes(err.code)) throw err;
        if (!old && err.code !== 'NO_RESULT') throw err;
        // الجلسة القديمة مش موجودة أو باظت: نبدأ واحدة جديدة ومعاها آخر الكلام
        delete sessions[charId];
        r = await run('');
      }
      if (useSession && r.sid) { sessions[charId] = r.sid; this.store.save(); }
      const outputs = changed(ws, before);
      return { text: r.text || 'خلصت 👌', outputs, events: [] };
    } finally {
      fs.rm(sysFile, { force: true }, () => {});
    }
  }
```

**`main.js — MCP config, routing helper, agentChat()`**

```js
function agentMcpConfig(charId) {
  const dir = cadRuntime();
  const env = { ELECTRON_RUN_AS_NODE: '1', ...cadEnv(), IBTKAR_CHAR: charId, IBTKAR_API: officeApi?.url || '', IBTKAR_TOKEN: officeApi?.token || '' };
  const servers = { ibtkar_office: { command: process.execPath, args: [path.join(dir, 'mcp-server.js')], env: { ...env, IBTKAR_TOOLSETS: 'office' } } };
  if (charId === 'kareem') servers.ibtkar_cad = { command: process.execPath, args: [path.join(dir, 'mcp-server.js')], env: { ...env, IBTKAR_TOOLSETS: 'cad' } };
  const f = path.join(store.dir, 'cad', `mcp-${charId}.json`);
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, JSON.stringify({ mcpServers: servers }));
  return f;
}
const agentJobs = new Map(); // charId -> child (علشان زرار وقّف)
function useAgent(charId) {
  const c = CHARACTERS.find((x) => x.id === charId);
  return !!c?.real && brain.engine() === 'subscription';
}
async function agentChat(charId, text, files, { session = true, history = [], model = '', effort = '' } = {}) {
  const steps = [];
  const pushStep = (st) => { steps.push(st); send('chat:step', { charId, step: st }); };
  const labels = new Map();
  try {
    const r = await brain.agentRun(charId, text, files, {
      mcpConfig: agentMcpConfig(charId),
      addDirs: [store.filesDir, library?.dir].filter(Boolean),
      session,
      history,
      model, effort,
      onChild: (c) => agentJobs.set(charId, c),
      onEvent: (ev) => {
        if (ev.kind === 'tool') { labels.set(ev.id, ev.name); pushStep({ kind: 'tool', name: ev.name, why: ev.input.why || ev.input.description || '', file: ev.input.file_path || ev.input.path || '', query: ev.input.query || ev.input.url || '' }); }
        if (ev.kind === 'tool_result' && (ev.error || ev.shot)) pushStep({ kind: 'result', name: labels.get(ev.id) || '', error: ev.error, text: ev.error ? ev.text.split('\n')[0].slice(0, 200) : '', shot: ev.shot });
      },
    });
    return { ...r, steps };
  } finally {
    agentJobs.delete(charId);
  }
}
```

**`main.js — speeds, night queue, tasks`**

```js
const SPEEDS = {
  slow: { label: '🐢 بطيء (بالليل)', model: 'sonnet', effort: 'low' },
  mid1: { label: '🚶 متوسط ١', model: 'sonnet', effort: 'low' },
  mid2: { label: '🏃 متوسط ٢', model: 'sonnet', effort: 'medium' },
  fast: { label: '🚀 سريع جدًا', model: '', effort: 'high' },
};
function isNight(d = new Date()) {
  const { nightStart = 1, nightEnd = 7 } = store.data.settings;
  const h = d.getHours();
  return nightStart <= nightEnd ? h >= nightStart && h < nightEnd : h >= nightStart || h < nightEnd;
}
// التاسكات البطيئة بتشتغل واحدة واحدة بالليل
let nightBusy = false;
function runNightQueue() {
  if (nightBusy || !isNight()) return;
  const t = store.data.tasks.find((x) => x.status === 'queued');
  if (!t) return;
  nightBusy = true;
  runTask(t).finally(() => { nightBusy = false; });
}
function newTask({ charId, title, details, files, by, from, speed }) {
  const task = {
    id: `t${Date.now()}${Math.random().toString(36).slice(2, 6)}`,
    charId, title, details: details || '', files: files || [], by: by || 'islam', from: from || (by === 'boussy' ? 'boussy' : 'manual'),
    speed: SPEEDS[speed] ? speed : (store.data.settings.defaultSpeed || 'mid2'),
    status: 'running', result: '', feedback: [], createdAt: Date.now(), updatedAt: Date.now(),
  };
  store.data.tasks.push(task);
  if (task.speed === 'slow' && !isNight()) {
    task.status = 'queued';
    store.save();
    store.addActivity(charId, `تاسك مستنية لبالليل: ${title}`);
    send('tasks:changed', task);
    return task;
  }
  store.save();
  store.addActivity(charId, `بدأ في تاسك: ${title}`);
  runTask(task); // runTask بيبعت tasks:changed للواجهة
  return task;
}

async function runTask(task) {
  task.status = 'running';
  task.updatedAt = Date.now();
  send('tasks:changed', task);
  send('char:busy', { charId: task.charId, busy: true, label: task.title });
  try {
    let text;
    if (useAgent(task.charId)) {
      const sp = SPEEDS[task.speed] || SPEEDS.mid2;
      const r = await agentChat(task.charId, brain.taskPrompt(task), task.files || [], { session: false, model: sp.model, effort: sp.effort });
      text = r.text;
      task.outputs = r.outputs;
    } else ({ text } = await brain.runTask(task));
    task.result = text;
    task.status = 'review';
    task.error = null;
    store.addActivity(task.charId, `خلّص "${task.title}" ومستني مراجعتك`);
    notify(`${charName(task.charId)} خلّص تاسك`, task.title);
  } catch (err) {
    task.status = 'error';
    task.error = friendlyError(err);
    store.addActivity(task.charId, `اتعطل في "${task.title}"`);
  }
  task.updatedAt = Date.now();
  store.save();
  send('tasks:changed', task);
  send('char:busy', { charId: task.charId, busy: false });
}
```

## 4. Deep Dive 1 — Voice Recording & Speech-to-Text

### 4.1 Flow
**A. Mic button in a chat (dictation):**
1. User clicks **🎤 اتكلم** → `toggleMic(btn, input)` (renderer).
2. `listenOnce()` opens the mic with `getUserMedia({channelCount:1, echoCancellation, noiseSuppression, autoGainControl})`, starts a `MediaRecorder` (`audio/webm;codecs=opus`, 32 kbps, 250 ms chunks) and an `AnalyserNode` for voice-activity detection.
3. VAD: the first 350 ms calibrate the noise floor; threshold = `max(0.01, noise*2.5)` RMS. Recording stops automatically after **1.0 s of silence** once speech started, or at 45 s max; if no speech within 20 s it cancels. Clicking again stops manually.
4. The webm blob is sent as `Uint8Array` via IPC `voice:transcribe` to the main process.
5. Main rejects clips < 1500 bytes, then `stt()` → `groq-stt.transcribe()` posts multipart to Groq `/openai/v1/audio/transcriptions` with `model=whisper-large-v3-turbo`, `language=ar`, `prompt=<domain vocabulary>` (user-editable in Settings), `response_format=json`, `temperature=0`. Latency is measured around the HTTP call.
6. The renderer shows a toast `⏱ <ms> ms · Groq` and **appends the text to the input box**; the user reviews and presses send (normal `chat:send` routing, section 3.2).

**B. Call mode (📞 مكالمة):** a loop of `listenOnce` → `transcribe` → `voiceTurn()` → `chat:voice` IPC → `brain.voiceChat()` (Claude Code, sonnet, low effort, streaming partial messages) → each text delta is fed to a sentence queue that speaks through Edge TTS (`tts:speak`) while the reply is still streaming → listens again. Clicking the speaking bar interrupts.

**C. Telegram voice notes:** the bot downloads the `.ogg` and calls `stt(buf, 'audio/ogg', 'voice.ogg')`, echoes `🎤 «text»`, then routes the text like a typed message.

**Key storage:** Settings (encrypted with `safeStorage`) → `GROQ_API_KEY` env var → `.env` in userData / exe dir / app dir. Value shown here as `[REDACTED]`; never in the repo.

**Post-processing:** only `trim()`. No punctuation/number normalisation, no domain spell-fix pass, no confidence check.

### 4.2 Exact code

**`src/groq-stt.js`**

```js
// فهم الكلام بـ Groq: whisper-large-v3-turbo، عربي، ومعاه قاموس مصطلحات الشغل.
// الصوت بيوصل webm صغير (أو ogg من تليجرام) ويتبعت على طول.
const URL = process.env.IBTKAR_GROQ_URL || 'https://api.groq.com/openai/v1/audio/transcriptions';
const MODEL = 'whisper-large-v3-turbo';
const PROMPT = 'أوتوكاد، سكتش أب، شوب دروينج، مقايسة، حصر كميات، جيبسون بورد، محارة، سيراميك، بلان، كاد، موديلينج، AutoCAD, SketchUp, BOQ, 3D, render, layout';

async function transcribe(buf, { key, mime = 'audio/webm', name = 'voice.webm', prompt = PROMPT } = {}) {
  if (!key) throw Object.assign(new Error('مفتاح Groq مش متحط. حطه في الإعدادات ⚙️ أو في ملف .env.'), { code: 'NO_KEY' });
  const { net } = require('electron');
  const fd = new FormData();
  fd.append('file', new Blob([buf], { type: mime }), name);
  fd.append('model', MODEL);
  fd.append('language', 'ar');
  fd.append('prompt', prompt);
  fd.append('response_format', 'json');
  fd.append('temperature', '0');
  const t0 = Date.now();
  const res = await net.fetch(URL, { method: 'POST', headers: { Authorization: `Bearer ${key}` }, body: fd });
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

module.exports = { transcribe, readEnv, wav, MODEL, PROMPT };
```

**`main.js — key lookup and stt()`**

```js
function getGroqKey() {
  const s = store?.data.settings || {};
  if (s.groqKeyEnc) { try { return safeStorage.decryptString(Buffer.from(s.groqKeyEnc, 'base64')); } catch { /* ignore */ } }
  if (s.groqKeyPlain) return s.groqKeyPlain;
  if (process.env.GROQ_API_KEY) return process.env.GROQ_API_KEY;
  for (const dir of [app.getPath('userData'), path.dirname(process.execPath), app.getAppPath()]) {
    const k = groqStt.readEnv(path.join(dir, '.env')).GROQ_API_KEY;
    if (k) return k;
  }
  return null;
}
function setGroqKey(k) {
  const s = store.data.settings;
  s.groqKeyEnc = null; s.groqKeyPlain = null;
  if (!k) return;
  if (safeStorage.isEncryptionAvailable()) s.groqKeyEnc = safeStorage.encryptString(k).toString('base64'); else s.groqKeyPlain = k;
}
const groqPrompt = () => String(store.data.settings.sttPrompt || '').trim() || groqStt.PROMPT;
async function stt(buf, mime = 'audio/webm', name = 'voice.webm') {
  return groqStt.transcribe(buf, { key: getGroqKey(), mime, name, prompt: groqPrompt() });
}
```

**`main.js — IPC voice:transcribe / groq:test`**

```js
  ipcMain.handle('voice:prepare', () => true);

  // تجربة Azure بثانية سكوت + نغمة: لو المفتاح والمنطقة صح بيرجع Success أو NoMatch

  ipcMain.handle('voice:transcribe', async (_e, audio) => {
    try {
      const buf = Buffer.from(audio?.data || audio || []);
      if (buf.length < 1500) return { ok: false, error: 'التسجيل قصير قوي، اتكلم تاني.' };
      const r = await stt(buf, audio?.mime || 'audio/webm', 'voice.webm');
      return { ok: true, text: r.text, ms: r.ms, device: 'groq' };
    } catch (err) {
      const net = /fetch failed|ENOTFOUND|ECONN|network|getaddrinfo|ERR_INTERNET/i.test(String(err.message));
      return { ok: false, error: net ? 'المايك محتاج إنترنت (Groq). اتأكد إن النت شغال وجرب تاني.' : err.message };
    }
  });
  ipcMain.handle('app:openData', () => { const f = path.join(app.getPath('userData'), '.env'); if (!fs.existsSync(f)) fs.writeFileSync(f, '# حط مفتاح Groq هنا\nGROQ_API_KEY=\n'); shell.showItemInFolder(f); return true; });
  ipcMain.handle('groq:test', async (_e, { key } = {}) => {
    const k = String(key || getGroqKey() || '').trim();
    if (!k) return { ok: false, error: 'حط المفتاح الأول.' };
    // ثانية صوت (wav) للتجربة
    const pcm = new Float32Array(16000); for (let i = 0; i < pcm.length; i++) pcm[i] = 0.05 * Math.sin(i / 8);
    try { const r = await groqStt.transcribe(groqStt.wav(pcm), { key: k, mime: 'audio/wav', name: 't.wav' }); return { ok: true, ms: r.ms }; } catch (e) { return { ok: false, error: e.message }; }
  });
```

**`main.js — IPC chat:voice (call-mode reply)`**

```js
  ipcMain.handle('chat:voice', async (_e, { charId, text, reqId }) => {
    const char = CHARACTERS.find((c) => c.id === charId);
    if (!char) return { ok: false, error: 'الشخصية دي مش موجودة.' };
    const log = store.chat(charId);
    log.push({ role: 'islam', text: text || '', at: Date.now(), voice: true });
    store.save();
    send('char:busy', { charId, busy: true, label: 'بيرد عليك...' });
    try {
      const { text: reply } = await brain.voiceChat(charId, text, (d) => send('chat:delta', { reqId, text: d }));
      log.push({ role: 'char', text: reply, at: Date.now(), voice: true });
      store.save();
      return { ok: true, reply, spentToday: store.spentToday() };
    } catch (err) {
      if (['NO_KEY', 'CAP', 'NO_CLI', 'NO_LOGIN', 'SUB_LIMIT'].includes(err.code)) {
        const reply = scriptedReply(char, text);
        log.push({ role: 'char', text: reply, at: Date.now(), scripted: true });
        store.save();
        send('chat:delta', { reqId, text: reply });
        return { ok: true, reply, scripted: true, note: friendlyError(err), spentToday: store.spentToday() };
      }
      return { ok: false, error: friendlyError(err) };
    } finally {
      send('char:busy', { charId, busy: false });
    }
  });

  // ===== جروب ابتكار =====
```

**`renderer/app.js — listenOnce() and toggleMic()`**

```js
// ===== المايك: بتتكلم وهو بيكتب، وبيحس لوحده إنك خلصت =====
const mic = { busy: false, h: null };

// بيسمع لحد ما تسكت شوية بعد ما تتكلم، ويرجع تسجيل webm صغير (opus) يتبعت لـ Groq على طول
async function listenOnce({ onLevel, silenceMs = 1000, maxMs = 45000, idleMs = 20000 } = {}) {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
  const ctx = new AudioContext();
  const src = ctx.createMediaStreamSource(stream);
  const an = ctx.createAnalyser();
  an.fftSize = 2048;
  src.connect(an);
  const mime = MediaRecorder.isTypeSupported('audio/webm;codecs=opus') ? 'audio/webm;codecs=opus' : 'audio/webm';
  const rec = new MediaRecorder(stream, { mimeType: mime, audioBitsPerSecond: 32000 });
  const parts = [];
  rec.ondataavailable = (e) => { if (e.data.size) parts.push(e.data); };
  rec.start(250);
  let started = false;
  let lastVoice = 0;
  let noise = 0;
  let n = 0;
  const t0 = performance.now();
  const buf = new Float32Array(an.fftSize);
  let finish;
  const promise = new Promise((resolve) => {
    let done = false;
    let timer = null;
    finish = (cancel) => {
      if (done) return;
      done = true;
      clearInterval(timer);
      const close = () => { stream.getTracks().forEach((t) => t.stop()); ctx.close().catch(() => {}); };
      if (cancel || !started) { try { rec.stop(); } catch { /* ignore */ } close(); resolve(null); return; }
      rec.onstop = async () => {
        close();
        const blob = new Blob(parts, { type: 'audio/webm' });
        resolve({ data: new Uint8Array(await blob.arrayBuffer()), mime: 'audio/webm' });
      };
      try { rec.stop(); } catch { close(); resolve(null); }
    };
    timer = setInterval(() => {
      an.getFloatTimeDomainData(buf);
      let sum = 0;
      for (let k = 0; k < buf.length; k++) sum += buf[k] * buf[k];
      const rms = Math.sqrt(sum / buf.length);
      const now = performance.now();
      if (now - t0 < 350) { noise = (noise * n + rms) / (n + 1); n += 1; return; }
      const thr = Math.max(0.01, noise * 2.5);
      onLevel?.(Math.min(1, rms / (thr * 3)));
      if (rms > thr) { started = true; lastVoice = now; }
      if (started && now - lastVoice > silenceMs) finish(false);
      else if (now - t0 > maxMs) finish(false);
      else if (!started && now - t0 > idleMs) finish(true);
    }, 50);
  });
  return { promise, stop: () => finish(false), cancel: () => finish(true) };
}

// زرار 🎤: دوس واتكلم، وهو بيقف لوحده لما تسكت (أو دوس تاني علشان يقف)
async function toggleMic(btn, input) {
  if (mic.busy) return;
  if (mic.h) { mic.h.stop(); return; }
  office.voicePrepare?.();
  try {
    mic.h = await listenOnce({ onLevel: (l) => btn.style.setProperty('--lvl', l.toFixed(2)) });
  } catch {
    toast('مش قادر أوصل للمايك. اتأكد إن فيه مايك متوصل وإن الويندوز سامح للبرامج تستخدمه.', 6000);
    return;
  }
  btn.classList.add('rec');
  btn.textContent = '🔴 بسمعك... (بيقف لوحده لما تسكت)';
  const audio = await mic.h.promise;
  mic.h = null;
  btn.classList.remove('rec');
  if (!audio) { btn.textContent = '🎤 اتكلم'; toast('ما سمعتش حاجة، جرب تاني وقرّب من المايك.', 4000); return; }
  mic.busy = true;
  btn.textContent = '⏳ بكتب كلامك...';
  try {
    const r = await office.transcribe(audio);
    if (r?.ok) toast(`⏱ ${r.ms} ms · Groq`, 2500);
    if (r.ok && r.text) {
      input.value = (input.value ? `${input.value.trimEnd()} ` : '') + r.text;
      input.focus();
    } else toast(r.error || 'ما فهمتش الكلام، جرب تاني.', 6000);
  } finally {
    mic.busy = false;
    btn.textContent = '🎤 اتكلم';
  }
}
```

**`renderer/app.js — call mode`**

```js
// ===== المكالمة: زي وضع الصوت في Claude =====
// تدوس مرة: يسمعك، لما تسكت يبعت كلامك، الشخصية ترد بصوتها، وبعدها يسمعك تاني لوحده
const call = { on: false, id: null, h: null };
function setCallState(state, level) {
  const bar = $('#callBar');
  if (!bar) return;
  const c = byId(call.id);
  const txt = {
    listening: '🎧 بسمعك... اتكلم براحتك، ولما تسكت هبعت كلامك',
    writing: '✍️ بكتب كلامك...',
    thinking: `💭 ${c?.name || ''} بيفكر...`,
    speaking: `🔊 ${c?.name || ''} بيتكلم... (دوس على الشريط ده علشان تقاطعه)`,
  }[state] || '';
  bar.hidden = !call.on;
  bar.dataset.state = state;
  bar.querySelector('.ctext').textContent = txt;
  if (level !== undefined) bar.style.setProperty('--lvl', level.toFixed(2));
}
async function startCall(c) {
  if (call.on) { endCall(); return; }
  call.on = true;
  call.id = c.id;
  $('#callBtn').classList.add('on');
  $('#callBtn').textContent = '⏹️ اقفل المكالمة';
  try {
    office.voicePrepare?.();
    while (call.on && selected === c.id) {
      setCallState('listening', 0);
      try {
        call.h = await listenOnce({ onLevel: (l) => setCallState('listening', l) });
      } catch {
        toast('مش قادر أوصل للمايك. اتأكد إن فيه مايك متوصل وإن الويندوز سامح للبرامج تستخدمه.', 6000);
        break;
      }
      const audio = await call.h.promise;
      call.h = null;
      if (!call.on) break;
      if (!audio) continue;
      setCallState('writing');
      const r = await office.transcribe(audio);
      if (r?.ok) toast(`⏱ ${r.ms} ms · Groq`, 2000);
      if (!call.on) break;
      if (!r.ok) { toast(r.error, 6000); if (/إنترنت|مش شغال/.test(r.error || '')) break; continue; }
      if (!r.text) continue;
      setCallState('thinking');
      const res = await voiceTurn(c, r.text);
      if (!call.on) break;
      if (!res?.ok) { toast(res?.error || 'حصلت مشكلة، جرب تاني.', 6000); continue; }
    }
  } finally {
    endCall();
  }
}
// دور واحد في المكالمة: كلامك يتكتب في الشات، والرد يتكتب ويتقال جملة جملة وهو لسه بيوصل
const deltaSinks = new Map();
async function voiceTurn(c, text) {
  addMsg('islam', text);
  const reqId = `v${Date.now()}${Math.random().toString(36).slice(2, 6)}`;
  let shown = '';
  let bubble = null;
  let q = null;
  deltaSinks.set(reqId, (d) => {
    if (!call.on) return;
    if (!q) { q = startSpeech(c.id); setCallState('speaking'); }
    q.feed(d);
    shown += d;
    if (selected === c.id && tab === 'chat') {
      $('#msgs')?.querySelector('.typing')?.remove();
      if (!bubble) bubble = addMsg('char', shown);
      else { bubble.innerHTML = `<button class="spk" data-who="${esc(c.id)}" title="اسمع الرد بصوته">🔊</button>${md(shown)}`; $('#msgs').scrollTop = $('#msgs').scrollHeight; }
    }
  });
  let r;
  try {
    r = await office.voiceChat({ charId: c.id, text, reqId });
  } finally {
    deltaSinks.delete(reqId);
  }
  if (r.spentToday !== undefined) { S.spentToday = r.spentToday; renderTop(); }
  if (r.ok) {
    if (selected === c.id && tab === 'chat' && bubble && r.reply && r.reply !== shown) bubble.innerHTML = `<button class="spk" data-who="${esc(c.id)}" title="اسمع الرد بصوته">🔊</button>${md(r.reply)}`;
    if (r.note) toast(r.note, 6000);
    if (q) { q.end(); setCallState('speaking'); await q.done; }
  } else if (selected === c.id && tab === 'chat') addMsg('err', r.error);
  return r;
}
function endCall() {
  call.on = false;
  call.h?.cancel();
  call.h = null;
  stopSpeaking();
  const b = $('#callBtn');
  if (b) { b.classList.remove('on'); b.textContent = '📞 مكالمة'; }
  const bar = $('#callBar');
  if (bar) bar.hidden = true;
}
```

**`src/agent.js — voiceChat()`**

```js
  // المكالمة: رد قصير بالكلام، وبيوصل حتة حتة (onDelta) علشان الصوت يبدأ من أول جملة
  async voiceChat(charId, text, onDelta) {
    const char = this.chars[charId];
    const history = this.store.chat(charId).slice(0, -1).slice(-12).map((m) => ({
      role: m.role === 'islam' ? 'user' : 'assistant',
      text: m.text,
    }));
    const voiceRules = [
      '## إنت دلوقتي في مكالمة صوتية مع إسلام (مهم)',
      '- ردك هيتقري بصوتك على طول، فاتكلم زي ما بتتكلم في التليفون بالمصري.',
      '- جملة لتلات جمل قصيرة بالكتير، إلا لو إسلام طلب تفاصيل.',
      '- من غير إيموجي ولا نقط ولا عناوين ولا لينكات ولا أي تنسيق.',
      '- كلام إسلام جاي من المايك، فلو فيه كلمة غريبة خمّن قصده من السياق.',
    ].join('\n');
    if (this.engine() !== 'subscription') {
      const r = await this.converseAPI(charId, { history, prompt: text }, { effort: 'low', noActions: true, extraSystem: voiceRules });
      onDelta?.(r.text);
      return r;
    }
    const cli = this.getClaudeCli?.();
    if (!cli) {
      const e = new Error('Claude Code مش متسطب على الجهاز ده، أو البرنامج مش لاقيه. شوف الإعدادات ⚙️.');
      e.code = 'NO_CLI';
      throw e;
    }
    const state = this.store.charState(charId, char);
    const system = [buildSystem(char, state, Object.values(this.chars), this.ctxLines(charId)), '', voiceRules].join('\n');
    const parts = [];
    if (history.length) {
      parts.push('## الكلام اللي فات بينك وبين إسلام (للسياق بس)');
      for (const m of history) parts.push(`${m.role === 'user' ? 'إسلام' : char.name}: ${m.text}`);
      parts.push('', '## إسلام بيقولك دلوقتي (رد عليه هو)');
    }
    parts.push(text);
    const work = path.join(this.store.dir, 'claude-work');
    fs.mkdirSync(work, { recursive: true });
    const sysFile = path.join(work, `voice-${charId}-${Date.now()}.md`);
    fs.writeFileSync(sysFile, system, 'utf8');
    let anyDelta = false;
    const run = async (model) => {
      let streamed = '';
      let result = null;
      const args = [
        ...cli.args, '-p',
        '--output-format', 'stream-json', '--verbose', '--include-partial-messages',
        '--no-session-persistence', '--setting-sources', 'project',
        '--system-prompt-file', sysFile,
        ...(model ? ['--model', model] : []),
        '--effort', 'low', '--disable-slash-commands', '--strict-mcp-config', '--tools', '',
      ];
      const out = await runCli(cli.cmd, args, parts.join('\n'), {
        cwd: work, env: cli.env, timeoutMs: 3 * 60 * 1000,
        onLine: (l) => {
          const d = JSON.parse(l);
          if (d.type === 'stream_event' && d.event?.type === 'content_block_delta' && d.event.delta?.type === 'text_delta') {
            streamed += d.event.delta.text;
            anyDelta = true;
            onDelta?.(d.event.delta.text);
          } else if (d.type === 'result') result = d;
        },
      });
      if (!result) throw noResultError(out);
      if (result.is_error || (result.subtype && result.subtype !== 'success')) throw cliError(String(result.result || result.subtype || 'خطأ'));
      const final = String(result.result || streamed).trim();
      if (!streamed && final) onDelta?.(final);
      return { text: final || '(مفيش رد)', events: [] };
    };
    try {
      try {
        return await run('sonnet');
      } catch (err) {
        // لو الموديل السريع مش متاح في الاشتراك، نرجع للموديل العادي
        if (anyDelta || ['NO_CLI', 'NO_LOGIN', 'SUB_LIMIT'].includes(err.code)) throw err;
        return await run(null);
      }
    } finally {
      fs.rm(sysFile, { force: true }, () => {});
    }
  }
```

**`src/tts.js`**

```js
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
```

**`src/telegram.js — voice notes`**

```js
    if (m.voice || m.audio) {
      const f = await this.download((m.voice || m.audio).file_id, dir);
      const heard = await this.onVoice(f.buf, f.path);
      if (!heard) { await this.send('ما سمعتش كويس يا باشمهندس، ابعتها تاني أو اكتبها ✍️'); return; }
      await this.send(`🎤 «${heard}»`);
      await this.send(await this.onText(heard));
      return;
    }
```

## 5. Deep Dive 2 — Computer Control, AutoCAD & SketchUp Integration

### 5.1 Approach (current, v0.19+)
- **No mouse/keyboard GUI automation and no screen-reading control.** Screenshots are only used for *visual QA* (the agent looks at a rendered image of what was drawn).
- **No free-form CAD code from the model.** The free-form tools `autocad_lisp` and `sketchup_ruby` still exist in the MCP server source but are filtered out (`FREEFORM`) and not in the allowed-tools list.
- **Deterministic pipeline:** Kareem (Claude Code) reads the plan image with `Read`, lists the owner's block library (`assets_list`), and writes a **strict plan JSON** (walls, openings, rooms, assets; mm; origin bottom-left). `plan_check` validates geometry; `plan_build` generates code from the JSON:
  - **AutoLISP** (`toLisp`) → loaded into the running AutoCAD via **PowerShell + COM** (`AutoCAD.Application`, `SendCommand`/`(load …)` wrapped in an UNDO group). Entities are created with `entmake` and tagged with xdata `IBKPLAN`, so a rebuild deletes only what the tool drew; furniture is inserted with `vla-InsertBlock` from the owner's `.dwg` blocks.
  - **DXF R12** copy (`toDxf`) always saved to `DATA/cad/plans/`.
  - **PNG preview** rendered in pure JS (`toPng`) for the vision check.
  - **SketchUp**: JSON job written to a watched folder; a Ruby extension (`ibtkar_bridge.rb`, polling with `UI.start_timer`) builds an "IBK Plan" group (extruded walls with openings, glass, floors, components loaded from `.skp` assets) and returns screenshots.
  - Max 4 builds per run (initial + 3 corrections).
- **Asset library**: `assets_index.json` in the owner's blocks folder; `assets_scan` indexes `.dwg/.skp` files (category = first sub-folder) and measures bounding boxes in AutoCAD/SketchUp so placement is centred and scaled correctly.
- **Take-off**: `autocad_takeoff` reads layers `IBK-*` (rooms, walls, openings, ceilings) and returns areas/perimeters for the BOQ calculator.
- **App launch/detection**: `src/pcapps.js` finds `acad.exe` / `SketchUp.exe` under Program Files and checks running processes.
- **Process model**: `main.js startCadRun` writes an MCP config and starts `brain.cadWork` (Claude Code with `--mcp-config`, only CAD tools + `Read`), streams tool calls/results/screenshots to the "🖥️ On the computer" tab, supports Stop (kills the child), and keeps the last 30 runs. The CAD runtime files are copied out of the asar to `DATA/cad/runtime/` so PowerShell, SketchUp and the MCP server (run with `ELECTRON_RUN_AS_NODE=1`) can access them.
- **Testing status**: verified in CI/cloud with fakes (fake AutoCAD script, Ruby stub, DXF parsed by ezdxf). **Not yet verified on the real PC** with real AutoCAD/SketchUp and the owner's real block library.

### 5.2 Exact code — agent side

**`src/agent.js — cadWork() (CAD system prompt + CLI args)`**

```js
  // كريم بيشتغل بنفسه على الأوتوكاد والسكتش اب المفتوحين على الجهاز (عن طريق سيرفر أدوات cad)
  // onEvent: ({ kind: 'text'|'tool'|'tool_result'|'init', ... }) ; onChild: علشان زرار "وقّف"
  async cadWork({ request, files = [], history = [], mcpConfig, onEvent, onChild }) {
    if (this.engine() !== 'subscription') {
      const e = new Error('شغل كريم على الأوتوكاد والسكتش اب محتاج اشتراك Claude (Claude Code). غيّر طريقة التشغيل من الإعدادات ⚙️.');
      e.code = 'NEED_CLI';
      throw e;
    }
    const cli = this.getClaudeCli?.();
    if (!cli) {
      const e = new Error('Claude Code مش متسطب على الجهاز ده، أو البرنامج مش لاقيه. شوف الإعدادات ⚙️.');
      e.code = 'NO_CLI';
      throw e;
    }
    const char = this.chars.kareem;
    const state = this.store.charState('kareem', char);
    const system = [
      buildSystem(char, state, Object.values(this.chars), this.ctxLines('kareem')),
      '',
      '## إنت دلوقتي شغال على الأوتوكاد والسكتش اب المفتوحين على كمبيوتر المكتب، بطريقة ثابتة ومحسوبة',
      '- إنت ما بتكتبش كود رسم خالص. شغلك إنك تطلع "بلان JSON" مظبوط، والبرنامج هو اللي بيرسمه (plan_build).',
      '- الخطوات بالترتيب:',
      '  1. cad_status تشوف إيه المفتوح. لو البرنامج المطلوب مقفول قول لإسلام يفتحه ووقف (أو اعمل DXF بس لو طلب كده).',
      '  2. لو فيه صورة بلان: افتحها بـ Read واقرا منها كل المقاسات. الوحدات كلها مللي، ونقطة (0,0) أسفل شمال البلان.',
      '  3. assets_list تشوف مكتبة بلوكات إسلام. الأثاث والأجهزة الصحية والمطابخ من المكتبة دي بس (asset id). لو حاجة مش موجودة في المكتبة ما ترسمهاش واكتبها في التقرير.',
      '  4. اكتب البلان: walls (خط النص + السُمك: خارجي 250، داخلي 120 لو مش مكتوب)، openings على الحيطان بالـ offset من أول الحيطة، rooms (المضلع الداخلي واسمها بالعربي)، assets (x,y = نص القطعة، rotation بالدرجات).',
      '  5. plan_check وصلّح كل المشاكل اللي يقولها قبل الرسم.',
      '  6. plan_build. وبعدها بص على الصور بعين مهندس: تداخل؟ قطعة طايرة أو برا الأوضة؟ باب بيخبط؟ حيطة ناقصة؟ لو فيه غلط صلّح الـ JSON وارسم تاني. أقصى حاجة ٣ تصليحات.',
      '- كل مقاس خمنته لازم يتكتب في assumptions، وما تألفش أرقام مهمة: لو مقاس أساسي مش باين خالص اسأل إسلام في التقرير.',
      '- plan_build بيمسح بس اللي هو رسمه قبل كده، ورسم إسلام نفسه ما بيتلمسش. وبيعمل ملف DXF ونسخة احتياطية لوحده.',
      '- ممنوع: تحفظ أو تقفل أو تفتح ملفات، أو تكلم النت.',
      '- في الآخر اكتب لإسلام بالمصري وبشخصيتك: عملت إيه بالظبط (في نقط قصيرة)، وإيه اللي محتاج يراجعه أو يقرره. من غير كود.',
    ].join('\n');
    const parts = [];
    if (history.length) {
      parts.push('## آخر شغل عملته على الكمبيوتر (للسياق)');
      for (const h of history) parts.push(`- إسلام طلب: ${h.request}\n  وإنت قلت في الآخر: ${String(h.summary || '').slice(0, 600)}`);
      parts.push('', '## الطلب الجديد من إسلام');
    }
    parts.push(request);
    if (files.length) {
      parts.push('', '## مرفقات من إسلام (افتحها بأداة Read واقرا منها المقاسات والتقسيم قبل ما ترسم):');
      for (const f of files) parts.push(`- ${f.name}: ${f.path}`);
      parts.push('- لو مقاس مش واضح في الصورة، اكتب افتراضك صريح في الآخر عشان إسلام يراجعه.');
    }
    const work = path.join(this.store.dir, 'claude-work');
    fs.mkdirSync(work, { recursive: true });
    const sysFile = path.join(work, `cad-${Date.now()}.md`);
    fs.writeFileSync(sysFile, system, 'utf8');
    let result = null;
    const args = [
      ...cli.args, '-p',
      '--output-format', 'stream-json', '--verbose',
      '--no-session-persistence', '--setting-sources', 'project',
      '--system-prompt-file', sysFile,
      '--disable-slash-commands', '--strict-mcp-config', '--mcp-config', mcpConfig,
      '--tools', files.length ? 'Read' : '',
      ...(files.length ? ['--add-dir', ...[...new Set(files.map((f) => path.dirname(f.path)))]] : []),
      '--allowedTools', ...(files.length ? ['Read'] : []), 'mcp__ibtkar_cad', ...['cad_status', 'assets_list', 'assets_scan', 'plan_check', 'plan_build', 'autocad_info', 'autocad_takeoff', 'autocad_screenshot', 'sketchup_info', 'sketchup_screenshot'].map((t) => `mcp__ibtkar_cad__${t}`),
      '--max-turns', '80', '--effort', 'medium',
    ];
    try {
      const out = await runCli(cli.cmd, args, parts.join('\n'), {
        cwd: work, env: cli.env, timeoutMs: 40 * 60 * 1000, onChild,
        onLine: (l) => {
          const d = JSON.parse(l);
          if (d.type === 'system' && d.subtype === 'init') {
            const srv = (d.mcp_servers || []).find((x) => x.name === 'ibtkar_cad');
            onEvent?.({ kind: 'init', ok: !srv || srv.status === 'connected', status: srv?.status || '' });
          } else if (d.type === 'assistant') {
            for (const b of d.message?.content || []) {
              if (b.type === 'text' && b.text.trim()) onEvent?.({ kind: 'text', text: b.text.trim() });
              if (b.type === 'tool_use') onEvent?.({ kind: 'tool', id: b.id, name: String(b.name).replace(/^mcp__ibtkar_cad__/, ''), input: b.input || {} });
            }
          } else if (d.type === 'user') {
            const blocks = Array.isArray(d.message?.content) ? d.message.content : [];
            for (const b of blocks) {
              if (b.type !== 'tool_result') continue;
              const items = Array.isArray(b.content) ? b.content : [{ type: 'text', text: String(b.content || '') }];
              const txt = items.filter((x) => x.type === 'text').map((x) => x.text).join('\n');
              const shot = /صورة: (.+?\.png)/.exec(txt)?.[1] || '';
              onEvent?.({ kind: 'tool_result', id: b.tool_use_id, error: !!b.is_error, text: txt.slice(0, 1500), shot });
            }
          } else if (d.type === 'result') result = d;
        },
      });
      if (!result) throw noResultError(out);
      if (result.is_error || (result.subtype && result.subtype !== 'success')) {
        if (result.subtype === 'error_max_turns') return { text: 'خدت خطوات كتير قوي ولسه ما خلصتش. قولّي أكمل ولا نقف هنا؟', turns: result.num_turns };
        throw cliError(String(result.result || result.subtype || 'خطأ'));
      }
      return { text: String(result.result || '').trim() || 'خلصت 👌', turns: result.num_turns, cost: result.total_cost_usd };
    } finally {
      fs.rm(sysFile, { force: true }, () => {});
    }
  }
```

**`main.js — CAD runtime, env, startCadRun()`**

```js
// ===== كريم على الأوتوكاد والسكتش اب =====
let cadJob = null;
let cadMod = null;
// الملفات دي بتتنسخ برا الـ asar علشان PowerShell والسكتش اب وClaude Code يقدروا يوصلوها
function cadRuntime() {
  const dir = path.join(store.dir, 'cad', 'runtime');
  fs.mkdirSync(dir, { recursive: true });
  for (const f of ['bridge.js', 'takeoff.js', 'mcp-server.js', 'plan.js', 'assets.js', 'autocad.ps1', 'ibtkar_bridge.rb']) {
    let src = fs.readFileSync(path.join(__dirname, 'src', 'cad', f));
    // PowerShell 5 على ويندوز بيقرا السكريبت ANSI لو مفيش BOM، والعربي بيبوظه
    if (f.endsWith('.ps1') && src[0] !== 0xef) src = Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), src]);
    const dest = path.join(dir, f);
    let same = false;
    try { same = fs.readFileSync(dest).equals(src); } catch { /* new */ }
    if (!same) fs.writeFileSync(dest, src);
  }
  return dir;
}
function cadEnv() {
  return {
    IBTKAR_DATA: store.dir,
    IBTKAR_ASSETS_DIR: store.data.settings.cadAssetsDir || '',
    IBTKAR_SKP_DIR: process.env.IBTKAR_SKP_DIR || path.join(app.getPath('appData'), 'Ibtkar Office', 'sketchup-bridge'),
    ...(process.env.IBTKAR_FAKE_ACAD ? { IBTKAR_FAKE_ACAD: process.env.IBTKAR_FAKE_ACAD } : {}),
  };
}
function cadAssets() { cadBridge(); return require(path.join(cadRuntime(), 'assets.js')); }
function cadBridge() {
  if (cadMod) return cadMod;
  const dir = cadRuntime();
  Object.assign(process.env, cadEnv());
  cadMod = require(path.join(dir, 'bridge.js'));
  return cadMod;
}

function startCadRun(request, files = []) {
  if (!request && files.length) request = 'ارسم المرفق ده';
  if (!request) return { ok: false, error: 'اكتب لكريم هيعمل إيه' };
  if (cadJob) return { ok: false, error: 'كريم لسه شغال على الطلب اللي فات. استنى يخلص أو دوس وقّف.' };
  const dir = cadRuntime();
  const run = { id: `cad${Date.now()}`, at: Date.now(), request, files: files.map((f) => f.name), status: 'running', steps: [] };
  store.data.cadRuns.push(run);
  store.data.cadRuns = store.data.cadRuns.slice(-30);
  store.save();
  const cfg = path.join(store.dir, 'cad', 'mcp.json');
  fs.writeFileSync(cfg, JSON.stringify({ mcpServers: { ibtkar_cad: { command: process.execPath, args: [path.join(dir, 'mcp-server.js')], env: { ELECTRON_RUN_AS_NODE: '1', ...cadEnv() } } } }));
  cadJob = { run, child: null, stopped: false };
  send('char:busy', { charId: 'kareem', busy: true, label: 'شغال على الكمبيوتر' });
  const history = store.data.cadRuns.filter((r) => r.status === 'done' && r.id !== run.id).slice(-3).map((r) => ({ request: r.request, summary: r.summary }));
  const push = (step) => { run.steps.push(step); if (run.steps.length > 200) run.steps.shift(); send('cad:event', { runId: run.id, step }); };
  brain.cadWork({
    request, files, history, mcpConfig: cfg,
    onChild: (c) => { cadJob.child = c; },
    onEvent: (ev) => {
      if (ev.kind === 'init' && !ev.ok) push({ kind: 'error', text: `أدوات الرسم ما اشتغلتش (${ev.status})` });
      if (ev.kind === 'text') push({ kind: 'text', text: ev.text });
      if (ev.kind === 'tool') push({ kind: 'tool', id: ev.id, name: ev.name, why: ev.input.why || '', code: String(ev.input.code || '').slice(0, 4000) });
      if (ev.kind === 'tool_result') push({ kind: 'result', id: ev.id, error: ev.error, text: ev.text.replace(/صورة: .+?\.png \(\d+x\d+\)/, '').trim().slice(0, 600), shot: ev.shot });
    },
  })
    .then((r) => {
      run.status = 'done'; run.summary = r.text;
      store.addActivity('kareem', `خلّص شغل على الكمبيوتر: ${request.slice(0, 60)}`);
      notify('🖥️ كريم خلّص', r.text.slice(0, 180));
    })
    .catch((err) => {
      run.status = cadJob?.stopped ? 'stopped' : 'error';
      run.error = cadJob?.stopped ? 'وقفته إنت' : friendlyError(err);
    })
    .finally(() => {
      run.endedAt = Date.now();
      cadJob = null;
      store.save();
      send('char:busy', { charId: 'kareem', busy: false });
      send('cad:event', { runId: run.id, done: true });
    });
  return { ok: true, id: run.id };
}
```

**`main.js — chat → computer-mode routing`**

```js
    // كريم: "ارسم على الأوتوكاد/السكتش اب" تروح لوضع الكمبيوتر على طول بدل الشات
    if (charId === 'kareem' && /(ارسم|إرسم|ارسملي|رسم|عدّ?ل|نفّ?ذ|اعمل)/.test(text || '') && /(اوتو ?كاد|أوتو ?كاد|الكاد|كاد|autocad|cad|سكتش|سكيتش|sketch ?up)/i.test(text || '')) {
      const r = startCadRun(stripTags(text || ''), (files || []).filter((f) => f && f.path && fs.existsSync(f.path)));
      const reply = r.ok
        ? 'حاضر يا باشمهندس 👷‍♂️ بدأت أشتغل على الكمبيوتر دلوقتي. تابع الخطوات والصور في تاب "🖥️ على الكمبيوتر".'
        : r.error;
      log.push({ role: 'char', text: reply, at: Date.now(), openTab: r.ok ? 'pc' : '' });
      store.save();
      return { ok: true, reply, openTab: r.ok ? 'pc' : '', spentToday: store.spentToday() };
    }
```

### 5.3 Exact code — MCP server (tool definitions and handlers)

**`src/cad/mcp-server.js`**

```js
// سيرفر أدوات (MCP) صغير: Claude Code بيشغّله لما كريم يشتغل على الأوتوكاد أو السكتش اب.
// بيتكلم JSON-RPC سطر بسطر على stdin/stdout.
const fs = require('fs');
const path = require('path');
const readline = require('readline');
const { acad, skp } = require('./bridge');
const planLib = require('./plan');
const assetLib = require('./assets');
const ASSETS_DIR = process.env.IBTKAR_ASSETS_DIR || '';
const MAX_BUILDS = 4; // أول رسمة + ٣ تصليحات بالكتير
let builds = 0;

const DATA = process.env.IBTKAR_DATA || '';
const LOG = process.env.IBTKAR_CAD_LOG || '';
const backedUp = new Set();

function log(o) { if (LOG) try { fs.appendFileSync(LOG, `${JSON.stringify({ at: Date.now(), ...o })}\n`); } catch { /* ignore */ } }

// نسخة احتياطية من الملف الأصلي قبل أول تعديل (مرة واحدة لكل ملف في الشغلانة)
function backup(file) {
  if (!file || backedUp.has(file) || !DATA || !fs.existsSync(file)) return '';
  backedUp.add(file);
  try {
    const dir = path.join(DATA, 'cad', 'backups');
    fs.mkdirSync(dir, { recursive: true });
    const dest = path.join(dir, `${new Date().toISOString().replace(/[:.]/g, '-')}-${path.basename(file)}`);
    fs.copyFileSync(file, dest);
    return dest;
  } catch { return ''; }
}

const text = (t) => ({ content: [{ type: 'text', text: typeof t === 'string' ? t : JSON.stringify(t, null, 1) }] });
const fail = (t) => ({ content: [{ type: 'text', text: t }], isError: true });
function image(r) {
  if (!r.ok) return fail(r.error || 'ما قدرتش آخد صورة');
  const data = fs.readFileSync(r.path).toString('base64');
  log({ shot: r.path });
  return { content: [{ type: 'text', text: `صورة: ${r.path} (${r.w}x${r.h})` }, { type: 'image', data, mimeType: 'image/png' }] };
}

// أدوات المكتب: بتكلم البرنامج الرئيسي على 127.0.0.1
const CHAR = process.env.IBTKAR_CHAR || '';
function office(name, input) {
  const http = require('http');
  const body = JSON.stringify({ token: process.env.IBTKAR_TOKEN, char: CHAR, name, input });
  const u = new URL(process.env.IBTKAR_API || 'http://127.0.0.1:1');
  return new Promise((ok) => {
    const req = http.request({ hostname: u.hostname, port: u.port, path: '/tool', method: 'POST', headers: { 'content-type': 'application/json', 'content-length': Buffer.byteLength(body) }, timeout: 180000 }, (res) => {
      let d = '';
      res.on('data', (c) => { d += c; });
      res.on('end', () => { try { const j = JSON.parse(d); ok(j.ok ? text(j.text) : fail(j.error || 'خطأ')); } catch { ok(fail(`رد غريب من البرنامج: ${d.slice(0, 200)}`)); } });
    });
    req.on('error', (e) => ok(fail(`مش قادر أكلم برنامج المكتب: ${e.message}`)));
    req.on('timeout', () => { req.destroy(); ok(fail('برنامج المكتب ما ردش')); });
    req.end(body);
  });
}

const OFFICE_TOOLS = [
  {
    name: 'save_rule',
    description: 'Save a standing rule/preference Islam just told you (e.g. "from now on...") into your work guide, so you always follow it.',
    inputSchema: { type: 'object', properties: { rule: { type: 'string' } }, required: ['rule'] },
    run: (a) => office('save_rule', a),
  },
  {
    name: 'assign_task',
    only: ['boussy'],
    description: 'Boussy only: hand a task to a working teammate (kiro = marketing, mohra = customer service, kareem = shop drawings/BOQ). They start immediately.',
    inputSchema: { type: 'object', properties: { to: { type: 'string', enum: ['kiro', 'mohra', 'kareem'] }, title: { type: 'string' }, details: { type: 'string' } }, required: ['to', 'title', 'details'] },
    run: (a) => office('assign_task', a),
  },
  {
    name: 'boq_list',
    description: 'List the BOQ (quantity takeoff) projects and their saved calculations in the office calculator (🧮).',
    inputSchema: { type: 'object', properties: {} },
    run: (a) => office('boq_list', a),
  },
  {
    name: 'boq_template',
    description: 'Get the full default input structure of the quantity calculator (sections: paint, plumb, wire, tile, mas, pla, prices, sizes). Read it before boq_save so you only change the right keys.',
    inputSchema: { type: 'object', properties: {} },
    run: (a) => office('boq_template', a),
  },
  {
    name: 'boq_get',
    description: 'Read a saved BOQ calculation: its inputs and the computed summary/total exactly as the calculator shows it.',
    inputSchema: { type: 'object', properties: { calc_id: { type: 'string' } }, required: ['calc_id'] },
    run: (a) => office('boq_get', a),
  },
  {
    name: 'boq_save',
    description: 'Create a NEW calculation (never overwrites older ones) in a BOQ project (created if missing), with calculator inputs. data = partial calculator state, merged over the defaults from boq_template (e.g. {"paint": {"area": 120, "h": 2.8}}). Returns the computed summary and total. Pass calc_id only to update a calculation you created in this conversation.',
    inputSchema: { type: 'object', properties: { project: { type: 'string', description: 'project name, e.g. نيو جيزة' }, name: { type: 'string', description: 'calculation name, e.g. نقاشة الدور الأول' }, data: { type: 'object' }, calc_id: { type: 'string' } }, required: ['project', 'data'] },
    run: (a) => office('boq_save', a),
  },
  {
    name: 'calendar_list',
    description: 'Company calendar: upcoming meetings, site visits, deadlines, calls and posting dates (next N days, default 14).',
    inputSchema: { type: 'object', properties: { days: { type: 'number' } } },
    run: (a) => office('calendar_list', a),
  },
  {
    name: 'calendar_add',
    description: 'PROPOSE an event in the company calendar (Islam must approve it on his board). at = ISO local date-time like 2026-12-07T11:00. kind: meeting | visit (site visit/معاينة) | deadline | call | post | other.',
    inputSchema: { type: 'object', properties: { title: { type: 'string' }, at: { type: 'string' }, kind: { type: 'string', enum: ['meeting', 'visit', 'deadline', 'call', 'post', 'other'] }, members: { type: 'array', items: { type: 'string' } }, notes: { type: 'string' } }, required: ['title', 'at', 'kind'] },
    run: (a) => office('calendar_add', a),
  },
  {
    name: 'followup_add',
    only: ['mohra'],
    description: 'Schedule a WhatsApp follow-up to a client (chat = exact WhatsApp chat name, or phone). when = ISO local date-time like 2026-12-07T11:00. text = the ready message in the agreed tone. At that time it goes to Islam for approval; it is never sent on its own.',
    inputSchema: { type: 'object', properties: { chat: { type: 'string' }, phone: { type: 'string' }, when: { type: 'string' }, text: { type: 'string' }, why: { type: 'string' } }, required: ['when', 'text'] },
    run: (a) => office('followup_add', a),
  },
  {
    name: 'followup_list',
    only: ['mohra', 'boussy'],
    description: 'The WhatsApp follow-up schedule (who, when, message, status). all=true includes sent/cancelled.',
    inputSchema: { type: 'object', properties: { all: { type: 'boolean' } } },
    run: (a) => office('followup_list', a),
  },
  {
    name: 'project_list',
    description: 'Office projects (from 🏗️ Projects): stage, delivery date and each project\'s action plan (items with stage, owner and status).',
    inputSchema: { type: 'object', properties: { all: { type: 'boolean', description: 'include delivered projects' } } },
    run: (a) => office('project_list', a),
  },
  {
    name: 'project_plan_add',
    description: 'Add action-plan items to a project (by exact name from project_list). Each item: title, stage (design|approval|shop|workshop|install|finish|handover), owner (kareem|kiro|mohra|mahmoud|boussy or an outside contractor name), due (ISO date like 2026-12-20). Islam turns items into tasks himself.',
    inputSchema: { type: 'object', properties: { project: { type: 'string' }, items: { type: 'array', items: { type: 'object', properties: { title: { type: 'string' }, stage: { type: 'string' }, owner: { type: 'string' }, due: { type: 'string' } }, required: ['title'] } } }, required: ['project', 'items'] },
    run: (a) => office('project_plan_add', a),
  },
  {
    name: 'wa_chats',
    only: ['kiro', 'mohra', 'boussy'],
    description: 'Company WhatsApp (open inside the office app): list the most recent chats with last message, time and unread count.',
    inputSchema: { type: 'object', properties: { limit: { type: 'number' } } },
    run: (a) => office('wa_chats', a),
  },
  {
    name: 'wa_read',
    only: ['kiro', 'mohra', 'boussy'],
    description: 'Company WhatsApp: open a chat by its exact name (as in wa_chats) and read its last messages (time, sender, text; image=true for photos).',
    inputSchema: { type: 'object', properties: { chat: { type: 'string' }, limit: { type: 'number' } }, required: ['chat'] },
    run: (a) => office('wa_read', a),
  },
  {
    name: 'wa_send',
    only: ['kiro', 'mohra'],
    description: 'Company WhatsApp: PREPARE a message to a chat (exact name) or a phone number. It is NOT sent: it goes to Islam\'s approval list and is sent only when he presses Send. Write the final ready-to-send text in Egyptian Arabic.',
    inputSchema: { type: 'object', properties: { chat: { type: 'string' }, phone: { type: 'string', description: 'Egyptian mobile like 01xxxxxxxxx, only for a new contact' }, text: { type: 'string' }, why: { type: 'string', description: 'one line for Islam: why this message' } }, required: ['text'] },
    run: (a) => office('wa_send', a),
  },
];

function imgPart(file, label) {
  try { return [{ type: 'text', text: `${label}: ${file}` }, { type: 'image', data: fs.readFileSync(file).toString('base64'), mimeType: 'image/png' }]; } catch { return [{ type: 'text', text: `${label}: ما قدرتش آخد صورة` }]; }
}
function savePlanFiles(plan, lib) {
  const dir = path.join(DATA || require('os').tmpdir(), 'cad', 'plans');
  fs.mkdirSync(dir, { recursive: true });
  const base = path.join(dir, `${new Date().toISOString().replace(/[:.]/g, '-')}-${String(plan.name || 'plan').replace(/[^\w\u0600-\u06ff-]+/g, '_').slice(0, 40)}`);
  fs.writeFileSync(`${base}.json`, JSON.stringify(plan, null, 1), 'utf8');
  fs.writeFileSync(`${base}.dxf`, planLib.toDxf(plan, lib), 'latin1');
  fs.writeFileSync(`${base}.png`, planLib.toPng(plan, lib));
  return base;
}

const PLAN_TOOLS = [
  {
    name: 'assets_list',
    description: 'List Islam\'s furniture/fixture block library (assets_index.json): id, name, category, w/d/h in mm, which formats exist (dwg for AutoCAD, skp for SketchUp). You may ONLY place assets from this list. Optional filter text.',
    inputSchema: { type: 'object', properties: { filter: { type: 'string' } } },
    run: async ({ filter }) => {
      if (!ASSETS_DIR) return text({ assets: [], note: 'مفيش فولدر مكتبة بلوكات متحدد. قول لإسلام يختاره من الإعدادات ⚙️ (مكتبة البلوكات). ارسم الحيطان والفتحات بس.' });
      const f = String(filter || '').toLowerCase();
      const list = assetLib.load(ASSETS_DIR).assets.filter((a) => !f || `${a.id} ${a.name} ${a.category} ${a.notes || ''}`.toLowerCase().includes(f)).map(assetLib.brief);
      return text({ count: list.length, assets: list.slice(0, 300), unmeasured: list.filter((a) => !a.w).map((a) => a.id) });
    },
  },
  {
    name: 'assets_scan',
    description: 'Re-scan the library folder for new .dwg/.skp files and measure missing bounding boxes using the open AutoCAD/SketchUp. Use when assets_list says items are unmeasured.',
    inputSchema: { type: 'object', properties: {} },
    run: async () => {
      if (!ASSETS_DIR) return fail('مفيش فولدر مكتبة بلوكات متحدد.');
      assetLib.scan(ASSETS_DIR);
      const r = await assetLib.measure(ASSETS_DIR, { acad, skp });
      return text({ measured_dwg: r.dwg, measured_skp: r.skp, errors: r.errors, total: r.assets.length });
    },
  },
  {
    name: 'plan_check',
    description: 'Validate a floor-plan JSON WITHOUT drawing: deterministic geometry checks (openings on walls, overlapping assets, assets outside rooms or inside walls, door swing blocked, unknown assets) plus a 2D preview image. Use it while building the JSON from Islam\'s image.',
    inputSchema: { type: 'object', properties: { plan: planLib.PLAN_SCHEMA }, required: ['plan'] },
    run: async ({ plan }) => {
      const lib = ASSETS_DIR ? assetLib.libMap(ASSETS_DIR) : {};
      const c = planLib.check(plan, lib);
      const base = savePlanFiles(plan, lib);
      return { content: [{ type: 'text', text: JSON.stringify(c, null, 1) }, ...imgPart(`${base}.png`, 'معاينة 2D (أحمر = قطعة فيها مشكلة)')] };
    },
  },
  {
    name: 'plan_build',
    description: [
      'Draw the floor-plan JSON with fixed generators (no free-form code): AutoCAD (generated AutoLISP, layers IBK-WALL/DOOR/WIN/ROOM/FURN, library dwg blocks via INSERT) and/or SketchUp (fixed Ruby: extruded walls with openings, floors, library skp components).',
      'Re-running replaces only what this tool drew before (Islam\'s own geometry is never touched). Also saves plan .json + .dxf + preview .png.',
      `Returns the geometry check and preview images (AutoCAD 2D, SketchUp top + 3D). Inspect them for overlaps, floating objects, wrong walls/openings. If wrong, fix the JSON and call again. Max ${MAX_BUILDS} builds per job (first + 3 corrections).`,
    ].join(' '),
    inputSchema: { type: 'object', properties: { plan: planLib.PLAN_SCHEMA, target: { type: 'string', enum: ['autocad', 'sketchup', 'both'] }, why: { type: 'string' } }, required: ['plan', 'target'] },
    run: async ({ plan, target, why }) => {
      if (builds >= MAX_BUILDS) return fail(`وصلت لأقصى عدد (${MAX_BUILDS}: رسمة + ٣ تصليحات). وقّف واكتب لإسلام اللي اتعمل والمشاكل اللي لسه موجودة.`);
      builds++;
      const lib = ASSETS_DIR ? assetLib.libMap(ASSETS_DIR) : {};
      const c = planLib.check(plan, lib);
      const base = savePlanFiles(plan, lib);
      log({ app: 'plan', why, build: builds, issues: c.issues.length });
      const parts = [];
      const res = { build: `${builds}/${MAX_BUILDS}`, check: c, files: { json: `${base}.json`, dxf: `${base}.dxf` } };
      if (target === 'autocad' || target === 'both') {
        const st = await acad.status();
        if (!st.open) res.autocad = 'الأوتوكاد مش مفتوح: اتعمل ملف DXF بس.';
        else {
          backup(st.path);
          const info = await acad.info();
          const k = 1 / (assetLib.MM_PER_UNIT[info.units] || 1);
          fs.writeFileSync(`${base}.lsp`, planLib.toLisp(plan, lib, { k }), 'utf8');
          const r = await acad.plan(`${base}.lsp`);
          res.autocad = r.ok ? { result: r.result, units: info.units } : `خطأ: ${r.error}`;
          if (r.ok) { const sh = await acad.shot(true); if (sh.ok) parts.push(...imgPart(sh.path, 'الأوتوكاد بعد الرسم')); }
        }
      }
      if (target === 'sketchup' || target === 'both') {
        const st = await skp.status();
        if (!st.open) res.sketchup = 'السكتش اب مش مفتوح.';
        else {
          backup(st.path);
          const r = await skp.plan(planLib.toSkp(plan, lib));
          res.sketchup = r.ok ? r.result : `خطأ: ${r.error}`;
          if (r.ok) {
            const top = await skp.shot(true, 'top'); if (top.ok) parts.push(...imgPart(top.path, 'السكتش اب من فوق'));
            const iso = await skp.shot(true, 'iso'); if (iso.ok) parts.push(...imgPart(iso.path, 'السكتش اب 3D'));
          }
        }
      }
      parts.unshift({ type: 'text', text: JSON.stringify(res, null, 1) }, ...imgPart(`${base}.png`, 'معاينة 2D من البلان'));
      parts.push({ type: 'text', text: builds >= MAX_BUILDS ? 'دي آخر محاولة: اكتب التقرير لإسلام دلوقتي.' : 'بص على الصور كويس: فيه تداخل؟ حاجة طايرة؟ حيطة أو فتحة غلط؟ لو آه صلّح الـ JSON وارسم تاني، لو لأ اكتب التقرير.' });
      return { content: parts };
    },
  },
];

const TOOLS = [
  ...PLAN_TOOLS,
  {
    name: 'cad_status',
    description: 'Which drawing programs are open on the office PC right now (AutoCAD via COM, SketchUp via the Ibtkar extension), with the active file names. Call this first.',
    inputSchema: { type: 'object', properties: {} },
    run: async () => {
      const [a, s] = await Promise.all([acad.status(), skp.status()]);
      return text({ autocad: a.ok ? a : { open: false, error: a.error }, sketchup: s });
    },
  },
  {
    name: 'autocad_info',
    description: 'Read the active AutoCAD drawing: file, INSUNITS (4=mm, 5=cm, 6=m, 1=inch), drawing extents, layers, block names, layouts and entity counts by type.',
    inputSchema: { type: 'object', properties: {} },
    run: async () => { const r = await acad.info(); return r.ok ? text(r) : fail(r.error); },
  },
  {
    name: 'autocad_takeoff',
    description: [
      'Read-only quantity take-off of the active AutoCAD drawing, already converted to meters:',
      'rooms (closed polylines on room layers, named by the text inside them: area m2, perimeter m, type حمام/مطبخ/أوضة...),',
      'wall line length per wall layer, openings (window/door blocks with width x height cm, grouped by size, plus size texts like W1 120x150),',
      'ceiling areas and gypsum lines, and a per-layer summary. Use it to fill the BOQ calculator. Check names/areas against a screenshot, and write "افتراضي" next to anything you assume.',
    ].join(' '),
    inputSchema: { type: 'object', properties: {} },
    run: async () => {
      const st = await acad.status();
      if (!st.open) return fail('الأوتوكاد مش مفتوح. اطلب من إسلام يفتحه ويفتح الرسمة.');
      const r = await acad.takeoff();
      return r.ok ? text(r.result) : fail(r.error);
    },
  },
  {
    name: 'autocad_lisp',
    description: [
      'Run AutoLISP in the active AutoCAD drawing and get the value of the last expression back.',
      'The code runs inside (lambda () ...) as ONE undo step, so Islam can undo it with a single Ctrl+Z.',
      'Use English command names with "_." prefix, e.g. (command "_.LINE" \'(0 0) \'(1000 0) ""). Prefer entmake/vla for speed.',
      'Return a short value that proves what happened (e.g. a count or handle list). Do not use comments. Never save, close or open files, and never write/delete files on disk.',
    ].join(' '),
    inputSchema: { type: 'object', properties: { code: { type: 'string', description: 'AutoLISP expressions' }, why: { type: 'string', description: 'one line in Egyptian Arabic: what this step does' } }, required: ['code'] },
    run: async ({ code, why }) => {
      const st = await acad.status();
      if (!st.open) return fail('الأوتوكاد مش مفتوح. اطلب من إسلام يفتحه ويفتح الرسمة.');
      const b = backup(st.path);
      log({ app: 'autocad', why, code });
      const r = await acad.lisp(code);
      if (!r.ok) return fail(`AutoLISP error: ${r.error}`);
      return text(`${b ? `(اتعملت نسخة احتياطية: ${b})\n` : ''}result: ${r.result}`);
    },
  },
  {
    name: 'autocad_screenshot',
    description: 'Screenshot of the AutoCAD window to check your work visually. zoom_extents=true zooms to show the whole drawing first.',
    inputSchema: { type: 'object', properties: { zoom_extents: { type: 'boolean' } } },
    run: async ({ zoom_extents: z }) => image(await acad.shot(!!z)),
  },
  {
    name: 'sketchup_info',
    description: 'Read the active SketchUp model: title, path, display units, bounds in mm, entity counts, tags, materials, components, scenes and selection size.',
    inputSchema: { type: 'object', properties: {} },
    run: async () => { const r = await skp.info(); return r.ok ? text(r.result) : fail(r.error); },
  },
  {
    name: 'sketchup_ruby',
    description: [
      'Run Ruby in the open SketchUp model (SketchUp Ruby API) as ONE undo step and get result.inspect plus anything printed with puts.',
      'Ready locals: model, ents (active_entities), sel, mats, defs, layers (tags), view.',
      'Lengths are internal inches: always write sizes with .mm (e.g. 600.mm). Put each new object in its own named group or component, and give it a tag.',
      'Never save, close or open models, and never write/delete files on disk.',
    ].join(' '),
    inputSchema: { type: 'object', properties: { code: { type: 'string' }, why: { type: 'string', description: 'one line in Egyptian Arabic: what this step does' } }, required: ['code'] },
    run: async ({ code, why }) => {
      const st = await skp.status();
      if (!st.open) return fail('السكتش اب مش مفتوح أو الإضافة مش متسطبة. اطلب من إسلام يفتحه.');
      const b = backup(st.path);
      log({ app: 'sketchup', why, code });
      const r = await skp.ruby(code, why);
      if (!r.ok) return fail(`Ruby error: ${r.error}${r.at?.length ? `\n${r.at.join('\n')}` : ''}${r.output ? `\noutput: ${r.output}` : ''}`);
      return text(`${b ? `(اتعملت نسخة احتياطية: ${b})\n` : ''}result: ${r.result}${r.output ? `\noutput: ${r.output}` : ''}`);
    },
  },
  {
    name: 'sketchup_screenshot',
    description: 'Image of the current SketchUp view to check your work visually. zoom_extents=true shows the whole model first (this changes the camera).',
    inputSchema: { type: 'object', properties: { zoom_extents: { type: 'boolean' } } },
    run: async ({ zoom_extents: z }) => image(await skp.shot(!!z)),
  },
];

const SETS = (process.env.IBTKAR_TOOLSETS || 'cad').split(',');
// الرسم بكود حر اتقفل: كريم بيكتب بلان JSON بس، والرسم من plan_build
const FREEFORM = ['autocad_lisp', 'sketchup_ruby'];
const ACTIVE = [...(SETS.includes('cad') ? TOOLS.filter((t) => !FREEFORM.includes(t.name)) : []), ...(SETS.includes('office') ? OFFICE_TOOLS.filter((t) => !t.only || t.only.includes(CHAR)) : [])];

function reply(id, result) { process.stdout.write(`${JSON.stringify({ jsonrpc: '2.0', id, result })}\n`); }
function error(id, code, message) { process.stdout.write(`${JSON.stringify({ jsonrpc: '2.0', id, error: { code, message } })}\n`); }

const rl = readline.createInterface({ input: process.stdin });
rl.on('line', async (line) => {
  let m;
  try { m = JSON.parse(line); } catch { return; }
  const { id, method, params } = m;
  if (id === undefined || id === null) return; // notifications
  try {
    if (method === 'initialize') return reply(id, { protocolVersion: params?.protocolVersion || '2025-06-18', capabilities: { tools: {} }, serverInfo: { name: SETS.includes('office') ? 'ibtkar-office' : 'ibtkar-cad', version: '1.0.0' } });
    if (method === 'ping') return reply(id, {});
    if (method === 'tools/list') return reply(id, { tools: ACTIVE.map(({ run, only, ...t }) => t) });
    if (method === 'tools/call') {
      const t = ACTIVE.find((x) => x.name === params?.name);
      if (!t) return error(id, -32602, `unknown tool ${params?.name}`);
      let r;
      try { r = await t.run(params.arguments || {}); } catch (e) { r = fail(String(e?.message || e)); }
      return reply(id, r);
    }
    if (method === 'resources/list') return reply(id, { resources: [] });
    if (method === 'prompts/list') return reply(id, { prompts: [] });
    return error(id, -32601, `method not found: ${method}`);
  } catch (e) {
    return error(id, -32603, String(e?.message || e));
  }
});
```

### 5.4 Exact code — plan JSON schema, validation and generators (LISP / DXF / PNG / SketchUp)

**`src/cad/plan.js`**

```js
// بلان ثابت (JSON) → رسم محسوب في الأوتوكاد والسكتش اب. كريم ما بيكتبش كود رسم بإيده:
// بيكتب البلان بس، والكود هنا هو اللي بيحوّله لـ AutoLISP و Ruby و DXF وصورة معاينة.
// الوحدات كلها مللي. x يمين، y فوق. الزوايا بالدرجات عكس عقارب الساعة.
const zlib = require('zlib');

const PLAN_SCHEMA = {
  type: 'object',
  required: ['walls'],
  properties: {
    name: { type: 'string', description: 'Short plan name' },
    wall_height: { type: 'number', description: 'Default wall height in mm (e.g. 3000)' },
    walls: {
      type: 'array',
      description: 'Wall center-lines. Exact coordinates in mm.',
      items: {
        type: 'object', required: ['id', 'a', 'b', 'thickness'],
        properties: {
          id: { type: 'string' },
          a: { type: 'array', items: { type: 'number' }, minItems: 2, maxItems: 2, description: '[x,y] start of center-line, mm' },
          b: { type: 'array', items: { type: 'number' }, minItems: 2, maxItems: 2, description: '[x,y] end of center-line, mm' },
          thickness: { type: 'number', description: 'mm, e.g. 250 outer brick, 120 inner' },
          height: { type: 'number' },
        },
      },
    },
    openings: {
      type: 'array',
      items: {
        type: 'object', required: ['id', 'type', 'wall', 'offset', 'width'],
        properties: {
          id: { type: 'string' },
          type: { type: 'string', enum: ['door', 'window', 'opening'] },
          wall: { type: 'string', description: 'wall id' },
          offset: { type: 'number', description: 'distance in mm from wall point a to the near edge of the opening, along the wall' },
          width: { type: 'number' },
          height: { type: 'number', description: 'door 2100, window 1500 by default' },
          sill: { type: 'number', description: 'window sill height from floor, default 900' },
          swing: { type: 'string', enum: ['left', 'right'], description: 'door hinge side looking from a to b' },
          side: { type: 'integer', enum: [1, -1], description: 'door opens to the left (+1) or right (-1) of the a→b direction' },
        },
      },
    },
    rooms: {
      type: 'array',
      items: {
        type: 'object', required: ['id', 'name', 'polygon'],
        properties: {
          id: { type: 'string' }, name: { type: 'string' },
          polygon: { type: 'array', items: { type: 'array', items: { type: 'number' } }, description: 'inner floor outline [[x,y],...] in mm' },
          floor: { type: 'string', description: 'floor finish, e.g. ceramic 60x60' },
        },
      },
    },
    assets: {
      type: 'array',
      description: 'Furniture/fixtures. ONLY ids from assets_list. x,y = center of the footprint.',
      items: {
        type: 'object', required: ['id', 'asset', 'x', 'y'],
        properties: {
          id: { type: 'string' }, asset: { type: 'string', description: 'asset id from the library' },
          x: { type: 'number' }, y: { type: 'number' },
          rotation: { type: 'number', description: 'degrees CCW, default 0' },
          scale: { type: 'number', description: 'default 1. Avoid scaling real furniture.' },
          room: { type: 'string' },
        },
      },
    },
    assumptions: { type: 'array', items: { type: 'string' }, description: 'Every dimension you guessed, in Egyptian Arabic' },
  },
};

// ===== هندسة =====
const sub = (p, q) => [p[0] - q[0], p[1] - q[1]];
const add = (p, q) => [p[0] + q[0], p[1] + q[1]];
const mul = (p, k) => [p[0] * k, p[1] * k];
const len = (v) => Math.hypot(v[0], v[1]);
const unit = (v) => { const l = len(v) || 1; return [v[0] / l, v[1] / l]; };
const perp = (v) => [-v[1], v[0]];
const rot = (p, deg) => { const r = deg * Math.PI / 180; const c = Math.cos(r); const s = Math.sin(r); return [p[0] * c - p[1] * s, p[0] * s + p[1] * c]; };
const r1 = (n) => Math.round(n * 10) / 10;

function normalize(plan) {
  const p = JSON.parse(JSON.stringify(plan || {}));
  p.wall_height = +p.wall_height || 3000;
  p.walls = (p.walls || []).map((w) => ({ ...w, id: String(w.id), a: w.a.map(Number), b: w.b.map(Number), thickness: +w.thickness, height: +w.height || p.wall_height }));
  p.openings = (p.openings || []).map((o) => ({
    ...o, id: String(o.id), wall: String(o.wall), offset: +o.offset, width: +o.width,
    height: +o.height || (o.type === 'window' ? 1500 : 2100), sill: o.type === 'window' ? (o.sill === undefined ? 900 : +o.sill) : 0,
    side: o.side === -1 ? -1 : 1, swing: o.swing === 'right' ? 'right' : 'left',
  }));
  p.rooms = (p.rooms || []).map((r) => ({ ...r, id: String(r.id), polygon: (r.polygon || []).map((q) => q.map(Number)) }));
  p.assets = (p.assets || []).map((a) => ({ ...a, id: String(a.id), asset: String(a.asset), x: +a.x, y: +a.y, rotation: +a.rotation || 0, scale: +a.scale || 1 }));
  p.assumptions = p.assumptions || [];
  return p;
}

// الحيطة بتتقسم لحتت حوالين الفتحات
// لو طرف الحيطة لازق في حيطة تانية بنمدّه نص السُمك علشان الركنة تتقفل
function onWall(pt, w) {
  const d = sub(w.b, w.a); const L2 = d[0] * d[0] + d[1] * d[1]; if (!L2) return false;
  const t = ((pt[0] - w.a[0]) * d[0] + (pt[1] - w.a[1]) * d[1]) / L2;
  if (t < -0.001 || t > 1.001) return false;
  return len(sub(pt, add(w.a, mul(d, t)))) < 2;
}
function wallSegments(w, openings, walls = []) {
  const L = len(sub(w.b, w.a));
  const others = walls.filter((x) => x.id !== w.id);
  const ea = others.some((x) => onWall(w.a, x)) ? w.thickness / 2 : 0;
  const eb = others.some((x) => onWall(w.b, x)) ? w.thickness / 2 : 0;
  const cuts = openings.filter((o) => o.wall === w.id).map((o) => [Math.max(0, o.offset), Math.min(L, o.offset + o.width)]).sort((x, y) => x[0] - y[0]);
  const segs = [];
  let s = -ea;
  for (const [c0, c1] of cuts) { if (c0 > s) segs.push([s, c0]); s = Math.max(s, c1); }
  if (s < L + eb) segs.push([s, L + eb]);
  return segs;
}
// مستطيل حتة حيطة من t0 لـ t1 على طول الحيطة
function wallRect(w, t0, t1) {
  const d = unit(sub(w.b, w.a)); const n = mul(perp(d), w.thickness / 2);
  const p0 = add(w.a, mul(d, t0)); const p1 = add(w.a, mul(d, t1));
  return [add(p0, n), add(p1, n), sub(p1, n), sub(p0, n)];
}
function assetFootprint(a, lib) {
  const A = lib[a.asset];
  if (!A || !A.width || !A.depth) return null;
  const hw = A.width * a.scale / 2; const hd = A.depth * a.scale / 2;
  return [[-hw, -hd], [hw, -hd], [hw, hd], [-hw, hd]].map((q) => add([a.x, a.y], rot(q, a.rotation)));
}
// نقطة الإدخال علشان نص البوكس ييجي على x,y
// F = نسخة الملف (A.dwg أو A.skp) وفيها min/max بالمللي بالنسبة لنقطة الإدخال بتاعة الملف
function insertionPoint(a, A, F = {}) {
  const cx = ((F.min?.[0] ?? -A.width / 2) + (F.max?.[0] ?? A.width / 2)) / 2;
  const cy = ((F.min?.[1] ?? -A.depth / 2) + (F.max?.[1] ?? A.depth / 2)) / 2;
  return sub([a.x, a.y], rot(mul([cx, cy], a.scale), a.rotation));
}
function polyArea(P) { let s = 0; for (let i = 0; i < P.length; i++) { const p = P[i]; const q = P[(i + 1) % P.length]; s += p[0] * q[1] - q[0] * p[1]; } return s / 2; }
function inPoly(pt, P) {
  let c = false;
  for (let i = 0, j = P.length - 1; i < P.length; j = i++) {
    if (((P[i][1] > pt[1]) !== (P[j][1] > pt[1])) && (pt[0] < (P[j][0] - P[i][0]) * (pt[1] - P[i][1]) / (P[j][1] - P[i][1]) + P[i][0])) c = !c;
  }
  return c;
}
// تقاطع مضلعين محدبين (SAT) مع سماحية بالمللي
function overlap(A, B, tol = 5) {
  for (const P of [A, B]) {
    for (let i = 0; i < P.length; i++) {
      const e = sub(P[(i + 1) % P.length], P[i]); const ax = unit(perp(e));
      const pa = A.map((q) => q[0] * ax[0] + q[1] * ax[1]); const pb = B.map((q) => q[0] * ax[0] + q[1] * ax[1]);
      if (Math.max(...pa) - tol <= Math.min(...pb) || Math.max(...pb) - tol <= Math.min(...pa)) return false;
    }
  }
  return true;
}

// ===== الفحص الثابت قبل وبعد الرسم =====
function check(plan, lib = {}) {
  const p = normalize(plan);
  const issues = [];
  const ids = new Set();
  const dup = (id, what) => { if (ids.has(`${what}:${id}`)) issues.push(`${what} id مكرر: ${id}`); ids.add(`${what}:${id}`); };
  const W = {};
  for (const w of p.walls) {
    dup(w.id, 'wall'); W[w.id] = w;
    if (![...w.a, ...w.b, w.thickness].every(Number.isFinite)) { issues.push(`الحيطة ${w.id}: أرقام ناقصة`); continue; }
    if (len(sub(w.b, w.a)) < 50) issues.push(`الحيطة ${w.id}: طولها أقل من 5 سم`);
    if (w.thickness < 50 || w.thickness > 600) issues.push(`الحيطة ${w.id}: سُمك ${w.thickness} مم غريب (المعتاد 100–250)`);
  }
  const byWall = {};
  for (const o of p.openings) {
    dup(o.id, 'opening');
    const w = W[o.wall];
    if (!w) { issues.push(`الفتحة ${o.id}: الحيطة ${o.wall} مش موجودة (الباب لازم يبقى على حيطة)`); continue; }
    const L = len(sub(w.b, w.a));
    if (o.offset < 0 || o.offset + o.width > L + 1) issues.push(`الفتحة ${o.id}: خارجة عن الحيطة ${w.id} (طولها ${r1(L)} مم، والفتحة من ${o.offset} لـ ${o.offset + o.width})`);
    if (o.width < 300 || o.width > 6000) issues.push(`الفتحة ${o.id}: عرض ${o.width} مم غريب`);
    if (o.type === 'window' && o.sill + o.height > w.height) issues.push(`الشباك ${o.id}: أعلى من الحيطة`);
    (byWall[o.wall] = byWall[o.wall] || []).push(o);
  }
  for (const list of Object.values(byWall)) {
    list.sort((x, y) => x.offset - y.offset);
    for (let i = 1; i < list.length; i++) if (list[i].offset < list[i - 1].offset + list[i - 1].width) issues.push(`الفتحتين ${list[i - 1].id} و ${list[i].id} راكبين على بعض`);
  }
  for (const r of p.rooms) {
    dup(r.id, 'room');
    if (r.polygon.length < 3) issues.push(`الأوضة ${r.name}: محتاجة 3 نقط على الأقل`);
    else if (Math.abs(polyArea(r.polygon)) < 1e6) issues.push(`الأوضة ${r.name}: مساحتها أقل من 1 م²`);
  }
  const wallRects = p.walls.flatMap((w) => wallSegments(w, p.openings, p.walls).map(([t0, t1]) => ({ w: w.id, r: wallRect(w, t0, t1) })));
  const fps = [];
  for (const a of p.assets) {
    dup(a.id, 'asset');
    const A = lib[a.asset];
    if (!A) { issues.push(`القطعة ${a.id}: "${a.asset}" مش في مكتبة البلوكات. استخدم assets_list بس.`); continue; }
    if (!A.width || !A.depth) { issues.push(`القطعة ${a.id}: مقاسات "${a.asset}" مش متسجلة في المكتبة (اعمل assets_scan)`); continue; }
    const fp = assetFootprint(a, lib);
    fps.push({ a, fp });
    const room = a.room ? p.rooms.find((r) => r.id === a.room || r.name === a.room) : p.rooms.find((r) => inPoly([a.x, a.y], r.polygon));
    if (p.rooms.length && !room) issues.push(`القطعة ${a.id} (${A.name || a.asset}): مش جوه أي أوضة (طايرة برا البلان)`);
    else if (room && fp.some((q) => !inPoly(q, room.polygon) && !room.polygon.some((v) => Math.hypot(v[0] - q[0], v[1] - q[1]) < 10))) issues.push(`القطعة ${a.id} (${A.name || a.asset}): خارجة عن حدود ${room.name}`);
    for (const wr of wallRects) if (overlap(fp, wr.r, 10)) { issues.push(`القطعة ${a.id} (${A.name || a.asset}): داخلة في الحيطة ${wr.w}`); break; }
  }
  for (let i = 0; i < fps.length; i++) for (let j = i + 1; j < fps.length; j++) {
    if (overlap(fps[i].fp, fps[j].fp, 10)) issues.push(`القطعتين ${fps[i].a.id} و ${fps[j].a.id} راكبين على بعض`);
  }
  // باب بيخبط في قطعة
  for (const o of p.openings.filter((x) => x.type === 'door')) {
    const w = W[o.wall]; if (!w) continue;
    const d = unit(sub(w.b, w.a)); const n = mul(perp(d), o.side);
    const h0 = add(w.a, mul(d, o.offset)); const h1 = add(w.a, mul(d, o.offset + o.width));
    const off = w.thickness / 2;
    const sw = [add(h0, mul(n, off)), add(h1, mul(n, off)), add(add(h1, mul(n, off)), mul(n, o.width)), add(add(h0, mul(n, off)), mul(n, o.width))];
    for (const f of fps) if (overlap(sw, f.fp, 10)) issues.push(`فتحة الباب ${o.id} بتخبط في ${f.a.id}`);
  }
  return { ok: !issues.length, issues, stats: { walls: p.walls.length, openings: p.openings.length, rooms: p.rooms.length, assets: p.assets.length } };
}

// ===== AutoLISP =====
// نص عربي بيتحول لـ \U+XXXX علشان الأوتوكاد يقراه في أي نسخة
const lstr = (s) => `"${String(s).replace(/\\/g, '/').replace(/"/g, "'").replace(/[^\x20-\x7e]/g, (c) => `\\\\U+${c.charCodeAt(0).toString(16).toUpperCase().padStart(4, '0')}`)}"`;
// مسار ملف: بيتساب زي ما هو (الأوتوكاد 2021+ بيقرا ملف الليسب UTF-8)
const pstr = (s) => `"${String(s).replace(/\\/g, '/').replace(/"/g, '')}"`;
const LAYERS = { 'IBK-WALL': 7, 'IBK-DOOR': 1, 'IBK-WIN': 5, 'IBK-ROOM': 8, 'IBK-FURN': 3, 'IBK-TEXT': 2 };

function toLisp(plan, lib = {}, { k = 1 } = {}) {
  const p = normalize(plan);
  const P = (q) => `(list ${r1(q[0] * k)} ${r1(q[1] * k)} 0.0)`;
  const X = "'(-3 (\"IBKPLAN\" (1000 . \"plan\")))";
  const out = [];
  out.push('(defun ibk:pl (lay pts / l) (setq l (list (quote (0 . "LWPOLYLINE")) (quote (100 . "AcDbEntity")) (cons 8 lay) (quote (100 . "AcDbPolyline")) (cons 90 (length pts)) (quote (70 . 1))))');
  out.push(`  (foreach q pts (setq l (append l (list (cons 10 (list (car q) (cadr q))))))) (entmake (append l (list ${X}))))`);
  out.push(`(defun ibk:ln (lay a b) (entmake (list (quote (0 . "LINE")) (cons 8 lay) (cons 10 a) (cons 11 b) ${X})))`);
  out.push(`(defun ibk:arc (lay c r a0 a1) (entmake (list (quote (0 . "ARC")) (cons 8 lay) (cons 10 c) (cons 40 r) (cons 50 a0) (cons 51 a1) ${X})))`);
  out.push(`(defun ibk:tx (lay p h s) (entmake (list (quote (0 . "TEXT")) (cons 8 lay) (cons 10 p) (cons 11 p) (cons 40 h) (cons 1 s) (quote (72 . 1)) (quote (73 . 2)) ${X})))`);
  out.push('(defun ibk:plan-build ( / ss i n ms o e cnt)');
  out.push('  (vl-load-com) (if (not (tblsearch "APPID" "IBKPLAN")) (regapp "IBKPLAN"))');
  // نمسح الرسم اللي البرنامج عمله قبل كده بس (عليه علامة IBKPLAN)، ورسم إسلام ما يتلمسش
  out.push('  (if (setq ss (ssget "_X" (quote ((-3 ("IBKPLAN")))))) (progn (setq i 0) (repeat (sslength ss) (entdel (ssname ss i)) (setq i (1+ i)))))');
  for (const [n, c] of Object.entries(LAYERS)) out.push(`  (if (not (tblsearch "LAYER" "${n}")) (entmake (list (quote (0 . "LAYER")) (quote (100 . "AcDbSymbolTableRecord")) (quote (100 . "AcDbLayerTableRecord")) (cons 2 "${n}") (quote (70 . 0)) (cons 62 ${c}) (quote (6 . "Continuous")))))`);
  for (const w of p.walls) for (const [t0, t1] of wallSegments(w, p.openings, p.walls)) out.push(`  (ibk:pl "IBK-WALL" (list ${wallRect(w, t0, t1).map(P).join(' ')}))`);
  const W = Object.fromEntries(p.walls.map((w) => [w.id, w]));
  for (const o of p.openings) {
    const w = W[o.wall]; if (!w) continue;
    const d = unit(sub(w.b, w.a)); const nn = perp(d); const t = w.thickness / 2;
    const s0 = add(w.a, mul(d, o.offset)); const s1 = add(w.a, mul(d, o.offset + o.width));
    const mid = add(s0, mul(d, o.width / 2));
    if (o.type === 'window') {
      out.push(`  (ibk:pl "IBK-WIN" (list ${[add(s0, mul(nn, t)), add(s1, mul(nn, t)), sub(s1, mul(nn, t)), sub(s0, mul(nn, t))].map(P).join(' ')}))`);
      out.push(`  (ibk:ln "IBK-WIN" ${P(s0)} ${P(s1)})`);
      out.push(`  (ibk:tx "IBK-TEXT" ${P(add(mid, mul(nn, t + 150)))} ${r1(100 * k)} ${lstr(`W ${r1(o.width / 10)}x${r1(o.height / 10)}`)})`);
    } else if (o.type === 'door') {
      const n = mul(nn, o.side);
      const hinge = o.swing === 'left' ? s0 : s1; const other = o.swing === 'left' ? s1 : s0;
      const face = mul(n, t);
      const hp = add(hinge, face); const op = add(other, face);
      const leafEnd = add(hp, mul(n, o.width));
      out.push(`  (ibk:ln "IBK-DOOR" ${P(hp)} ${P(leafEnd)})`);
      const ang = (v) => Math.atan2(v[1], v[0]);
      let a0 = ang(sub(op, hp)); let a1 = ang(sub(leafEnd, hp));
      // القوس دايمًا عكس عقارب الساعة في الأوتوكاد
      const cross = (sub(op, hp)[0] * sub(leafEnd, hp)[1]) - (sub(op, hp)[1] * sub(leafEnd, hp)[0]);
      if (cross < 0) [a0, a1] = [a1, a0];
      out.push(`  (ibk:arc "IBK-DOOR" ${P(hp)} ${r1(o.width * k)} ${a0.toFixed(6)} ${a1.toFixed(6)})`);
      out.push(`  (ibk:tx "IBK-TEXT" ${P(add(mid, mul(n, -t - 150)))} ${r1(100 * k)} ${lstr(`D ${r1(o.width / 10)}x${r1(o.height / 10)}`)})`);
    }
  }
  for (const r of p.rooms) {
    out.push(`  (ibk:pl "IBK-ROOM" (list ${r.polygon.map(P).join(' ')}))`);
    const c = r.polygon.reduce((s, q) => add(s, q), [0, 0]).map((v) => v / r.polygon.length);
    out.push(`  (ibk:tx "IBK-ROOM" ${P(c)} ${r1(200 * k)} ${lstr(r.name)})`);
  }
  out.push('  (setq ms (vla-get-ModelSpace (vla-get-ActiveDocument (vlax-get-acad-object))) cnt 0)');
  for (const a of p.assets) {
    const A = lib[a.asset]; const F = A?.dwg; if (!F?.file) continue;
    const ip = insertionPoint(a, A, F);
    // F.k = كام مللي في وحدة البلوك (بلوك متر = 1000)، و k = كام وحدة رسم في المللي
    const s = (a.scale * k * (F.k || 1)).toFixed(6); // لازم رقم عشري علشان ActiveX
    out.push(`  (setq o (vl-catch-all-apply (quote vla-InsertBlock) (list ms (vlax-3d-point ${P(ip)}) ${pstr(F.file)} ${s} ${s} ${s} ${(a.rotation * Math.PI / 180).toFixed(6)})))`);
    out.push('  (if (not (vl-catch-all-error-p o)) (progn (vla-put-Layer o "IBK-FURN") (setq e (vlax-vla-object->ename o)) (entmod (append (entget e) (list (list -3 (list "IBKPLAN" (cons 1000 "asset")))))) (setq cnt (1+ cnt))))');
  }
  out.push(`  (list "walls" ${p.walls.length} "openings" ${p.openings.length} "rooms" ${p.rooms.length} "assets" cnt))`);
  return out.join('\n');
}

// ===== DXF (نسخة احتياطية من نفس البلان، R12 تفتح في أي برنامج) =====
function toDxf(plan, lib = {}) {
  const p = normalize(plan);
  const L = [];
  const g = (c, v) => L.push(String(c), String(v));
  g(0, 'SECTION'); g(2, 'HEADER'); g(9, '$INSUNITS'); g(70, 4); g(0, 'ENDSEC');
  g(0, 'SECTION'); g(2, 'TABLES'); g(0, 'TABLE'); g(2, 'LAYER'); g(70, Object.keys(LAYERS).length);
  for (const [n, c] of Object.entries(LAYERS)) { g(0, 'LAYER'); g(2, n); g(70, 0); g(62, c); g(6, 'CONTINUOUS'); }
  g(0, 'ENDTAB'); g(0, 'ENDSEC');
  g(0, 'SECTION'); g(2, 'ENTITIES');
  const poly = (lay, pts) => { g(0, 'POLYLINE'); g(8, lay); g(66, 1); g(70, 1); for (const q of pts) { g(0, 'VERTEX'); g(8, lay); g(10, r1(q[0])); g(20, r1(q[1])); g(30, 0); } g(0, 'SEQEND'); g(8, lay); };
  const line = (lay, a, b) => { g(0, 'LINE'); g(8, lay); g(10, r1(a[0])); g(20, r1(a[1])); g(30, 0); g(11, r1(b[0])); g(21, r1(b[1])); g(31, 0); };
  const txt = (lay, pt, h, s) => { g(0, 'TEXT'); g(8, lay); g(10, r1(pt[0])); g(20, r1(pt[1])); g(30, 0); g(40, h); g(1, String(s).replace(/[^\x20-\x7e]/g, (c) => `\\U+${c.charCodeAt(0).toString(16).toUpperCase().padStart(4, '0')}`)); };
  for (const w of p.walls) for (const [t0, t1] of wallSegments(w, p.openings, p.walls)) poly('IBK-WALL', wallRect(w, t0, t1));
  const W = Object.fromEntries(p.walls.map((w) => [w.id, w]));
  for (const o of p.openings) {
    const w = W[o.wall]; if (!w) continue;
    const d = unit(sub(w.b, w.a)); const nn = perp(d); const t = w.thickness / 2;
    const s0 = add(w.a, mul(d, o.offset)); const s1 = add(w.a, mul(d, o.offset + o.width));
    if (o.type === 'window') poly('IBK-WIN', [add(s0, mul(nn, t)), add(s1, mul(nn, t)), sub(s1, mul(nn, t)), sub(s0, mul(nn, t))]);
    else if (o.type === 'door') { const n = mul(nn, o.side); const h = add(o.swing === 'left' ? s0 : s1, mul(n, t)); line('IBK-DOOR', h, add(h, mul(n, o.width))); }
  }
  for (const r of p.rooms) { poly('IBK-ROOM', r.polygon); const c = r.polygon.reduce((s, q) => add(s, q), [0, 0]).map((v) => v / r.polygon.length); txt('IBK-ROOM', c, 200, r.name); }
  for (const a of p.assets) { const fp = assetFootprint(a, lib); if (fp) { poly('IBK-FURN', fp); txt('IBK-FURN', [a.x, a.y], 80, lib[a.asset]?.name || a.asset); } }
  g(0, 'ENDSEC'); g(0, 'EOF');
  return L.join('\r\n');
}

// ===== صورة معاينة 2D (PNG من غير أي مكتبة) =====
function toPng(plan, lib = {}, { size = 1200 } = {}) {
  const p = normalize(plan);
  const pts = [...p.walls.flatMap((w) => [w.a, w.b]), ...p.rooms.flatMap((r) => r.polygon), ...p.assets.flatMap((a) => assetFootprint(a, lib) || [[a.x, a.y]])];
  if (!pts.length) pts.push([0, 0], [1000, 1000]);
  const minX = Math.min(...pts.map((q) => q[0])) - 600; const maxX = Math.max(...pts.map((q) => q[0])) + 600;
  const minY = Math.min(...pts.map((q) => q[1])) - 600; const maxY = Math.max(...pts.map((q) => q[1])) + 600;
  const sc = (size - 20) / Math.max(maxX - minX, maxY - minY);
  const Wd = Math.ceil((maxX - minX) * sc) + 20; const Ht = Math.ceil((maxY - minY) * sc) + 20;
  const px = Buffer.alloc(Wd * Ht * 3, 255);
  const T = (q) => [10 + (q[0] - minX) * sc, Ht - 10 - (q[1] - minY) * sc];
  const dot = (x, y, c) => { x = Math.round(x); y = Math.round(y); if (x < 0 || y < 0 || x >= Wd || y >= Ht) return; const i = (y * Wd + x) * 3; px[i] = c[0]; px[i + 1] = c[1]; px[i + 2] = c[2]; };
  const seg = (a, b, c, th = 1) => {
    const [x0, y0] = T(a); const [x1, y1] = T(b); const n = Math.max(1, Math.ceil(Math.hypot(x1 - x0, y1 - y0)));
    for (let i = 0; i <= n; i++) { const x = x0 + (x1 - x0) * i / n; const y = y0 + (y1 - y0) * i / n; for (let dx = -th + 1; dx < th; dx++) for (let dy = -th + 1; dy < th; dy++) dot(x + dx, y + dy, c); }
  };
  const fill = (poly, c) => {
    const P = poly.map(T); const ys = P.map((q) => q[1]);
    for (let y = Math.max(0, Math.floor(Math.min(...ys))); y <= Math.min(Ht - 1, Math.ceil(Math.max(...ys))); y++) {
      const xs = [];
      for (let i = 0, j = P.length - 1; i < P.length; j = i++) { const a = P[i]; const b = P[j]; if ((a[1] > y) !== (b[1] > y)) xs.push(a[0] + (y - a[1]) * (b[0] - a[0]) / (b[1] - a[1])); }
      xs.sort((u, v) => u - v);
      for (let k = 0; k + 1 < xs.length; k += 2) for (let x = Math.ceil(xs[k]); x <= xs[k + 1]; x++) dot(x, y, c);
    }
  };
  const ring = (poly, c, th) => poly.forEach((q, i) => seg(q, poly[(i + 1) % poly.length], c, th));
  for (const r of p.rooms) { fill(r.polygon, [246, 241, 233]); ring(r.polygon, [190, 180, 170], 1); }
  const issues = check(p, lib).issues;
  for (const a of p.assets) { const fp = assetFootprint(a, lib); if (!fp) continue; const bad = issues.some((s) => s.includes(` ${a.id} `) || s.includes(` ${a.id}:`)); fill(fp, bad ? [255, 205, 205] : [205, 235, 210]); ring(fp, bad ? [210, 30, 30] : [40, 140, 70], 2); const f = rot([0, -(lib[a.asset]?.depth || 0) * a.scale / 2], a.rotation); seg([a.x, a.y], add([a.x, a.y], f), [40, 140, 70], 1); }
  for (const w of p.walls) for (const [t0, t1] of wallSegments(w, p.openings, p.walls)) { const r = wallRect(w, t0, t1); fill(r, [40, 40, 40]); }
  const W = Object.fromEntries(p.walls.map((w) => [w.id, w]));
  for (const o of p.openings) {
    const w = W[o.wall]; if (!w) continue;
    const d = unit(sub(w.b, w.a)); const nn = perp(d); const t = w.thickness / 2;
    const s0 = add(w.a, mul(d, o.offset)); const s1 = add(w.a, mul(d, o.offset + o.width));
    if (o.type === 'window') { ring([add(s0, mul(nn, t)), add(s1, mul(nn, t)), sub(s1, mul(nn, t)), sub(s0, mul(nn, t))], [30, 90, 220], 2); seg(s0, s1, [30, 90, 220], 1); }
    if (o.type === 'door') {
      const n = mul(nn, o.side); const h = add(o.swing === 'left' ? s0 : s1, mul(n, t)); const e = add(o.swing === 'left' ? s1 : s0, mul(n, t));
      seg(h, add(h, mul(n, o.width)), [220, 40, 40], 2);
      for (let i = 0; i <= 40; i++) { const f = i / 40; const v = add(mul(sub(e, h), Math.cos(f * Math.PI / 2)), mul(mul(n, o.width), Math.sin(f * Math.PI / 2))); dot(...T(add(h, v)), [220, 40, 40]); }
    }
  }
  // PNG
  const raw = Buffer.alloc((Wd * 3 + 1) * Ht);
  for (let y = 0; y < Ht; y++) { raw[y * (Wd * 3 + 1)] = 0; px.copy(raw, y * (Wd * 3 + 1) + 1, y * Wd * 3, (y + 1) * Wd * 3); }
  const crcT = []; for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; crcT[n] = c >>> 0; }
  const crc = (b) => { let c = 0xffffffff; for (const x of b) c = crcT[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  const chunk = (type, data) => { const l = Buffer.alloc(4); l.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type), data]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([l, td, c]); };
  const ih = Buffer.alloc(13); ih.writeUInt32BE(Wd, 0); ih.writeUInt32BE(Ht, 4); ih[8] = 8; ih[9] = 2;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ih), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

// ===== السكتش اب: داتا جاهزة للإضافة (الرسم نفسه بدوال ثابتة في ibtkar_bridge.rb) =====
function toSkp(plan, lib = {}) {
  const p = normalize(plan);
  const W = Object.fromEntries(p.walls.map((w) => [w.id, w]));
  const boxes = [];
  for (const w of p.walls) {
    for (const [t0, t1] of wallSegments(w, p.openings, p.walls)) boxes.push({ tag: 'IBK-WALL', pts: wallRect(w, t0, t1), z0: 0, z1: w.height });
    for (const o of p.openings.filter((x) => x.wall === w.id)) {
      const r = wallRect(w, o.offset, o.offset + o.width);
      if (o.sill > 0) boxes.push({ tag: 'IBK-WALL', pts: r, z0: 0, z1: o.sill });
      const top = o.sill + o.height;
      if (top < w.height) boxes.push({ tag: 'IBK-WALL', pts: r, z0: top, z1: w.height });
      if (o.type === 'window') { const d = unit(sub(w.b, w.a)); const n = mul(perp(d), 20); const c0 = add(w.a, mul(d, o.offset)); const c1 = add(w.a, mul(d, o.offset + o.width)); boxes.push({ tag: 'IBK-WIN', pts: [add(c0, n), add(c1, n), sub(c1, n), sub(c0, n)], z0: o.sill, z1: top, glass: true }); }
    }
  }
  const floors = p.rooms.map((r) => ({ name: r.name, pts: r.polygon }));
  const assets = p.assets.filter((a) => lib[a.asset]?.skp?.file).map((a) => {
    const A = lib[a.asset]; const ip = insertionPoint(a, A, A.skp);
    return { id: a.id, file: A.skp.file, x: ip[0], y: ip[1], rotation: a.rotation, scale: a.scale };
  });
  return { boxes, floors, assets, missing: p.assets.filter((a) => !lib[a.asset]?.skp?.file).map((a) => a.id), walls: Object.keys(W).length };
}

module.exports = { PLAN_SCHEMA, normalize, check, toLisp, toDxf, toPng, toSkp, wallSegments, assetFootprint };
```

### 5.5 Exact code — asset library

**`src/cad/assets.js`**

```js
// مكتبة بلوكات إسلام (.dwg و .skp): فهرس assets_index.json جوه نفس الفولدر.
// كل قطعة ليها id ومقاسات (مللي)، ونسخة dwg و/أو skp. كريم بيرص القطع دي بس، ما بيرسمش أثاث بإيده.
const fs = require('fs');
const path = require('path');

const INDEX = 'assets_index.json';
const MM_PER_UNIT = { 0: 1, 1: 25.4, 2: 304.8, 4: 1, 5: 10, 6: 1000 };

const slug = (s) => String(s).toLowerCase().replace(/\.(dwg|skp)$/i, '').replace(/[\\/]+/g, '/').replace(/[^a-z0-9؀-ۿ/]+/g, '-').replace(/^-+|-+$/g, '');

function indexPath(dir) { return path.join(dir, INDEX); }
function load(dir) {
  if (!dir) return { dir: '', assets: [] };
  try { const j = JSON.parse(fs.readFileSync(indexPath(dir), 'utf8')); return { dir, assets: j.assets || [], updatedAt: j.updatedAt }; } catch { return { dir, assets: [] }; }
}
function save(dir, assets) {
  const j = { note: 'مكتبة بلوكات مكتب ابتكار. المقاسات بالمللي. تقدر تعدّل name/category/notes/height بإيدك.', updatedAt: new Date().toISOString(), assets };
  fs.writeFileSync(indexPath(dir), JSON.stringify(j, null, 2), 'utf8');
  return j;
}
// { id: asset } للفحص والتوليد
function libMap(dir) { return Object.fromEntries(load(dir).assets.map((a) => [a.id, a])); }

// بيدوّر على الملفات ويضيف الجديد من غير ما يمسح ملاحظات إسلام
function scan(dir) {
  if (!dir || !fs.existsSync(dir)) throw new Error('فولدر المكتبة مش موجود. اختاره من الإعدادات ⚙️.');
  const found = {};
  const walk = (d, depth) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const f = path.join(d, e.name);
      if (e.isDirectory()) { if (depth < 4 && !e.name.startsWith('.')) walk(f, depth + 1); continue; }
      const ext = path.extname(e.name).toLowerCase().slice(1);
      if (!['dwg', 'skp'].includes(ext) || /~|\.bak$/i.test(e.name)) continue;
      const rel = path.relative(dir, f);
      const id = slug(rel);
      (found[id] = found[id] || { id, name: path.basename(e.name, path.extname(e.name)), category: path.dirname(rel) === '.' ? '' : path.dirname(rel).split(/[\\/]/)[0] })[ext] = { file: f };
    }
  };
  walk(dir, 0);
  const old = Object.fromEntries(load(dir).assets.map((a) => [a.id, a]));
  const assets = Object.values(found).map((a) => {
    const o = old[a.id] || {};
    const keep = (fmt) => (a[fmt] ? { ...(o[fmt]?.file === a[fmt].file ? o[fmt] : {}), file: a[fmt].file } : undefined);
    return { ...o, ...a, name: o.name || a.name, category: o.category || a.category, notes: o.notes || '', dwg: keep('dwg'), skp: keep('skp'), width: o.width, depth: o.depth, height: o.height };
  }).sort((x, y) => x.id.localeCompare(y.id));
  save(dir, assets);
  return assets;
}

// بيحط مقاسات من bbox (مللي). skp أدق لأنه 3D، و dwg بيدي العرض والعمق
function applyBox(a, fmt, min, max, k = 1) {
  const mn = min.map((v) => +(v * k).toFixed(1)); const mx = max.map((v) => +(v * k).toFixed(1));
  a[fmt] = { ...(a[fmt] || {}), min: mn, max: mx, k };
  const w = +(mx[0] - mn[0]).toFixed(1); const d = +(mx[1] - mn[1]).toFixed(1); const h = +(mx[2] - mn[2]).toFixed(1);
  if (fmt === 'skp' || !a.width) { a.width = w; a.depth = d; }
  if (fmt === 'skp' && h > 0) a.height = h;
  a.warn = (a.width < 100 || a.width > 12000 || a.depth < 50 || a.depth > 12000) ? 'المقاس غريب: اتأكد من وحدة الرسم بتاعة البلوك (مللي؟)' : '';
}

// بيقيس اللي ناقص مقاسه بالبرنامج المفتوح
async function measure(dir, { acad, skp }) {
  const assets = load(dir).assets;
  const report = { dwg: 0, skp: 0, errors: [] };
  const needD = assets.filter((a) => a.dwg?.file && !a.dwg.min);
  const needS = assets.filter((a) => a.skp?.file && !a.skp.min);
  if (needD.length) {
    const st = await acad.status();
    if (!st.open) report.errors.push(`${needD.length} بلوك dwg محتاجين الأوتوكاد مفتوح وفيه رسمة (أي رسمة) علشان أقيسهم.`);
    else {
      for (let i = 0; i < needD.length; i += 15) {
        const part = needD.slice(i, i + 15);
        const r = await acad.bboxes(part.map((a) => a.dwg.file));
        if (!r.ok) { report.errors.push(`الأوتوكاد: ${r.error}`); break; }
        const k = MM_PER_UNIT[r.units] || 1;
        r.result.forEach((b, j) => { if (b.ok) { applyBox(part[j], 'dwg', b.min, b.max, k); report.dwg++; } else report.errors.push(`ما عرفتش أقيس ${part[j].name}.dwg`); });
      }
    }
  }
  if (needS.length) {
    const st = await skp.status();
    if (!st.open) report.errors.push(`${needS.length} موديل skp محتاجين السكتش اب مفتوح علشان أقيسهم.`);
    else {
      for (let i = 0; i < needS.length; i += 10) {
        const part = needS.slice(i, i + 10);
        const r = await skp.bbox(part.map((a) => a.skp.file));
        if (!r.ok) { report.errors.push(`السكتش اب: ${r.error}`); break; }
        r.result.forEach((b, j) => { if (b.ok) { applyBox(part[j], 'skp', b.min, b.max, 1); report.skp++; } else report.errors.push(`ما عرفتش أقيس ${part[j].name}.skp`); });
      }
    }
  }
  save(dir, assets);
  return { ...report, assets };
}

function brief(a) {
  return { id: a.id, name: a.name, category: a.category, w: a.width, d: a.depth, h: a.height, dwg: !!a.dwg?.file, skp: !!a.skp?.file, notes: a.notes || undefined, warn: a.warn || undefined };
}

module.exports = { INDEX, load, save, scan, measure, libMap, brief, applyBox, MM_PER_UNIT };
```

### 5.6 Exact code — bridge to AutoCAD & SketchUp

**`src/cad/bridge.js`**

```js
// الوصلة بين كريم وبرامج الرسم على الجهاز: الأوتوكاد (PowerShell + COM) والسكتش اب (إضافة بتقرا من فولدر).
// من غير أي مكتبات خارجية، علشان تشتغل جوه سيرفر الأدوات اللي Claude Code بيشغّله.
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');

const DATA = process.env.IBTKAR_DATA || path.join(os.tmpdir(), 'ibtkar-office');
const CAD_DIR = path.join(DATA, 'cad');
const SHOTS = path.join(CAD_DIR, 'shots');
const SKP_DIR = process.env.IBTKAR_SKP_DIR || path.join(process.env.APPDATA || os.homedir(), 'Ibtkar Office', 'sketchup-bridge');
const PS1 = path.join(__dirname, 'autocad.ps1');

const sleep = (ms) => new Promise((ok) => setTimeout(ok, ms));
const stamp = () => `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
fs.mkdirSync(SHOTS, { recursive: true });

// ===== الأوتوكاد =====
function ps(op, { code = '', maxW = 1400, zoom = false, timeoutSec = 120 } = {}) {
  if (process.platform !== 'win32' && !process.env.IBTKAR_FAKE_ACAD) return Promise.resolve({ ok: true, open: false });
  const id = stamp();
  const inFile = path.join(CAD_DIR, `lisp-${id}.lsp`);
  const outFile = op === 'shot' ? path.join(SHOTS, `acad-${id}.png`) : path.join(CAD_DIR, `res-${id}.txt`);
  if (code) fs.writeFileSync(inFile, code, 'utf8');
  const exe = process.env.IBTKAR_FAKE_ACAD || 'powershell.exe';
  const args = process.env.IBTKAR_FAKE_ACAD ? [op, inFile, outFile]
    : ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', PS1, '-Op', op, '-InFile', inFile, '-OutFile', outFile, '-MaxW', String(maxW), '-Zoom', zoom ? '1' : '0', '-TimeoutSec', String(timeoutSec)];
  return new Promise((resolve) => {
    let out = '';
    let err = '';
    const child = spawn(exe, args, { windowsHide: true });
    const t = setTimeout(() => child.kill(), (timeoutSec + 30) * 1000);
    child.stdout.on('data', (d) => { out += d; });
    child.stderr.on('data', (d) => { err += d; });
    child.on('error', (e) => { clearTimeout(t); resolve({ ok: false, error: `مش قادر أشغّل PowerShell: ${e.message}` }); });
    child.on('close', () => {
      clearTimeout(t);
      fs.rm(inFile, { force: true }, () => {});
      if (op !== 'shot') fs.rm(outFile, { force: true }, () => {});
      try { resolve(JSON.parse(out.trim().replace(/^﻿/, ''))); } catch { resolve({ ok: false, error: (err || out || 'PowerShell ما ردش').slice(0, 500) }); }
    });
  });
}

// بنشيل تعليقات الليسب (;) برا النصوص، علشان الكود كله بيتبعت في سطر واحد
function stripLisp(code) {
  let o = '';
  let inStr = false;
  for (let i = 0; i < code.length; i++) {
    const ch = code[i];
    if (inStr) {
      o += ch;
      if (ch === '\\') { o += code[++i] || ''; continue; }
      if (ch === '"') inStr = false;
    } else if (ch === '"') { inStr = true; o += ch; }
    else if (ch === ';') { while (i < code.length && code[i] !== '\n') i++; o += ' '; }
    else o += ch === '\n' || ch === '\r' || ch === '\t' ? ' ' : ch;
  }
  return o.trim();
}

function parensOk(code) {
  let d = 0;
  let inStr = false;
  for (let i = 0; i < code.length; i++) {
    const ch = code[i];
    if (inStr) { if (ch === '\\') i++; else if (ch === '"') inStr = false; continue; }
    if (ch === '"') inStr = true;
    else if (ch === '(') d++;
    else if (ch === ')') { d--; if (d < 0) return false; }
  }
  return d === 0 && !inStr;
}

const acad = {
  status: () => ps('status', { timeoutSec: 20 }),
  info: () => ps('info', { timeoutSec: 60 }),
  takeoff: async () => {
    const r = await ps('takeoff', { timeoutSec: 240 });
    if (!r.ok) return r;
    if (r.open === false) return { ok: false, error: 'الأوتوكاد مش مفتوح.' };
    try { return { ok: true, result: require('./takeoff').summarize(r) }; } catch (e) { return { ok: false, error: `ما عرفتش أقرا الرسمة: ${e.message}` }; }
  },
  lisp: (code) => {
    const c = stripLisp(String(code || ''));
    if (!c) return Promise.resolve({ ok: false, error: 'الكود فاضي' });
    if (!parensOk(c)) return Promise.resolve({ ok: false, error: 'الأقواس مش مقفولة صح في كود الليسب' });
    return ps('lisp', { code: c });
  },
  shot: (zoom) => ps('shot', { zoom, timeoutSec: 40 }),
  // البلان: الكود اتولّد من JSON في plan.js، بيتحفظ في ملف ويتعمله load (مش كود حر من كريم)
  plan: (lspFile) => ps('lisp', { code: `(load ${JSON.stringify(lspFile.replace(/\\/g, '/'))}) (ibk:plan-build)`, timeoutSec: 300 }),
  // مقاسات بلوكات dwg: إدخال مؤقت عند 0,0 ← GetBoundingBox ← مسح
  bboxes: async (files) => {
    const one = (f) => `(progn (setq o (vl-catch-all-apply (quote vla-InsertBlock) (list ms (vlax-3d-point 0 0 0) ${JSON.stringify(f.replace(/\\/g, '/'))} 1.0 1.0 1.0 0.0))) (if (vl-catch-all-error-p o) (list "ERR") (progn (vla-GetBoundingBox o (quote mn) (quote mx)) (setq r (list (vlax-safearray->list mn) (vlax-safearray->list mx))) (setq nm (vla-get-Name o)) (vla-Delete o) (vl-catch-all-apply (quote vla-Delete) (list (vla-Item (vla-get-Blocks doc) nm))) r)))`;
    const code = `(setq doc (vla-get-ActiveDocument (vlax-get-acad-object)) ms (vla-get-ModelSpace doc)) (list (getvar "INSUNITS") ${files.map(one).join(' ')})`;
    const r = await ps('lisp', { code, timeoutSec: 60 + files.length * 10 });
    if (!r.ok) return r;
    const toks = String(r.result).match(/"ERR"|-?\d+(?:\.\d+)?(?:[eE][-+]?\d+)?/g) || [];
    const units = +toks.shift();
    const out = [];
    for (const f of files) {
      if (toks[0] === '"ERR"') { toks.shift(); out.push({ file: f, ok: false }); continue; }
      const v = toks.splice(0, 6).map(Number);
      out.push({ file: f, ok: v.length === 6, min: [v[0], v[1], v[2]], max: [v[3], v[4], v[5]] });
    }
    return { ok: true, units, result: out };
  },
  captest: () => ps('captest', { timeoutSec: 60 }),
};

// ===== السكتش اب =====
function skpAlive() {
  try {
    const a = JSON.parse(fs.readFileSync(path.join(SKP_DIR, 'alive.json'), 'utf8'));
    return Date.now() - a.at < 8000 ? a : null;
  } catch { return null; }
}

async function skpJob(job, timeoutSec = 120) {
  if (!skpAlive()) return { ok: false, error: 'السكتش اب مش مفتوح، أو إضافة مكتب ابتكار مش متسطبة فيه (من تاب كريم دوس "ركّب إضافة السكتش اب" وافتح السكتش اب من جديد).' };
  const id = stamp();
  const inDir = path.join(SKP_DIR, 'in');
  const outFile = path.join(SKP_DIR, 'out', `${id}.json`);
  fs.mkdirSync(inDir, { recursive: true });
  const tmp = path.join(inDir, `${id}.tmp`);
  fs.writeFileSync(tmp, JSON.stringify({ id, ...job }), 'utf8');
  fs.renameSync(tmp, path.join(inDir, `${id}.json`));
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutSec * 1000) {
    if (fs.existsSync(outFile)) {
      await sleep(50);
      const r = JSON.parse(fs.readFileSync(outFile, 'utf8'));
      fs.rm(outFile, { force: true }, () => {});
      return r;
    }
    await sleep(150);
  }
  fs.rm(path.join(inDir, `${id}.json`), { force: true }, () => {});
  return { ok: false, error: 'السكتش اب ما ردش. ممكن يكون فيه شباك مفتوح مستني رد، أو الأمر تقيل.' };
}

const SKP_INFO = `
u = model.options['UnitsOptions']
units = %w[inch feet mm cm m][u['LengthUnit']] rescue '?'
cnt = Hash.new(0); ents.each { |e| cnt[e.typename] += 1 }
b = model.bounds
{ title: model.title, path: model.path, units: units, active: ents.size, types: cnt,
  bounds_mm: [b.width.to_mm.round, b.height.to_mm.round, b.depth.to_mm.round],
  tags: layers.map(&:name).first(80), materials: mats.map(&:name).first(80),
  components: defs.reject(&:group?).reject(&:image?).map { |d| [d.name, d.instances.size] }.first(80),
  selection: sel.size, scenes: model.pages.map(&:name).first(40) }`;

const skp = {
  status: async () => { const a = skpAlive(); return a ? { ok: true, open: true, version: a.version, title: a.title, path: a.path } : { ok: true, open: false }; },
  info: () => skpJob({ op: 'ruby', code: SKP_INFO, label: 'قراية الموديل' }),
  ruby: (code, label) => skpJob({ op: 'ruby', code: String(code || ''), label: label ? `كريم: ${label}` : 'كريم - مكتب ابتكار' }),
  shot: (zoom, view) => skpJob({ op: 'shot', zoom: !!zoom, view, maxW: 1400, path: path.join(SHOTS, `skp-${stamp()}.png`) }, 60),
  plan: async (data) => {
    const r = await skpJob({ op: 'plan', data }, 300);
    if (r.ok && !String(r.result || '').startsWith('{')) return { ok: false, error: 'إضافة السكتش اب قديمة. اقفل السكتش اب وافتحه تاني علشان النسخة الجديدة تشتغل.' };
    return r.ok ? { ok: true, result: JSON.parse(r.result) } : r;
  },
  bbox: async (files) => {
    const r = await skpJob({ op: 'bbox', files }, 60 + files.length * 15);
    if (r.ok && !String(r.result || '').startsWith('[')) return { ok: false, error: 'إضافة السكتش اب قديمة. اقفل السكتش اب وافتحه تاني.' };
    return r.ok ? { ok: true, result: JSON.parse(r.result) } : r;
  },
};

// تركيب الإضافة في كل نسخ السكتش اب اللي على الجهاز
function installSketchup() {
  const base = path.join(process.env.APPDATA || os.homedir(), 'SketchUp');
  const src = path.join(__dirname, 'ibtkar_bridge.rb');
  const done = [];
  let vers = [];
  try { vers = fs.readdirSync(base).filter((d) => /^SketchUp 20\d\d$/.test(d)); } catch { /* no sketchup */ }
  for (const v of vers) {
    const plugins = path.join(base, v, 'SketchUp', 'Plugins');
    try {
      fs.mkdirSync(plugins, { recursive: true });
      fs.copyFileSync(src, path.join(plugins, 'ibtkar_bridge.rb'));
      done.push(v.replace('SketchUp ', ''));
    } catch { /* ignore */ }
  }
  fs.mkdirSync(path.join(SKP_DIR, 'in'), { recursive: true });
  fs.mkdirSync(path.join(SKP_DIR, 'out'), { recursive: true });
  return { ok: done.length > 0, versions: done, error: done.length ? '' : 'مش لاقي السكتش اب على الجهاز ده (لازم يكون اتفتح مرة واحدة على الأقل).' };
}

// لو الإضافة متركبة ونسختها قديمة نحدّثها لوحدها (تشتغل لما السكتش اب يتفتح تاني)
function refreshSketchup() {
  const base = path.join(process.env.APPDATA || os.homedir(), 'SketchUp');
  const src = fs.readFileSync(path.join(__dirname, 'ibtkar_bridge.rb'));
  let n = 0;
  try {
    for (const d of fs.readdirSync(base)) {
      const f = path.join(base, d, 'SketchUp', 'Plugins', 'ibtkar_bridge.rb');
      try { if (fs.existsSync(f) && !fs.readFileSync(f).equals(src)) { fs.copyFileSync(path.join(__dirname, 'ibtkar_bridge.rb'), f); n++; } } catch { /* ignore */ }
    }
  } catch { /* no sketchup */ }
  return n;
}

function skpInstalled() {
  const base = path.join(process.env.APPDATA || os.homedir(), 'SketchUp');
  try { return fs.readdirSync(base).filter((d) => fs.existsSync(path.join(base, d, 'SketchUp', 'Plugins', 'ibtkar_bridge.rb'))).map((d) => d.replace('SketchUp ', '')); } catch { return []; }
}

module.exports = { acad, skp, installSketchup, refreshSketchup, skpInstalled, stripLisp, parensOk, SHOTS, SKP_DIR };
```

**`src/cad/autocad.ps1`**

```powershell
# وصلة كريم بالأوتوكاد المفتوح (COM). بيتنادى من bridge.js.
# Op: status | info | takeoff | lisp | shot
param(
  [string]$Op = 'status',
  [string]$InFile = '',
  [string]$OutFile = '',
  [int]$MaxW = 1400,
  [int]$Zoom = 0,
  [int]$TimeoutSec = 120
)
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [Text.Encoding]::UTF8

function Say($o) { [Console]::Out.Write(($o | ConvertTo-Json -Depth 6 -Compress)) }

function Get-Acad {
  foreach ($id in @('AutoCAD.Application')) {
    try { return [Runtime.InteropServices.Marshal]::GetActiveObject($id) } catch { }
  }
  return $null
}

# الأوتوكاد بيرفض الطلبات وهو مشغول بأمر؛ نستنى شوية ونجرب تاني
function Retry([scriptblock]$Block) {
  for ($i = 0; $i -lt 60; $i++) {
    try { return (& $Block) }
    catch {
      $m = "$($_.Exception.Message) $($_.Exception.InnerException)"
      if ($m -match 'rejected|busy|RPC_E_|0x80010001|0x8001010A') { Start-Sleep -Milliseconds 250 } else { throw }
    }
  }
  throw 'BUSY'
}

function Load-Capture {
  Add-Type -ReferencedAssemblies System.Drawing -TypeDefinition @"
using System; using System.Runtime.InteropServices; using System.Drawing;
public class IbkWin {
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out RECT r);
  [DllImport("user32.dll")] public static extern bool PrintWindow(IntPtr h, IntPtr hdc, uint f);
  [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr h);
  [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h, int c);
  [StructLayout(LayoutKind.Sequential)] public struct RECT { public int L, T, R, B; }
  public static Bitmap Capture(IntPtr h) {
  if (IsIconic(h)) { ShowWindow(h, 9); System.Threading.Thread.Sleep(700); }
  RECT r; GetWindowRect(h, out r);
  int w = Math.Max(1, r.R - r.L), hh = Math.Max(1, r.B - r.T);
  Bitmap bmp = new Bitmap(w, hh);
  using (Graphics g = Graphics.FromImage(bmp)) { IntPtr dc = g.GetHdc(); PrintWindow(h, dc, 2); g.ReleaseHdc(dc); }
  return bmp;
  }
}
"@
}

try {
  if ($Op -eq 'captest') { Load-Capture; $b = New-Object System.Drawing.Bitmap(8, 8); $b.Save($OutFile, [System.Drawing.Imaging.ImageFormat]::Png); $b.Dispose(); Say @{ ok = $true; captest = $true }; exit 0 }
  $acad = Get-Acad
  if ($null -eq $acad) { Say @{ ok = $true; open = $false }; exit 0 }

  if ($Op -eq 'status') {
    $docs = Retry { $r = @(); foreach ($d in $acad.Documents) { $r += [string]$d.Name }; , $r }
    $doc = Retry { $acad.ActiveDocument }
    Say @{ ok = $true; open = $true; version = [string](Retry { $acad.Version }); product = [string](Retry { $acad.Name }); docs = $docs; active = [string]$doc.Name; path = [string]$doc.FullName; saved = [bool]$doc.Saved }
    exit 0
  }

  $doc = Retry { $acad.ActiveDocument }
  if ($null -eq $doc) { throw 'مفيش رسمة مفتوحة في الأوتوكاد.' }

  if ($Op -eq 'info') {
    $layers = @()
    foreach ($l in $doc.Layers) { $layers += @{ name = [string]$l.Name; on = [bool]$l.LayerOn; frozen = [bool]$l.Freeze; color = [int]$l.Color } }
    $counts = @{}
    $ms = $doc.ModelSpace
    $n = [int]$ms.Count
    $lim = [Math]::Min($n, 4000)
    for ($i = 0; $i -lt $lim; $i++) { $t = [string]$ms.Item($i).ObjectName; if ($counts.ContainsKey($t)) { $counts[$t]++ } else { $counts[$t] = 1 } }
    $blocks = @()
    foreach ($b in $doc.Blocks) { $bn = [string]$b.Name; if (-not $bn.StartsWith('*')) { $blocks += $bn } }
    $mn = $doc.GetVariable('EXTMIN'); $mx = $doc.GetVariable('EXTMAX')
    Say @{
      ok = $true; file = [string]$doc.FullName; name = [string]$doc.Name
      units = [int]$doc.GetVariable('INSUNITS'); clayer = [string]$doc.GetVariable('CLAYER')
      extmin = @($mn[0], $mn[1]); extmax = @($mx[0], $mx[1])
      entities = $n; sampled = $lim; types = $counts
      layers = $layers; blocks = ($blocks | Select-Object -First 200)
      layouts = @($doc.Layouts | ForEach-Object { [string]$_.Name })
    }
    exit 0
  }

  if ($Op -eq 'takeoff') {
    # قراية كل عناصر الرسمة (قراية بس) علشان كريم يطلع منها الكميات
    $ms = $doc.ModelSpace
    $n = [int](Retry { $ms.Count })
    $lim = [Math]::Min($n, 20000)
    $ents = New-Object System.Collections.ArrayList
    $R = { param($v) [math]::Round([double]$v, 1) }
    for ($i = 0; $i -lt $lim; $i++) {
      try {
        $e = Retry { $ms.Item($i) }
        $t = [string]$e.ObjectName; $L = [string]$e.Layer
        if ($t -eq 'AcDbPolyline' -or $t -eq 'AcDb2dPolyline') {
          $closed = [bool]$e.Closed
          $pts = @()
          if ($closed) {
            $c = @($e.Coordinates); $st = if ($t -eq 'AcDbPolyline') { 2 } else { 3 }
            for ($k = 0; $k -lt $c.Count -and $pts.Count -lt 300; $k += $st) { $pts += , @((& $R $c[$k]), (& $R $c[$k + 1])) }
          }
          $a = 0; if ($closed) { $a = & $R $e.Area }
          [void]$ents.Add(@{ t = 'pl'; l = $L; c = $closed; len = (& $R $e.Length); a = $a; p = $pts })
        } elseif ($t -eq 'AcDbLine') {
          [void]$ents.Add(@{ t = 'ln'; l = $L; len = (& $R $e.Length) })
        } elseif ($t -eq 'AcDbArc') {
          [void]$ents.Add(@{ t = 'ln'; l = $L; len = (& $R $e.ArcLength) })
        } elseif ($t -eq 'AcDbCircle') {
          [void]$ents.Add(@{ t = 'ci'; l = $L; a = (& $R $e.Area); r = (& $R $e.Radius) })
        } elseif ($t -eq 'AcDbText' -or $t -eq 'AcDbMText') {
          $ip = @($e.InsertionPoint)
          [void]$ents.Add(@{ t = 'tx'; l = $L; s = [string]$e.TextString; x = (& $R $ip[0]); y = (& $R $ip[1]) })
        } elseif ($t -eq 'AcDbBlockReference') {
          $ip = @($e.InsertionPoint)
          $nm = [string]$e.Name; try { $nm = [string]$e.EffectiveName } catch { }
          $at = @{}; if ($e.HasAttributes) { foreach ($q in @($e.GetAttributes())) { $at[[string]$q.TagString] = [string]$q.TextString } }
          $dy = @{}; try { if ($e.IsDynamicBlock) { foreach ($q in @($e.GetDynamicBlockProperties())) { $v = $q.Value; if ($v -is [double] -or $v -is [int] -or $v -is [string]) { $dy[[string]$q.PropertyName] = $v } } } } catch { }
          [void]$ents.Add(@{ t = 'bk'; l = $L; n = $nm; x = (& $R $ip[0]); y = (& $R $ip[1]); sx = [math]::Round([double]$e.XScaleFactor, 3); sy = [math]::Round([double]$e.YScaleFactor, 3); at = $at; dy = $dy })
        } elseif ($t -eq 'AcDbHatch') {
          $a = 0; try { $a = & $R $e.Area } catch { }
          [void]$ents.Add(@{ t = 'ha'; l = $L; a = $a })
        } elseif ($t -like 'AcDb*Dimension') {
          [void]$ents.Add(@{ t = 'dm'; l = $L; m = (& $R $e.Measurement); s = [string]$e.TextOverride })
        }
      } catch { }
    }
    Say @{ ok = $true; file = [string]$doc.Name; units = [int]$doc.GetVariable('INSUNITS'); total = $n; scanned = $lim; ents = $ents }
    exit 0
  }

  if ($Op -eq 'lisp') {
    $code = [IO.File]::ReadAllText($InFile, [Text.Encoding]::UTF8)
    if (Test-Path $OutFile) { Remove-Item $OutFile -Force }
    $rf = $OutFile.Replace('\', '/')
    # كل طلب = خطوة Undo واحدة، والنتيجة بتتكتب في ملف علشان نرجعها لكريم
    $wrap = "(progn (vl-load-com) (setq *ibk-echo* (getvar `"CMDECHO`")) (setvar `"CMDECHO`" 0) (command `"_.UNDO`" `"_BE`") " +
      "(setq *ibk-r* (vl-catch-all-apply (function (lambda () $code)))) " +
      "(repeat 4 (if (> (getvar `"CMDACTIVE`") 0) (command `"`"))) (command `"_.UNDO`" `"_E`") (setvar `"CMDECHO`" *ibk-echo*) " +
      "(setq *ibk-f* (open `"$rf`" `"w`")) " +
      "(if (vl-catch-all-error-p *ibk-r*) (princ (strcat `"ERROR: `" (vl-catch-all-error-message *ibk-r*)) *ibk-f*) (prin1 *ibk-r* *ibk-f*)) " +
      "(close *ibk-f*) (princ))"
    Retry { $doc.SendCommand($wrap + "`r") } | Out-Null
    $t0 = Get-Date
    while (-not (Test-Path $OutFile)) {
      if (((Get-Date) - $t0).TotalSeconds -gt $TimeoutSec) { throw 'الأوتوكاد ما ردش. ممكن يكون فيه شباك مفتوح مستني رد، أو الأمر لسه شغال.' }
      Start-Sleep -Milliseconds 150
    }
    Start-Sleep -Milliseconds 100
    $res = [IO.File]::ReadAllText($OutFile, [Text.Encoding]::Default)
    if ($res.StartsWith('ERROR: ')) { Say @{ ok = $false; error = $res.Substring(7) } } else { Say @{ ok = $true; result = $res } }
    exit 0
  }

  if ($Op -eq 'shot') {
    if ($Zoom -eq 1) { Retry { $acad.ZoomExtents() } | Out-Null; Start-Sleep -Milliseconds 500 }
    Load-Capture
    $hwnd = [IntPtr][long](Retry { $acad.HWND })
    $bmp = [IbkWin]::Capture($hwnd)
    if ($bmp.Width -gt $MaxW) {
      $h2 = [int]($bmp.Height * $MaxW / $bmp.Width)
      $small = New-Object System.Drawing.Bitmap($bmp, $MaxW, $h2)
      $bmp.Dispose(); $bmp = $small
    }
    $bmp.Save($OutFile, [System.Drawing.Imaging.ImageFormat]::Png)
    Say @{ ok = $true; path = $OutFile; w = $bmp.Width; h = $bmp.Height }
    $bmp.Dispose()
    exit 0
  }

  throw "Op غلط: $Op"
}
catch {
  $m = [string]$_.Exception.Message
  if ($m -eq 'BUSY') { $m = 'الأوتوكاد مشغول (فيه أمر شغال أو شباك مفتوح). دوس Esc في الأوتوكاد وجرب تاني.' }
  Say @{ ok = $false; error = $m }
  exit 0
}
```

**`src/cad/ibtkar_bridge.rb`**

```ruby
# encoding: UTF-8
# إضافة مكتب ابتكار للسكتش اب: بتخلي كريم (من برنامج مكتب ابتكار) يشتغل على الموديل المفتوح.
# بتقرا طلبات من فولدر، تنفذها كخطوة Undo واحدة، وتكتب النتيجة. مفيش نت ولا بورت مفتوح.
require 'sketchup.rb'
require 'json'
require 'fileutils'
require 'stringio'

module IbtkarBridge
  VERSION = '2'.freeze
  DIR = (ENV['IBTKAR_SKP_DIR'] || File.join(ENV['APPDATA'] || Dir.home, 'Ibtkar Office', 'sketchup-bridge')).freeze
  IN_DIR = File.join(DIR, 'in')
  OUT_DIR = File.join(DIR, 'out')

  @busy = false
  @hb = 0

  def self.start
    FileUtils.mkdir_p(IN_DIR)
    FileUtils.mkdir_p(OUT_DIR)
    @timer ||= UI.start_timer(0.4, true) { tick }
  end

  def self.utf8(s)
    s.to_s.dup.force_encoding('UTF-8').scrub('?')
  end

  def self.heartbeat
    m = Sketchup.active_model
    data = { at: (Time.now.to_f * 1000).to_i, bridge: VERSION, version: Sketchup.version.to_s,
             title: m ? utf8(m.title) : '', path: m ? utf8(m.path) : '' }
    File.write(File.join(DIR, 'alive.json'), JSON.generate(data))
  rescue StandardError
    nil
  end

  def self.tick
    return if @busy
    @busy = true
    begin
      now = Time.now.to_f
      if now - @hb > 2
        heartbeat
        @hb = now
      end
      Dir.glob(File.join(IN_DIR, '*.json')).sort.each do |f|
        job = begin
          JSON.parse(File.read(f, encoding: 'UTF-8'))
        rescue StandardError
          nil
        end
        File.delete(f) rescue nil
        next unless job && job['id']
        res = run(job)
        tmp = File.join(OUT_DIR, "#{job['id']}.tmp")
        File.write(tmp, JSON.generate(res))
        File.rename(tmp, File.join(OUT_DIR, "#{job['id']}.json"))
      end
    rescue StandardError
      nil
    ensure
      @busy = false
    end
  end

  # المتغيرات اللي كريم يقدر يستخدمها في الكود على طول
  def self.scope(model)
    ents = model.active_entities
    sel = model.selection
    mats = model.materials
    defs = model.definitions
    layers = model.layers
    view = model.active_view
    binding
  end

  def self.show(v)
    return v if v.is_a?(String)
    return JSON.generate(v) if v.is_a?(Hash) || v.is_a?(Array)
    v.inspect
  rescue StandardError
    v.inspect
  end

  # ===== رسم البلان بدوال ثابتة (مفيش كود حر) =====
  PLAN_NAME = 'IBK Plan'.freeze

  def self.tag(model, name)
    model.layers[name] || model.layers.add(name)
  end

  def self.pt(q, z = 0)
    Geom::Point3d.new(q[0].to_f.mm, q[1].to_f.mm, z.to_f.mm)
  end

  def self.box(ents, pts, z0, z1)
    face = ents.add_face(pts.map { |q| pt(q, z0) })
    return nil unless face
    face.reverse! if face.normal.z < 0
    face.pushpull((z1.to_f - z0.to_f).mm)
    face
  end

  def self.build_plan(model, d)
    old = model.entities.grep(Sketchup::Group).select { |g| g.name == PLAN_NAME }
    model.entities.erase_entities(old) unless old.empty?
    g = model.entities.add_group
    g.name = PLAN_NAME
    walls = 0
    (d['boxes'] || []).each do |b|
      sub = g.entities.add_group
      sub.layer = tag(model, b['tag'] || 'IBK-WALL')
      box(sub.entities, b['pts'], b['z0'], b['z1'])
      if b['glass']
        m = model.materials['IBK Glass'] || model.materials.add('IBK Glass')
        m.color = Sketchup::Color.new(150, 200, 240); m.alpha = 0.35
        sub.material = m
      end
      walls += 1
    end
    floors = 0
    (d['floors'] || []).each do |f|
      sub = g.entities.add_group
      sub.name = f['name'].to_s
      sub.layer = tag(model, 'IBK-FLOOR')
      face = sub.entities.add_face(f['pts'].map { |q| pt(q, 0) })
      face.reverse! if face && face.normal.z < 0
      floors += 1
    end
    placed = 0
    missing = []
    cache = {}
    (d['assets'] || []).each do |a|
      path = a['file'].to_s
      unless File.exist?(path)
        missing << a['id']
        next
      end
      cache[path] ||= model.definitions.load(path)
      t = Geom::Transformation.translation(pt([a['x'], a['y']])) *
          Geom::Transformation.rotation(ORIGIN, Z_AXIS, a['rotation'].to_f.degrees) *
          Geom::Transformation.scaling(a['scale'].to_f.zero? ? 1 : a['scale'].to_f)
      inst = g.entities.add_instance(cache[path], t)
      inst.name = a['id'].to_s
      inst.layer = tag(model, 'IBK-FURN')
      placed += 1
    end
    { walls: walls, floors: floors, assets: placed, missing: missing }
  end

  def self.bbox(model, files)
    res = files.map do |f|
      begin
        before = model.definitions.to_a
        dfn = model.definitions.load(f)
        b = dfn.bounds
        r = { file: f, ok: true, min: [b.min.x.to_mm, b.min.y.to_mm, b.min.z.to_mm].map { |v| v.round(1) }, max: [b.max.x.to_mm, b.max.y.to_mm, b.max.z.to_mm].map { |v| v.round(1) } }
        model.definitions.remove(dfn) if !before.include?(dfn) && dfn.instances.empty? && model.definitions.respond_to?(:remove)
        r
      rescue StandardError => e
        { file: f, ok: false, error: utf8(e.message) }
      end
    end
    { ok: true, result: JSON.generate(res) }
  end

  def self.set_view(model, v)
    cam = model.active_view.camera
    if v == 'top'
      cam.set(Geom::Point3d.new(0, 0, 1000.m), ORIGIN, Y_AXIS)
      cam.perspective = false
    else
      cam.set(Geom::Point3d.new(-30.m, -40.m, 30.m), ORIGIN, Z_AXIS)
      cam.perspective = true
    end
  end

  def self.run(job)
    model = Sketchup.active_model
    return { ok: false, error: 'مفيش موديل مفتوح في السكتش اب.' } unless model
    out = StringIO.new
    old = $stdout
    begin
      if job['op'] == 'shot'
        view = model.active_view
        set_view(model, job['view']) if job['view']
        view.zoom_extents if job['zoom'] || job['view']
        w = [view.vpwidth, (job['maxW'] || 1400).to_i].min
        h = (view.vpheight * w.to_f / view.vpwidth).round
        ok = view.write_image(filename: job['path'], width: w, height: h, antialias: true, transparent: false)
        return { ok: ok ? true : false, path: job['path'], w: w, h: h }
      end
      return bbox(model, job['files'] || []) if job['op'] == 'bbox'
      if job['op'] == 'plan'
        model.start_operation('كريم: رسم البلان', true)
        begin
          r = build_plan(model, job['data'] || {})
          model.commit_operation
          return { ok: true, result: JSON.generate(r) }
        rescue Exception => e # rubocop:disable Lint/RescueException
          model.abort_operation
          raise e
        end
      end
      $stdout = out
      model.start_operation(job['label'] || 'كريم - مكتب ابتكار', true)
      begin
        result = eval(job['code'].to_s, scope(model), 'kareem', 1)
        model.commit_operation
      rescue Exception => e # rubocop:disable Lint/RescueException
        model.abort_operation
        raise e
      end
      { ok: true, result: utf8(show(result))[0, 20_000], output: utf8(out.string)[0, 20_000] }
    rescue Exception => e # rubocop:disable Lint/RescueException
      { ok: false, error: utf8("#{e.class}: #{e.message}"), at: (e.backtrace || []).first(3).map { |x| utf8(x) }, output: utf8(out.string)[0, 5000] }
    ensure
      $stdout = old
    end
  end
end

unless file_loaded?(__FILE__)
  IbtkarBridge.start
  file_loaded(__FILE__)
end
```

### 5.7 Exact code — quantity take-off and app detection

**`src/cad/takeoff.js`**

```js
// بيحوّل عناصر لوحة الأوتوكاد (من autocad.ps1 -Op takeoff) لجداول الكميات اللي كريم محتاجها:
// الأماكن (مساحة/محيط/اسم)، الحوائط، الفتحات، الأسقف، والليرات.
const UNIT_M = { 0: 0.001, 1: 0.0254, 2: 0.3048, 4: 0.001, 5: 0.01, 6: 1, 14: 0.1 };

const RX = {
  room: /room|space|area|zone|غرف|فراغ|مساح|أماكن|اماكن|ibk-room/i,
  wall: /wall|حوائط|حائط|حيط|مباني|ibk-wall/i,
  win: /win|wndw|glaz|alum|شباك|شبابيك|ألومنيوم|الومنيوم|ألوميتال|ibk-win/i,
  door: /door|dr\b|باب|ابواب|أبواب|ibk-door/i,
  ceil: /ceil|clg|gyps|سقف|أسقف|اسقف|جبس|ibk-ceil/i,
};
const ROOM_TYPES = [
  ['حمام', /حمام|toilet|wc|bath|تواليت/i],
  ['مطبخ', /مطبخ|kitchen/i],
  ['غسيل', /غسيل|laundry/i],
  ['ريسبشن', /ريسبشن|استقبال|صالة|صالون|reception|living|salon|lounge/i],
  ['طرقة', /طرقة|ممر|corridor|hall|lobby|مدخل/i],
  ['بلكونة', /بلكون|تراس|balcon|terrace/i],
  ['أوضة', /أوضة|اوضة|غرفة|نوم|أطفال|اطفال|ماستر|room|bed|master|office|مكتب/i],
];

const cleanText = (s) => String(s || '')
  .replace(/\\P/g, ' ').replace(/\\[A-Za-z][^;\\{}]*;/g, '').replace(/[{}]/g, '')
  .replace(/%%[cdpCDP]/g, '').replace(/\s+/g, ' ').trim();

function inside([x, y], poly) {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i]; const [xj, yj] = poly[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi || 1e-9) + xi) c = !c;
  }
  return c;
}

// "120x150" أو "120*150" أو "W1 1.20×1.50"
function sizeFrom(s) {
  const m = /(\d+(?:\.\d+)?)\s*[x×*X]\s*(\d+(?:\.\d+)?)/.exec(String(s || ''));
  if (!m) return null;
  let w = Number(m[1]); let h = Number(m[2]);
  if (w < 10 && h < 10) { w *= 100; h *= 100; } // متر → سم
  return { w: Math.round(w), h: Math.round(h) };
}

function summarize(raw) {
  const k = UNIT_M[raw.units] ?? 0.001;
  const k2 = k * k;
  const ents = raw.ents || [];
  const r2 = (x) => Math.round(x * 100) / 100;

  // ملخص الليرات
  const layers = {};
  for (const e of ents) {
    const L = layers[e.l] || (layers[e.l] = { n: 0, len_m: 0, closed_area_m2: 0 });
    L.n++;
    if (e.len) L.len_m += e.len * k;
    if (e.t === 'pl' && e.c) L.closed_area_m2 += (e.a || 0) * k2;
  }
  for (const L of Object.values(layers)) { L.len_m = r2(L.len_m); L.closed_area_m2 = r2(L.closed_area_m2); }

  const texts = ents.filter((e) => e.t === 'tx').map((e) => ({ ...e, s: cleanText(e.s) })).filter((e) => e.s);
  const closed = ents.filter((e) => e.t === 'pl' && e.c && e.p?.length >= 3);

  // الأماكن: البوليلاين المقفولة على ليرات الأماكن، ولو مفيش ليرة كده ناخد أي شكل مقفول معقول المساحة
  let roomPolys = closed.filter((e) => RX.room.test(e.l));
  const guessed = !roomPolys.length;
  if (guessed) roomPolys = closed.filter((e) => !RX.wall.test(e.l) && !RX.win.test(e.l) && !RX.door.test(e.l) && !RX.ceil.test(e.l) && e.a * k2 >= 1.5 && e.a * k2 <= 400);
  roomPolys = roomPolys.slice().sort((a, b) => a.a - b.a);
  const rooms = roomPolys.map((e) => ({ e, names: [] }));
  for (const t of texts) {
    if (/^\d+(\.\d+)?$/.test(t.s) || t.s.length > 40) continue;
    const hit = rooms.find((r) => inside([t.x, t.y], r.e.p)); // أصغر مكان فيه الكلام
    if (hit) hit.names.push(t.s);
  }
  const roomRows = rooms.map((r, i) => {
    const name = r.names.find((s) => ROOM_TYPES.some(([, rx]) => rx.test(s))) || r.names[0] || `مكان ${i + 1}`;
    const type = (ROOM_TYPES.find(([, rx]) => rx.test(name)) || ['غير معروف'])[0];
    return { name, type, area_m2: r2(r.e.a * k2), perimeter_m: r2(r.e.len * k), layer: r.e.l, labels: r.names.slice(0, 4) };
  });

  // الحوائط
  const wallEnts = ents.filter((e) => RX.wall.test(e.l) && e.len);
  const wallLen = wallEnts.reduce((s, e) => s + e.len * k, 0);

  // الفتحات: بلوكات على ليرات الشبابيك/الأبواب أو بأسماء كده، والمقاس من الخصائص أو الكلام اللي جنبها
  const openings = [];
  for (const b of ents.filter((e) => e.t === 'bk')) {
    const isWin = RX.win.test(b.l) || RX.win.test(b.n);
    const isDoor = !isWin && (RX.door.test(b.l) || RX.door.test(b.n));
    if (!isWin && !isDoor) continue;
    const dy = b.dy || {}; const at = b.at || {};
    const num = (o, rx) => { const key = Object.keys(o).find((x) => rx.test(x)); const v = key ? Number(o[key]) : NaN; return isFinite(v) ? v : null; };
    let w = num(dy, /width|عرض|^w$|length/i) ?? num(at, /width|عرض|^w$/i);
    let h = num(dy, /height|ارتفاع|^h$/i) ?? num(at, /height|ارتفاع|^h$/i);
    const fromTxt = sizeFrom(Object.values(at).join(' ')) || sizeFrom(b.n);
    if (w != null) w = Math.round(w * k * 100); // سم
    if (h != null) h = Math.round(h * k * 100);
    if (fromTxt) { w = w || fromTxt.w; h = h || fromTxt.h; }
    openings.push({ kind: isWin ? 'شباك' : 'باب', block: b.n, layer: b.l, width_cm: w, height_cm: h, tag: at.TAG || at.MARK || at.NO || '', scale: b.sx !== 1 || b.sy !== 1 ? [b.sx, b.sy] : undefined });
  }
  // كلام فيه مقاسات على ليرات الفتحات (زي W1 120x150) لو مفيش بلوكات
  const sizeTexts = texts.filter((t) => (RX.win.test(t.l) || RX.door.test(t.l) || /^[WDشب]\d/i.test(t.s)) && sizeFrom(t.s))
    .map((t) => ({ kind: RX.door.test(t.l) || /^D|^ب/i.test(t.s) ? 'باب' : 'شباك', text: t.s, ...sizeFrom(t.s) }));

  // الأسقف
  const ceil = ents.filter((e) => RX.ceil.test(e.l));
  const ceilAreas = ceil.filter((e) => e.t === 'pl' && e.c).map((e) => {
    const room = rooms.find((r) => e.p?.[0] && inside(e.p[0], r.e.p));
    return { area_m2: r2(e.a * k2), room: room ? (room.names[0] || '') : '' };
  });
  const ceilLines = r2(ceil.filter((e) => e.len && !(e.t === 'pl' && e.c)).reduce((s, e) => s + e.len * k, 0));

  // تجميع الفتحات حسب المقاس
  const group = {};
  for (const o of openings) { const key = `${o.kind} ${o.width_cm ?? '?'}×${o.height_cm ?? '?'}`; group[key] = (group[key] || 0) + 1; }

  return {
    file: raw.file,
    units: { insunits: raw.units, meter_per_unit: k, note: raw.units === 0 ? 'الرسمة من غير وحدات (INSUNITS=0)، افترضت مم. اتأكد من مقاس معروف.' : '' },
    scanned: `${raw.scanned}/${raw.total}`,
    rooms: roomRows,
    rooms_note: guessed ? 'مفيش ليرة أماكن واضحة، فخمنت الأماكن من الأشكال المقفولة. راجع الأسماء والمساحات.' : '',
    rooms_total_m2: r2(roomRows.reduce((s, r) => s + r.area_m2, 0)),
    walls: { layers: [...new Set(wallEnts.map((e) => e.l))], total_line_length_m: r2(wallLen), note: 'لو الحوائط مرسومة بخطين يبقى طول الحوائط الفعلي تقريبًا النص.' },
    openings_by_size: group,
    openings: openings.slice(0, 200),
    opening_texts: sizeTexts.slice(0, 100),
    ceilings: { areas: ceilAreas.slice(0, 100), total_area_m2: r2(ceilAreas.reduce((s, c) => s + c.area_m2, 0)), lines_m: ceilLines },
    dimensions: ents.filter((e) => e.t === 'dm').length,
    layers,
  };
}

module.exports = { summarize, sizeFrom, inside, cleanText };
```

**`src/pcapps.js`**

```js
// البرامج اللي على الكمبيوتر (أوتوكاد، سكتش اب): نعرف هي مفتوحة ولا لأ، ونفتحها أو نجيبها قدام من جوه المكتب.
const { spawn, execFile } = require('child_process');
const fs = require('fs');
const path = require('path');

const PF = [process.env.ProgramFiles || 'C:\\Program Files', process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)'];

// بندوّر على أحدث نسخة متسطبة
function findExe(parent, dirRx, exe) {
  const hits = [];
  for (const base of PF) {
    const root = path.join(base, parent);
    let dirs = [];
    try { dirs = fs.readdirSync(root); } catch { continue; }
    for (const d of dirs) {
      if (!dirRx.test(d)) continue;
      const p = path.join(root, d, exe);
      if (fs.existsSync(p)) hits.push(p);
    }
  }
  return hits.sort().reverse()[0] || null;
}

const APPS = {
  acad: { image: 'acad.exe', proc: 'acad', find: () => findExe('Autodesk', /^AutoCAD/i, 'acad.exe') },
  skp: { image: 'SketchUp.exe', proc: 'SketchUp', find: () => findExe('SketchUp', /^SketchUp 20\d\d$/i, 'SketchUp.exe') },
};

const win = process.platform === 'win32';

// أسرع من الـ COM: بس بيقول البرنامج شغال ولا لأ
function running(id) {
  const a = APPS[id];
  if (!a || !win) return Promise.resolve(false);
  return new Promise((ok) => {
    execFile('tasklist', ['/FI', `IMAGENAME eq ${a.image}`, '/NH', '/FO', 'CSV'], { windowsHide: true, timeout: 8000 }, (err, out) => {
      ok(!err && String(out).toLowerCase().includes(a.image.toLowerCase()));
    });
  });
}

const FOCUS_PS = (proc) => `
$p = Get-Process -Name '${proc}' -ErrorAction SilentlyContinue | Where-Object { $_.MainWindowHandle -ne 0 } | Select-Object -First 1
if (-not $p) { 'none'; exit 0 }
Add-Type -Namespace W -Name U -MemberDefinition '[DllImport("user32.dll")] public static extern bool ShowWindowAsync(IntPtr h, int n); [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h); [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr h);'
if ([W.U]::IsIconic($p.MainWindowHandle)) { [W.U]::ShowWindowAsync($p.MainWindowHandle, 9) | Out-Null }
(New-Object -ComObject WScript.Shell).AppActivate($p.Id) | Out-Null
[W.U]::SetForegroundWindow($p.MainWindowHandle) | Out-Null
'focused'`;

// لو مفتوح نجيبه قدام، ولو مقفول نفتحه
function open(id) {
  const a = APPS[id];
  if (!a) return Promise.resolve({ ok: false, error: 'برنامج مش معروف' });
  if (!win) return Promise.resolve({ ok: false, error: 'ده بيشتغل على ويندوز بس.' });
  return new Promise((ok) => {
    execFile('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', FOCUS_PS(a.proc)], { windowsHide: true, timeout: 15000 }, (err, out) => {
      if (!err && /focused/.test(String(out))) { ok({ ok: true, action: 'focused' }); return; }
      const exe = a.find();
      if (!exe) { ok({ ok: false, error: id === 'acad' ? 'مش لاقي الأوتوكاد متسطب في Program Files.' : 'مش لاقي السكتش اب متسطب في Program Files.' }); return; }
      try {
        spawn(exe, [], { detached: true, stdio: 'ignore', cwd: path.dirname(exe) }).unref();
        ok({ ok: true, action: 'launched', exe });
      } catch (e) { ok({ ok: false, error: e.message }); }
    });
  });
}

module.exports = { running, open, APPS };
```

## 6. UI/UX & Current Features

### Main screen
- A full-window illustrated **office scene** (`assets/office.jpg`) with half-body character portraits placed at configured positions (draggable; positions saved). Busy characters show a status label ("typing…", "working on the computer").
- **Top bar**: update button (when a new version is ready), 📱 WhatsApp (opens the embedded WhatsApp Web window), ✉️ new WhatsApp message (pick employee + recipient + idea → she rewrites it in her tone → approve → send), 🏠 work board, 📅 calendar, 🪑 meeting room, 💬 Ibtkar group chat, 📁 company files, 🏗️ projects, 📇 suppliers, 🧮 BOQ calculator, 📋 tasks (with review count), 🗂️ Possy's report, ⚙️ settings. Daily spend indicator for the API engine.

### Character drawer (click a character)
- Tabs for real employees: **Chat**, **Tasks**, **Work rules**, **Skills & mood**, **Persona**. Extra tabs: Kareem → 🖥️ *On the computer* (CAD runs, step log with screenshots, attachments, block-library row) and 📐 *Drawing review*; Mohra → 🗓️ *Client groups* (weekly schedule per WhatsApp group) and 💬 *WhatsApp & follow-ups*; Sarah → 🎨 *Ideas & mood board*; Mahmoud → 💰 *App accounts*; Ziko → 📁 *Employee files*.
- Chat supports attachments (images, PDFs, Excel), 🎤 dictation, 📞 call mode with streaming spoken replies, 🔊 replay in the character's voice, live "steps" of tool use (reading, web search, BOQ, screenshots) and output files shown under the reply.

### Other screens
- **Work board**: "needs your approval" (WhatsApp drafts, posts, scheduled items with ⏰/📷 info), running, done.
- **Tasks**: create with speed picker (🐢 night / 🚶 / 🏃 / 🚀), approve, feedback, retry, run-now for queued tasks.
- **Calendar**: events (meeting, site visit, deadline, call, post) with reminders; employees can propose events.
- **Meeting room**: team or one-to-one meetings; minutes with decisions and tasks that become real tasks.
- **Projects**: stages, work plan per project (items, owner, status → tasks), photos, contact log, alerts.
- **BOQ calculator**: separate window (`renderer/boq/`), projects/calcs saved, quote PDF.
- **Supplier catalog (0.21)**: image cards by category, stars, notes, edit, natural-language search (text or mic) with reasons; Telegram `#مورد`.
- **Settings**: engine (subscription/API), Claude Code install/login/test, model & daily cap, Groq key + test + editable STT prompt, WhatsApp signatures per employee, default speed & night window, Telegram bots, CAD block-library folder, auto-start, notifications, voice replies.

### What already works well (verified)
- Headless Claude Code integration on the subscription with structured outputs, streaming, resumable sessions, friendly Arabic errors, retries and log files.
- Approval-gated WhatsApp workflow (drafts in the employee's tone, signature prefix, scheduling, Thursday summary).
- Groq STT: small webm clips, low latency shown to the user.
- Deterministic plan JSON → LISP/DXF/PNG/Ruby generation and checks (tested with fakes).
- Auto-update and one-link installer; CI self-tests for the CAD bridge, TTS and Claude install inside the packaged app.

## 7. Known Bottlenecks, Bugs & Limitations

### 7.1 Not yet verified on real hardware
1. AutoCAD COM + generated LISP + `vla-InsertBlock` with the owner's real `.dwg` blocks; SketchUp Ruby bridge with real `.skp` components; bounding-box measurement in both. All CAD tests so far used fakes/stubs.
2. WhatsApp Web automation (group search, image paste + caption) depends on WhatsApp's DOM; selectors are heuristic (`||`-separated fallbacks) and can break whenever WhatsApp changes its UI.
3. Groq with a real key and Egyptian-Arabic domain vocabulary; Telegram `#مورد` flow with real screenshots.

### 7.2 Hardcoded values
- Team lists: `REAL_TEAM = ['kiro','mohra','kareem']` (`agent.js`), `TG_BOTS` (`main.js`), `real` flags in `characters.js`. Sarah/Mahmoud/Mo have features (mood boards, accounts, catalog) but are not tool-using agents.
- Model names and prices in `MODELS`; speed presets hard-code the `sonnet` alias; voice chat hard-codes `--model sonnet`.
- Work hours 8–17, night window 1–7, Friday off, Thursday weekly report, scheduler checks every 60 s; follow-up rules ("after 2 days, then a week, max 3") live in prompt text.
- Firebase Realtime DB URL for the accounting app is hard-coded in `src/accounts.js` (`[REDACTED]`).
- Wall thickness defaults (250/120 mm), `MAX_BUILDS = 4`, timeouts (chat 6 min, tasks 20–30 min, CAD 40 min), `--max-turns` 60/80.
- Groq domain prompt default and `language: 'ar'` fixed.

### 7.3 Architecture / performance
- **Single JSON store** (`office-data.json`) holds chats, activity, tasks, outbox, etc.; the whole file is rewritten on each (debounced) save and loaded fully into memory. Will grow without bounds except a few `slice(-N)` caps; no migrations or schema versioning; no backups/rotation.
- **One Claude Code process per message**: every chat/structured call spawns a new CLI process and re-sends a large system prompt (persona + rules + notebooks + context lines). Startup latency (seconds) and token usage are high; prompt caching only applies on the API engine.
- `fs.*Sync` calls in the main process (store load, workspace seeding, snapshot of workspace before/after each agent run, file copies, CAD runtime copy) can block the UI thread on large folders.
- `renderer/app.js` is a 3,000-line single file with string-template `innerHTML` rendering and full re-renders; no component model or tests for the UI.
- Only one CAD job at a time (`cadJob` guard); night queue runs one task at a time.
- Scheduler jobs run inside the Electron main process; if the app is closed or the PC sleeps they are skipped (partially mitigated by "once per day" flags and catch-up windows).

### 7.4 Error handling gaps
- `scheduler` jobs swallow errors (`catch(() => {})` / `try { } catch { /* ignore */ }`) in several places; failures are only visible in the activity log, if at all.
- `wa:*` actions rely on WhatsApp being logged in and the window being ready; failures surface as generic messages.
- Telegram polling retries every 10 s forever on network errors; no backoff cap or alert.
- STT: no retry on transient Groq 5xx; no offline fallback (local Whisper was removed by design in 0.19).
- `JSON.parse` of CLI stream lines happens inside try/catch wrappers in `runCli`'s `onLine`, so malformed lines are silently ignored.

### 7.5 Stale / half-finished code
- `buildSystem()` still says WhatsApp/Facebook/Instagram/e-mail are "future phases" and that agents are "not connected to any real account", while WhatsApp is now integrated (WA_RULES contradict it for Kiro/Mohra).
- Kareem's `agentRules()` (chat mode) still describes the **old free-form drawing flow** (draw layers by hand, "each code = one Undo step"), while `cadWork()` uses the new JSON-plan flow. Chat-mode requests that are not caught by the routing regex may follow outdated instructions.
- `autocad_lisp` / `sketchup_ruby` tool definitions remain in `mcp-server.js` (filtered out, dead code).
- `scripts/test-voice.js` requires `../src/voice`, which no longer exists (local Whisper removed).
- A comment in `main.js` near `voice:transcribe` still mentions an Azure test.
- Supplier catalog (0.21) search sends up to 400 catalog lines to Claude per query; it needs an embedding/keyword pre-filter as the catalog grows. Duplicate detection is by phone/exact name only.
- Mahmoud's ibtkar-app financial analysis is "prep only" (read-only summary); approved roadmap items not yet built: supplier price sites + daily price DB, per-person calendar deadlines, BOQ quotes with material specs, Kiro posting schedule.

### 7.6 Security notes
- API keys (Claude API, Groq, Telegram tokens) are encrypted with `safeStorage` when available, otherwise stored in plain text in `office-data.json` (fallback).
- Local office API binds to `127.0.0.1` on a random port with a random per-run token; MCP servers get the token via environment variables written into a JSON config under `DATA/cad/` (readable by any local process of the same user).
- Agents run with `Write/Edit` and `WebFetch` inside their workspace; Claude Code permissions are restricted via `--allowedTools`, `--setting-sources project`, `--strict-mcp-config`, but there is no OS-level sandbox.
- The WhatsApp window loads remote content in an Electron `BrowserWindow`; page helpers are injected with `executeJavaScript`.

### 7.7 Suggested next steps (for the reviewer)
1. Real-PC validation of the CAD pipeline with the owner's block library and a real plan image; record failures into a regression set of plan JSONs.
2. Replace the monolithic JSON store with SQLite (or split files per domain) and add rotation/backups.
3. Keep long-lived Claude Code sessions (or the Agent SDK) per employee to cut per-message spawn time and prompt size; move static persona text to cached prompts.
4. Remove stale prompt text, dead tools and scripts listed in 7.5.
5. Add a lightweight UI framework or at least module split for `renderer/app.js`, and automated Playwright tests (the repo already uses `_electron` locally).
