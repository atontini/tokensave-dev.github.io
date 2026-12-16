---
title: "Initialize, sync and report savings through MCP, without the CLI"
description: "Three new tokensave-mcp tools let agents and MCP hosts create, update and report on a TokenSave index with no tokensave binary installed."
date: 2026-12-16
tags: [mcp, integrations, agents]
---

TokenSave's MCP server can now create, update and report on an index itself. Three new tools, `tokensave_init`, `tokensave_sync` and `tokensave_gain`, cover what used to require the `tokensave` CLI: `init`, `sync` and `gain`.

The tools ship in [tokensave-mcp 0.2.7](https://crates.io/crates/tokensave-mcp/0.2.7), released on 16 December 2026 ([tag `v0.2.7`](https://github.com/tokensave-dev/tokensave-mcp/tree/v0.2.7), [pull request #61](https://github.com/tokensave-dev/tokensave-mcp/pull/61)).

## What changed

The tools sit in a new `lifecycle` tool area, listed through `tokensave_more`:

- **`tokensave_init`** creates, indexes and registers a project. Calling it again on an initialized project, or on a folder inside one, reports the existing index instead of rebuilding it or nesting a second one. A directory outside a git working tree needs an explicit `allow_non_git: true`.
- **`tokensave_sync`** updates the index of the checked-out branch, incrementally by default or as a full rebuild with `force: true`, and returns the files added, modified and removed.
- **`tokensave_gain`** reports the savings ledger with the same ranges as `tokensave gain` (`today`, `7d`, `30d`, `month`, `all`), as a total, by day or by tool, for one project or for all of them.

Everything runs inside the MCP server, through the same engine the CLI uses. No CLI binary is called and no subprocess is started.

## Why it matters

Integrations that talk to TokenSave only through MCP, such as native agent plugins and standalone hosts, no longer need the CLI installed to get started. A server started outside every indexed project, with an empty registry, lists `tokensave_init` from its first `tools/list`. An agent can index a fresh repository and query it in the same session, without restarting the server.

## Safe by default

The lifecycle tools write only where the session is already allowed to work: the project the server serves, the workspace folders the MCP client reports, or directories the host explicitly allows. A request outside those locations is refused before anything is written. The tools take their own `path` argument, so `graph_root` keeps its read-only meaning. Failures come back as structured errors with a code and a suggested next step, for example retrying when another process is indexing the same project.

## Try it

With tokensave-mcp 0.2.7 or later, call `tokensave_more` with area `lifecycle` to list the tools, then `tokensave_init` with the absolute path of a repository. Read the [implementation and design notes](https://github.com/tokensave-dev/tokensave-mcp/pull/61) and the [original proposal](https://github.com/tokensave-dev/tokensave-mcp/issues/40).
