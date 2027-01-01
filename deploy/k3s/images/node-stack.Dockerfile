# Combined compiled Node image for local `IMAGE_SOURCE=local`.
# Build from the monorepo root:
#   docker build -f deploy/k3s/images/node-stack.Dockerfile -t ghcr.io/abdelrahmangasser555/devspace-node-stack:local .
# Tagged as api/gateway/cloud/mock/harness-* by scripts/devspace-k3s.sh.
FROM node:22-bookworm-slim AS build
WORKDIR /repo
RUN corepack enable
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps ./apps
COPY packages ./packages
COPY harnesses ./harnesses
COPY deploy ./deploy
COPY scripts ./scripts
RUN pnpm install --frozen-lockfile
RUN pnpm node:build

FROM node:22-bookworm-slim
RUN useradd -u 1000 -m devspace \
  && apt-get update \
  && apt-get install -y --no-install-recommends ca-certificates \
  && rm -rf /var/lib/apt/lists/*
WORKDIR /repo
COPY --from=build --chown=1000:1000 /repo /repo
USER 1000
ENV NODE_ENV=production
# Default: API. Kubernetes workingDir/command override per service.
WORKDIR /repo/apps/api
CMD ["node", "--max-old-space-size=96", "--max-semi-space-size=4", "dist/index.js"]
