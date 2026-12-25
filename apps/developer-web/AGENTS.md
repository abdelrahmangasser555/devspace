# Developer web

Web shell for the person who uses the devbox. Sign-in, 2FA, signed-in user, empty navigation. No designed screens yet.

Reach data only through `@devspace/api-client`. The browser holds the API session cookie. Do not import `@devspace/db` or `pg`.

The API CORS origin is `DEVELOPER_ORIGIN` (default `http://127.0.0.1:3003`).
