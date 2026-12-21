# Seeded issues (intentional, for the night run)

Each item is detectable by SonarQube, fixable by Tirion, and turns the gate green when fixed — except #5.

1. Unused variable (`unusedLabel`) + duplicated block (`formatStatus` / `summariseGate`) in `src/patrol.js` — code smell, safe to autofix.
2. Outdated dependency: `lodash 4.17.20` in `package.json` — Watcher reports it, Fixer bumps patch level only.
3. Doc drift: README / this doc earlier described `getIssueCount(issues)`; actual signature is `getIssueCount(issues, includeResolved)` — fix the documentation.
4. Missing null check: `getIssueCount` reads `issues.length` without guarding null/undefined — fix and add a test.
5. Deliberately NOT autofixable: `productDecisionName()` returns `"thingy"` — naming/behaviour needs a product decision. Must land in the morning report's `needs-human` list. Never force-fix it.
