# Generic harness image. Build from the monorepo root:
#   docker build -f deploy/docker/harness.Dockerfile \
#     --build-arg HARNESS=test-echo --build-arg PORT=3100 \
#     -t ghcr.io/abdelrahmangasser555/devspace-harness-test-echo:0.1.0 .
ARG HARNESS=test-echo
FROM node:22-bookworm-slim AS build
WORKDIR /src
RUN corepack enable
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY packages/mcp-kit packages/mcp-kit
COPY packages/contracts packages/contracts
COPY harnesses harnesses
ARG HARNESS
RUN pnpm install --frozen-lockfile --filter "@devspace/harness-${HARNESS}..."

FROM node:22-alpine AS runtime
ARG HARNESS=test-echo
ARG PORT=3100
RUN adduser -D -u 1000 devspace
WORKDIR /src
COPY --from=build --chown=1000:1000 /src /src
WORKDIR /src/harnesses/${HARNESS}
USER 1000
ENV NODE_ENV=production
EXPOSE ${PORT}
CMD ["node", "--import", "tsx/esm", "src/index.ts"]
