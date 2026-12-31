# Install DevSpace on Windows

Laptop now, Roushdy k3s cluster later. **G3 Code** and **Devsist** launch as their own native windows, outside OS Dev Box.

## Requirements

- Windows 10/11 x64
- WebView2 (the installer adds it when missing)
- For a local API: Postgres 16, or point the app at a remote API. One-time toolchain: `pnpm setup:windows`

## Packaged install (NSIS or MSI)

1. Open the GitHub Release for the platform version (`v0.1.0` when published).
2. Download `DevSpace Dev Box_<version>_x64-setup.exe` (NSIS) or `_x64_en-US.msi`.
3. Verify SHA-256 against the signed platform manifest. The in-app updater refuses unsigned or tampered payloads.
4. Run the installer (per-user NSIS, no admin prompt). Admin Desktop is a separate installer.
5. Launch **DevSpace Dev Box**. Set the API address (`http://127.0.0.1:3001` on a laptop) and sign in.

The installer registers the `devspace://` protocol. Opening a second copy focuses the first window.

## Laptop API stack

On Windows, `pnpm setup:windows` then `pnpm dev` starts the API without WSL. Docker compose (`deploy/compose.yml`) is the packaged alternative if Docker Desktop is installed. Do not seed Neon.

## Build from source

```powershell
pnpm install
pnpm --filter @devspace/dev-box tauri:build
pnpm --filter @devspace/admin-desktop tauri:build
```

Set `TAURI_SIGNING_PRIVATE_KEY` so updater artefacts are signed. Outputs: `target/release/bundle/{nsis,msi}` from the workspace root.

## Updater (HTTPS only)

Set `DEVSPACE_UPDATER_ENDPOINT` to an **https://** URL (GitHub Releases, or the laptop API behind a local-CA certificate). An `http://` value disables the updater with a log line; the app does not crash.
