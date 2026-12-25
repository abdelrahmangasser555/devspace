# Deploy

Local development uses `deploy/mock-cliproxy`, a stand-in for CLIProxyAPI. No real AI account is required.

`deploy/cluster` holds the K3s, Kata Containers, Longhorn V1, and on-demand OpenBot / T3 Code pod files. The first version has no image-build service and no separate pods for users' containers.
