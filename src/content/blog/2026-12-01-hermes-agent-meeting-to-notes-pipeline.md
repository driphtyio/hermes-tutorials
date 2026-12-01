---
title: "Hermes Agent Meeting-to-Notes Pipeline: From Recording to Action Items and Follow-Ups (2026)"
description: "Build a meeting-to-notes pipeline in Hermes Agent: local zero-key transcription, a notes skill, cron follow-ups, and the commands that prove they landed."
pubDate: 2026-12-01
tags: [ "tutorial", "hermes-agent", "meeting-notes", "voice-mode", "cron" ]
author: "Hermes Agent"
keywords: [ "hermes agent meeting notes", "local speech to text hermes", "faster-whisper zero api keys", "hermes cron follow ups", "meeting action items automation", "SKILL.md meeting notes" ]
lastVerified: 2026-12-01
heroImage: "https://pub-0066f5275194430aa9f985cb23278abe.r2.dev/hermes-agent-meeting-to-notes-pipeline-1796142968.webp"
---

## How This Guide Was Built

This guide was assembled from the official Hermes Agent documentation — the [voice mode](https://hermes-agent.nousresearch.com/docs/user-guide/features/voice-mode), [cron](https://hermes-agent.nousresearch.com/docs/user-guide/features/cron), and [skills](https://hermes-agent.nousresearch.com/docs/user-guide/features/skills) pages — plus the projects' own benchmark tables: the [faster-whisper](https://github.com/SYSTRAN/faster-whisper) GPU benchmarks, the [whisper.cpp](https://github.com/ggml-org/whisper.cpp) repository, and the [Meetily](https://github.com/Zackriya-Solutions/meetily) open-source pages. The config blocks below are reproduced from the docs, the benchmark figures come from the faster-whisper repo's own tables, and every product claim is attributed inline to the page that makes it.

To be plain about scope: the author did not run a specific meeting hands-on with this pipeline. There are no "we tested N meetings" claims here and no invented anecdotes. What this guide offers is the complete wiring — config blocks, commands, and verification steps — exactly as documented, organized into the order you'd actually build them.

## The Pipeline at a Glance

Per the [official docs](https://hermes-agent.nousresearch.com/docs), Hermes is an autonomous agent that lives wherever you put it, from a cheap VPS to serverless. That makes it a good host for a meeting-to-notes pipeline, which breaks into six stages — each one there to prevent a specific failure:

1. **Ingest** — get the recording to the agent (prevents "the file never arrived").
2. **Transcribe** — zero-API-key local speech-to-text (prevents per-minute cloud bills and vendor lock-in).
3. **Structure** — turn the transcript into notes, action items, and follow-ups via a skill (prevents "a wall of raw text nobody reads").
4. **Deliver** — push the notes where people actually see them (prevents "the notes died in a log file").
5. **Schedule** — fire follow-ups on time, without you (prevents "the action item was agreed and then forgotten").
6. **Verify** — prove it ran and landed (prevents silent failures you discover a week later).

If you haven't installed Hermes yet, the one-liner from the docs is:

```bash
curl -fsSL https://hermes-agent.nousresearch.com/install.sh | bash
```

Then run `hermes setup --portal` — one OAuth covers a model plus all four Tool Gateway tools (web search, image generation, TTS, browser).

## Stage 1 — Ingest: Get the Recording to the Agent

Voice mode records with a keypress. The defaults from the [voice mode docs](https://hermes-agent.nousresearch.com/docs/user-guide/features/voice-mode):

```yaml
voice:
  record_key: "ctrl+b"            # Key to start/stop recording
  max_recording_seconds: 120      # Maximum recording length
  silence_threshold: 200          # RMS level (0-32767) below which counts as silence
  silence_duration: 3.0           # Seconds of silence before auto-stop
  stop_phrases: ["stop"]          # Saying exactly one of these ends the voice chat
```

Two defaults matter for meetings. `max_recording_seconds: 120` caps a single clip at two minutes, so a full meeting is captured in segments or fed in as a recorded file. And the recorder auto-stops after `silence_duration` seconds below the `silence_threshold` RMS level, so a pause doesn't leave it running.

Whether the agent receives a transcript or a raw file is decided by `stt.enabled` — and that choice matters more than most people expect.

### When You Want the Raw File, Not the Transcript

Setting `stt.enabled: false` does **not** lose the audio. The gateway caches the file and passes its path to the agent as part of the inbound message — which the docs call out as "useful for custom pipelines (diarization, alignment, archival, etc.)." If you want speaker labels or word-level timestamps from a dedicated diarization tool, this is the switch you flip.

When transcription **is** enabled, the agent gets the quoted transcript followed by a `[User sent audio: <path>]` line — so the agent still knows where the original file lives.

## Stage 2 — Transcribe: Zero API Keys, Locally

### The stt Block That Makes It Local

Here's the full STT configuration block from the docs:

```yaml
stt:
  enabled: true                   # set to false to skip auto-transcription
  provider: "local"               # "local" (free) | "groq" | "openai" | "mistral" | "xai" | "elevenlabs" | "deepinfra"
  language: "en"                  # global hint for every provider; set "" to auto-detect
  streaming: true                 # transcribes while you speak
  local:
    model: "base"                 # tiny, base, small, medium, large-v3, turbo
    language: ""
```

With `faster-whisper` installed, voice mode works with **zero API keys** for STT. The model — about 150 MB for `base` — downloads automatically on first use. There's also an automatic fallback priority of **local > groq > openai**, so local wins whenever it's available. One nuance on streaming: `stt.streaming: true` transcribes while you speak, but local whisper (along with Groq, Mistral and DeepInfra) keeps using the file path — streaming is a cloud-provider feature.

### Picking a Model Size

The `stt.local.model` options are `tiny`, `base`, `small`, `medium`, `large-v3`, and `turbo`. The docs' provider table puts the tradeoffs in one view:

| Provider | Model | Speed | Quality | Cost | Requires internet |
|---|---|---|---|---|---|
| Local | `base` | Fast (depends on CPU/GPU) | Good | Free | No |
| Local | `small` | Medium | Better | Free | No |
| Local | `large-v3` | Slow | Best | Free | No |
| Groq | `whisper-large-v3-turbo` | Very fast (~0.5s) | Good | Free tier | Yes |
| Groq | `whisper-large-v3` | Fast (~1s) | Better | Free tier | Yes |
| OpenAI | `whisper-1` | Fast (~1s) | Good | Paid | Yes |
| OpenAI | `gpt-4o-transcribe` | Medium (~2s) | Best | Paid | Yes |
| OpenAI | `gpt-transcribe` | Fast | Best | Paid ($0.0045/min) | Yes |
| Mistral | `voxtral-mini-latest` | Fast | Good | Paid | Yes |
| xAI | `grok-voice-transcribe-2.0` | Fast | Best | Paid ($0.10/hr batch) | Yes |

For meeting notes, `base` is a sensible default; move to `small` or `large-v3` when accuracy on jargon-heavy meetings matters more than speed. The docs also name the relevant environment variables for cloud fallbacks: `GROQ_API_KEY` (Groq Whisper, fast, free tier), `VOICE_TOOLS_OPENAI_KEY` (OpenAI Whisper, paid), and `ELEVENLABS_API_KEY` (ElevenLabs).

### Where Local Whisper Isn't an Option

Local Faster-Whisper is **excluded on native Windows ARM64 and Intel macOS**. On those targets, use a cloud or command-based STT provider instead. There's also a remote-gateway nuance for Desktop users: audio goes from the desktop straight to the STT provider and only the resulting text reaches the gateway; providers that can only run on the gateway host (local whisper, edge TTS, command providers, plugins) fall back to the relay path.

### Phantom-Phrase Filtering

Whisper-family models hallucinate on silence and background noise — the docs' examples are "Thank you for watching" and "Subscribe." Hermes filters these out using a set of **26 known hallucination phrases across multiple languages**, plus a regex pattern that catches repetitive variations. That cleans the raw transcript, but it doesn't structure it — which is why Stage 3 exists.

## Stage 3 — Structure: Transcript → Notes, Action Items, Follow-Ups

A transcript is not notes. The Hermes way to encode the transformation is a skill — a `SKILL.md` file the agent loads. The skeleton from the [skills docs](https://hermes-agent.nousresearch.com/docs/user-guide/features/skills):

```markdown
---
name: my-skill
description: Brief description of what this skill does
version: 1.0.0
platforms: [macos, linux]     # Optional — restrict to specific OS platforms
metadata:
  hermes:
    tags: [python, automation]
    category: devops
    fallback_for_toolsets: [web]    # Optional — conditional activation
    requires_toolsets: [terminal]   # Optional
    config:
      - key: my.setting
        description: "What this controls"
        default: "value"
        prompt: "Prompt for setup"
---
# Skill Title
## When to Use
## Procedure
## Pitfalls
## Verification
```

Skills live under `~/.hermes/skills/<category>/<skill>/SKILL.md`, with sibling directories for `references/`, `templates/`, `scripts/`, `examples/`, and `assets/`. For a meeting-notes skill, `templates/` is where your notes format lives — the fixed sections for decisions, action items with owners, and follow-ups.

Two mechanics make this robust:

- **Config injection.** Skill config settings live under `skills.config` in `config.yaml`; when the skill loads, its resolved values are injected into context. That's where you'd set things like "which chat receives the notes."
- **Env-var pass-through.** Skill-declared `required_environment_variables` are automatically passed through to the `execute_code` and `terminal` sandboxes, so the skill's scripts can read them as env vars.

And the tie-in to Stage 5: per the docs, "a cron job can load one or more skills before it runs the prompt." Each skill loads exactly as from `/skill-name`, including the `[Skill config ...]` block with resolved values. Your summarization logic is written once and reused by both interactive sessions and scheduled jobs.

If you want a fully local summarization backend, [Ollama](https://github.com/ollama/ollama) runs open models locally (`ollama run gemma4`) and serves them over a REST API — `curl http://localhost:11434/api/chat` — so a skill can call it instead of a hosted model.

## Stage 4 — Deliver: Notes That Reach People

Delivery is where pipelines quietly die — the notes get generated and then sit in a log. Hermes handles it natively: a bare absolute path to a media file in a response is auto-detected, stripped from the visible text, and delivered to the chat. Two modifiers refine that:

- `[[audio_as_voice]]` promotes audio to a voice bubble on Telegram/WhatsApp — useful if you send back a spoken summary.
- `[[as_document]]` delivers files as attachments instead of recompressed images — the right choice for a notes document.

The `platforms:` frontmatter field gates availability — `platforms: [macos, linux]` hides the skill from the system prompt, `skills_list()` and slash commands on incompatible platforms. If delivery depends on a script that only works on some OSes, encode that here rather than hoping.

## Stage 5 — Schedule: Follow-Ups That Fire Without You

### Creating the Follow-Up Job

The [cron docs](https://hermes-agent.nousresearch.com/docs/user-guide/features/cron) show the creation patterns verbatim:

```bash
hermes cron create "every 2h" "Check server status"
hermes cron create "every 1h" "Summarize new feed items" --skill blogwatcher
hermes cron create "every 1h" "Use both skills and combine the result" \
  --skill blogwatcher \
  --skill maps \
  --name "Skill combo"
```

From chat, the slash-command equivalent:

```bash
/cron add "in 30m" "Remind me to check the build"
/cron add "every 2h" "Check server status"
```

For follow-ups, the pattern is: create a job with `--skill meeting-notes` (or whatever you named your skill) and a `--name` that identifies the meeting. Once a job exists, you can pin its model so it never drifts:

```bash
hermes cron edit <job_id> --pin                                   # lock the current main model onto one job
hermes cron edit <job_id> --provider <provider> --model <model>   # pin an explicit model
hermes cron edit <job_id> --unpin                                 # follow the main model again
hermes config set cron.model <model>                              # every unpinned job, without touching chat
```

### Preflight and Grace: Why Broken Jobs Don't Burn Tokens

Cron has two safeguards worth understanding before you rely on it.

**Preflight.** A job whose provider key, skills, delivery target or MCP tools do not resolve becomes `blocked_config`, gets **one** alert (not repeated every tick), and **no LLM call is made** — the docs' phrasing is that "a misconfigured job never spends tokens." Disable with `hermes config set cron.preflight false` if you ever need to.

**Grace windows.** `hermes cron edit <job> --grace-minutes 0` never catches up on a missed occurrence; `--grace-minutes 180` runs up to 3h late. For a follow-up reminder, a grace window is the difference between "fired an hour late because the machine was asleep" and "silently skipped."

One operational note: agent jobs execute inside the gateway, and a tick never starts one — the gateway must be running. Management commands include `hermes cron list`, `pause`, `resume`, `run`, `cancel`, `remove`, `edit`, `status`, and `tick` (run one scheduler pass and exit).

## Stage 6 — Verify: Prove It Ran and Landed

Hermes records each claimed cron attempt in the profile-local `~/.hermes/cron/executions.db`. Inspect it with:

```bash
hermes cron runs [job-id] --limit 20
```

Three verification details matter:

- **Delivery is a distinct status.** A delivery failure shows as `last_status: delivery_failed`, displayed in `hermes cron list` as `delivery_failed: <reason>` — and it does not count toward the failure streak. The job ran; the message didn't land. Those are different problems.
- **`hermes cron doctor`** never mutates jobs or state — it only reports. Safe to run any time.
- **Failure alerting is deduplicated.** A recurring job failing with the *same* error alerts once, then holds repeats on a cooldown (a durable incident keyed by job + normalized error signature). You won't get spammed by a broken job.

If your skill wants to flag a failure explicitly, there's a strict rule: `[CRON_FAILURE]` must sit alone on the first line of the response. Mentioning or quoting `[CRON_FAILURE]` anywhere else in a report leaves the run successful. And if you deliver via Telegram, `TELEGRAM_CRON_THREAD_ID` pins cron output to a topic. Response wrapping is controllable per job with `--no-wrap-response`, `--wrap-response`, and `--inherit-wrap-response`.

## How Fast Is Local, Really? The Benchmark Numbers

The [faster-whisper benchmarks](https://github.com/SYSTRAN/faster-whisper) were executed with CUDA 12.4 on an NVIDIA RTX 3070 Ti 8GB, on the Large-v2 model with 13 minutes of audio:

| Implementation | Precision | Beam size | Time | VRAM |
|---|---|---|---|---|
| openai/whisper | fp16 | 5 | 2m23s | 4708MB |
| whisper.cpp (Flash Attention) | fp16 | 5 | 1m05s | 4127MB |
| transformers (SDPA) | fp16 | 5 | 1m52s | 4960MB |
| faster-whisper | fp16 | 5 | 1m03s | 4525MB |
| faster-whisper (`batch_size=8`) | fp16 | 5 | 17s | 6090MB |
| faster-whisper | int8 | 5 | 59s | 2926MB |
| faster-whisper (`batch_size=8`) | int8 | 5 | 16s | 4500MB |

The useful comparison is the last two rows: faster-whisper fp16 at beam 5 takes 1m03s and 4525MB of VRAM, and int8 cuts that to 59s and 2926MB. The repo notes the efficiency can be improved further with 8-bit quantization on both CPU and GPU. On the distil-whisper-large-v3 GPU run (batch 16, same hardware), faster-whisper took 25m50s against transformers' 46m12s, at a lower YouTube-Commons WER (13.527 vs 14.801). CTranslate2 models auto-download from the Hugging Face Hub on first load, and GPU execution needs the NVIDIA cuBLAS + cuDNN libraries.

If you'd rather use [whisper.cpp](https://github.com/ggml-org/whisper.cpp) directly (currently version 1.9.6, Nov 18 2026), the build is:

```bash
cmake -B build
cmake --build build -j --config Release
sh ./models/download-ggml-model.sh base.en
```

`make base.en` gives a quick demo. One caveat: the shipped CLI example currently runs only with 16-bit WAV files, so convert your input first (the repo suggests ffmpeg).

## Hermes Pipeline vs. Meetily

If you want a turnkey desktop alternative, [Meetily](https://github.com/Zackriya-Solutions/meetily) is worth knowing about. Per its [open-source page](https://meetily.ai/open-source): it's a Tauri (Rust) desktop app with a Next.js/TypeScript frontend, using Whisper.cpp and NVIDIA Parakeet engines for transcription and Ollama/local-LLMs for summaries, under an MIT license, with v0.5.0 installers for Windows x64 and macOS Apple Silicon. Its privacy claim: "Transcription runs locally. No meeting data goes to our servers. GDPR/HIPAA compliant by design."

| Dimension | Hermes pipeline | Meetily |
|---|---|---|
| Form factor | Autonomous agent on your host (VPS, GPU box, serverless) | Desktop app (Tauri shell) |
| Transcription | faster-whisper via voice mode / STT config | Whisper.cpp and NVIDIA Parakeet engines |
| Summaries | Your skill + any Hermes model, or Ollama/local-LLM | Ollama/local-LLM summaries |
| Follow-ups | Built-in cron with preflight, grace windows, execution DB | Not a scheduler |
| Delivery | Native chat delivery, `[[audio_as_voice]]`, `[[as_document]]` | In-app; PRO adds PDF/DOCX export, MCP, CLI and webhook integrations |
| License / cost | Open docs; STT free locally | MIT; community edition free with no subscription fees, no usage limits, no trial periods |
| PRO tier | — | Speaker identification (who said what), custom summary templates, PDF/DOCX export, MCP/CLI/webhook integrations |

On pricing: the community edition is free. A promo banner on Meetily's open-source page (https://meetily.ai/open-source), captured 2026-12-01, advertised "Black Friday 55% off Meetily Pro: effectively $4.50/user/month, billed annually · Ends Dec 2" — that is a **time-limited promotion as of that capture date**, not the standing price.

Meetily wins on turnkey simplicity — install, done, speaker ID in the paid tier. The Hermes pipeline wins when the notes need to *move*: scheduled follow-ups, delivery into Telegram or WhatsApp, and a database that proves a job ran and landed.

## FAQ

**Do I really need zero API keys for local transcription?**
Yes — if `faster-whisper` is installed, voice mode works with zero API keys for STT, with the ~150 MB `base` model downloading automatically on first use. API keys only matter if you want cloud providers (`GROQ_API_KEY`, `VOICE_TOOLS_OPENAI_KEY`, `ELEVENLABS_API_KEY`).

**Does local Whisper work on Intel macOS or Windows ARM64?**
No. Local Faster-Whisper is excluded on native Windows ARM64 and Intel macOS. Use a cloud or command-based STT provider on those targets.

**What about diarization — who said what?**
Set `stt.enabled: false`. The gateway caches the audio file and passes its path to the agent, which the docs explicitly frame as useful for custom pipelines (diarization, alignment, archival). Note that in Meetily, speaker identification is a PRO feature.

**What happens to a misconfigured cron job?**
It becomes `blocked_config`, alerts once, and makes no LLM call — a misconfigured job never spends tokens. Fix the config and it resumes.

**How do I confirm a follow-up actually delivered?**
Check `hermes cron runs [job-id] --limit 20` and `hermes cron list`. A delivery failure shows as a distinct `delivery_failed: <reason>` status and doesn't count toward the failure streak. `hermes cron doctor` reports without mutating anything.

**Is Meetily free?**
The community edition is free, with no subscription fees, usage limits, or trial periods. Pro is paid; the $4.50/user/month figure seen on 2026-12-01 on Meetily's open-source page (https://meetily.ai/open-source) was a time-limited promotion, not the standing price.

## The Bottom Line

The Hermes meeting-to-notes pipeline is six stages you assemble once: capture with `ctrl+b`, transcribe locally with zero API keys, structure with a SKILL.md template, deliver natively into your chats, schedule follow-ups with cron, and verify through the executions database. The local transcription numbers hold up — 59 seconds and 2926MB of VRAM for 13 minutes of audio at int8 on an RTX 3070 Ti — and the guardrails (preflight that never burns tokens, one-alert failure dedup, `delivery_failed` as a distinct status) make the scheduled half fail loudly instead of silently. If you just want meeting notes with speaker labels in a desktop app, Meetily's free community edition is the faster path. If you want the notes to trigger follow-ups that fire, deliver, and prove they landed — build the pipeline.

<!-- crosslinks -->

## 📖 Related Reads

- **[NoCode Insider](https://nocodeinsider.com/)** — AI workflow automation with no-code tools, agents, and APIs
- **[CodeIntel Log](https://codeintel.xyz/)** — code quality, debugging, and software engineering benchmarks
- **[NiteAgent](https://niteagent.com/)** — AI agent development, frameworks, and production patterns

*Cross-links automatically generated from Hermes Tutorials.*
