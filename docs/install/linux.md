# Install DevSpace on Linux

Laptop now, Roushdy k3s cluster later. These steps install **OS Dev Box** and **Admin Desktop** as native apps. **G3 Code** and **Devsist** are separate apps and open in their own windows, not inside the Dev Box desktop.

## Requirements

- Ubuntu 24.04 or similar (x86_64)
- `libwebkit2gtk-4.1-0` `libayatana-appindicator3-1` `librsvg2-2`
- Postgres 16 if you run the API on this machine
- Node 22 and pnpm 10 only if you build from source

## Packaged install (AppImage or .deb)

1. Open the GitHub Release for the platform version you want (`v0.1.0` when published).
2. Download `DevSpace Dev Box_<version>_amd64.AppImage` or `.deb`, and the matching Admin files if you need the control plane.
3. Verify SHA-256 against the signed platform manifest (`docs/releases/manifest-<version>-stable.json` or `GET /v1/releases/latest?channel=stable`). The updater refuses unsigned or tampered artefacts.
4. AppImage: `chmod +x "DevSpace Dev Box_"*.AppImage && ./"DevSpace Dev Box_"*.AppImage`
5. Deb: `sudo apt install "./DevSpace Dev Box_"*.deb`
6. First launch asks for the API address (`http://127.0.0.1:3001` on a laptop). Sign in with the owner account from `ADMIN_EMAIL` / `ADMIN_PASSWORD`.

Deep links use `devspace://open/g3-code?path=/workspaces/...` and `devspace://open/openbot?chatId=...`. A second launch focuses the running instance.

## Laptop API stack (compose)

From a clone of this repository:

```bash
cp .env.example .env
# set BETTER_AUTH_SECRET
docker compose -f deploy/compose.yml up --build
```

Then install the desktop packages above, or run `pnpm dev-box:dev` / `pnpm admin:dev` while developing.

Never run `pnpm seed` against Neon.

## Roushdy cluster (later)

Use `crates/installer` and `deploy/cluster`. Image tags in the signed manifest replace the development `:devspace` tags. Longhorn RWX `/workspaces` stays as in phase 5. The same desktop packages talk to the cluster API once you change the API address in the app.

## Build from source

```bash
pnpm install
pnpm --filter @devspace/dev-box tauri:build
pnpm --filter @devspace/admin-desktop tauri:build
```

Set `TAURI_SIGNING_PRIVATE_KEY` (and optional `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`) so updater artefacts can be signed. Without it, `tauri build` still produces the `.deb` / AppImage, then exits with an error about the missing private key.

Bundles land in `target/release/bundle/{appimage,deb}` from the workspace root.

## Updater (HTTPS only)

The in-app updater talks to `DEVSPACE_UPDATER_ENDPOINT` when set, otherwise GitHub Releases (`…/latest.json`). The URL **must be HTTPS**. On a laptop or Roushdy LAN, serve the Tauri updater JSON from the API over HTTPS with a certificate from your local CA (self-signed is fine once that CA is trusted). Plain `http://127.0.0.1:3001/…` is not used: the app logs `updater disabled: endpoint must be HTTPS…` and starts without the plugin, instead of panicking.
