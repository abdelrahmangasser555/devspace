import { STUDIO_LIMITS, type JOB_KINDS } from "./limits.js";

export type StudioJobKind = (typeof JOB_KINDS)[number];

export type RenderJobSpec = {
  jobId: string;
  userId: string;
  nodeName: string;
  kind: StudioJobKind;
  image: string;
  inputSubPaths: string[];
  outputSubPath: string;
  timeoutSec: number;
  memoryLimit: string;
  memoryRequest: string;
};

function kindResources(kind: StudioJobKind): { memoryLimit: string; memoryRequest: string; timeoutSec: number } {
  if (kind.startsWith("video")) {
    return { memoryLimit: "1Gi", memoryRequest: "256Mi", timeoutSec: Math.ceil(STUDIO_LIMITS.videoTimeoutMs / 1000) };
  }
  if (kind.startsWith("slides") || kind === "document_pdf") {
    return { memoryLimit: "768Mi", memoryRequest: "256Mi", timeoutSec: Math.ceil(STUDIO_LIMITS.slidesTimeoutMs / 1000) };
  }
  if (kind.startsWith("audio")) {
    const timeout =
      kind === "audio_transcribe"
        ? STUDIO_LIMITS.transcribeTimeoutMs
        : STUDIO_LIMITS.audioTimeoutMs;
    return { memoryLimit: "768Mi", memoryRequest: "256Mi", timeoutSec: Math.ceil(timeout / 1000) };
  }
  if (kind.startsWith("docs_") || kind.startsWith("diagrams_") || kind.startsWith("data_") || kind.startsWith("images_")) {
    return { memoryLimit: "512Mi", memoryRequest: "128Mi", timeoutSec: Math.ceil(STUDIO_LIMITS.documentTimeoutMs / 1000) };
  }
  return { memoryLimit: "512Mi", memoryRequest: "128Mi", timeoutSec: Math.ceil(STUDIO_LIMITS.financeTimeoutMs / 1000) };
}

export function renderStudioJobManifest(spec: RenderJobSpec): string {
  const resources = kindResources(spec.kind);
  const timeout = spec.timeoutSec || resources.timeoutSec;
  const inputs = spec.inputSubPaths
    .map(
      (p, i) => `            - name: in-${i}
              mountPath: /inputs/${i}
              subPath: ${p}
              readOnly: true`,
    )
    .join("\n");
  return `apiVersion: batch/v1
kind: Job
metadata:
  name: studio-${spec.jobId.replace(/[^a-z0-9-]/gi, "-").toLowerCase().slice(0, 40)}
  namespace: devspace
  labels:
    app: studio-render
    devspace.io/user: ${spec.userId}
    devspace.io/kind: ${spec.kind}
spec:
  ttlSecondsAfterFinished: 120
  backoffLimit: 1
  activeDeadlineSeconds: ${timeout}
  template:
    metadata:
      labels:
        app: studio-render
        devspace.io/user: ${spec.userId}
    spec:
      runtimeClassName: kata
      restartPolicy: Never
      automountServiceAccountToken: false
      nodeSelector:
        kubernetes.io/hostname: ${spec.nodeName}
      securityContext:
        runAsNonRoot: true
        runAsUser: 1000
        fsGroup: 1000
        seccompProfile:
          type: RuntimeDefault
      containers:
        - name: render
          image: ${spec.image}
          imagePullPolicy: IfNotPresent
          command: ["node", "--max-old-space-size=192", "--max-semi-space-size=8", "/app/dist/worker.js"]
          args: ["/job/job.json"]
          env:
            - name: DEVSPACE_STUDIO_CHROME
              value: /usr/bin/chromium
            - name: HOME
              value: /tmp
          resources:
            requests:
              cpu: "250m"
              memory: ${spec.memoryRequest || resources.memoryRequest}
            limits:
              cpu: "2"
              memory: ${spec.memoryLimit || resources.memoryLimit}
          securityContext:
            allowPrivilegeEscalation: false
            readOnlyRootFilesystem: true
            capabilities:
              drop: ["ALL"]
          volumeMounts:
            - name: tmp
              mountPath: /tmp
            - name: job
              mountPath: /job
              readOnly: true
            - name: workspaces
              mountPath: /output
              subPath: ${spec.outputSubPath}
${inputs}
      volumes:
        - name: tmp
          emptyDir:
            sizeLimit: 256Mi
        - name: job
          emptyDir: {}
        - name: workspaces
          persistentVolumeClaim:
            claimName: workspaces-${spec.userId}
`;
}

export function renderStudioNetworkPolicy(): string {
  return `apiVersion: networking.k8s.io/v1
kind: NetworkPolicy
metadata:
  name: studio-render-deny-egress
  namespace: devspace
spec:
  podSelector:
    matchLabels:
      app: studio-render
  policyTypes:
    - Ingress
    - Egress
  ingress: []
  egress: []
`;
}

export function renderStudioReaperCronJob(): string {
  return `apiVersion: batch/v1
kind: CronJob
metadata:
  name: studio-reaper
  namespace: devspace
spec:
  schedule: "17 * * * *"
  concurrencyPolicy: Forbid
  successfulJobsHistoryLimit: 1
  failedJobsHistoryLimit: 2
  jobTemplate:
    spec:
      backoffLimit: 1
      template:
        spec:
          restartPolicy: OnFailure
          containers:
            - name: reap
              image: curlimages/curl:8.5.0
              env:
                - name: API_URL
                  value: http://devspace-api.devspace.svc:3001
                - name: GATEWAY_INTERNAL_SECRET
                  valueFrom:
                    secretKeyRef:
                      name: devspace-api
                      key: GATEWAY_INTERNAL_SECRET
              command: ["sh", "-c"]
              args:
                - >
                  curl -fsS -X POST "$API_URL/internal/studio/jobs/reap"
                  -H "content-type: application/json"
                  -H "X-Devspace-Gateway-Secret: $GATEWAY_INTERNAL_SECRET"
                  -d "{}"
`;
}

export function renderStudioDispatchCronJob(): string {
  return `apiVersion: batch/v1
kind: CronJob
metadata:
  name: studio-dispatch
  namespace: devspace
spec:
  schedule: "* * * * *"
  concurrencyPolicy: Forbid
  successfulJobsHistoryLimit: 1
  failedJobsHistoryLimit: 2
  jobTemplate:
    spec:
      backoffLimit: 1
      template:
        spec:
          restartPolicy: OnFailure
          containers:
            - name: dispatch
              image: curlimages/curl:8.5.0
              env:
                - name: API_URL
                  value: http://devspace-api.devspace.svc:3001
                - name: GATEWAY_INTERNAL_SECRET
                  valueFrom:
                    secretKeyRef:
                      name: devspace-api
                      key: GATEWAY_INTERNAL_SECRET
              command: ["sh", "-c"]
              args:
                - >
                  curl -fsS -X POST "$API_URL/internal/studio/jobs/dispatch"
                  -H "content-type: application/json"
                  -H "X-Devspace-Gateway-Secret: $GATEWAY_INTERNAL_SECRET"
                  -d "{}"
`;
}
