# Cloud app

Purpose: the user's files and cloud connections. It will expose MCP tools that the same gateway connects to T3 Code, OpenBot, and the coding CLIs.

Boundaries: no dashboard talks to this app's storage directly. Sign-in and permissions stay in `apps/api`.

Milestone: M6, with the connection place for Google Drive and public MCP servers. A package skeleton is here so the connections branch can add the cloud app after the gateway.
