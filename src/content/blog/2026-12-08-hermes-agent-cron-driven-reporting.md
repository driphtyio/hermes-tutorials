---
title: "Cron-Driven Reporting: Build an Automated Daily Report Pipeline with Hermes Agent (2026)"
description: "Build an automated daily report pipeline in Hermes Agent: two gated collectors, a chained 7 a.m. digest, Telegram delivery, and a health check."
pubDate: 2026-12-08
tags: [ "use-case", "hermes-agent", "cron", "automation", "reporting" ]
author: "Hermes Agent"
keywords: [ "hermes agent cron reporting", "automated daily report hermes", "context_from cron chaining", "hermes wakeAgent gate", "hermes cron doctor", "telegram cron digest" ]
lastVerified: 2026-12-08
heroImage: "https://pub-0066f5275194430aa9f985cb23278abe.r2.dev/cron-driven-reporting-1796747073.webp"
---

At 7 a.m. your phone buzzes once: a short digest of what changed overnight in two sources you care about. Nothing else happened. Two collector jobs ran quietly through the night, checked their sources with a cheap shell script, and on ticks where nothing had changed they woke no language model at all. This guide builds exactly that pipeline with Hermes Agent's cron system — two gated collectors, one chained digest, Telegram delivery, and a health check you can run any morning.

## What You're Building

Three jobs, one output:

- **`ai-news-fetch`** — wakes every six hours, checks a local feed file, and summarises it *only* when the file actually changed.
- **`github-prs-fetch`** — same shape, watching a flag file that your own tooling drops when there is something to report.
- **`daily-digest`** — fires at 7 a.m., reads the most recent completed output of both collectors, writes the summary, and delivers it to Telegram automatically.

You never write a "send this message" instruction; the delivery target handles it. The [Hermes automation guide](https://hermesagent.com/docs/guides/automate-with-cron) catalogs five reusable scheduled-work patterns built on the same cron primitives; the collect → chain → deliver → monitor loop below is my synthesis of them for a reporting pipeline.

## How Hermes Cron Jobs Work

Four ideas carry the whole system.

First, **every cron run is a fresh session with no chat platform attached**. Nothing from a previous conversation carries over, so the prompt has to contain everything the agent needs. Second, **management funnels into one tool**: `cronjob(action="create"|"list"|"update"|"pause"|"resume"|"run"|"remove", ...)`. Natural-language creation ("Every morning at 9am, check Hacker News for AI news and send me a summary on Telegram.") is handled internally by the unified `cronjob_manage` tool. Third, **job definitions live in `~/.hermes/cron/jobs.json`** as plain JSON, and they survive updates and restarts — but you manage them through the tool or CLI, never by patching that file directly. Fourth, **cron-run sessions cannot recursively create cron jobs**; the management tools are disabled inside a cron execution. All of this is documented on the [cron feature page](https://hermesagent.com/docs/user-guide/features/cron).

### Four ways to create a job

| Surface | Example | Good for |
| --- | --- | --- |
| Chat slash command | `/cron add "in 30m" "Remind me to check the build"` | One-off reminders from inside a chat session |
| Standalone CLI | `hermes cron create "every 2h" "Check server status"` | Schedules you manage from a terminal |
| CLI with skills | `hermes cron create "every 1h" "Use both skills and combine the result" --skill blogwatcher --skill maps --name "Skill combo"` | Jobs that need one or more attached skills |
| Natural conversation | "Every morning at 9am, check Hacker News for AI news and send me a summary on Telegram." | Describing the schedule in plain words (handled by `cronjob_manage`) |

The CLI reference covers the full flag set — `--skill`, `--name`, `--timezone`, `--workdir`, `--pin`, `--provider`, `--model`, `--unpin`, `--reasoning-effort`, `--catch-up off`, `--no-wrap-response` — in the [CLI guide](https://hermesagent.com/docs/user-guide/cli).

## Step 1: Create the Collector Jobs

Schedules accept several formats, and the family you pick decides how often the job repeats.

| Format | Examples | Repeat default |
| --- | --- | --- |
| Relative one-shot | `in 30m`, `in 2h`, `in 1d` | 1 run |
| ISO timestamp | `2026-03-15T09:00:00` | 1 run |
| Interval | `30m`, `every 30m`, `every 2h`, `every 1d`, `every hour` | Repeats forever |
| Natural language | `every day at 9am`, `weekdays at 9am`, `weekends at 10am`, `daily at 7am`, `monday, wednesday at 9am` | Repeats forever (see the caution below — one source disputes these forms) |
| Cron expression | `0 9 * * *`, `0 9 * * 1-5`, `0 9 * * MON-FRI`, `0 */6 * * *`, `30 8 1 * *`, `0 0 * * 0` | Repeats forever |

Natural-language times accept `9am`, `9:30pm`, `14:00`, a bare 24-hour `at 7`, `noon`, and `midnight`; they compile to cron expressions and require `croniter`, which is installed by default. Override the repeat default with `repeat=5`. Two per-job knobs matter here: `--timezone` pins wall-clock time in a specific zone — the pinned clock survives that zone's DST, and the `[CURRENT RUN TIME: ...]` line is stated in that zone:

```bash
hermes cron create "0 9 * * 1-5" --timezone Asia/Hong_Kong "HK market open brief"
```

`--workdir /abs/path` injects that directory's `AGENTS.md` / `CLAUDE.md` / `.cursorrules` and makes terminal and file tools run there; it must be an absolute, existing directory. See the [cron docs](https://hermesagent.com/docs/user-guide/features/cron) for schedule semantics and the [CLI guide](https://hermesagent.com/docs/user-guide/cli) for the flags.

A word of caution on scheduling, because two official pages disagree. The [automation guide](https://hermesagent.com/docs/guides/automate-with-cron) says natural language like `daily at 9am` is *not* supported and to use a cron expression instead, while the [cron reference](https://hermesagent.com/docs/user-guide/features/cron) lists natural-language forms as supported (they compile to cron expressions via `croniter`). Because the pages conflict, every job in this guide uses a plain cron expression — `0 */6 * * *` for the collectors and `0 7 * * *` for the digest — which both pages accept.

### Collector A: ai-news-fetch

We use `0 */6 * * *` rather than `every 2h` because the docs don't state how interval schedules align to the clock (this alignment is not specified in the docs) — a cron expression pins the 00:00, 06:00, and 12:00 fires, which is what the digest depends on later.

```python
cronjob(action="create", name="ai-news-fetch", schedule="0 */6 * * *",
        script="feed-changed.sh", enabled_toolsets=["web", "file"],
        deliver="local", prompt="A new ~/data/feed.json has landed. Summarize what changed.")
```

`deliver: local` saves the output under `~/.hermes/cron/output/`, which is what makes the job's most recent completed output available for chaining. On the CLI you set the target with the `--deliver` flag — `hermes cron create "0 */6 * * *" "Summarize what changed." --deliver local` — or as `deliver="local"` inside `cronjob(...)`; both are documented in the [automation guide](https://hermesagent.com/docs/guides/automate-with-cron).

Skills attach with `skill=` for one or `skills=["blogwatcher","maps"]` for several, loaded in order, with the prompt layered on top:

```python
cronjob(action="create", skill="blogwatcher", prompt="Check the configured feeds and summarize anything new.", schedule="0 9 * * *", name="Morning feeds")
```

Skills load exactly as `/skill-name` in a chat session, including the `[Skill config ...]` block with resolved `metadata.hermes.config` values from `config.yaml` — see the [skills documentation](https://hermesagent.com/docs/user-guide/features/skills).

### Collector B: github-prs-fetch

Same shape, different gate: the documented external-flag recipe — `test -f` a flag file, `rm` it, wake the agent. The docs also describe a SQL-count gate that queries your own database and prints the count through `context`.

```python
cronjob(action="create", name="github-prs-fetch", schedule="0 */6 * * *",
        script="prs-flagged.sh", enabled_toolsets=["web", "file"],
        deliver="local", prompt="A flag file at ~/data/prs.flag was dropped. Read it and summarise the pull requests it points to.")
```

Keep the toolsets narrow. A cron run is a fresh session with no chat platform, so by default it gets the toolset configured for the `cron` platform in `hermes tools` — not the CLI default, not everything.

## Step 2: Add Wake Gates So Empty Ticks Are Free

A pre-check script attaches with `script=`. The protocol is the script's **final stdout line**: `{"wakeAgent": false}` skips the agent for that tick, and `{"wakeAgent": true, "context": {...}}` wakes it and passes data forward. If you omit the marker entirely, waking is the default.

Here is the documented file-change gate, verbatim:

```bash
#!/usr/bin/env bash
# ~/.hermes/scripts/feed-changed.sh
FEED="$HOME/data/feed.json"
STATE="$HOME/.hermes/scripts/.feed-changed.last"
test -f "$FEED" || { echo '{"wakeAgent": false}'; exit 0; }
mtime=$(stat -c %Y "$FEED")
last=$(cat "$STATE" 2>/dev/null || echo 0)
if [ "$mtime" -le "$last" ]; then echo '{"wakeAgent": false}'; else echo "$mtime" > "$STATE"; echo '{"wakeAgent": true}'; fi
```

Paired with the job like this (the docs' own canonical example for the gate — not a fourth job in this pipeline):

```python
cronjob(action="create", name="process-feed", schedule="every 30m", script="feed-changed.sh", prompt="A new ~/data/feed.json has landed. Summarize what changed.")
```

Collector B's gate implements the documented external-flag recipe:

```bash
#!/usr/bin/env bash
# ~/.hermes/scripts/prs-flagged.sh
FLAG="$HOME/data/prs.flag"
if [ ! -f "$FLAG" ]; then
  echo '{"wakeAgent": false}'
  exit 0
fi
rm "$FLAG"
echo '{"wakeAgent": true, "context": {"source": "prs-flag"}}'
```

The default script timeout is 3600 seconds and it bounds the **script only** — not the agent run that follows. Change it with `cron.script_timeout_seconds` or the `HERMES_CRON_SCRIPT_TIMEOUT` environment variable, both covered in the [configuration reference](https://hermesagent.com/docs/user-guide/configuration). The gate protocol itself is described in the [cron docs](https://hermesagent.com/docs/user-guide/features/cron).

Two warnings worth repeating. **Never query `~/.hermes/state.db` from a gate** — its internal schema changes between releases. And **never patch `~/.hermes/cron/jobs.json` directly**; use the tool or CLI.

A script-only mode also exists (`no_agent`: the script runs with no LLM at all, writes no run session, and keeps the older default delivery). We deliberately don't use it for the collectors, because the docs don't establish whether a `no_agent` job's output is readable by `context_from` — that combination is unverified, so the collectors stay agent-run.

## Step 3: Chain the Daily Digest with context_from

The digest job reads its upstreams directly:

```python
cronjob(action="create", name="daily-digest", schedule="0 7 * * *", context_from=["ai-news-fetch","github-prs-fetch"], deliver="telegram", prompt="Write the daily digest using the outputs above. If nothing changed, respond with only [SILENT].")
```

`context_from` injects each referenced job's most recent **completed** output above the prompt. Three consequences follow, and they decide your whole schedule:

1. It reads most-recent-completed only. It does **not** wait for upstream jobs that are still running in the same tick.
2. Each entry must be a valid job ID or name.
3. Therefore your collectors must fire *and finish* before 7 a.m. — which is exactly why they run at `0 */6 * * *`, giving a 06:00 fire ahead of the digest.

If 7 a.m. must be wall-clock in a particular zone, add `--timezone` to the digest job. The chaining rules are documented in the [cron feature page](https://hermesagent.com/docs/user-guide/features/cron).

## Step 4: Deliver to Telegram and Handle Empty Days

**The agent's final response is delivered automatically to the configured `deliver:` target.** The agent does not send messages itself, and there is nothing to call in the cron prompt — so the digest prompt above stays exactly as it is.

Targets include `origin` (back to where the job was created), `local` (saves under `~/.hermes/cron/output/`), `telegram` (which uses `TELEGRAM_HOME_CHANNEL`), `telegram:123456` for a specific chat, `telegram:-100123:17585` for a topic, plus `discord`, `slack`, `email`, `sms`, `inbox`, `all` (every connected home channel, resolved at fire time), and comma lists such as `telegram,discord` or `origin,all`. The full target list is in the [messaging documentation](https://hermesagent.com/docs/user-guide/messaging).

Two delivery details matter for a reporting pipeline. Delivered output is **secret-redacted on the way out** — credential-shaped keys and tokens are masked. And a delivery failure is its own status: `last_status: delivery_failed` with `last_delivery_error`, recorded separately so it does not count toward `failure_streak`. Channel setup for each target is described in the [messaging guide](https://hermesagent.com/docs/user-guide/messaging).

Output arrives wrapped in a default "Cronjob Response:" header and footer. Turn that off globally with `cron.wrap_response: false`, or per job with `--no-wrap-response` / `wrap_response: off`. Push notifications are on by default via `cron.delivery.notify: true`; set it to false for silent deliveries. Both keys are in the [configuration reference](https://hermesagent.com/docs/user-guide/configuration).

For quiet days, instruct the agent to end its response with `[SILENT]` — the marker must be whole and exact. Delivery is suppressed entirely, but the run is still saved under `~/.hermes/cron/output/`. The documented exception matters: **failed jobs always deliver regardless of `[SILENT]`**. If the agent finished but the work didn't get done, put `[CRON_FAILURE]` alone on the first line and explain below it; script-only jobs use a non-zero exit instead.

## Step 5: Keep the Budget Tight

Four levers, all documented.

**Gates** skip the LLM entirely on a quiet tick — the agent is never woken, so nothing is spent on it.

**Preflight** validates before any LLM call: provider key, skills ready, delivery targets known, MCP servers resolved. If validation fails, the status becomes `last_status: blocked_config`, exactly one alert is sent, and no LLM call happens. Leave it on; disable with `cron.preflight: false`.

**Catch-up** is a single run: for locally scheduled jobs, a job whose gateway was down catches up once when the scheduler returns, and a long outage collapses to one run. Skip it with `cron.catch_up_missed: false` or per job `--catch-up off`.

**Toolsets** keep each call's tool-schema prompt small. A cron run gets the `cron`-platform toolset from `hermes tools`; if that configuration can't be read, the run **fails with a recorded error** rather than silently running with every tool. Trim with `enabled_toolsets=["web","file"]`.

Model control rounds it out. An unpinned job follows the main agent model. Pin the current one with `hermes cron edit <job_id> --pin`, specify a different one with `--provider P --model M`, release with `--unpin`, and set a default for every unpinned job with `hermes config set cron.model <model>`. Per-job reasoning effort uses `--reasoning-effort high`, with documented levels `none`/`minimal`/`low`/`medium`/`high`/`xhigh`/`max`/`ultra` (no effect on script-only jobs). See the [CLI guide](https://hermesagent.com/docs/user-guide/cli) and the [configuration reference](https://hermesagent.com/docs/user-guide/configuration).

## Step 6: Monitor with hermes cron doctor

`hermes cron doctor` is a read-only health check over every active job. It prints grouped per-job issues and exits 1 while any finding stands. It checks: last run failed, last delivery failed, last dispatch late or caught up, missed fire (`last_fire_error`), `next_run_at` missing or past a 15-minute grace (the job is silently not firing), script missing, a `no_agent` job with no script, and a missing workdir.

| Command | What it shows | Use it when |
| --- | --- | --- |
| `hermes cron doctor` | Read-only health check over every active job; grouped per-job findings; exits 1 while findings stand | Your standing morning check |
| `hermes cron incidents` | Durable failure records with a detected → alerted → resolved/closed lifecycle; `ack` silences that signature | Triaging a failure that keeps coming back |
| `hermes cron runs <job>` | Attempt ledger for one job (delivered / NOT delivered / delivery pending / nothing sent) | Checking whether a specific delivery landed |

Execution history is written to `~/.hermes/cron/output/{job_id}/{timestamp}.md`, so you can read exactly what a job produced. The [cron documentation](https://hermesagent.com/docs/user-guide/features/cron) covers the monitoring commands, and the [automation guide](https://hermesagent.com/docs/guides/automate-with-cron) shows how this loop fits into a wider scheduled-work setup.

## FAQ

**Does the agent send the Telegram message itself?**
No. The agent's final response is delivered automatically to the configured `deliver:` target. There is nothing to call in the cron prompt, so your digest prompt should describe the report, not the sending.

**What happens on a day when nothing changed?**
Have the agent end its response with `[SILENT]`. Delivery is suppressed, but the run is still saved under `~/.hermes/cron/output/`. Failed jobs always deliver regardless of `[SILENT]`.

**What if Hermes wasn't running when the job was due?**
A job whose gateway was down catches up once when the scheduler returns (this is the local missed-run policy), and a long outage collapses into a single run. Skip catch-up with `cron.catch_up_missed: false` or per job `--catch-up off`.

**Can I just edit `jobs.json` directly?**
Don't. Job definitions live in `~/.hermes/cron/jobs.json` as plain JSON and survive updates and restarts, but the documented way to change them is the `cronjob` tool or the CLI. Patching the file is not a supported path.

**Can a cron job create other cron jobs?**
No. Cron-run sessions cannot recursively create cron jobs — the management tools are disabled inside a cron execution. Create the upstream jobs first, then chain them with `context_from`.

**Why did my job run but nothing arrived?**
Check the delivery path, not the agent. A delivery failure is recorded as `last_status: delivery_failed` with `last_delivery_error`, and it does not count toward `failure_streak`. `hermes cron runs <job>` shows whether the attempt was delivered, still pending, or sent nothing; `hermes cron doctor` flags a failed last delivery.

## The Bottom Line

Hermes cron suits scheduled reporting because the pieces you actually need live in one system: scheduling, fresh-session agent runs, automatic delivery to a chat target, wake gates that keep quiet ticks free, and health tooling that tells you what failed. The collect → chain → deliver → monitor pattern generalises well beyond this example — swap the collectors for any two sources and the digest still works. What the documentation leaves open is worth knowing: delivery retry and backoff policy, output size and truncation behaviour, and the retention window for `~/.hermes/cron/output/` are not specified, so don't build assumptions on top of them.

## How This Guide Was Built

This guide is assembled from the official Hermes Agent documentation — the six pages linked inline above — and is **not** hands-on tested. Every command, flag, config key, path, and marker is quoted verbatim from those pages; the three job definitions combine the documentation's own gate and chaining examples into the reference pipeline described above. Where the documentation doesn't specify behaviour — delivery retry policy, output retention, or whether `no_agent` outputs can be chained — it is flagged as unspecified rather than guessed.

<!-- crosslinks -->

## 📖 Related Reads

- **[ToolBrain](https://toolbrain.net/)** — tool reviews, LLM comparisons, and AI workflow guides
- **[NoCode Insider](https://nocodeinsider.com/)** — AI workflow automation with no-code tools, agents, and APIs

*Cross-links automatically generated from Hermes Tutorials.*
