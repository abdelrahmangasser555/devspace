# Generic harness image. Build from the monorepo root:
#   docker build -f harnesses/Dockerfile --build-arg HARNESS=test-echo -t devspace/harness-test-echo:0.1.0 .
ARG HARNESS=test-echo
ARG PACKAGE=@devspace/harness-test-echo

FROM node:22-bookworm-slim AS build
ARG HARNESS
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
ARG HARNESS
WORKDIR /repo
COPY --from=build /repo /repo
WORKDIR /repo/harnesses/${HARNESS}
ENV NODE_ENV=production
CMD ["node", "--max-old-space-size=32", "--max-semi-space-size=2", "dist/index.js"]
