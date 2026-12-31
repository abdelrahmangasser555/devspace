# Build from the monorepo root:
#   docker build -f deploy/docker/api.Dockerfile -t ghcr.io/abdelrahmangasser555/devspace-api:0.1.0 .
FROM node:22-bookworm-slim AS build
WORKDIR /src
RUN corepack enable
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/api apps/api
COPY packages packages
RUN pnpm install --frozen-lockfile --filter @devspace/api...

FROM node:22-bookworm-slim AS runtime
RUN useradd -u 1000 -m devspace \
  && apt-get update \
  && apt-get install -y --no-install-recommends ca-certificates \
  && rm -rf /var/lib/apt/lists/*
WORKDIR /src
COPY --from=build --chown=1000:1000 /src /src
WORKDIR /src/apps/api
USER 1000
ENV NODE_ENV=production
EXPOSE 3001
CMD ["node", "--import", "tsx/esm", "src/index.ts"]
