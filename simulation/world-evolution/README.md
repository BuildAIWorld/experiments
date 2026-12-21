# World evolution sandbox

Run `npm run world` from the repository root and visit [the local map](http://127.0.0.1:5174/). Select the first stage to reset the simulation to 108 plots. Switch stages, play, pan, zoom, or select a revealed plot to see its local terrain in relief.

[world.js](world.js) manages simulation state and expansion. [atlas.js](atlas.js) handles projection, canvas rendering, and input. [relief.js](relief.js) caches terrain previews. [world.test.js](world.test.js) checks expansion boundaries and capacity. See the [Vite configuration](../../vite.config.js) for serving and packaging.

## Fixed artwork

The two drawing modules and logo were copied byte for byte from the original project's official assets. [art.json](../../art.json) records the source revision, paths, and SHA-256 digests. The development server exposes only this sandbox directory.

Before replacing the snapshot, verify its source and permissions. Update the files and manifest together, then run `npm test` and `npm run build`. Production artwork remains under the assets project's control.

[Simulations](../README.md) · [EXP-0001 reproducibility notes](https://github.com/BuildAIWorld/docs/blob/main/experiments/simulation/world-evolution.md)
