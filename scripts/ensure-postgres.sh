#!/usr/bin/env bash
set -euo pipefail

if command -v pg_isready >/dev/null 2>&1 && pg_isready -h 127.0.0.1 -p 5432 >/dev/null 2>&1; then
  exit 0
fi

if command -v pg_ctlcluster >/dev/null 2>&1; then
  sudo pg_ctlcluster 16 main start || true
fi

if command -v pg_isready >/dev/null 2>&1 && pg_isready -h 127.0.0.1 -p 5432 >/dev/null 2>&1; then
  exit 0
fi

echo "PostgreSQL is not reachable on 127.0.0.1:5432." >&2
echo "Install Postgres 16 and create the databases from README.md, then retry." >&2
exit 1
