# JARVIS — Your local personal assistant

JARVIS is a Windows personal assistant with natural conversation, offline voice, persistent memory, tasks, reminders, and controlled PC actions. The conversation is the main screen; PC analytics and the data-science tools are available separately.

## Start it

Double-click **Start-Jarvis.cmd**. It starts the native tray companion and opens **http://127.0.0.1:4317/#assistant**. The tray starts the backend and Ollama if needed. Node.js 24+ is required; npm and Python are not needed.

While the tray is running:

- **Ctrl + Space** opens JARVIS from other applications, unless that shortcut is already reserved.
- Double-click the tray icon to open the assistant.
- Reminder balloons can appear even when the browser is closed.
- Right-click the tray icon to open your tasks or quit. Quitting stops the backend only if that tray instance started it.

For development, run `node server.js` directly. This mode has in-browser reminders and a page-local shortcut; use the tray for background reminders and the OS-wide shortcut. There is no automatic Windows sign-in startup registration.

## Everyday requests

- “Help me plan an afternoon working on my game.”
- “Can you explain this error?” followed by the error text.
- “Remember that I use Unity for mobile games.”
- “What did we decide earlier?”
- “Add a task to fix the vehicle controller.”
- “What’s on my task list?”
- “I finished the vehicle controller task.”
- “Remind me in 20 minutes to take a break.”
- “Remind me to check the build tomorrow at 9 am.”
- “Open Google Chrome” or “Open Blender.”
- “Find FoamController.cs.”
- “Check Git status in my project.”

Reminders in chat use **Asia/Karachi** by default. Explicit relative reminder commands work even without the LLM. The task form’s date/time picker uses the browser’s local timezone. Reminders persist through restarts; overdue items remain on your list. Windows notification settings and Do Not Disturb can affect balloon visibility. Alerts require the tray or an active dashboard; this is not a Windows service that runs when the app is fully stopped.

## Voice

Click the microphone labelled **Talk to JARVIS** and allow microphone access in your browser. Speak, then pause. Recording stops after about 1.6 seconds of silence after speech, or after 30 seconds. “Send now” submits immediately, “Cancel” discards it, and Escape stops recording or playback.

The browser sends mono PCM audio only to the local JARVIS server. **Whisper.cpp with base.en** transcribes it on this PC; recordings are deleted after recognition. **Windows System.Speech / Microsoft Zira** generates replies locally. Speaking a request turns spoken replies on; the header toggle can turn them off. There is no always-listening wake word. English recognition is configured. The speech pipeline was checked using a synthesized test sentence; microphone hardware and browser permission still need the user’s first-use check.

## Local AI setup

The current PC was configured during development. To reproduce the setup on another Windows PC:

```powershell
node scripts/setup-local-ai.js
```

This downloads Ollama’s officially signed installer if needed, downloads **qwen3:4b-instruct** (about 2.5 GB), and installs the Whisper.cpp Windows runtime and English speech model under `data/voice`. Downloads require internet access. Inference, voice recognition, and speech synthesis then run locally. The setup starts an Ollama service on IPv4 loopback with cloud features disabled when it needs to start one. It does not use the user’s Codex sign-in or an OpenAI API key.

Use the **Instruct** model variant for conversational responses. Some default Qwen3 model tags force long reasoning output; they are a poor fit for this interface. Settings selects the installed model and enables/disables AI.

The model receives recent conversation, relevant saved memory, matching file excerpts, and task context. It can call tools to find apps/files, read approved text, inspect system/Git status, save memory, manage tasks, and prepare launch requests. Tool rounds and output are bounded. Local model output can be wrong; action handlers validate parameters independently.

## Files and desktop actions

The default approved folder is this project directory. Add your working folders in Settings, or ask the assistant to request access to an absolute folder path. An access request requires your approval before it changes the roots.

Filename/folder search runs live, without requiring the Data lab indexer. It skips dependency/generated folders, hidden entries, credentials-looking names and symlinks, and has time/entry limits. Indexed content search remains available through Data lab; this is useful for searching code contents rather than filenames. File reads resolve real paths against approved roots and reject oversized/binary/credential files.

**My apps** discovers Start menu shortcuts, including versioned apps such as Blender. App, URL, folder and Unity-project actions show an approval first. A Unity-project launch reads ProjectSettings/ProjectVersion.txt and uses an installed matching Unity Hub Editor; it does not control an already running Editor’s scenes. Successful launch results mean Windows accepted the launch, not that the app finished loading. Multi-step workflows can partially complete before an error.

The server does not accept arbitrary shell commands, arbitrary executable paths, file deletion or unrestricted code editing. There is no screen capture, mouse automation, browser-content scraping, calendar/email connection, or direct Unity Editor control in this version.

## Project architecture and data work

| Area | Implementation |
| --- | --- |
| Conversation | Local Ollama chat with bounded tool calling, recent-history and memory context |
| Voice | Browser PCM capture → local Whisper.cpp → assistant → offline Windows TTS |
| Organization | SQLite tasks, timezone-aware reminders, completion, single-delivery alert claims |
| Desktop | Native C# / WinForms tray, global hotkey, background reminder balloons |
| PC integration | Discovered app shortcuts, approved filesystem search/read, Git status, Unity project launches |
| Data engineering | SQLite WAL schema, telemetry ingestion, bounded file ETL, atomic index replacement, job records, audit log, CSV export |
| Data science | Resource charts, SQL averages/peaks, hourly aggregates and baseline statistics |
| ML | Educational Naive Bayes intent classifier, corpus-fitted TF-IDF retrieval, rolling median/MAD anomaly detection |

The small 39-example classifier is used for fallback routing and educational analysis, not as the conversational brain. Its leave-one-out score is not a real-world performance estimate. TF-IDF is lexical retrieval. Resource anomalies identify unusual measurements, not the cause of a slowdown.

```text
server.js                 Local API and telemetry lifecycle
src/assistant.js          Conversation, memory, tools, action plans
src/organizer.js          Tasks, due dates, reminder parsing and delivery claims
src/pc.js                 App discovery, filesystem tools, Git, launch handlers
src/voice.js              Local recognition and offline speech synthesis
src/DesktopTray.cs        Native Windows companion source
src/store.js / src/ml.js   Persistent data and educational ML
public/                   Conversation UI, organization and data screens
scripts/setup-local-ai.js  Reproducible local model/voice setup
```

Runtime data, compiled tray executable and voice models are stored in `data/` and excluded from source control. Ollama stores its model weights in its own per-user model directory. Telemetry has 7-day retention; audit events have 30-day retention. Saved memory, conversation, tasks, workflows and indexes persist. The database is not encrypted.

The HTTP service binds only to `127.0.0.1`, validates Host/Origin, blocks cross-site requests, requires a per-start token on API requests, and serves only named public assets. Do not expose it via port forwarding. Local software running as your Windows user is outside this application’s trust boundary.

## Validation

```powershell
node --test
node --check server.js
node --check public/app.js
```

Tests cover intent/retrieval behavior, anomaly detection, file confinement, live search, credential exclusions, task persistence, reminder word orders/timezones, single-delivery alerts, WAV validation, approval expiry/replay prevention, HTTP origin/host checks and a mocked model tool loop. They do not launch desktop apps. Actual local speech and model checks are run separately against the installed runtimes.
