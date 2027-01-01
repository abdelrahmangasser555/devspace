# G3 Code (t3code fork) image for on-demand Kata / k3s pods.
# Pin DEVSPACE_G3_CODE_REF (branch, tag, or commit). Build from anywhere:
#   docker build -f deploy/k3s/images/g3-code.Dockerfile \
#     --build-arg GIT_REF=<sha> \
#     -t ghcr.io/abdelrahmangasser555/t3code:devspace .
ARG GIT_REF=devspace
FROM node:22-bookworm-slim AS build
ARG GIT_REF
WORKDIR /src
RUN apt-get update \
  && apt-get install -y --no-install-recommends git ca-certificates \
  && rm -rf /var/lib/apt/lists/* \
  && git init \
  && git remote add origin https://github.com/abdelrahmangasser555/t3code.git \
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
ENV PORT=3773
ENV T3CODE_DEVSPACE=1
ENV DEVSPACE_CODE_APP_NAME="G3 Code"
EXPOSE 3773
# Fork start script; launcher templates do not override command.
CMD ["sh", "-c", "if [ -f package.json ]; then npm start -- --hostname 0.0.0.0 --port ${PORT:-3773}; else node .; fi"]
