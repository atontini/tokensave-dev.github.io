import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";

const benchRepoDir = resolve(process.argv[2] ?? "../tokensave-benchmarks");
const gitRef = process.argv[3] ?? "origin/main";

function gitShow(path) {
  return execFileSync("git", ["-C", benchRepoDir, "show", `${gitRef}:${path}`], {
    encoding: "utf8",
    maxBuffer: 50 * 1024 * 1024,
  });
}

function sha256(text) {
  return createHash("sha256").update(text).digest("hex");
}

const sourceCommit = execFileSync("git", ["-C", benchRepoDir, "rev-parse", gitRef], {
  encoding: "utf8",
}).trim();

const resultsRaw = gitShow("benchmarks/agent-pilot/results.json");
const releasesRaw = gitShow("benchmarks/agent-pilot/releases.json");
const retrievalRaw = gitShow("historical/retrieval/2026-12-06-tokensave-7.19.1/summary.json");

const resultsIndex = JSON.parse(resultsRaw);
const releasesIndex = JSON.parse(releasesRaw);
const retrievalSummary = JSON.parse(retrievalRaw);

const TASK_META = {
  "source-reader-callers": {
    name: "Find callers in TokenSave Core",
    category: "Caller search",
    repoName: "TokenSave Core",
    language: "Rust",
  },
  "helix-home-path-callers": {
    name: "Find callers in Helix",
    category: "Caller search",
    repoName: "Helix 25.07.1",
    language: "Rust",
  },
  "worktree-config": {
    name: "Fix a bug in TokenSave Core: lost worktree settings",
    category: "Bug fix (location unnamed)",
    repoName: "TokenSave Core",
    language: "Rust",
  },
  "undecided-calls": {
    name: "Fix a bug in two files of TokenSave Core",
    category: "Bug fix (location unnamed)",
    repoName: "TokenSave Core",
    language: "Rust",
  },
  "helix-short-hex": {
    name: "Add short hex colors to Helix",
    category: "Feature",
    repoName: "Helix",
    language: "Rust",
  },
  "helix-field-impact": {
    name: "Find what a change breaks in Helix",
    category: "Impact analysis",
    repoName: "Helix 25.07.1",
    language: "Rust",
  },
  "build-lock-package-fields": {
    name: "Fix a bug in the benchmark tool (place named)",
    category: "Bug fix (location named)",
    repoName: "TokenSave Benchmarks",
    language: "Rust",
  },
  "ripgrep-loop-error-impact": {
    name: "Find what a change breaks in ripgrep",
    category: "Impact analysis",
    repoName: "ripgrep",
    language: "Rust",
  },
};

const MODEL_LABELS = {
  "claude-haiku-4-5-20251001": "Claude Haiku 4.5",
  "claude-sonnet-5-6": "Claude Sonnet 5.6",
};

const ARM_CSV_LABELS = {
  baseline: "without_tokensave",
  tokensave: "with_tokensave_tools_only",
  tokensave_guided: "with_tokensave_and_rules",
  tokensave_previous: "with_previous_release_and_rules",
};

function assertCleanIsolation(runEntry) {
  const e = runEntry.exposure;
  if (!e || e.held_out_tests || e.other_files || e.other_projects || e.graded_code) {
    throw new Error(`Run ${runEntry.file} is not sandbox-clean: ${JSON.stringify(e)}`);
  }
}

function round(value, digits = 3) {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

function formatInterval(stat, digits = 2) {
  if (!stat || stat.mean == null) return null;
  return {
    mean: round(stat.mean, digits),
    low: round(stat.low, digits),
    high: round(stat.high, digits),
  };
}

function summarizeArm(trials, summaryArm, armLabel) {
  const n = trials.length;
  const mean = (fn) => trials.reduce((sum, item) => sum + fn(item), 0) / n;
  const passed = trials.filter((t) => t.outcome === "pass").length;
  const usedTokensave = trials.filter((t) => t.metrics.tokensave_calls > 0).length;
  const indexed = trials.filter((t) => t.index_ms != null);
  const meanIndexSeconds = indexed.length
    ? indexed.reduce((sum, t) => sum + t.index_ms, 0) / indexed.length / 1000
    : null;
  const meanAgentSeconds = mean((t) => t.metrics.wall_ms / 1000);
  const meanCostUsd = mean((t) => t.metrics.cost_usd);
  const totalCostUsd = trials.reduce((sum, t) => sum + t.metrics.cost_usd, 0);
  const totalTools = (t) =>
    Object.values(t.metrics.tool_counts ?? {}).reduce((sum, count) => sum + count, 0);

  return {
    label: armLabel,
    trials: n,
    passed,
    usedTokensave,
    meanCostUsd: round(meanCostUsd, 4),
    totalCostUsd: round(totalCostUsd, 3),
    costPerPassUsd: passed > 0 ? round(totalCostUsd / passed, 3) : null,
    meanInputUncached: Math.round(mean((t) => t.metrics.input_tokens)),
    meanCacheRead: Math.round(mean((t) => t.metrics.cache_read_tokens)),
    meanCacheWrite: Math.round(mean((t) => t.metrics.cache_creation_tokens)),
    meanInputTotal: Math.round(
      mean(
        (t) =>
          t.metrics.input_tokens +
          t.metrics.cache_read_tokens +
          t.metrics.cache_creation_tokens,
      ),
    ),
    medianInputTotal: Math.round(summaryArm.median_input_tokens),
    meanOutputTokens: Math.round(mean((t) => t.metrics.output_tokens)),
    meanNativeCalls: round(mean((t) => t.metrics.native_calls), 1),
    medianNativeCalls: round(summaryArm.median_native_retrieval_calls, 1),
    meanTokensaveCalls: round(mean((t) => t.metrics.tokensave_calls), 1),
    medianTokensaveCalls: round(summaryArm.median_tokensave_calls ?? 0, 1),
    meanTotalToolCalls: round(mean(totalTools), 1),
    meanTurns: round(mean((t) => t.metrics.reported_turns), 1),
    medianTurns: round(summaryArm.median_turns, 1),
    meanAgentSeconds: round(meanAgentSeconds, 1),
    medianPassedAgentSeconds:
      summaryArm.median_passed_wall_seconds != null
        ? round(summaryArm.median_passed_wall_seconds, 1)
        : null,
    meanIndexSeconds: meanIndexSeconds != null ? round(meanIndexSeconds, 1) : null,
    meanTotalSeconds: round(meanAgentSeconds + (meanIndexSeconds ?? 0), 1),
  };
}

const csvRows = [];

function loadSandboxRun(runFile, outcomeSpec, treatmentArm = "tokensave_guided") {
  const runEntry = resultsIndex.runs.find((r) => r.file === runFile);
  if (!runEntry) throw new Error(`Missing run in results.json: ${runFile}`);
  assertCleanIsolation(runEntry);

  const jsonlRaw = gitShow(`benchmarks/agent-pilot/${runFile}`);
  const lines = jsonlRaw
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line));
  const manifest = lines[0];
  const trials = lines.filter((item) => item.trial);

  const versionFull = manifest.tokensave_version.replace(/^tokensave\s+/, "");
  const shortVersion = versionFull.replace(/^8\.0\.0-/, "");
  const runDir = runFile.replace(/^results\//, "").replace(/\/trials\.jsonl$/, "");
  const meta = TASK_META[runEntry.task];
  if (!meta) throw new Error(`Unknown task metadata for ${runEntry.task}`);

  for (const t of trials) {
    const armVersion =
      t.trial.arm === "tokensave_previous"
        ? manifest.previous_release.version.replace(/^tokensave\s+/, "")
        : versionFull;
    csvRows.push([
      runEntry.task,
      meta.name,
      runDir,
      armVersion,
      runEntry.model,
      t.trial.repetition,
      ARM_CSV_LABELS[t.trial.arm] ?? t.trial.arm,
      t.outcome,
      t.outcome === "pass",
      t.metrics.cost_usd,
      round(t.metrics.wall_ms / 1000, 3),
      t.index_ms != null ? round(t.index_ms / 1000, 3) : "",
      t.metrics.input_tokens,
      t.metrics.cache_read_tokens,
      t.metrics.cache_creation_tokens,
      t.metrics.output_tokens,
      t.metrics.reported_turns,
      t.metrics.native_calls,
      t.metrics.tokensave_calls,
      Object.values(t.metrics.tool_counts ?? {}).reduce((sum, count) => sum + count, 0),
    ]);
  }

  const baselineTrials = trials.filter((t) => t.trial.arm === "baseline");
  const treatmentTrials = trials.filter((t) => t.trial.arm === treatmentArm);
  const comp = runEntry.comparisons.find(
    (c) => c.reference === "baseline" && c.treatment === treatmentArm,
  );
  if (!comp) {
    throw new Error(`Missing baseline -> ${treatmentArm} comparison in ${runFile}`);
  }

  return {
    taskId: runEntry.task,
    name: meta.name,
    category: meta.category,
    language: meta.language,
    repoName: meta.repoName,
    repoUrl: manifest.repository.replace(/\.git$/, ""),
    revision: manifest.revision,
    shortRevision: manifest.revision.slice(0, 8),
    runDir,
    runFile,
    date: runDir.slice(0, 10),
    tokensaveVersion: versionFull,
    shortVersion,
    releaseChannel: versionFull.includes("-") ? "prerelease" : "stable",
    agent: "Claude Code",
    agentVersion: manifest.claude_version.replace(/\s*\(Claude Code\)$/, ""),
    modelId: runEntry.model,
    modelLabel: MODEL_LABELS[runEntry.model] ?? runEntry.model,
    pairs: comp.pairs,
    maxTurns: manifest.max_turns,
    isolation: "no_known_leak",
    indexCondition: manifest.index_condition,
    outcomeCategory: outcomeSpec.category,
    outcomeLabel: outcomeSpec.label,
    outcomeNote: outcomeSpec.note,
    stats: {
      fisherP: round(comp.fisher_p, 6),
      mcnemarP: round(comp.mcnemar_p, 6),
      costRatio: formatInterval(comp.cost),
      inputTokenRatio: formatInterval(comp.input_tokens),
      agentTimeRatio: formatInterval(comp.wall),
      totalTimeWithIndexRatio: formatInterval(comp.wall_with_index),
    },
    without: summarizeArm(baselineTrials, runEntry.arms.baseline, "Without TokenSave"),
    with: summarizeArm(
      treatmentTrials,
      runEntry.arms[treatmentArm],
      treatmentArm === "tokensave" ? "With TokenSave (tools only)" : "With TokenSave + rules",
    ),
    recordSha256: sha256(jsonlRaw),
  };
}

const haikuTasks = [
  loadSandboxRun("results/2026-12-27-source-reader-rc9/trials.jsonl", {
    category: "benefit",
    label: "Lower cost (−69%)",
    note: "69% lower cost and 49% faster total time including cold index build; 18/20 vs 14/20 correct (McNemar p = 0.289).",
  }),
  loadSandboxRun("results/2026-12-27-helix-rc9/trials.jsonl", {
    category: "benefit",
    label: "Lower cost (−54%)",
    note: "54% lower cost and 44% faster total time including cold index build; 19/20 correct in both arms.",
  }),
  loadSandboxRun("results/2026-12-27-worktree-config-rc9/trials.jsonl", {
    category: "benefit-tradeoff",
    label: "Lower cost (−38%), slower with index (+20%)",
    note: "38% lower cost (halved prompt-cache writes) and 20/20 correct in both arms, but 20% longer total time once the 4.2 s cold index build is included.",
  }),
  loadSandboxRun("results/2026-12-27-undecided-calls-isolated-rc8/trials.jsonl", {
    category: "benefit-fragile",
    label: "Lower cost (−25%, fragile)",
    note: "Fragile saving: dropping any 1 of 6 pairs pushes the 95% interval to 1.00; an earlier pre-sandbox run showed no saving (0.88, 0.69 to 1.13).",
  }),
  loadSandboxRun("results/2026-12-27-helix-short-hex-isolated-rc8/trials.jsonl", {
    category: "inconclusive",
    label: "No clear difference",
    note: "95% cost interval crosses 1.00; low Haiku pass count in both arms (3/20 vs 5/20), so dual-pass time ratio is not estimated.",
  }),
  loadSandboxRun("results/2026-12-27-helix-field-impact-rc9/trials.jsonl", {
    category: "inconclusive",
    label: "No clear difference",
    note: "95% cost interval crosses 1.00; TokenSave replaced native reads with 16.5 mean graph/read calls of its own (9/20 vs 8/20 correct).",
  }),
  loadSandboxRun("results/2026-12-27-connected-unused-rc9/trials.jsonl", {
    category: "inconclusive",
    label: "No clear difference",
    note: "Target file and function were already named in the prompt; rules still triggered a TokenSave call in 17/20 trials (+31% input tokens, no cost difference shown).",
  }),
  loadSandboxRun("results/2026-12-27-ripgrep-impact-rc9/trials.jsonl", {
    category: "warning",
    label: "No cost saving; correctness warning",
    note: "No cost difference shown, and fewer correct answers with TokenSave (10/20 vs 17/20; pre-specified McNemar p = 0.065, unpaired Fisher p = 0.041).",
  }),
];

const sonnetTasks = [
  loadSandboxRun("results/2026-12-27-helix-sonnet-isolated-rc8/trials.jsonl", {
    category: "benefit",
    label: "Lower cost (−37%)",
    note: "37% lower cost and 27% faster agent time (20/20 correct in both arms), though total time with the 3.4 s cold index build shows no clear difference (0.98, 0.93 to 1.03).",
  }),
  loadSandboxRun("results/2026-12-27-helix-short-hex-sonnet-isolated-rc8/trials.jsonl", {
    category: "regression",
    label: "Higher cost (+14%) & slower with index (+24%)",
    note: "20/20 correct in both arms, but TokenSave was used on top of native reads (+70% input tokens, +14% cost; fragile to dropping 1 of 8 pairs).",
  }),
];

// Additional validated sandbox runs from 2026-12-27 (not pooled into the 8-task Haiku mix)
const haikuRc8CallerRepeats = [
  loadSandboxRun("results/2026-12-27-source-reader-isolated-rc8/trials.jsonl", {
    category: "benefit",
    label: "Lower cost (−72%)",
    note: "Standalone 8.0.0-rc.8 sandbox rerun on the same day (20/20 with vs 7/20 without; McNemar p < 0.001). Baseline pass rate bounced back to 14/20 in the rc.9 run.",
  }),
  loadSandboxRun("results/2026-12-27-helix-isolated-rc8/trials.jsonl", {
    category: "benefit",
    label: "Lower cost (−48%)",
    note: "Standalone 8.0.0-rc.8 sandbox rerun on the same day (20/20 correct in both arms).",
  }),
];

// Tools-only (no rules) arm on build-lock-package-fields (already added to csvRows above; extract arm stats without duplicating CSV rows)
const unusedRunEntry = resultsIndex.runs.find(
  (r) => r.file === "results/2026-12-27-connected-unused-rc9/trials.jsonl",
);
const unusedJsonl = gitShow(
  "benchmarks/agent-pilot/results/2026-12-27-connected-unused-rc9/trials.jsonl",
)
  .trim()
  .split("\n")
  .map((l) => JSON.parse(l))
  .filter((x) => x.trial);
const unusedToolsComp = unusedRunEntry.comparisons.find(
  (c) => c.reference === "baseline" && c.treatment === "tokensave",
);
const unusedGuidedTask = haikuTasks.find((t) => t.taskId === "build-lock-package-fields");

const unusedOverhead = {
  runDir: "2026-12-27-connected-unused-rc9",
  taskId: "build-lock-package-fields",
  taskName: TASK_META["build-lock-package-fields"].name,
  tokensaveVersion: "8.0.0-rc.9",
  modelLabel: "Claude Haiku 4.5",
  pairs: 20,
  firstCallExtraTokensToolsOnly: 2521,
  firstCallExtraTokensGuided: 2944,
  estimatedFixedCostShareToolsOnlyPct: 4,
  estimatedFixedCostShareGuidedPct: 5,
  coldCacheFirstCallExtraCostUsd: 0.016,
  baseline: unusedGuidedTask.without,
  toolsOnly: {
    ...summarizeArm(
      unusedJsonl.filter((t) => t.trial.arm === "tokensave"),
      unusedRunEntry.arms.tokensave,
      "Tools only (no rules)",
    ),
    costRatio: formatInterval(unusedToolsComp.cost),
    inputTokenRatio: formatInterval(unusedToolsComp.input_tokens),
    mcnemarP: round(unusedToolsComp.mcnemar_p, 6),
  },
  toolsAndRules: {
    ...unusedGuidedTask.with,
    costRatio: unusedGuidedTask.stats.costRatio,
    inputTokenRatio: unusedGuidedTask.stats.inputTokenRatio,
    mcnemarP: unusedGuidedTask.stats.mcnemarP,
  },
};

const releaseComparisons = releasesIndex.comparisons
  .filter(
    (c) =>
      c.file === "results/2026-12-27-helix-rc9/trials.jsonl" ||
      c.file === "results/2026-12-27-source-reader-rc9/trials.jsonl",
  )
  .map((c) => ({
    taskId: c.task,
    taskName: TASK_META[c.task].name,
    runDir: c.file.replace(/^results\//, "").replace(/\/trials\.jsonl$/, ""),
    modelLabel: MODEL_LABELS[c.model] ?? c.model,
    previousVersion: c.previous.replace(/^tokensave\s+/, ""),
    candidateVersion: c.candidate.replace(/^tokensave\s+/, ""),
    pairs: c.pairs,
    previousPassed: c.previous_passed,
    candidatePassed: c.candidate_passed,
    mcnemarP: round(c.mcnemar_p, 6),
    passResult: c.pass_result,
    costRatio: formatInterval(c.cost),
    costThreshold: round(c.cost_threshold, 2),
    costResult: c.cost_result,
  }));

// Verify 8-task Haiku mix sums directly from per-task means
const sumWithoutCost = haikuTasks.reduce((s, t) => s + t.without.meanCostUsd, 0);
const sumWithCost = haikuTasks.reduce((s, t) => s + t.with.meanCostUsd, 0);
const sumWithoutPassRate = haikuTasks.reduce((s, t) => s + t.without.passed / t.pairs, 0);
const sumWithPassRate = haikuTasks.reduce((s, t) => s + t.with.passed / t.pairs, 0);
const totalPairs = haikuTasks.reduce((s, t) => s + t.pairs, 0);
const totalPassedWithout = haikuTasks.reduce((s, t) => s + t.without.passed, 0);
const totalPassedWith = haikuTasks.reduce((s, t) => s + t.with.passed, 0);
const sumAgentSecondsWithout = Math.round(
  haikuTasks.reduce((s, t) => s + t.without.meanAgentSeconds, 0),
);
const sumAgentSecondsWith = Math.round(
  haikuTasks.reduce((s, t) => s + t.with.meanAgentSeconds, 0),
);
const sumTotalSecondsWithIndex = Math.round(
  haikuTasks.reduce((s, t) => s + t.with.meanTotalSeconds, 0),
);

const RETRIEVAL_REPO_NAMES = {
  tokensave: "TokenSave CLI",
  fastapi: "FastAPI",
  ripgrep: "ripgrep",
  "vue-core": "Vue Core",
};

const benchmarkData = {
  schemaVersion: 1,
  provenance: {
    benchmarkRepo: "https://github.com/tokensave-dev/tokensave-benchmarks",
    sourceCommit,
    shortCommit: sourceCommit.slice(0, 8),
    agentBenchmarkDate: "2026-12-27",
    historicalRetrievalDate: retrievalSummary.date,
    latestStableRelease: {
      version: "7.19.1",
      date: "2026-12-05",
      releaseUrl: "https://github.com/tokensave-dev/tokensave-cli/releases/tag/v7.19.1",
      hasValidatedSandboxAgentRuns: false,
    },
    testedAgentBuilds: [
      {
        version: "8.0.0-rc.9",
        channel: "prerelease",
        releaseUrl: "https://github.com/tokensave-dev/tokensave-cli/releases/tag/v8.0.0-rc.9",
      },
      {
        version: "8.0.0-rc.8",
        channel: "prerelease",
        releaseUrl: "https://github.com/tokensave-dev/tokensave-cli/releases/tag/v8.0.0-rc.8",
      },
    ],
    sourceArtifacts: {
      resultsJsonPath: "benchmarks/agent-pilot/results.json",
      resultsJsonSha256: sha256(resultsRaw),
      releasesJsonPath: "benchmarks/agent-pilot/releases.json",
      releasesJsonSha256: sha256(releasesRaw),
      aggregateReportPath: "benchmarks/agent-pilot/AGGREGATE.md",
      isolationReportPath: "benchmarks/agent-pilot/ISOLATION.md",
      methodologyPath: "METHODOLOGY.md",
      historicalRetrievalPath: "historical/retrieval/2026-12-06-tokensave-7.19.1/summary.json",
      historicalRetrievalSha256: sha256(retrievalRaw),
    },
    syncCommand: "npm run sync:benchmarks",
  },
  haikuMix: {
    date: "2026-12-27",
    agent: "Claude Code",
    agentVersion: "2.1.354",
    modelLabel: "Claude Haiku 4.5",
    modelId: "claude-haiku-4-5-20251001",
    testedBuilds: ["8.0.0-rc.8", "8.0.0-rc.9"],
    releaseChannel: "prerelease",
    isolation: "Bubblewrap + Landlock sandbox (no known leak)",
    configuration:
      "9 read-only TokenSave MCP tools + rules installed by `tokensave install --agent claude` (delivered via `--append-system-prompt`); native file editing tools; no shell hooks; fresh cold index built before every treatment trial.",
    taskCount: haikuTasks.length,
    totalPairs,
    totalTrials: totalPairs * 2,
    summary: {
      onePassCostWithoutUsd: round(sumWithoutCost, 2),
      onePassCostWithUsd: round(sumWithCost, 2),
      costSavingPct: 25,
      // Bootstrap 95% intervals from benchmarks/agent-pilot/AGGREGATE.md (10,000 resamples).
      costRatio: { mean: 0.75, low: 0.7, high: 0.81 },
      costPerCorrectWithoutUsd: round(sumWithoutCost / sumWithoutPassRate, 2),
      costPerCorrectWithUsd: round(sumWithCost / sumWithPassRate, 2),
      costPerCorrectSavingPct: 20,
      costPerCorrectRatio: { mean: 0.8, low: 0.68, high: 0.96 },
      expectedCorrectWithout: round(sumWithoutPassRate, 1),
      expectedCorrectWith: round(sumWithPassRate, 1),
      expectedCorrectDiff: { mean: -0.3, low: -1.0, high: 0.4 },
      totalPassedWithout,
      totalPassedWith,
      sumAgentSecondsWithout,
      sumAgentSecondsWith,
      sumTotalSecondsWithIndex,
      indexSecondsRange: [1.0, 4.2],
      sensitivity: {
        withoutWorktreeConfig: {
          costRatio: { mean: 0.78, low: 0.72, high: 0.84 },
          costPerCorrectRatio: { mean: 0.85, low: 0.68, high: 1.05 },
        },
        withoutCallerSearches: {
          costRatio: { mean: 0.85, low: 0.78, high: 0.92 },
          costPerCorrectRatio: { mean: 1.0, low: 0.79, high: 1.26 },
        },
        acrossTasksRandomEffects: {
          costRatio: { mean: 0.71, low: 0.49, high: 1.02 },
        },
      },
    },
    tasks: haikuTasks,
  },
  sonnetSandbox: {
    date: "2026-12-27",
    agent: "Claude Code",
    agentVersion: "2.1.354",
    modelLabel: "Claude Sonnet 5.6",
    modelId: "claude-sonnet-5-6",
    testedBuilds: ["8.0.0-rc.8"],
    releaseChannel: "prerelease",
    isolation: "Bubblewrap + Landlock sandbox (no known leak)",
    tasks: sonnetTasks,
  },
  additionalSandboxChecks: {
    unusedOverhead,
    releaseComparisons,
    haikuRc8CallerRepeats,
  },
  historicalRetrieval: {
    date: retrievalSummary.date,
    tokensaveVersion: "7.19.1",
    releaseChannel: "stable",
    architectureNote: "Single-crate 7.x release (not the 8.0.0-rc architecture)",
    binary: retrievalSummary.binary,
    host: retrievalSummary.host,
    independentIndexBuildsPerRepo: retrievalSummary.runs,
    questionsPerRepo: 10,
    baselineDefinition:
      "Full-file token count of every source file matched by the query (no live coding agent, no partial file reads, no answer-correctness grading).",
    repos: retrievalSummary.repos.map((repo) => ({
      id: repo.id,
      name: RETRIEVAL_REPO_NAMES[repo.id] ?? repo.id,
      ref: repo.ref,
      commit: repo.commit,
      shortCommit: repo.commit.slice(0, 8),
      trackedFiles: repo.tracked_files,
      medianIndexSeconds: repo.index_seconds,
      withoutTokens: repo.total_without,
      withTokens: repo.total_with,
      meanSavingPct: repo.mean_savings_pct,
    })),
  },
};

const outJsonPath = resolve("src/data/benchmarks.json");
mkdirSync(dirname(outJsonPath), { recursive: true });
writeFileSync(outJsonPath, `${JSON.stringify(benchmarkData, null, 2)}\n`);

const csvHeader = [
  "task",
  "task_name",
  "run",
  "tokensave_version",
  "model",
  "repetition",
  "setup",
  "outcome",
  "correct",
  "cost_usd",
  "agent_seconds",
  "index_seconds",
  "input_tokens_uncached",
  "cache_read_tokens",
  "cache_write_tokens",
  "output_tokens",
  "turns",
  "native_search_and_read_calls",
  "tokensave_calls",
  "total_tool_calls",
];
function csvCell(value) {
  const text = String(value ?? "");
  return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

const outCsvPath = resolve("public/data/agent-sandbox-trials-2026-12-27.csv");
mkdirSync(dirname(outCsvPath), { recursive: true });
const csvText =
  [csvHeader.join(","), ...csvRows.map((row) => row.map(csvCell).join(","))].join("\n") + "\n";
writeFileSync(outCsvPath, csvText);

console.log(
  `Wrote ${outJsonPath} (commit ${sourceCommit.slice(0, 8)}, ${haikuTasks.length} Haiku mix tasks, ${sonnetTasks.length} Sonnet tasks) and ${outCsvPath} (${csvRows.length} trials).`,
);
