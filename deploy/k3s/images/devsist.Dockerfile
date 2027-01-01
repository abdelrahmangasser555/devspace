# Devsist (openbot fork) image for on-demand Kata / k3s pods.
# Pin DEVSPACE_DEVSIST_REF (branch, tag, or commit).
#   docker build -f deploy/k3s/images/devsist.Dockerfile \
#     --build-arg GIT_REF=<sha> \
#     -t ghcr.io/abdelrahmangasser555/openbot:devspace .
ARG GIT_REF=devspace
FROM node:22-bookworm-slim AS build
ARG GIT_REF
WORKDIR /src
RUN apt-get update \
  && apt-get install -y --no-install-recommends git ca-certificates \
  && rm -rf /var/lib/apt/lists/* \
  && git init \
  && git remote add origin https://github.com/abdelrahmangasser555/openbot.git \
  && git fetch --depth 1 origin "${GIT_REF}" \
  && git checkout FETCH_HEAD
RUN corepack enable && (pnpm install --frozen-lockfile || npm ci || npm install)

FROM node:22-bookworm-slim
RUN useradd -u 1000 -m devspace \
  && apt-get update \
  && apt-get install -y --no-install-recommends git ca-certificates \
  && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY --from=build --chown=1000:1000 /src /app
USER 1000
ENV HOST=0.0.0.0
ENV PORT=3198
ENV OPENBOT_DEVSPACE=1
EXPOSE 3198
CMD ["sh", "-c", "if [ -f package.json ]; then npm start -- --hostname 0.0.0.0 --port ${PORT:-3198}; else node .; fi"]
