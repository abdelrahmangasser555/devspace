# On-demand studio render worker. Built from the monorepo root:
#   docker build -f deploy/cluster/jobs/studio-worker.Dockerfile -t devspace/studio-worker:0.1.0 .
# Packages: FFmpeg, DejaVu fonts, LibreOffice Impress (soffice PPTX→PDF), Chromium (marp-cli / mermaid-cli PDF),
# Chromium also renders Mermaid diagrams to SVG; poppler-utils (pdftoppm) renders PDF page thumbnails.
# pandoc (MD→PDF/DOCX/HTML), libvips (sharp), tesseract-ocr (OCR flag). Optional on the host, not required to boot:
# qpdf, d2, whisper.cpp (small ggml), rembg.
# No DevSpace token. Run as uid 1000 with a deny-egress NetworkPolicy.
# Runtime is compiled JS (`node dist/worker.js`); tsx is build-only.
FROM node:22-bookworm-slim AS build
WORKDIR /repo
RUN corepack enable
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY packages/studio-kit ./packages/studio-kit
COPY packages/workspace ./packages/workspace
COPY scripts ./scripts
RUN mkdir -p apps harnesses deploy \
  && pnpm --filter @devspace/studio-kit install --frozen-lockfile --prod=false \
  && pnpm --filter @devspace/studio-kit build

FROM node:22-bookworm-slim
RUN apt-get update \
  && apt-get install -y --no-install-recommends \
    ffmpeg \
    fonts-dejavu-core \
    libreoffice-impress \
    chromium \
    poppler-utils \
    pandoc \
    libvips42 \
    tesseract-ocr \
    tesseract-ocr-eng \
  && rm -rf /var/lib/apt/lists/*

WORKDIR /app
COPY --from=build /repo/packages/studio-kit/dist ./dist
COPY --from=build /repo/packages/studio-kit/package.json ./package.json
COPY --from=build /repo/node_modules ./node_modules
COPY --from=build /repo/packages ./packages
ENV DEVSPACE_STUDIO_CHROME=/usr/bin/chromium
ENV HOME=/tmp
ENV NODE_ENV=production
RUN chown -R 1000:1000 /app
USER 1000
CMD ["node", "--max-old-space-size=192", "--max-semi-space-size=8", "/app/dist/worker.js"]
