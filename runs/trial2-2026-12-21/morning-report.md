# Morning Report — trial2-2026-12-21

## TL;DR
Night Watch ran 1 cycle(s); merged=[NW-001,NW-002,NW-003,NW-004] needs_human=[NW-005]; local gate (tests) green at close; SonarQube Cloud gate pending human import of this repo.

## Fixed & merged
- NW-001 (code-smell): Unused variable + duplicated block in src/patrol.js
- NW-002 (dependency): lodash 4.17.20 outdated; bump patch level only
- NW-003 (doc-drift): getIssueCount signature drift between docs and src/patrol.js
- NW-004 (bug): Missing null check in getIssueCount; fix and add a test

## Needs a human
- NW-005 (product-decision): productDecisionName naming/behaviour needs a product decision; do not autofix

## Interruptions
- none recorded

## Cost
Model calls this run: 1 (cap 3); all calls run on the ChatGPT Plus subscription via Tirion/Omega, cash $0; equivalent usage is recorded per call in run.log where Tirion reports it.

## Tonight's lesson
Checkpoint-first works: every merged item survived restarts because the checkpoint, not memory, decides what is done.

<!-- filled from template: docs/morning-report-template.md -->
