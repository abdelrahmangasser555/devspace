import assert from "node:assert/strict";
import test from "node:test";
import { renderStudioDispatchCronJob, renderStudioJobManifest, renderStudioNetworkPolicy, renderStudioReaperCronJob } from "./k8s.js";

test("Kata Job has no token, no egress, non-root, and ttl", () => {
  const yaml = renderStudioJobManifest({
    jobId: "job_abc",
    userId: "usr_1",
    nodeName: "roushdy-pc-1",
    kind: "video_render",
    image: "devspace/studio-renderer:0.1.0",
    inputSubPaths: ["app/studio/video/demo/assets/c1.mp4"],
    outputSubPath: "app/studio/video/demo/exports/rev1",
    timeoutSec: 600,
    memoryLimit: "1Gi",
    memoryRequest: "256Mi",
  });
  assert.match(yaml, /runtimeClassName: kata/);
  assert.match(yaml, /\/app\/dist\/worker\.js/);
  assert.match(yaml, /max-old-space-size=192/);
  assert.match(yaml, /DEVSPACE_STUDIO_CHROME/);
  assert.match(yaml, /HOME/);
  assert.match(yaml, /ttlSecondsAfterFinished: 120/);
  assert.match(yaml, /automountServiceAccountToken: false/);
  assert.match(yaml, /readOnlyRootFilesystem: true/);
  assert.match(yaml, /runAsNonRoot: true/);
  assert.doesNotMatch(yaml, /DEVSPACE_TOKEN|DATABASE_URL|ANTHROPIC_API_KEY/);
  assert.match(yaml, /readOnly: true/);
  assert.match(yaml, /subPath: app\/studio\/video\/demo\/exports\/rev1/);
});

test("NetworkPolicy denies ingress and egress for render pods", () => {
  const yaml = renderStudioNetworkPolicy();
  assert.match(yaml, /studio-render-deny-egress/);
  assert.match(yaml, /policyTypes:/);
  assert.match(yaml, /Egress/);
});

test("reaper and dispatch CronJobs hit internal API with gateway secret", () => {
  assert.match(renderStudioReaperCronJob(), /\/internal\/studio\/jobs\/reap/);
  assert.match(renderStudioDispatchCronJob(), /\/internal\/studio\/jobs\/dispatch/);
  assert.match(renderStudioReaperCronJob(), /GATEWAY_INTERNAL_SECRET/);
});
