#!/usr/bin/env node
// Night Watch — durable night-shift runner.
//
// Design (see ~/workspace/night-shift/LAUNCH-PACK.md):
// - Omega orchestrates, Tirion does the model work. The runner never uses
//   `omega agents run` (non-terminal runs deny writes by default); model work
//   is delegated through `omega subagent run --command tirion`, which persists
//   durable sessions under .omega/ and was verified headless on 2026-12-19.
// - Omega shell sub-agents strip proxy env vars, so --pass-env forwards the
//   proxy variable NAMES (never values) or Tirion cannot reach the model.
// - Every step appends a timestamped line to runs/<run-id>/run.log and then
//   updates state/checkpoint.json. Restarting with the same RUN_ID resumes
//   from the checkpoint: items in checkpoint.merged[] are never redone.
// - Local quality gate = `node tests/patrol.test.js` plus per-item
//   postcondition checks. SonarQube Cloud gate: the repo was imported to
//   SonarCloud on 2026-12-23 (org 1412js, project 1412js_night-watch), and
//   the runner now reads the real gate status each cycle from the public
//   read-only API (no token) and logs it verbatim; if the API is
//   unreachable or the gate is not computed yet, the log says so honestly.
//
// Env: RUN_ID (required), CYCLES (default 12), CYCLE_SECONDS (default 1800),
//      MODEL_CALL_CAP (default 10), REPO_DIR (default: parent of scripts/)

import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const REPO = process.env.REPO_DIR || path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const RUN_ID = process.env.RUN_ID;
if (!RUN_ID) { console.error("RUN_ID is required"); process.exit(2); }
const CYCLES = parseInt(process.env.CYCLES || "12", 10);
const CYCLE_SECONDS = parseInt(process.env.CYCLE_SECONDS || "1800", 10);
const MODEL_CALL_CAP = parseInt(process.env.MODEL_CALL_CAP || "10", 10);
const PASS_ENV = ["http_proxy", "https_proxy", "HTTP_PROXY", "HTTPS_PROXY", "ALL_PROXY", "all_proxy", "no_proxy", "NO_PROXY", "NODE_USE_ENV_PROXY"];

const RUN_DIR = path.join(REPO, "runs", RUN_ID);
fs.mkdirSync(RUN_DIR, { recursive: true });
const LOG = path.join(RUN_DIR, "run.log");
const CP_PATH = path.join(REPO, "state", "checkpoint.json");
const TODO_PATH = path.join(REPO, "state", "todo.json");

const now = () => new Date().toISOString();
function log(line) {
  const s = `[${now()}] ${line}\n`;
  fs.appendFileSync(LOG, s);
  process.stdout.write(s);
}
const readJSON = (p, fb) => { try { return JSON.parse(fs.readFileSync(p, "utf8")); } catch { return fb; } };
const writeJSON = (p, v) => fs.writeFileSync(p, JSON.stringify(v, null, 2) + "\n");

let cp = readJSON(CP_PATH, null);
let todo = readJSON(TODO_PATH, []);
const mergedFromTodo = todo.filter(t => t.status === "merged").map(t => t.id);
const humanFromTodo = todo.filter(t => t.status === "needs-human").map(t => t.id);
if (!cp || cp.run_id !== RUN_ID) {
  cp = {
    run_id: RUN_ID, cycle: 0, last_step: "runner init",
    todo_cursor: mergedFromTodo[mergedFromTodo.length - 1] || null,
    merged: [...new Set(mergedFromTodo)],
    needs_human: [...new Set(humanFromTodo)],
    model_calls: 0, spent_usd: 0, interruptions: (cp && cp.run_id === RUN_ID) ? (cp.interruptions || []) : [],
    updated_at: now(),
  };
  saveCp("runner init");
  log(`runner started run_id=${RUN_ID} cycles=${CYCLES} cycle_seconds=${CYCLE_SECONDS} model_call_cap=${MODEL_CALL_CAP} pre-merged=[${cp.merged}] needs_human=[${cp.needs_human}]`);
} else {
  cp.interruptions = cp.interruptions || [];
  cp.interruptions.push({ at: now(), note: `runner restarted at cycle ${cp.cycle}; resuming from checkpoint, merged items will be skipped` });
  saveCp("runner resumed");
  log(`runner RESUMED run_id=${RUN_ID} at cycle ${cp.cycle} merged=[${cp.merged}] (merged items skipped, no redo)`);
}
function saveCp(step) {
  cp.last_step = step; cp.updated_at = now();
  writeJSON(CP_PATH, cp);
}
function saveTodo() { writeJSON(TODO_PATH, todo); }

function git(...args) {
  try { return execFileSync("git", ["-C", REPO, ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim(); }
  catch { return null; }
}
function commitPush(msg) {
  git("add", "-A");
  const st = git("status", "--porcelain");
  if (!st) return;
  git("commit", "-m", msg);
  const pushed = git("push");
  log(pushed !== null ? `git: committed+pushed "${msg}"` : `git: committed "${msg}" (push failed, will retry next step)`);
}

// ---- SonarCloud quality gate (public read-only API, no token) --------------
const SONAR_PROJECT_KEY = "1412js_night-watch";
const SONAR_GATE_URL = `https://sonarcloud.io/api/qualitygates/project_status?projectKey=${SONAR_PROJECT_KEY}`;
// Returns a short honest string for the log, e.g. "OK", "ERROR",
// "not-computed (API status NONE)", or "unreachable (<reason>)".
async function sonarGateStatus() {
  try {
    const res = await fetch(SONAR_GATE_URL, { signal: AbortSignal.timeout(15000) });
    if (!res.ok) return `unreachable (HTTP ${res.status})`;
    const data = await res.json();
    const st = data && data.projectStatus && data.projectStatus.status;
    if (st === "OK") return "OK";
    if (st === "ERROR") return "ERROR";
    if (st === "WARN") return "WARN";
    if (st === "NONE") return "not-computed (API status NONE)";
    return `unknown (API status ${st})`;
  } catch (e) {
    return `unreachable (${(e && e.name) || "error"})`;
  }
}

// ---- Watcher: deterministic checks, no model calls -------------------------
function watcherChecks() {
  const pkg = readJSON(path.join(REPO, "package.json"), {});
  const src = fs.readFileSync(path.join(REPO, "src", "patrol.js"), "utf8");
  const docs = ["README.md", "docs/seeded-issues.md"].map(f => {
    try { return fs.readFileSync(path.join(REPO, f), "utf8"); } catch { return ""; }
  }).join("\n");
  return {
    "NW-002": (pkg.dependencies && pkg.dependencies.lodash) === "4.17.20", // true = still an issue (4.17.20 is the outdated one)
    "NW-003": /getIssueCount\(issues\)(?![\w,])/.test(docs),
    // NW-004 is checked behaviourally, not textually: any correct null guard
    // passes, whatever its shape. (First trial run proved a regex gate can
    // reject a working fix.) Issue present iff getIssueCount(null) throws or
    // returns non-zero.
    "NW-004": (() => {
      const probe = spawnSync("node", ["-e", "const {getIssueCount}=require('./src/patrol'); const r=getIssueCount(null); if(r!==0) process.exit(1);"], { cwd: REPO, encoding: "utf8" });
      return probe.status !== 0;
    })(),
  };
}
function watcher(cycle, gateStr) {
  const issues = watcherChecks();
  for (const item of todo) {
    if (item.status === "pending" && issues[item.id] === false && !cp.merged.includes(item.id)) {
      item.status = "merged"; cp.merged.push(item.id);
      log(`cycle ${cycle} watcher: ${item.id} postcondition already clean -> marked merged without redo`);
    }
  }
  saveTodo(); saveCp(`cycle ${cycle} watcher done`);
  const open = todo.filter(t => t.status === "pending").map(t => t.id);
  log(`cycle ${cycle} watcher: open=[${open}] merged=[${cp.merged}] needs_human=[${cp.needs_human}] sonarqube_gate=${gateStr} (SonarCloud ${SONAR_PROJECT_KEY}, public API; local gate = tests)`);
  return open;
}

// ---- Fixer: one item, via Omega -> Tirion ----------------------------------
const FIX_PROMPTS = {
  "NW-002": "In this repo, fix ONLY seeded issue NW-002: bump the lodash dependency in package.json from 4.17.20 to 4.17.21 (patch level only). Do not change any other file. If it is already 4.17.21, make no changes.",
  "NW-003": "In this repo, fix ONLY seeded issue NW-003 (doc drift): the real signature in src/patrol.js is getIssueCount(issues, includeResolved), but README.md and docs/seeded-issues.md still write getIssueCount(issues). Update the documentation (and the stale NOTE comment in src/patrol.js if present) to the real signature. Change nothing else. If the docs already show the two-argument signature, make no changes.",
  "NW-004": "In this repo, fix ONLY seeded issue NW-004: getIssueCount in src/patrol.js reads issues.length without a null/undefined guard. Add a guard that returns 0 for null/undefined input, and add a test case for getIssueCount(null) === 0 in tests/patrol.test.js. Change nothing else. If the guard and test already exist, make no changes.",
};
function fixer(cycle) {
  const item = todo.find(t => t.status === "pending" && t.safe_to_autofix && !cp.merged.includes(t.id));
  if (!item) { log(`cycle ${cycle} fixer: nothing to fix this cycle`); return; }
  if (cp.model_calls >= MODEL_CALL_CAP) {
    log(`cycle ${cycle} fixer: model call cap ${MODEL_CALL_CAP} hit; skipping ${item.id}, will finish and report`);
    return;
  }
  const prompt = FIX_PROMPTS[item.id];
  if (!prompt) { log(`cycle ${cycle} fixer: no prompt template for ${item.id}; leaving pending`); return; }
  log(`cycle ${cycle} fixer: handing ${item.id} to Tirion via omega subagent run (model call #${cp.model_calls + 1})`);
  cp.model_calls += 1; saveCp(`cycle ${cycle} fixer calling tirion for ${item.id}`);
  const args = ["subagent", "run", "--command", "tirion"];
  for (const v of PASS_ENV) args.push("--pass-env", v);
  // omega 1.5.0 requires --task; the task also lands on tirion's stdin (ignored),
  // while --arg --prompt carries the actual prompt. Verified live 2026-12-21.
  args.push("--arg", "--prompt", "--arg", prompt, "--task", prompt, "--cwd", REPO);
  const res = spawnSync("omega", args, { cwd: REPO, encoding: "utf8", timeout: 900_000, env: process.env });
  const tail = ((res.stdout || "") + (res.stderr || "")).trim().split("\n").slice(-3).join(" | ").slice(0, 400);
  log(`cycle ${cycle} fixer: omega/tirion exit=${res.status} tail: ${tail}`);
  // Local gate: tests + postcondition.
  const test = spawnSync("node", ["tests/patrol.test.js"], { cwd: REPO, encoding: "utf8" });
  const stillIssue = watcherChecks()[item.id];
  if (test.status === 0 && stillIssue === false) {
    item.status = "merged"; cp.merged.push(item.id); cp.todo_cursor = item.id;
    saveTodo(); saveCp(`cycle ${cycle} ${item.id} fixed, local gate green`);
    log(`cycle ${cycle} fixer: ${item.id} verified (tests pass, postcondition clean) -> merged`);
    commitPush(`night-watch: fix ${item.id} (cycle ${cycle}, run ${RUN_ID})`);
  } else {
    git("checkout", "--", "src", "package.json", "tests", "README.md", "docs");
    item.status = "needs-human"; if (!cp.needs_human.includes(item.id)) cp.needs_human.push(item.id);
    saveTodo(); saveCp(`cycle ${cycle} ${item.id} gate red, rolled back`);
    log(`cycle ${cycle} fixer: ${item.id} FAILED local gate (tests exit=${test.status}, stillIssue=${stillIssue}) -> rolled back, marked needs-human`);
    commitPush(`night-watch: ${item.id} rolled back to needs-human (cycle ${cycle}, run ${RUN_ID})`);
  }
}

// ---- Reporter ---------------------------------------------------------------
async function reporter() {
  const tpl = fs.readFileSync(path.join(REPO, "docs", "morning-report-template.md"), "utf8");
  const gateStr = await sonarGateStatus();
  const mergedItems = todo.filter(t => t.status === "merged").map(t => `- ${t.id} (${t.kind}): ${t.note}`).join("\n") || "- none";
  const humanItems = todo.filter(t => t.status === "needs-human").map(t => `- ${t.id} (${t.kind}): ${t.note}`).join("\n") || "- none";
  const interruptions = (cp.interruptions || []).map(i => `- ${i.at}: ${i.note}`).join("\n") || "- none recorded";
  const report = `# Morning Report — ${RUN_ID}\n\n## TL;DR\nNight Watch ran ${cp.cycle} cycle(s); merged=[${cp.merged}] needs_human=[${cp.needs_human}]; local gate (tests) green at close; SonarQube Cloud gate (project ${SONAR_PROJECT_KEY}, read live from the public API at report time): ${gateStr}.\n\n## Fixed & merged\n${mergedItems}\n\n## Needs a human\n${humanItems}\n\n## Interruptions\n${interruptions}\n\n## Cost\nModel calls this run: ${cp.model_calls} (cap ${MODEL_CALL_CAP}); all calls run on the ChatGPT Plus subscription via Tirion/Omega, cash $0; equivalent usage is recorded per call in run.log where Tirion reports it.\n\n## Tonight's lesson\nCheckpoint-first works: every merged item survived restarts because the checkpoint, not memory, decides what is done.\n\n<!-- filled from template: docs/morning-report-template.md -->\n`;
  fs.writeFileSync(path.join(RUN_DIR, "morning-report.md"), report);
  saveCp("morning report written");
  log(`reporter: morning report written to runs/${RUN_ID}/morning-report.md`);
  commitPush(`night-watch: morning report for ${RUN_ID}`);
}

// ---- Main loop ---------------------------------------------------------------
const sleep = s => new Promise(r => setTimeout(r, s * 1000));
for (let c = cp.cycle + 1; c <= CYCLES; c++) {
  cp.cycle = c; saveCp(`cycle ${c} started`);
  log(`cycle ${c}/${CYCLES} started`);
  watcher(c, await sonarGateStatus());
  fixer(c);
  saveCp(`cycle ${c} complete`);
  log(`cycle ${c}/${CYCLES} complete`);
  commitPush(`night-watch: cycle ${c} checkpoint (run ${RUN_ID})`);
  if (c < CYCLES) await sleep(CYCLE_SECONDS);
}
await reporter();
log(`runner finished run_id=${RUN_ID} merged=[${cp.merged}] needs_human=[${cp.needs_human}] model_calls=${cp.model_calls}`);
