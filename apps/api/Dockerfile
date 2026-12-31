# Build from the monorepo root:
#   docker build -f apps/api/Dockerfile -t devspace/api:0.1.0 .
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
RUN pnpm --filter @devspace/api --filter @devspace/studio-kit build

FROM node:22-bookworm-slim
WORKDIR /repo
COPY --from=build /repo /repo
WORKDIR /repo/apps/api
ENV NODE_ENV=production
CMD ["node", "--max-old-space-size=96", "--max-semi-space-size=4", "dist/index.js"]
