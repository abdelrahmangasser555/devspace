# Audio harness

MCP tools for FFmpeg trim/concat/loudnorm/convert, waveform peaks, captions, and optional whisper.cpp transcription. Port 3113. Authenticates through `POST /internal/harness/token` and then calls `apps/api` studio routes with the caller's DevSpace token.

Does not import `@devspace/db` or hold `DATABASE_URL`. Engines live in `@devspace/studio-kit` and run in the shared job worker, not in this process.
