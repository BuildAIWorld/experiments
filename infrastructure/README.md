# Infrastructure experiments

- [Neighborhood replicas](neighborhood/README.md) simulate cache reads inside one process.
- [Building blueprints](blueprint/README.md) encode and reconstruct a fixed room.
- [Purchase routes](purchase.mjs) measure the exact planner in a worker on synthetic maps.

The replica and blueprint demos use Node.js built-ins and exit with a nonzero status if an assertion fails.

## Purchase routes

From the repository root, pass a node_modules directory containing the published `@myaiworld/game-core@0.4.0` and `@myaiworld/protocol@0.2.1`. The benchmark checks both input files against fixed SHA-256 digests. It widens two input guards in an in-memory copy and leaves installed files alone.

```sh
node infrastructure/purchase.mjs /path/to/node_modules
node infrastructure/purchase.mjs /path/to/node_modules --browser > /tmp/purchase-bench.html
node infrastructure/purchase.mjs /path/to/node_modules --browser --series > /tmp/purchase-series.html
```

Open the generated HTML locally. Each worker gets a 12 second timeout. Node also applies a 512 MiB old generation limit. The browser stops at 16 targets. The series runs 20 deterministic fee maps per target count in fresh browser workers. Timings exclude script loading, map construction, RPC and rendering. An aborted worker supplies no successful timing. A route found by this experiment cannot submit a purchase.

[Experiments](../README.md) · [Experiment records](https://github.com/BuildAIWorld/docs/blob/main/experiments/infrastructure/README.md)
