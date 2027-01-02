---
title: "TokenSave 8.0.0-rc.10"
description: "The tenth TokenSave 8.0.0 release candidate improves Rust graph queries, trims MCP guidance, and fixes account recovery after session files shrink."
date: 2027-01-02
---

TokenSave 8.0.0-rc.10 is a prerelease with improved Rust variant resolution, shorter MCP context guidance, and fixes for nested checkouts and agent accounting. It bundles Core 0.1.15 and MCP 0.2.15. [Release notes](https://github.com/tokensave-dev/tokensave-cli/releases/tag/v8.0.0-rc.10)

## Rust variant uses in callers and impact

Callers and impact now report Rust enum variants used in match patterns and constructions. The CLI integration tests also check that the results follow incremental index changes. [Core change](https://github.com/tokensave-dev/tokensave-core/pull/190) · [CLI integration tests](https://github.com/tokensave-dev/tokensave-cli/pull/1562)

## Less MCP guidance and clearer Claude reads

The MCP context tool has a shorter description and explains that a request needs a task or the legacy query alias. The managed Claude rules and session hook direct Claude to native Read once it knows which file to edit. Matched agent benchmarks are still needed to measure any effect on provider token usage and cost. [MCP change](https://github.com/tokensave-dev/tokensave-mcp/pull/132) · [Claude guidance](https://github.com/tokensave-dev/tokensave-cli/pull/1563)

## Nested checkouts and accounting

The CLI now honors a nested checkout's own ignore rules even when the parent repository ignores the checkout. Accounting for Claude Code and Pi resumes after a session file shrinks, and Claude accounting avoids counting restored tool results twice. [Nested checkout fix](https://github.com/tokensave-dev/tokensave-cli/pull/1560) · [Accounting fix](https://github.com/tokensave-dev/tokensave-cli/pull/1559)

## Try the release candidate

Enable release candidates with `upgrade_prerelease = true` or `TOKENSAVE_UPGRADE_PRERELEASE=1` before running `tokensave upgrade`. The release notes list installation options and downloads. [TokenSave 8.0.0-rc.10](https://github.com/tokensave-dev/tokensave-cli/releases/tag/v8.0.0-rc.10)
