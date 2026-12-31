# Studio kit

UI-free engines for video timelines, presentation decks, finance models, documents, diagrams, DuckDB data, images, audio, path confinement, zip-bomb guards, and the on-demand render worker CLI.

Engines (worker/API side only, never `apps/dev-box`): **Marp Core** HTML, **marp-cli** PDF when Chromium is present (`pdf-lib` fallback), **PptxGenJS** editable PPTX, **ExcelJS** XLSX, **IronCalc** formulas (default, dynamic import), **`financial`** for NPV/IRR/PMT, **FFmpeg** argv compiler, **Pandoc** CLI (optional) + **markdown-it** / **pdf-lib** / **docx**, **pdfjs-dist** text and thumbnails, **mermaid**, **`@duckdb/duckdb-wasm`**, **sharp**. LibreOffice `soffice` converts external PPTX→PDF when installed. FilmCraft stays behind `DEVSPACE_STUDIO_VIDEO_ENGINE=filmcraft` (off by default). OCR (tesseract), whisper.cpp, rembg, and D2 are flag- or PATH-gated.

The API is the only service that writes a user's folder. This package must not import `@devspace/db`, `pg`, Fastify, or React. Harnesses must not import this package either — they call the API.

Canonical on-disk layout: `/workspaces/<project>/studio/<kind>/<slug>/` or `/workspaces/.devspace/studio/<kind>/<slug>/`. Players may open any workspace file; `artifact.json` is not required.
