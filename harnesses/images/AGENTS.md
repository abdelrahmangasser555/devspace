# Images harness

MCP tools for sharp resize/crop/convert/compress/thumbnail/watermark and EXIF strip. Generation is out of scope. Port 3112. Authenticates through `POST /internal/harness/token` and then calls `apps/api` studio routes with the caller's DevSpace token.

Does not import `@devspace/db` or hold `DATABASE_URL`. Engines live in `@devspace/studio-kit` and run in the shared job worker, not in this process.
