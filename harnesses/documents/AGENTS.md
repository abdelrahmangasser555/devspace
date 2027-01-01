# Documents harness

MCP tools for Markdown/JSON to PDF/DOCX/HTML, PDF merge/split/text/thumbnails, and optional OCR. Port 3109. Authenticates through `POST /internal/harness/token` and then calls `apps/api` studio routes with the caller's DevSpace token.

Does not import `@devspace/db` or hold `DATABASE_URL`. Engines live in `@devspace/studio-kit` and run in the shared job worker, not in this process.
