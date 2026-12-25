# Deploy

Local development uses `deploy/mock-cliproxy`, a stand-in for CLIProxyAPI. No real AI account is required.

Cluster files for k3s, ingress, and per-region services come later, starting with one Linux PC in M7 and the 5-PC cluster in M8.

The first version has no image-build service and no separate pods for users' containers.
