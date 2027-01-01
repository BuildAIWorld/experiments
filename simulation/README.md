# World simulations

## Parallel worlds

[EXP-0009](https://github.com/BuildAIWorld/docs/blob/main/experiments/simulation/activity.md#exp-0009) targets ABI 44 and terrain 8. PW43 uses two synthetic runtime outputs, an empty journey digest and ordered activity in blocks H+1 through H+4. In a fresh isolated workspace install the Game Core 0.10.0 candidate archive and Protocol 0.3.0. Use the study’s Python requirements and, for optional plots, its blank evolution template. The historical dependencies of the sandbox do not implement this replay. Use Node 24.18.0 and Python 3.12 with Cairo. Copy [generation](parallel-worlds.mjs), [statistics](parallel-stats.py) and [plots](parallel-plots.py) to the kit when testing changes.

```sh
npm ci --ignore-scripts
node parallel-worlds.mjs G 0 63
node parallel-worlds.mjs --cross
node parallel-worlds.mjs --outcomes
OPENBLAS_NUM_THREADS=1 python parallel-stats.py
node parallel-worlds.mjs --harvest "$(node -p "require('./report.json').ids.median")"
python parallel-plots.py
```

Every batch including the nine centres adds its initial stock to the generated totals. Checkpoints include these totals. PW43 input labels stay fixed for paired comparisons. The analysis covers the central 64 × 64 window. Each group contains W0–W21 and W23–W29. Look up results by world number, since the historical W22 is absent. The generator pins the terrain source before applying in-memory ablations and refuses to overwrite inputs. Negative groups −2 and −1 are pilots. Run each study in a fresh directory. For timing and measured relief, copy expected/A0.json to A0.json in the paper kit. It contains the ABI 43 observations. Keep those records separate from the ABI 44 simulation checkpoints. Read the generated pair in each entry of worlds for the final cumulative wood and ore, including the 72 genesis cells outside the observation window. No simulation script connects to a node or signs transactions.

## Full terrain maps

[EXP-0008](https://github.com/BuildAIWorld/docs/blob/main/experiments/simulation/activity.md#全幅地貌复测) reuses the historical [runner](terrain-run.js) on Node 24. The [fixture exporter](atlas-input.js) runs here with the locked historical packages. Run `node simulation/atlas-input.js inputs.json`. Copy the result, [replay](atlas37.mjs) and [viewer generator](atlas-view.mjs) into a separate installation containing exp8.json and the exact two candidate tarballs archived with EXP-0008. Do not use registry packages in place of those candidates.

```sh
npm install --no-save --ignore-scripts --no-audit --no-fund ./*.tgz
node atlas37.mjs inputs.json exp8.json atlas
node atlas-view.mjs inputs.json atlas atlas.html
```

Use unused filenames. Replay validates the archived prefix, unique coverage, shared geometry, directed water and stock accounting. It emits two JSONL histories and summary JSON. The single spiral uses synthetic draws throughout. The twelve origins retain 388 DEV records and continue with synthetic draws, without player orders, proof validation or chain writes. Open the self-contained HTML in a current browser. The slider masks the finished relief by batch. Use the class layer for exact cells. Static views use fragments `#single`, `#twelve`, `#local`, `#stages` and `#compare`. Shading, woodland symbols and river widths are illustrative.

## EXP-0007

[Surface comparison](stdiff37.js) uses Node 24, only the public Grid 2 Protocol and Game Core surface 6 candidate APIs, and the two native test logs. Copy this file to an isolated ESM installation of the candidate packages. Run `node stdiff37.js terrain36.log terrain37.log` for checked JSON, add `--csv` for cell data or `--svg` for the distribution chart. It checks each candidate draw and terrain result, shared corners, flow and stock totals. The baseline uses captured Rust data. Keep the historical simulation dependencies separate. See [reproduction](https://github.com/BuildAIWorld/docs/blob/main/experiments/simulation/activity.md#exp-0007).

[World evolution](world-evolution/README.md) simulates growth from multiple origins and displays terrain locally. Its parameters have no effect on chain state.

[Experiments](../README.md) · [Simulation records](https://github.com/BuildAIWorld/docs/blob/main/experiments/simulation/README.md)

## Progressive terrain

[EXP-0005](https://github.com/BuildAIWorld/docs/blob/main/experiments/simulation/terrain.md) compares the published game-core 0.5.0 replay with a local candidate. From the repository root, use Node 24 and run `npm ci`, then:

```sh
node --test simulation/terrain.test.js
npm run terrain
npm run --silent terrain -- --full > /tmp/terrain.json
node simulation/terrain-map.js 0 > /tmp/terrain.svg
```

[Runner](terrain-run.js) uses deterministic 32-byte draws and a synthetic 3 × 3 starting patch. The default sweep runs 16 windows of 64 × 64. Use `--validate` for 64 independent small windows or `--full` for 512 windows of 256 × 256. Add `--single` for one plot per round, or `--initial` to disable the isolated-vertex adjustment. The [map exporter](terrain-map.js) renders any default full-sweep index from 0 through 511. Each percentage uses its own window. Replay a window with `run(index, size, seed, false, batchSize, normalize)`. Timings depend on the machine.

[Candidate](terrain.js) takes a trusted v4 snapshot, freshwater progress and remaining stock. Its batch receives up to 64 unique eligible targets with their draws. It stores height and growth trend at shared vertices. Reproduce later state by replaying the ordered batches from the original snapshot. A list of output plots alone omits those trends. The work limit counts pending vertex visits. [Timing model](terrain-round.js) assumes a trusted, immutable sample schedule and simulates refunds as counts. The runner supplies eligible geometry directly. Neither validates player travel, finality or real randomness. The [tests](terrain.test.js) use no wallet or node. All modules run independently of the Vite sandbox.

### Water levels and sample timing

Run from the experiments root. The commands below use only synthetic data.

```sh
npm run terrain:timing
npm run --silent terrain:water -- --holdout --single
npm run --silent terrain:water -- --report > /tmp/terrain-round3.json
node --test simulation/terrain-third.test.js
```

[Water](terrain-water.js) is enabled by passing the last argument of `candidate(snapshot, sites, stock, limit, normalize, cutLimit)` in decimetres. Omitting it preserves the original replay. An open edge stores a level and a bed. A missing historical inlet level rejects the batch. A high centre can leave a pool confined to the inlet. This case has no centre level. No liquid volume, erosion or storage capacity is modelled.

[Drainage](terrain-drainage.js) measures the control and four cut limits. Use `--holdout` for the second 64-window group, `--single` for one cell per batch or `--report` for all four runs plus timing. Each window stores the control first, followed by limits 1, 5, 10 and 20. Counts of terminal edges differ from source paths sharing those edges. `toLip` records unresolved paths at high banks. `toOpen` records paths entering unknown territory.

[Clock](terrain-clock.js) freezes the sample plan used by [survey](terrain-round.js). [Timing](terrain-timing.js) sweeps 2,400 synthetic closing phases with known publication and finality delays. The oracle supplies trusted timestamps and a proof flag. The simulation checks eligibility and counts refunds. It cannot attest to live finality, source independence or economic fairness. See the [round-three tests](terrain-third.test.js).

## Activity and terrain

[EXP-0006](https://github.com/BuildAIWorld/docs/blob/main/experiments/simulation/activity.md) reads only explicit local data files. Run from the repository root with Node 24 and the locked dependencies. All writers require unused output names in an existing directory. Prefix paths end with a separator such as a hyphen.

- [Model](activity-model.js) encodes fixed-width inputs, derives the terrain seed and vertex trends and checks shared vertices and directed water. [Tests](activity.test.js) cover a DEV vector, boundary mismatch, deterministic windows and chart parsing.
- [Replay](activity-replay.js) takes an output prefix, verified rounds JSON and chronological chain JSONL files. It uses game-core 0.5.0 for genesis and the local [terrain model](terrain.js) for subsequent batches. It compares each actual prefix with the same prefix followed by one activity-free round. The observed rows can include repeat readings of a cell.
- [Costs](activity-costs.js) takes the same inputs. Keep the matching pages files beside each chain export. It measures Gear bank payments by block in a single-producer sample and rejects other signed traffic. It does not estimate production costs.
- [Paired histories](activity-windows.js) take one output prefix. The control receives no new activity. The treatment includes one synthetic birth every round. All later rounds inherit previous outputs.
- [Figures](activity-figures.js) reads derived CSV and JSON files. The chain maps and channel profile use the geometry of the archived sample. The offline map always shows index 0.

For the self-contained sweep set P to an unused output prefix and run the following commands. For chain replay set V to the verified rounds file, pass the chronological exports as positional arguments and use a fresh prefix.

```sh
node --test simulation/activity.test.js
node simulation/activity-windows.js "$P"
node simulation/activity-figures.js offline "$P"
node simulation/activity-replay.js "$P" "$V" "$@"
node simulation/activity-costs.js "$P" "$V" "$@"
node simulation/activity-figures.js chain "$P"
```
