# G3 Code (t3code fork) — server-only image. Client UI is apps/web/dist, served
# to the user's browser / Tauri. Pin GIT_REF (branch, tag, or commit).
#   docker build -f deploy/k3s/images/g3-code.Dockerfile \
#     --build-arg GIT_REF=cursor/devspace-launcher-integration-8c87 \
#     -t ghcr.io/abdelrahmangasser555/t3code:devspace .
ARG GIT_REF=cursor/devspace-launcher-integration-8c87
FROM node:22-bookworm-slim AS build
ARG GIT_REF
ENV PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1
ENV PUPPETEER_SKIP_DOWNLOAD=1
ENV ELECTRON_SKIP_BINARY_DOWNLOAD=1
ENV CYPRESS_INSTALL_BINARY=0
ENV PNPM_IGNORE_ENGINE=true
ENV NODE_OPTIONS=--max-old-space-size=3072
WORKDIR /src
RUN apt-get update \
  && apt-get install -y --no-install-recommends git ca-certificates python3 make g++ pkg-config \
  && rm -rf /var/lib/apt/lists/* \
  && git init \
  && git remote add origin https://github.com/abdelrahmangasser555/t3code.git \
  && git fetch --depth 1 origin "${GIT_REF}" \
  && git checkout FETCH_HEAD
RUN corepack enable \
  && corepack prepare pnpm@12.26.0 --activate \
  && pnpm config set engine-strict false \
  && pnpm install --frozen-lockfile --filter t3... --filter @t3tools/web... \
  || pnpm install --frozen-lockfile
RUN pnpm --filter @t3tools/web build
RUN cd apps/server && T3CODE_PACK_SOURCEMAP=0 pnpm build:bundle
# Drop source, tests, git, and reinstall production deps only for the server graph.
RUN rm -rf .git apps/web/src apps/desktop apps/mobile apps/marketing evals infra \
  && pnpm install --prod --frozen-lockfile --filter t3... \
  || pnpm install --prod --frozen-lockfile \
  && find . -name '*.map' -delete
# Strip toolchain, other-OS natives, and optional ML/UI packages the packed
# headless server does not load on the request path.
RUN rm -rf \
      node_modules/.pnpm/onnxruntime-node@* \
      node_modules/.pnpm/@effect+tsgo@* \
      node_modules/.pnpm/@effect+tsgo-* \
      node_modules/.pnpm/@voidzero-dev+vite-plus@* \
      node_modules/.pnpm/@voidzero-dev+vite-plus-* \
      node_modules/.pnpm/typescript@* \
      node_modules/.pnpm/react-native@* \
      node_modules/.pnpm/hermes-compiler@* \
      node_modules/.pnpm/@transcribe-cpp* \
      node_modules/.pnpm/@betteroffice+fonts-cjk@* \
      node_modules/.pnpm/emojibase-data@* \
      node_modules/.pnpm/three@* \
      node_modules/.pnpm/@oxlint+* \
      node_modules/.pnpm/@oxfmt+* \
      node_modules/.pnpm/@astrojs+compiler* \
  && find node_modules -type d \( -name darwin -o -name win32 -o -name linux-arm64 -o -name darwin-arm64 -o -name darwin-x64 -o -name win32-arm64 -o -name win32-x64 \) -prune -exec rm -rf {} + \
  && rm -rf /root/.local /tmp/*

FROM node:22-bookworm-slim
RUN apt-get update \
  && apt-get install -y --no-install-recommends git ca-certificates \
  && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY --from=build --chown=1000:1000 /src/apps/server/dist /app/apps/server/dist
COPY --from=build --chown=1000:1000 /src/apps/web/dist /app/apps/web/dist
COPY --from=build --chown=1000:1000 /src/node_modules /app/node_modules
COPY --from=build --chown=1000:1000 /src/package.json /app/package.json
USER 1000
ENV HOST=0.0.0.0
ENV PORT=3773
ENV T3CODE_DEVSPACE=1
ENV DEVSPACE_LAUNCH_WINDOW=none
ENV T3CODE_NO_BROWSER=1
ENV DEVSPACE_CODE_APP_NAME="G3 Code"
ENV NODE_PATH=/app/node_modules/.pnpm/node_modules
EXPOSE 3773
# Server-only. Prebuilt web assets live in apps/web/dist and are served to the client.
CMD ["node", "--max-old-space-size=384", "--max-semi-space-size=8", "apps/server/dist/bin.mjs", "devspace", "start", "--subscription", "pooled", "--workspaces", "/workspaces", "--host", "0.0.0.0"]
