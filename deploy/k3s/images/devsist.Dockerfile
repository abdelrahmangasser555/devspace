# Devsist (openbot fork) — Bun headless server + prebuilt SolidJS renderer.
# Client UI runs in the user's browser / Tauri. Pin GIT_REF (branch, tag, or commit).
#   docker build -f deploy/k3s/images/devsist.Dockerfile \
#     --build-arg GIT_REF=ea4a52c54676d94208d16059783b8ae7013e5949 \
#     -t ghcr.io/abdelrahmangasser555/openbot:devspace .
ARG GIT_REF=ea4a52c54676d94208d16059783b8ae7013e5949
FROM oven/bun:1.4-debian AS build
ARG GIT_REF
ENV ELECTRON_SKIP_BINARY_DOWNLOAD=1
ENV PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1
ENV PUPPETEER_SKIP_DOWNLOAD=1
WORKDIR /src
RUN apt-get update \
  && apt-get install -y --no-install-recommends git ca-certificates python3 make g++ \
  && rm -rf /var/lib/apt/lists/* \
  && git init \
  && git remote add origin https://github.com/abdelrahmangasser555/openbot.git \
  && git fetch --depth 1 origin "${GIT_REF}" \
  && git checkout FETCH_HEAD
RUN bun install --frozen-lockfile || bun install
# Renderer (client assets) + web preload shim. Skip the Electron main binary.
RUN ELECTRON_SKIP_BINARY_DOWNLOAD=1 bunx electron-vite build \
  && bun scripts/devspace/build-preload-web.ts
# Bundle the headless launcher so the runtime image does not ship source or devDependencies.
RUN bun build scripts/devspace/serve.ts --target bun --outfile /out/serve.js --minify --external electron \
  && mkdir -p /out/renderer \
  && cp -a out/renderer/. /out/renderer/

FROM oven/bun:1.4-debian
RUN id bun >/dev/null 2>&1 || useradd -u 1000 -m bun
WORKDIR /app
COPY --from=build --chown=1000:1000 /out/serve.js /app/serve.js
COPY --from=build --chown=1000:1000 /out/renderer /app/out/renderer
USER 1000
ENV HOST=0.0.0.0
ENV PORT=3198
ENV OPENBOT_DEVSPACE=1
ENV DEVSPACE_LAUNCHER=1
ENV OPENBOT_DEVSPACE_RENDERER_DIR=/app/out/renderer
EXPOSE 3198
# Pure-Bun Devsist. Readiness: GET /devspace/readiness. UI is out/renderer.
CMD ["bun", "run", "/app/serve.js"]
