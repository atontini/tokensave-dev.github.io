---
title: "Benchmarking AI agents is hard: how we addressed evaluation leakage"
description: "What an isolation audit revealed about our agent benchmarks, how we hardened the runner, and what the repeated runs showed."
date: 2026-12-25
tags: [benchmarks, agents, security, mcp]
---

A benchmark should measure how well an agent solves a task, not how much of the evaluation environment it can discover. While reviewing the TokenSave benchmark runner, we found that this boundary was not sufficiently enforced.

Of 52 historical benchmark record files, 46 came from runs where at least one isolation weakness was possible. We reproduced the weaknesses in controlled tests, but found no record showing that an agent actually exploited them. This is not evidence that 46 results were incorrect. It is evidence that our methodology needed stronger controls.

This article explains what we found, what we changed, and what happened when we repeated the experiments.

**Update, 27 December 2026:** we have repeated the affected main results in the new sandbox. All three savings on caller searches remained. [Jump to the results](#what-happened-to-the-published-results).

## Where the boundary failed

Our experiments compare coding agents with and without TokenSave on pinned repositories. Agents search code or produce patches, and deterministic graders evaluate their answers. A fresh checkout and a fresh session are useful controls, but neither is a security boundary.

The [isolation audit](https://github.com/tokensave-dev/tokensave-benchmarks/blob/main/benchmarks/agent-pilot/ISOLATION.md) identified several classes of exposure:

| Weakness | Why it matters |
| --- | --- |
| Held-out tests accessible in earlier runs | An agent could potentially discover the expected behavior before submitting a patch. |
| Cross-project access through the graph root | TokenSave-enabled agents could potentially retrieve information outside the intended repository. |
| Operator files and credentials accessible to graded code | Untrusted code could reach resources unrelated to the experiment. |
| Shared grading state | One patch could affect a subsequent grade. |
| Insufficient process and IPC isolation | Workloads could interact with host resources or survive beyond their trial. |

The graph-root issue is especially relevant to fairness because it was specific to the TokenSave arms. We cannot assume that both sides of the comparison were equally exposed.

These are weaknesses in the experimental setup; they do not establish that TokenSave itself leaked customer data or that an agent cheated.

## Why filesystem restrictions alone were not enough

Our first implementation used Landlock for filesystem restrictions. Successive reviews showed that the threat model also needed to account for process lifetime, IPC, inherited resources and mutable grading state.

The lesson was that restricting file access alone does not make an arbitrary agent session or its generated code independent of the host. The evaluation boundary must cover the agent, its tools, the code it produces and the grader.

## How we hardened the runner

In [PR #112](https://github.com/tokensave-dev/tokensave-benchmarks/pull/112), we introduced a layered design:

- Bubblewrap provides isolated filesystem, process and IPC environments.
- Landlock adds restrictions on signals and abstract sockets.
- Graders run without network access and start from fresh copies, preventing one patch from changing a later grade.
- Host resources that are not required by the workload are withheld.
- The runner checks required isolation layers before starting paid calls and refuses to proceed if a layer is missing.

Strict isolation currently requires Linux 6.12 or later and Bubblewrap with user namespaces. An explicit unsandboxed override remains available and is recorded in the run manifest. Such runs should not be used as confirmatory evidence under the strict methodology.

## What we verified

The PR reports negative controls that reproduce the weaknesses before the corresponding fixes and verify the protections afterward. Tests with the real TokenSave 8.0.0-rc.8 server passed, as did the Rust test suite with lite features. The pinned tasks and five Cargo graders were exercised, although only one of those graders was rerun after the final sandbox change.

This is meaningful engineering validation, but it is not the same as repeating the original agent experiments. When this article first appeared on 25 December, no paid agent session had run in the new sandbox, and a startup race between processes was still open. It is now fixed ([issue #113](https://github.com/tokensave-dev/tokensave-benchmarks/issues/113)), and the paid runs are done.

## What happened to the published results

We kept the original measurements, marked the affected records, and published the new runs next to them. On 27 December, we repeated eight comparisons with and without TokenSave in the sandbox. Seven kept their conclusion:

- **Finding callers, three comparisons:** the savings remain, at 37% to 72%.
- **Finding what a change breaks, two comparisons:** still no cost difference shown.
- **Adding a feature, two comparisons:** still no cost difference shown with Haiku, and still a higher cost with Sonnet.
- **Fixing a bug:** the first run showed no saving. The new one shows 25%, but the result is fragile and the two ranges overlap.

The number of correct answers moved more than the costs. In the TokenSave Core caller search, the agent without TokenSave gave 7 correct answers of 20, against 16 before. In ripgrep, the agent with TokenSave gave 10, against 16. We do not know why. In the Core task, the known leaks do not explain it, because the agent without TokenSave had none of them in that run. In ripgrep, we cannot rule them out. For most comparisons, the TokenSave version changed too, so differences cannot be put down to the sandbox alone.

One comparison of instruction files, without TokenSave, was repeated too and kept its result. Two comparisons between older release candidates were not repeated, because newer versions replace them. They stay marked as not verified.

The [updated benchmark report](/blog/real-world-agent-benchmarks/) has every number, including one warning: in ripgrep, fewer answers were correct with TokenSave. The [isolation page](https://github.com/tokensave-dev/tokensave-benchmarks/blob/0e64b81ababef84ab93116da0f3ab273f9e29667/benchmarks/agent-pilot/ISOLATION.md) describes the leaks and what is still open, and the [results page](https://github.com/tokensave-dev/tokensave-benchmarks/blob/0e64b81ababef84ab93116da0f3ab273f9e29667/benchmarks/agent-pilot/RESULTS.md#reach-outside-the-trial) lists what each run could reach. For example, a session still has network access, because it needs the model.

## Lessons for agent benchmark developers

Treat the evaluation environment as part of the experiment, not merely infrastructure. Keep held-out answers outside the agent's reach, constrain tool servers as well as agents, isolate untrusted grading workloads, and prevent state from crossing trial boundaries. Test the boundaries with negative controls and record whether isolation was actually enforced.

Finally, distinguish observed contamination from possible contamination, and distinguish implemented protections from independently revalidated results.

A benchmark is useful when it helps us discover what is wrong, including what is wrong with the benchmark itself.

The work is documented in [issue #104](https://github.com/tokensave-dev/tokensave-benchmarks/issues/104).
