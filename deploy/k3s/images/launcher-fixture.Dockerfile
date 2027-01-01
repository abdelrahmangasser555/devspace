# Unstyled G3 Code / Devsist stand-in for laptop K3s when fork images are not built.
# Build from the monorepo root:
#   docker build -f deploy/k3s/images/launcher-fixture.Dockerfile \
#     -t ghcr.io/abdelrahmangasser555/devspace-launcher-fixture:local .
FROM node:22-bookworm-slim
WORKDIR /app
COPY apps/api/src/launcher/fixture-app.mjs /app/fixture-app.mjs
USER 1000
ENV HOST=0.0.0.0
ENV NODE_ENV=production
EXPOSE 3773 3198
CMD ["node", "/app/fixture-app.mjs"]
