# Build from the monorepo root:
#   docker build -f apps/mcp-gateway/Dockerfile -t devspace/mcp-gateway:0.1.0 .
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
RUN pnpm --filter @devspace/mcp-gateway build

FROM node:22-bookworm-slim
WORKDIR /repo
COPY --from=build /repo /repo
WORKDIR /repo/apps/mcp-gateway
ENV NODE_ENV=production
CMD ["node", "--max-old-space-size=48", "--max-semi-space-size=2", "dist/index.js"]
