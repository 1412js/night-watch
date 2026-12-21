// Sample code patrolled by Night Watch. It intentionally contains the seeded
// issues listed in docs/seeded-issues.md so the crew has real, fixable work.

function formatStatus(gate) {
  if (gate === "green") {
    return "GREEN";
  }
  return "RED";
}

function summariseGate(gate) {
  return formatStatus(gate);
}

// NOTE: README documents this as getIssueCount(issues, includeResolved) — see seeded issue 3.
function getIssueCount(issues, includeResolved) {
  if (issues === null || issues === undefined) {
    return 0;
  }
  return issues.length;
}

function productDecisionName() {
  // seeded issue 5: naming/behaviour needs a product decision — do NOT autofix.
  return "thingy";
}

module.exports = { formatStatus, summariseGate, getIssueCount, productDecisionName };
