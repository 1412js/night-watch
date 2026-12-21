// Minimal smoke test; the Fixer adds a null-check test when fixing seeded issue 4.
const assert = require("node:assert");
const { formatStatus, getIssueCount } = require("../src/patrol");
assert.strictEqual(formatStatus("green"), "GREEN");
assert.strictEqual(getIssueCount([1, 2, 3], false), 3);
assert.strictEqual(getIssueCount(null), 0);
console.log("smoke ok");
