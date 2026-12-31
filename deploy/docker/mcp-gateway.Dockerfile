# docker build -f deploy/docker/mcp-gateway.Dockerfile -t ghcr.io/abdelrahmangasser555/devspace-mcp-gateway:0.1.0 .
FROM node:22-bookworm-slim AS build
WORKDIR /src
RUN corepack enable
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/mcp-gateway apps/mcp-gateway
COPY packages/contracts packages/contracts
COPY packages/mcp-kit packages/mcp-kit
COPY harnesses/registry.json harnesses/registry.json
RUN pnpm install --frozen-lockfile --filter @devspace/mcp-gateway...

FROM node:22-alpine AS runtime
RUN adduser -D -u 1000 devspace
WORKDIR /app
COPY --from=build --chown=1000:1000 /src /src
WORKDIR /src/apps/mcp-gateway
USER 1000
ENV NODE_ENV=production
EXPOSE 3200
CMD ["node", "--import", "tsx/esm", "src/index.ts"]
