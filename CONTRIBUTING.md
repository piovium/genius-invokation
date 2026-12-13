# Contributing to Genius Invokation TCG Simulator

Before opening a pull request (PR), [sign off on every commit](#sign-off-on-every-commit). If you use generative AI for any part of your contribution, you must agree to the [AI policy](./docs/AI_POLICY.md) and disclose how you used it in the PR body.

## Development quick start

Install the Node.js and pnpm versions listed in [`mise.toml`](./mise.toml). Run these commands from the repository root to install dependencies and build the workspace.

```sh
pnpm install
pnpm build
```

To start the standalone simulator, run `pnpm --filter @gi-tcg/standalone dev` and open the URL printed by Vite.

### Run TypeScript scripts

The [`gnx` wrapper](./packages/config/bin/gnx.mjs) handles TypeScript module resolution and transpilation. Use `gnx` in package scripts and `pnpm gnx` on the command line, as in `pnpm gnx scripts/filter.ts --help`. The build and type-check tools handle `.gts` files.

### Work on cards and game rules

- For card changes, edit the GTS definitions in [`packages/data/src`](./packages/data/src/) and consult the [card authoring guide](./docs/development/data/README.md).
- For changes to [the game engine](./packages/core/src/), start with the notes on [game state](./docs/development/state.md) and [game flow](./docs/development/process.md).

To play through a specific scenario, edit `deck0` or `deck1` in [`packages/web-ui-core/src/dev.tsx`](./packages/web-ui-core/src/dev.tsx) and run `pnpm --filter @gi-tcg/web-ui-core dev`. Keep local deck changes out of your PR.

### Change the client–server protocol

After editing the [Protobuf definitions](./proto/), run `pnpm --filter @gi-tcg/typings build` to regenerate the TypeScript bindings. Check whether [`packages/core/src/io.ts`](./packages/core/src/io.ts) also needs changes to convert game state into protocol messages.

### Verify your changes

Run `pnpm test` and `pnpm check` in the affected package if it defines those scripts. From the repository root, `pnpm test` runs the workspace tests and `pnpm -r check` runs the available package checks.

Put card behavior tests in [`packages/test/__tests__`](./packages/test/__tests__/) and assert the resulting game state. For Solid changes, run ESLint in the affected package and resolve any reactivity warnings or errors.

See the [development notes](./docs/development/README.md) for the package overview and API examples. Most of the notes are in Chinese. You can ask questions in [GitHub Discussions](https://github.com/piovium/genius-invokation/discussions).

## Sign off on every commit

Read the [Developer Certificate of Origin (DCO) 1.1](https://developercertificate.org/). By signing off, you certify that you have the right to submit the contribution under the applicable license and agree to the terms of the DCO.

Every commit you submit must include your `Signed-off-by` trailer. Use [`git commit -s`](https://git-scm.com/docs/git-commit) to add it with your Git name and email.

```sh
git commit -s -m "fix(core): validate action indices"
```

Git appends a line like this to the commit message.

```text
Signed-off-by: Your Name <you@example.com>
```

If you forgot to sign off on your latest local commit, run `git commit --amend --no-edit -s`.

## Open a pull request

Use `type(scope): summary` for commit messages and PR titles. The scope is optional. Choose a type from `feat`, `fix`, `docs`, `chore`, `refactor`, `style`, or `test`.

In the [PR template](./.github/PULL_REQUEST_TEMPLATE.md), explain what changed, why it matters, and how you verified it. If you used generative AI, complete the disclosure and confirm your agreement to the [AI policy](./docs/AI_POLICY.md). Never list AI tools or models in `Co-Authored-By` trailers.
