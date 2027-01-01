# Browser UI (Admin or Dev Box). Build from the monorepo root:
#   docker build -f deploy/k3s/images/ui.Dockerfile \
#     --build-arg APP=admin-desktop --build-arg STORAGE_KEY=devspace-admin-api \
#     -t ghcr.io/abdelrahmangasser555/devspace-admin:0.1.0 .
ARG APP=admin-desktop
FROM node:22-bookworm-slim AS build
ARG APP
WORKDIR /repo
RUN corepack enable
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json ./
COPY apps ./apps
COPY packages ./packages
COPY harnesses/registry.json harnesses/registry.json
RUN pnpm install --frozen-lockfile --filter "@devspace/${APP}..."
RUN pnpm --filter "@devspace/${APP}" exec vite build

FROM nginx:1.27-alpine
ARG APP
ARG STORAGE_KEY=devspace-admin-api
COPY --from=build /repo/apps/${APP}/dist /usr/share/nginx/html
COPY deploy/k3s/images/nginx.conf /etc/nginx/conf.d/default.conf
RUN mkdir -p /config && printf '%s\n' '/* boot.js is mounted from a ConfigMap at /config/boot.js */' > /config/boot.js
EXPOSE 80
