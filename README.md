# Night Watch

**Night Watch** is a three-agent night-shift crew built with Sonar Tirion and run
unattended on Future AGI Omega. While the team sleeps, a Watcher patrols the repo
(SonarQube quality gate, stale dependencies, doc drift), a Fixer hands each safe
fix to Tirion headlessly and only merges when the quality gate stays green, and a
Reporter writes an honest morning report — including what failed. Every step is
checkpointed to disk, so killing the process mid-task and restarting resumes from
the last checkpoint instead of redoing finished work.

## How to run (once tools are installed)

1. Install Tirion: `curl -fsSL https://raw.githubusercontent.com/tirioncode/tirion/main/install.sh | sh`
2. Install Omega: `npm i -g @future-agi/omega` (Node.js >= 22.18)
3. Configure project trust/permissions for unattended running, connect Tirion to a model (ChatGPT subscription sign-in), then run one small trial cycle and record its cost before setting the shared USD budget cap.
4. Start the crew for the 6-hour run; logs and the morning report land in `runs/`.

## Patrol helper

`src/patrol.js` exports `getIssueCount(issues, includeResolved)`.

## Other tools used

- SonarQube Cloud (quality gate, free for public repos)
- Node.js / npm
- Git / GitHub

> Status (2026-12-19): local scaffold only. Tirion/Omega not yet installed, no public repo created, not registered, not submitted.
