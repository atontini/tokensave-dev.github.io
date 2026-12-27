---
title: "TokenSave 8.0.0-rc.9: more complete graphs and searches"
description: "The ninth release candidate for 8.0.0 finds more Rust, Python, C, C++ and JavaScript code, and searches limited to a folder no longer lose matches."
date: 2026-12-27
tags: [release, mcp]
---

[TokenSave CLI 8.0.0-rc.9](https://github.com/tokensave-dev/tokensave-cli/releases/tag/v8.0.0-rc.9) is out. It fixes gaps in the code graph for five languages, and searches limited to a folder no longer lose matches. This is a pre-release; the latest stable release is still [v7.19.1](https://github.com/tokensave-dev/tokensave-cli/releases/tag/v7.19.1).

## Code that was missing from the graph

If a function or a call is missing from the graph, an agent that asks for callers gets an incomplete answer. We found several of these gaps while [checking TokenSave on real repositories in many languages](https://github.com/tokensave-dev/tokensave-benchmarks/issues/8).

- **Rust:** functions and types declared inside a macro call are now indexed when the macro contains ordinary Rust items ([core#130](https://github.com/tokensave-dev/tokensave-core/issues/130)). A call to a standard library method no longer links to an unrelated crate in the same repository ([core#136](https://github.com/tokensave-dev/tokensave-core/issues/136)).
- **Python:** calls and base classes that use an import alias link to the original declaration ([core#131](https://github.com/tokensave-dev/tokensave-core/issues/131)).
- **C:** a parse error no longer hides the rest of the file ([core#134](https://github.com/tokensave-dev/tokensave-core/issues/134)).
- **C++:** functions defined outside their class keep the class in their name ([core#133](https://github.com/tokensave-dev/tokensave-core/issues/133)).
- **JavaScript:** `extends` is recorded, also when the base class is imported ([core#135](https://github.com/tokensave-dev/tokensave-core/issues/135)).

For example, `alias_user` is now listed as a caller of `load`. An index made by rc.8 shows it after the next full sync.

```python
from storage import load as fetch

def alias_user():
    fetch()
```

## Searches and reads through MCP

- **Searches limited to a folder, path or language** could miss a match that ranked low in the whole project. The filter now applies first, so these matches are found ([mcp#105](https://github.com/tokensave-dev/tokensave-mcp/pull/105)).
- **`tokensave_read` accepts `file_path`, `offset` and `limit`,** the parameters of Claude Code's own `Read` tool. Agents that guessed them got an error before ([mcp#102](https://github.com/tokensave-dev/tokensave-mcp/pull/102)).
- **Very large answers are shortened instead of dropped.** `tokensave_callers` could answer with no matches for a symbol that has many callers ([mcp#100](https://github.com/tokensave-dev/tokensave-mcp/pull/100)).

## New views in the terminal app

You can now explore symbols and their callers, compare code quality between two branches, check which vulnerable dependencies your code reaches, and choose agent integrations without leaving the terminal. The [release notes](https://github.com/tokensave-dev/tokensave-cli/releases/tag/v8.0.0-rc.9) list every new view and its command.

## Try it

Install the release candidate with Cargo:

```sh
cargo install tokensave --version 8.0.0-rc.9 --locked
```

If you installed TokenSave with Cargo or from a GitHub release archive, you can upgrade instead:

```sh
TOKENSAVE_UPGRADE_PRERELEASE=1 tokensave upgrade
```

Homebrew and Scoop offer stable releases only. If you use one of them, install with the Cargo command above and check with `tokensave --version` which copy runs.

Before you try it:

- **Coming from rc.8:** the index is not rebuilt, but the next full sync reads the files of these languages and a few related ones again once, which can take much longer than usual. On a large project, run `tokensave sync` in a terminal first, because a Git hook can otherwise start this sync in the background.
- **Coming from 7.x:** run `tokensave init` in each project. Release candidates keep a separate index, so your 7.x index stays unchanged.
- **Agent integrations:** the release candidate updates the integrations already installed in your home directory, also if a stable version uses them. See [Versioning and upgrades](https://github.com/tokensave-dev/tokensave-cli/blob/v8.0.0-rc.9/docs/guide/INSTALLATION.md#versioning-and-upgrades).
- **On Windows:** there is no prebuilt archive for rc.9 yet. Install it with Cargo, which needs Rust 1.95 or newer and the [build tools](https://github.com/tokensave-dev/tokensave-cli/blob/v8.0.0-rc.9/docs/guide/INSTALLATION.md).

If something breaks, please [open an issue](https://github.com/tokensave-dev/tokensave-cli/issues).
