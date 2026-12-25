# Node agent

Runs on each Linux PC in a region. Collects CPU, RAM, disk, GPU, and network use, sends health heartbeats, tails local logs, and answers live and historical log queries.

The agent never stores pooled AI credentials. It authenticates to the API with a per-server node token issued when the PC is registered. It persists the log sequence under `/var/lib/devspace/node-agent/seq` (override with `DEVSPACE_NODE_AGENT_STATE`) and continues from the API `lastLogSeq` after a restart.

```bash
DEVSPACE_API_URL=http://127.0.0.1:3001 \
DEVSPACE_SERVER_ID=srv_... \
DEVSPACE_NODE_TOKEN=dsn_... \
cargo run -p devspace-node-agent
```

Local queries (no API):

```bash
cargo run -p devspace-node-agent -- metrics
cargo run -p devspace-node-agent -- logs --query error --limit 50
```
