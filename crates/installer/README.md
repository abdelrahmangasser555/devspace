# Cluster installer

Purpose: SSH into the Linux PCs, install k3s and DevSpace services, and add or replace machines later. The same crate is meant to run from the admin desktop app and from a command line, and to be tested without a window.

Boundaries: the installer does not own identity, permissions, or pooled AI credentials. Those stay on the API. SSH keys belong in the operating system keychain, reached from the desktop app's Rust core.

Milestone: M8. A crate skeleton is here so later installer work can start without reshaping the Cargo workspace. Do not add installer logic to the dashboard UI.
