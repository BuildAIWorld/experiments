# My AI World · Experiments

[World sandbox](#quick-start) · [Offline demos](#experiments) · [CI](.github/workflows/ci.yml) · [License](#license)

What shape does a continent take when players choose where to explore? This repository contains an interactive map and local experiments for studying world growth, data recovery, building design and purchase routes. No wallet, blockchain node, or game server is required.

## Quick start

Use **Node.js 24**, npm, and an SSH identity with access to this repository.

```sh
git clone git@github.com:BuildAIWorld/experiments.git
cd experiments
npm ci
npm run world
```

Open [127.0.0.1:5174](http://127.0.0.1:5174/). The map opens partway through expansion. Select the first stage to return to 12 origins with 9 plots each. Play the simulation, pan or zoom the map, then select a revealed plot to inspect its terrain.

## Experiments

| Experiment | Run from this repository | What to look for |
| --- | --- | --- |
| [World evolution](simulation/world-evolution/README.md) | `npm run world` | Expansion stays inside the 256 × 256 starting area until it fills. Compare the outer boundary after steering in different directions. |
| [Progressive terrain](simulation/README.md#progressive-terrain) | `npm run terrain` | Compare terrain on the same synthetic frontier. [Water and timing](simulation/README.md#water-levels-and-sample-timing) run offline. |
| [Full terrain maps](simulation/README.md#full-terrain-maps) | `node simulation/atlas-input.js inputs.json` | Export the historical schedule. Replay surface 6 in a separate installation and inspect both 256 × 256 maps offline. |
| [Parallel worlds](simulation/README.md#parallel-worlds) | `node parallel-worlds.mjs G 0 63` | Use the isolated research kit to generate 64 paired groups, compare terrain and redraw the measured maps. |
| [Neighborhood replicas](infrastructure/neighborhood/README.md) | `npm run neighborhood` | A neighbor can supply a current copy while its owner is offline. Stale or altered copies are rejected. |
| [Building blueprints](infrastructure/blueprint/README.md) | `npm run blueprint` | A 214-byte example reconstructs a room from 18 boxes. Repeat the run to compare the output digest. |
| [Purchase routes](infrastructure/README.md#purchase-routes) | `node infrastructure/purchase.mjs /path/to/node_modules` | Compare exact planning times on compact and dispersed targets. Requires the published package files listed in the guide. |

These numbers describe the experiment fixtures. The production contracts define the actual world limits and entitlements.

## Verify a result

```sh
npm test
npm run build
```

Tests cover the terrain comparison, the three original experiments, the development server's file boundary, and the [art snapshot](art.json). Vite writes the standalone map to `simulation/world-evolution/dist/`. The [server configuration](vite.config.js) binds to loopback, fixes the port, and disables environment-file loading.

## Contributing

Record the question, seed, input, stopping condition, and expected result in the [experiment catalog](https://github.com/BuildAIWorld/docs/blob/main/experiments/README.md). Keep [simulation](simulation/README.md) and [infrastructure](infrastructure/README.md) examples reproducible with synthetic data. Exclude private player files, credentials, and real transactions.

Production modules must not import these prototypes. See [contributor instructions](AGENTS.md) for the review process.

## License

[GNU GPL v3.0 or later with the Classpath exception 2.0](LICENSE)

`SPDX-License-Identifier: GPL-3.0-or-later WITH Classpath-exception-2.0`

[Activity and terrain](simulation/README.md#activity-and-terrain) replays ABI 33 data exports and runs paired offline landscapes. The tests use fixed vectors. No chain or signing keys are needed.
