# Devsist (openbot fork) image for on-demand Kata / k3s pods.
# Pin DEVSPACE_DEVSIST_REF (branch, tag, or commit).
#   docker build -f deploy/k3s/images/devsist.Dockerfile \
#     --build-arg GIT_REF=<sha> \
#     -t ghcr.io/abdelrahmangasser555/openbot:devspace .
ARG GIT_REF=devspace
FROM oven/bun:1.2-debian AS build
ARG GIT_REF
WORKDIR /src
RUN apt-get update \
  && apt-get install -y --no-install-recommends git ca-certificates \
  && rm -rf /var/lib/apt/lists/* \
  && git init \
  && git remote add origin https://github.com/abdelrahmangasser555/openbot.git \
  && git fetch --depth 1 origin "${GIT_REF}" \
  && git checkout FETCH_HEAD
RUN bun install --frozen-lockfile || bun install

FROM oven/bun:1.2-debian
RUN useradd -u 1000 -m devspace || true
WORKDIR /app
COPY --from=build --chown=1000:1000 /src /app
USER 1000
ENV HOST=0.0.0.0
ENV PORT=3198
ENV OPENBOT_DEVSPACE=1
EXPOSE 3198
# Pure-Bun Devsist (`bun run devspace:start` locally). Readiness: GET /devspace/readiness.
CMD ["bun", "run", "scripts/devspace/serve.ts"]
