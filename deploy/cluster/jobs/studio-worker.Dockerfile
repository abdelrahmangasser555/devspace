# On-demand studio render worker. Built from the monorepo root:
#   docker build -f deploy/cluster/jobs/studio-worker.Dockerfile -t devspace/studio-worker:0.1.0 .
# Packages: FFmpeg, DejaVu fonts, LibreOffice Impress (soffice PPTX→PDF), Chromium (marp-cli / mermaid-cli PDF),
# Chromium also renders Mermaid diagrams to SVG; poppler-utils (pdftoppm) renders PDF page thumbnails.
# pandoc (MD→PDF/DOCX/HTML), libvips (sharp), tesseract-ocr (OCR flag). Optional on the host, not required to boot:
# qpdf, d2, whisper.cpp (small ggml), rembg.
# No DevSpace token. Run as uid 1000 with a deny-egress NetworkPolicy.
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
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY packages/studio-kit ./packages/studio-kit
# Workspace globs expect these dirs even when this image only ships studio-kit.
RUN mkdir -p apps harnesses deploy \
  && printf '%s\n' \
    'import { register } from "node:module";' \
    'import { pathToFileURL } from "node:url";' \
    'register("tsx/esm", pathToFileURL("./"));' \
    'await import("./packages/studio-kit/src/worker.ts");' \
    > /app/worker.mjs \
  && corepack enable \
  && pnpm --filter @devspace/studio-kit install --frozen-lockfile --prod=false \
  && chown -R 1000:1000 /app

ENV DEVSPACE_STUDIO_CHROME=/usr/bin/chromium
ENV HOME=/tmp
USER 1000
CMD ["node", "/app/worker.mjs"]
