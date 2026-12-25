# Proposal: identity checks in each region

This is a proposal, not a built replication system. Identities are written only in the central database.

## How a region should check a user

Each region runs the AI proxy, MCP servers, and later the pod scheduler. Those processes should not keep their own copy of users as the source of truth.

For every new request they should ask the central API, or read the central database if they are allowed to, and check:

1. the DevSpace token hash is present and not revoked
2. the user is not disabled
3. devbox access is on
4. 2FA is not enforced-and-unfinished
5. the user's current region is this region

Admin dashboard calls stay on the central API. A Roushdy administrator never receives another region's users, usage, or history.

## If a region loses the central service

The region should **fail closed** for new work:

- new token checks fail
- new sessions cannot be created
- admin changes cannot be made from the region, because the region cannot write identity

Cached "this token was valid" answers must not be treated as still valid after the cache expires.

## How quickly a disabled user is locked out

When the region can still reach the central service, disable is immediate for the next request. An in-flight AI stream is cancelled within about 2 seconds.

If the region cannot reach the central service, it cannot learn about a disable that happened after the disconnect. In that case the region should refuse new requests rather than keep serving from a stale allow. That is slower for legitimate users and safer for a disabled account: the lockout is immediate because the region stops accepting tokens until the central check works again.

A short allow-cache, if one is added later, should be measured in seconds, not minutes, and must be documented as the maximum extra time a disabled user could keep working during a partial outage.

## What this proposal does not do

- No multi-master identity writes
- No region-local user directory
- No silent fallback to anonymous or last-known access
