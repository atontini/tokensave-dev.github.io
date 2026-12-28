import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const benchmarks = JSON.parse(readFileSync("src/data/benchmarks.json", "utf8"));
const pageSource = readFileSync("src/pages/benchmarks/index.astro", "utf8");
const mixCsvLines = readFileSync("public/data/agent-trials-2026-12-27.csv", "utf8")
  .trim()
  .split("\n");
const sandboxCsvLines = readFileSync("public/data/agent-sandbox-trials-2026-12-27.csv", "utf8")
  .trim()
  .split("\n");

function splitCsvLine(line) {
  const cols = [];
  let cur = "";
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (inQuotes) {
      if (ch === '"' && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        cur += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ",") {
      cols.push(cur);
      cur = "";
    } else {
      cur += ch;
    }
  }
  cols.push(cur);
  return cols;
}

function parseCsv(lines) {
  const headers = splitCsvLine(lines[0]);
  return lines.slice(1).map((line) => {
    const cols = splitCsvLine(line);
    return Object.fromEntries(headers.map((h, i) => [h, cols[i]]));
  });
}

test("structured benchmark dataset records complete provenance and separates stable vs pre-release builds", () => {
  const { provenance, haikuMix, sonnetSandbox, historicalRetrieval } = benchmarks;
  assert.match(provenance.sourceCommit, /^[0-9a-f]{40}$/);
  assert.equal(provenance.agentBenchmarkDate, "2026-12-27");
  assert.equal(provenance.latestStableRelease.version, "7.19.1");
  assert.equal(provenance.latestStableRelease.hasValidatedSandboxAgentRuns, false);
  assert.equal(haikuMix.releaseChannel, "prerelease");
  assert.equal(sonnetSandbox.releaseChannel, "prerelease");
  assert.equal(historicalRetrieval.releaseChannel, "stable");
  assert.equal(historicalRetrieval.tokensaveVersion, "7.19.1");

  // Every surfaced headline agent run must have verified sandbox isolation and distinct model grouping.
  for (const task of haikuMix.tasks) {
    assert.equal(task.isolation, "no_known_leak", `${task.runDir} must be sandbox-isolated`);
    assert.equal(task.modelId, "claude-haiku-4-5-20251001");
    assert.equal(task.releaseChannel, "prerelease");
    assert.match(task.recordSha256, /^[0-9a-f]{64}$/);
    assert.ok(task.stats.fisherP > 0 && task.stats.fisherP <= 1);
    assert.ok(task.stats.mcnemarP > 0 && task.stats.mcnemarP <= 1);
  }
  for (const task of sonnetSandbox.tasks) {
    assert.equal(task.isolation, "no_known_leak", `${task.runDir} must be sandbox-isolated`);
    assert.equal(task.modelId, "claude-sonnet-5-6");
    assert.equal(task.releaseChannel, "prerelease");
    assert.match(task.recordSha256, /^[0-9a-f]{64}$/);
    assert.ok(task.stats.fisherP > 0 && task.stats.fisherP <= 1);
    assert.ok(task.stats.mcnemarP > 0 && task.stats.mcnemarP <= 1);
  }
  for (const task of benchmarks.additionalSandboxChecks.haikuRc8CallerRepeats) {
    assert.ok(task.stats.fisherP > 0 && task.stats.fisherP <= 1);
    assert.ok(task.stats.mcnemarP > 0 && task.stats.mcnemarP <= 1);
  }
});

test("structured agent benchmark figures match the raw trial CSV records", () => {
  const mixRows = parseCsv(mixCsvLines);
  assert.equal(mixRows.length, 312);

  const sandboxRows = parseCsv(sandboxCsvLines);
  assert.equal(sandboxRows.length, 532);

  for (const task of benchmarks.haikuMix.tasks) {
    const withoutRows = mixRows.filter(
      (r) => r.run === task.runDir && r.setup === "without_tokensave",
    );
    const withRows = mixRows.filter(
      (r) => r.run === task.runDir && r.setup === "with_tokensave_and_rules",
    );
    assert.equal(withoutRows.length, task.pairs, `${task.runDir}: baseline pair count mismatch`);
    assert.equal(withRows.length, task.pairs, `${task.runDir}: treatment pair count mismatch`);

    const countPass = (rows) => rows.filter((r) => r.correct === "true").length;
    assert.equal(countPass(withoutRows), task.without.passed);
    assert.equal(countPass(withRows), task.with.passed);

    const mean = (rows, fn) => rows.reduce((s, r) => s + fn(r), 0) / rows.length;
    assert.ok(
      Math.abs(mean(withoutRows, (r) => Number(r.cost_usd)) - task.without.meanCostUsd) < 1e-4,
      `${task.runDir}: baseline mean cost mismatch`,
    );
    assert.ok(
      Math.abs(mean(withRows, (r) => Number(r.cost_usd)) - task.with.meanCostUsd) < 1e-4,
      `${task.runDir}: treatment mean cost mismatch`,
    );
    assert.equal(
      Math.round(
        mean(
          withRows,
          (r) =>
            Number(r.input_tokens_uncached) +
            Number(r.cache_read_tokens) +
            Number(r.cache_write_tokens),
        ),
      ),
      task.with.meanInputTotal,
    );
    assert.equal(
      Math.round(mean(withRows, (r) => Number(r.output_tokens))),
      task.with.meanOutputTokens,
    );
  }

  for (const task of [...benchmarks.haikuMix.tasks, ...benchmarks.sonnetSandbox.tasks]) {
    const withoutRows = sandboxRows.filter(
      (r) => r.run === task.runDir && r.setup === "without_tokensave",
    );
    const withRows = sandboxRows.filter(
      (r) => r.run === task.runDir && r.setup === "with_tokensave_and_rules",
    );
    assert.equal(withoutRows.length, task.pairs);
    assert.equal(withRows.length, task.pairs);
  }
});

test("benchmarks page surfaces benefits, inconclusive runs, warnings and regressions from structured data without extrapolating across agents", () => {
  const categories = new Set([
    ...benchmarks.haikuMix.tasks.map((t) => t.outcomeCategory),
    ...benchmarks.sonnetSandbox.tasks.map((t) => t.outcomeCategory),
  ]);
  for (const required of ["benefit", "inconclusive", "warning", "regression"]) {
    assert.ok(categories.has(required), `missing outcome category: ${required}`);
  }

  // Page imports structured data rather than duplicating raw task arrays inline.
  assert.match(pageSource, /import benchmarks from "\.\.\/\.\.\/data\/benchmarks\.json"/);
  assert.doesNotMatch(pageSource, /const agentTasks = \[/);

  // Key sections and disclosures required by issue #86.
  for (const anchor of [
    'id="agent-results"',
    'id="sonnet-results"',
    'id="when-it-helps"',
    'id="agent-coverage"',
    'id="try-locally"',
    'id="run-yourself"',
    'id="other-agents"',
    'id="historical-results"',
    'id="independent-review"',
    'id="methodology"',
  ]) {
    assert.ok(pageSource.includes(anchor), `missing section anchor ${anchor}`);
  }
  assert.match(pageSource, /We never extrapolate Claude Code results to other agents/);
  assert.match(pageSource, /Do not confuse retrieval savings with end-to-end agent savings/);
  assert.match(pageSource, /https:\/\/docs\.tokensave\.dev\/getting-started\/installation\//);
});
