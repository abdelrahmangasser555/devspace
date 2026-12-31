# docker build -f deploy/docker/cloud.Dockerfile -t ghcr.io/abdelrahmangasser555/devspace-cloud:0.1.0 .
FROM node:22-bookworm-slim AS build
WORKDIR /src
RUN corepack enable
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/cloud apps/cloud
COPY packages/contracts packages/contracts
COPY packages/db packages/db
RUN pnpm install --frozen-lockfile --filter @devspace/cloud...

FROM node:22-alpine AS runtime
RUN adduser -D -u 1000 devspace
WORKDIR /src
COPY --from=build --chown=1000:1000 /src /src
WORKDIR /src/apps/cloud
USER 1000
ENV NODE_ENV=production
EXPOSE 3201
CMD ["node", "--import", "tsx/esm", "src/index.ts"]
