---
name: create-demo-video
description: Record a short demo video of a codebase — walk the main user flow, capture the screen, and produce a shareable clip with a spoken or captioned narrative. Use when the user asks for a demo, walkthrough, product video, or recording of the app.
category: documentation
tags:
  - video
  - demo
  - walkthrough
---

# Create a demo video of a codebase

Produce a short, honest demo of what this repository actually does. Do not invent features. Prefer a 60–180 second recording of a real flow.

## Steps

1. Identify the one flow a new user would run (sign in, open the main surface, complete one task). Read the README and the entrypoints before recording.
2. List the on-screen steps as a shot list. Each shot is one action and one expected result.
3. Use the DevSpace video harness when it is available: `video_create` a project, add clips or a title overlay, then `video_render`. If the harness is not connected, use the platform's recording tools (`record-demo`, browser DevTools, or the OS screencast). If those do not exist, write a shot list the user can follow and generate captions plus a title card script instead of a fake video file.
4. Narrate what is happening, not what might happen later. Name the product in en-GB.
5. Save the artefact next to the project (for example `docs/demo/`): the video or shot list, a 2–3 sentence description, and the commands used to start the app.

## Done when

- A viewer who has never seen the repo can follow the flow without pausing for missing context.
- The recording matches the running app, not a mock.
- Startup commands and ports are written down so the demo can be re-shot.
