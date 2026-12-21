# Standalone verification

On pushes and pull requests, [ci.yml](ci.yml) uses read-only access, installs locked dependencies, runs the experiment tests, and builds the sandbox. It does not deploy the output.
