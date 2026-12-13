# @mosetta/forge

Forge gives a mosetta project a code sandbox and project-scoped MCP tools.
Connect **Forge** in the platform catalog, approve `host.outbound` and install the
managed page. Open `/workbench/forge` to edit the project's own palette.

A new project starts with a small welcome tile. **Check locally** uses
esbuild WebAssembly to check the selected file. With a matching pnpm v9 lockfile
and a standard build, it checks the palette in a worker using the TypeScript
language service and the browser build engine. Edits stay in the browser until
**Save snapshot**. Save checks the base revision so another author's changes
cannot be silently replaced. **Build on server** checks the saved revision in
the project builder. **Build draft** creates a preview without publishing.

| MCP tool | Project permission | Effect |
| --- | --- | --- |
| `check_code` | `code.edit` | Check the saved sources and return compiler diagnostics |
| `build_draft` | `code.edit` | Build a draft with an optional `note` and `channel` |
| `release_code` | `code.release` | Publish the next version of the project palette |

Each tool takes an optional positive integer `snapshot`. Pass the same revision
number to check and build so a concurrent edit causes a conflict. The project
host supplies the destination and delegates the caller's authority. Revoking
the palette grant prevents further builds through Forge.

## Development

Use Node.js 24 and pnpm 9.15.9.

```sh
pnpm install --frozen-lockfile
pnpm exec playwright install chromium
pnpm test
pnpm build
```

The build generates four browser assets from the pinned npm dependencies and
includes their content-hashed filenames in the sandbox tile manifest. The host
serves them through a same-origin worker route. Generated binaries and the
browser compiler stay out of version control.

The test suite checks authorization, input schemas, errors and revision handling.
A temporary static site mounts the managed page in Chromium and invokes the
built server actions against a simulated project API. The worker checks valid
and invalid TypeScript using the actual WASM binary and compiler.

## Staging

The manual staging workflow publishes from `main` to the chosen platform catalog.
It expects an environment-specific `MOSETTA_OPERATOR_TOKEN`. It builds against
the existing catalog, checks the release plan for conflicts and verifies the
active version, page declaration and browser assets after publication.
Bump the package version before changing a published release.
