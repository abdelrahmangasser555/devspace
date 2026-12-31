# Compiled Node service. Build from the monorepo root:
#   docker build -f deploy/docker/node-service.Dockerfile \
#     --build-arg PACKAGE=@devspace/api \
#     --build-arg WORKDIR=apps/api \
#     --build-arg NODE_OLD=96 \
#     --build-arg NODE_SEMI=4 \
#     -t devspace/api:0.1.0 .
ARG PACKAGE=@devspace/api
ARG WORKDIR=apps/api
ARG NODE_OLD=96
ARG NODE_SEMI=4
ARG ENTRY=dist/index.js

FROM node:22-bookworm-slim AS build
ARG PACKAGE
WORKDIR /repo
RUN corepack enable
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps ./apps
COPY packages ./packages
COPY harnesses ./harnesses
COPY deploy ./deploy
COPY scripts ./scripts
RUN pnpm install --frozen-lockfile
RUN pnpm --filter ${PACKAGE} build

FROM node:22-bookworm-slim
ARG WORKDIR
ARG NODE_OLD
ARG NODE_SEMI
ARG ENTRY
WORKDIR /repo
COPY --from=build /repo /repo
WORKDIR /repo/${WORKDIR}
ENV NODE_ENV=production
ENV NODE_OLD=${NODE_OLD}
ENV NODE_SEMI=${NODE_SEMI}
ENV ENTRY=${ENTRY}
# tsx is not on the runtime path. Heap caps match deploy/node-runtime.env.
CMD ["sh", "-c", "exec node --max-old-space-size=$NODE_OLD --max-semi-space-size=$NODE_SEMI $ENTRY"]
