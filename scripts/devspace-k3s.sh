#!/usr/bin/env bash
# One-command DevSpace on K3s (or k3d).
#   pnpm deploy:k3s up|down|status|logs|upgrade
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "${REPO_ROOT}"

CMD="${1:-}"
shift || true

ENV_FILE="${DEVSPACE_K3S_ENV:-${REPO_ROOT}/.env.k3s}"
K3S_DIR="${REPO_ROOT}/deploy/k3s"
WORK_DIR="${REPO_ROOT}/deploy/k3s/.work"
NS="${DEVSPACE_NAMESPACE:-devspace}"

log() { printf 'devspace-k3s: %s\n' "$*"; }
die() { printf 'devspace-k3s: %s\n' "$*" >&2; exit 1; }

usage() {
  cat <<'EOF'
scripts/devspace-k3s.sh <command>

  up        Build or pull images, apply overlay, migrate (never seed), print URLs
  down      Delete workloads; keep Postgres PVC
  status    Nodes, pods, ingress, migrate job
  logs      Follow one app: logs api|gateway|proxy|postgres|migrate
  upgrade   Pull/retag images and rollout restart

Environment file: .env.k3s (copy .env.k3s.example)
EOF
}

have() { command -v "$1" >/dev/null 2>&1; }

load_env() {
  if [[ ! -f "${ENV_FILE}" ]]; then
    if [[ -f "${REPO_ROOT}/.env.k3s.example" ]]; then
      die "missing ${ENV_FILE}. Copy .env.k3s.example to .env.k3s and set BETTER_AUTH_SECRET."
    fi
    die "missing ${ENV_FILE}"
  fi
  set -a
  # shellcheck disable=SC1090
  source "${ENV_FILE}"
  set +a
  NS="${DEVSPACE_NAMESPACE:-devspace}"
  OVERLAY="${DEVSPACE_OVERLAY:-laptop}"
  DOMAIN="${DEVSPACE_DOMAIN:-devspace.lan}"
  IMAGE_SOURCE="${IMAGE_SOURCE:-local}"
  IMAGE_REGISTRY="${IMAGE_REGISTRY:-ghcr.io/abdelrahmangasser555}"
  DATABASE_MODE="${DATABASE_MODE:-in-cluster}"
  TLS_MODE="${TLS_MODE:-off}"
  REDIS_ENABLED="${REDIS_ENABLED:-0}"
  FORK_PREPULL="${FORK_PREPULL:-0}"
}

scheme() {
  if [[ "${TLS_MODE}" == "off" ]]; then
    printf 'http'
  else
    printf 'https'
  fi
}

detect_kube() {
  if [[ -n "${KUBECONFIG:-}" && -f "${KUBECONFIG}" ]]; then
    return 0
  fi
  if [[ -f /etc/rancher/k3s/k3s.yaml ]]; then
    export KUBECONFIG=/etc/rancher/k3s/k3s.yaml
    return 0
  fi
  if [[ -f "${HOME}/.kube/config" ]]; then
    export KUBECONFIG="${HOME}/.kube/config"
    return 0
  fi
  return 1
}

need_kubectl() {
  if have kubectl; then
    KUBECTL=kubectl
  elif have k3s; then
    KUBECTL="k3s kubectl"
  else
    die "kubectl not found. Run sudo bash deploy/k3s/install-k3s.sh first."
  fi
}

k() { # kubectl wrapper
  # shellcheck disable=SC2086
  ${KUBECTL} "$@"
}

need_kustomize() {
  if have kustomize; then
    KUSTOMIZE=kustomize
    return
  fi
  if k version --client -o json 2>/dev/null | grep -q kustomize; then
    KUSTOMIZE="${KUBECTL} kustomize"
    return
  fi
  mkdir -p "${WORK_DIR}/bin"
  if [[ ! -x "${WORK_DIR}/bin/kustomize" ]]; then
    log "downloading kustomize v5.6.0"
    curl -fsSL "https://github.com/kubernetes-sigs/kustomize/releases/download/kustomize%2Fv5.6.0/kustomize_v5.6.0_linux_amd64.tar.gz" \
      | tar -xz -C "${WORK_DIR}/bin" kustomize
  fi
  KUSTOMIZE="${WORK_DIR}/bin/kustomize"
}

git_sha() {
  git -C "${REPO_ROOT}" rev-parse --short=12 HEAD 2>/dev/null || printf 'dev'
}

ensure_tag() {
  if [[ -z "${IMAGE_TAG:-}" ]]; then
    IMAGE_TAG="$(git_sha)"
  fi
}

lan_ip() {
  if [[ -n "${DEVSPACE_LAN_IP:-}" ]]; then
    printf '%s' "${DEVSPACE_LAN_IP}"
    return
  fi
  hostname -I 2>/dev/null | awk '{print $1}'
}

rand_secret() {
  if have openssl; then
    openssl rand -base64 32 | tr -d '\n'
  else
    head -c 32 /dev/urandom | base64 | tr -d '\n'
  fi
}

fill_generated_secrets() {
  local changed=0
  if [[ -z "${POSTGRES_PASSWORD:-}" && "${DATABASE_MODE}" == "in-cluster" ]]; then
    POSTGRES_PASSWORD="$(rand_secret)"
    printf '\nPOSTGRES_PASSWORD=%q\n' "${POSTGRES_PASSWORD}" >> "${ENV_FILE}"
    changed=1
  fi
  if [[ -z "${GATEWAY_INTERNAL_SECRET:-}" ]]; then
    GATEWAY_INTERNAL_SECRET="$(rand_secret)"
    printf '\nGATEWAY_INTERNAL_SECRET=%q\n' "${GATEWAY_INTERNAL_SECRET}" >> "${ENV_FILE}"
    changed=1
  fi
  if [[ -z "${CONNECTIONS_ENCRYPTION_KEY:-}" ]]; then
    CONNECTIONS_ENCRYPTION_KEY="$(rand_secret)"
    printf '\nCONNECTIONS_ENCRYPTION_KEY=%q\n' "${CONNECTIONS_ENCRYPTION_KEY}" >> "${ENV_FILE}"
    changed=1
  fi
  if [[ "${changed}" == "1" ]]; then
    log "wrote generated secrets into ${ENV_FILE}"
  fi
}

validate_env() {
  case "${OVERLAY}" in
    laptop|roushdy-cluster|vps) ;;
    *) die "DEVSPACE_OVERLAY must be laptop, roushdy-cluster, or vps" ;;
  esac
  case "${DATABASE_MODE}" in
    in-cluster|external) ;;
    *) die "DATABASE_MODE must be in-cluster or external" ;;
  esac
  if [[ "${BETTER_AUTH_SECRET:-}" == "replace-me-with-at-least-32-random-characters" || ${#BETTER_AUTH_SECRET} -lt 32 ]]; then
    die "set BETTER_AUTH_SECRET in .env.k3s (openssl rand -base64 32)"
  fi
  if [[ "${DATABASE_MODE}" == "external" ]]; then
    [[ -n "${DATABASE_URL:-}" ]] || die "DATABASE_MODE=external requires DATABASE_URL"
    [[ -n "${DATABASE_URL_DIRECT:-}" ]] || DATABASE_URL_DIRECT="${DATABASE_URL}"
  fi
  if [[ "${TLS_MODE}" == "cert-manager" && -z "${TLS_ACME_EMAIL:-}" ]]; then
    die "TLS_MODE=cert-manager requires TLS_ACME_EMAIL"
  fi
}

urls() {
  local s
  s="$(scheme)"
  AUTH_URL="${BETTER_AUTH_URL:-${s}://api.${DOMAIN}}"
  ADMIN_URL="${ADMIN_ORIGIN:-${s}://admin.${DOMAIN}}"
  BOX_URL="${DEVELOPER_ORIGIN:-${s}://box.${DOMAIN}}"
  PROXY_URL="${s}://proxy.${DOMAIN}"
  MCP_URL="${s}://mcp.${DOMAIN}"
  CLOUD_URL="${s}://cloud.${DOMAIN}"
}

write_hosts_hint() {
  local ip
  ip="$(lan_ip)"
  [[ -n "${ip}" ]] || ip="127.0.0.1"
  HOST_LINE="${ip} api.${DOMAIN} admin.${DOMAIN} box.${DOMAIN} proxy.${DOMAIN} mcp.${DOMAIN} cloud.${DOMAIN} g3-code.${DOMAIN} openbot.${DOMAIN}"
  log "LAN hosts (add to /etc/hosts or dnsmasq):"
  log "  ${HOST_LINE}"
  if [[ "${DEVSPACE_WRITE_HOSTS:-0}" == "1" ]]; then
    if grep -q "api.${DOMAIN}" /etc/hosts 2>/dev/null; then
      log "/etc/hosts already has ${DOMAIN}"
    else
      printf '%s\n' "${HOST_LINE}" | sudo tee -a /etc/hosts >/dev/null
      log "appended ${DOMAIN} to /etc/hosts"
    fi
  fi
}

ensure_cluster() {
  if have kubectl || have k3s; then
    detect_kube || true
    if have kubectl && kubectl get nodes >/dev/null 2>&1; then
      return 0
    fi
    if have k3s && k3s kubectl get nodes >/dev/null 2>&1; then
      return 0
    fi
  fi
  log "no cluster; installing K3s"
  sudo bash "${K3S_DIR}/install-k3s.sh" --server --tls-san "$(lan_ip || true)"
  detect_kube || true
}

image_name() {
  local short="$1"
  printf '%s/devspace-%s:%s' "${IMAGE_REGISTRY}" "${short}" "${IMAGE_TAG}"
}

build_local_images() {
  local builder=""
  if have docker && docker info >/dev/null 2>&1; then
    builder=docker
    if ! docker buildx version >/dev/null 2>&1; then
      export DOCKER_BUILDKIT=0
    fi
  elif have nerdctl; then
    builder=nerdctl
  else
    die "IMAGE_SOURCE=local needs Docker or nerdctl. Install one, or set IMAGE_SOURCE=ghcr."
  fi
  log "building node-stack (${builder})"
  ${builder} build -f "${K3S_DIR}/images/node-stack.Dockerfile" \
    -t "${IMAGE_REGISTRY}/devspace-node-stack:${IMAGE_TAG}" "${REPO_ROOT}"
  local svc
  for svc in api mcp-gateway cloud mock-cliproxy \
    harness-test-echo harness-admin-control harness-servers-ops \
    harness-skills harness-brain harness-video harness-presentations \
    harness-finance harness-documents harness-diagrams harness-data \
    harness-images harness-audio; do
    ${builder} tag "${IMAGE_REGISTRY}/devspace-node-stack:${IMAGE_TAG}" "$(image_name "${svc}")"
  done
  log "building ai-proxy"
  ${builder} build -f "${REPO_ROOT}/deploy/docker/ai-proxy.Dockerfile" \
    -t "$(image_name ai-proxy)" "${REPO_ROOT}"
  log "building admin UI"
  ${builder} build -f "${K3S_DIR}/images/ui.Dockerfile" \
    --build-arg APP=admin-desktop --build-arg STORAGE_KEY=devspace-admin-api \
    -t "$(image_name admin)" "${REPO_ROOT}"
  log "building Dev Box UI"
  ${builder} build -f "${K3S_DIR}/images/ui.Dockerfile" \
    --build-arg APP=dev-box --build-arg STORAGE_KEY=devspace-dev-box-api \
    -t "$(image_name dev-box)" "${REPO_ROOT}"
  if [[ "${BUILD_LAUNCHER_FIXTURE:-0}" == "1" ]]; then
    log "building launcher fixture (CI stand-in)"
    ${builder} build -f "${K3S_DIR}/images/launcher-fixture.Dockerfile" \
      -t "$(image_name launcher-fixture)" "${REPO_ROOT}"
  fi
  build_fork_images "${builder}"
}

fork_g3_image() {
  printf '%s/t3code:devspace' "${IMAGE_REGISTRY}"
}

fork_openbot_image() {
  printf '%s/openbot:devspace' "${IMAGE_REGISTRY}"
}

build_fork_images() {
  local builder="${1:-docker}"
  local g3_ref="${DEVSPACE_G3_CODE_REF:-cursor/devspace-launcher-integration-8c87}"
  local openbot_ref="${DEVSPACE_DEVSIST_REF:-ea4a52c54676d94208d16059783b8ae7013e5949}"
  log "building G3 Code image (ref ${g3_ref})"
  ${builder} build -f "${K3S_DIR}/images/g3-code.Dockerfile" \
    --build-arg GIT_REF="${g3_ref}" \
    -t "$(fork_g3_image)" \
    -t "${IMAGE_REGISTRY}/t3code:${IMAGE_TAG}" \
    "${REPO_ROOT}"
  log "building Devsist image (ref ${openbot_ref})"
  ${builder} build -f "${K3S_DIR}/images/devsist.Dockerfile" \
    --build-arg GIT_REF="${openbot_ref}" \
    -t "$(fork_openbot_image)" \
    -t "${IMAGE_REGISTRY}/openbot:${IMAGE_TAG}" \
    "${REPO_ROOT}"
}

save_and_import() {
  local builder="$1"
  shift
  local tar="${WORK_DIR}/images.tar"
  mkdir -p "${WORK_DIR}"
  log "saving images to ${tar}"
  ${builder} save -o "${tar}" "$@"
  if have k3s && k3s kubectl get nodes >/dev/null 2>&1 && [[ "${KUBECONFIG:-}" == *"k3s.yaml"* || -S /run/k3s/containerd/containerd.sock ]]; then
    log "importing into k3s containerd"
    sudo k3s ctr images import "${tar}"
  elif have k3d && k3d cluster list 2>/dev/null | grep -q .; then
    log "importing into k3d"
    k3d image import "$@" -c "${K3D_CLUSTER:-devspace}"
  else
    log "no k3s/k3d import path; assuming the cluster can pull local images"
  fi
}

import_local_images() {
  local builder=docker
  have docker || builder=nerdctl
  local images=(
    "$(image_name api)"
    "$(image_name mcp-gateway)"
    "$(image_name cloud)"
    "$(image_name mock-cliproxy)"
    "$(image_name ai-proxy)"
    "$(image_name admin)"
    "$(image_name dev-box)"
    "$(image_name harness-test-echo)"
    "$(image_name harness-admin-control)"
    "$(image_name harness-servers-ops)"
    "$(image_name harness-skills)"
    "$(image_name harness-brain)"
    "$(image_name harness-video)"
    "$(image_name harness-presentations)"
    "$(image_name harness-finance)"
    "$(image_name harness-documents)"
    "$(image_name harness-diagrams)"
    "$(image_name harness-data)"
    "$(image_name harness-images)"
    "$(image_name harness-audio)"
    "$(fork_g3_image)"
    "$(fork_openbot_image)"
  )
  if [[ "${BUILD_LAUNCHER_FIXTURE:-0}" == "1" ]]; then
    images+=("$(image_name launcher-fixture)")
  fi
  save_and_import "${builder}" "${images[@]}"
}

import_fork_images() {
  local builder=docker
  have docker || builder=nerdctl
  save_and_import "${builder}" "$(fork_g3_image)" "$(fork_openbot_image)"
}

pull_ghcr_images() {
  local images=(api mcp-gateway cloud mock-cliproxy ai-proxy admin dev-box)
  local h
  for h in test-echo admin-control servers-ops skills brain video presentations finance documents diagrams data images audio; do
    images+=("harness-${h}")
  done
  local name
  for name in "${images[@]}"; do
    log "pull $(image_name "${name}")"
    if have k3s && [[ -S /run/k3s/containerd/containerd.sock ]]; then
      sudo k3s ctr images pull "$(image_name "${name}")"
    elif have docker; then
      docker pull "$(image_name "${name}")"
    else
      k image pull "$(image_name "${name}")" || true
    fi
  done
}

write_boot_js() {
  local key="$1"
  local api="$2"
  local dest="$3"
  cat > "${dest}" <<EOF
(function () {
  try {
    if (!localStorage.getItem("${key}")) {
      localStorage.setItem("${key}", "${api}");
    }
  } catch (e) {}
})();
EOF
}

database_url() {
  if [[ "${DATABASE_MODE}" == "external" ]]; then
    printf '%s' "${DATABASE_URL}"
    return
  fi
  printf 'postgres://%s:%s@devspace-pgbouncer:6432/%s' \
    "${POSTGRES_USER:-devspace}" "${POSTGRES_PASSWORD}" "${POSTGRES_DB:-devspace}"
}

database_url_direct() {
  if [[ "${DATABASE_MODE}" == "external" ]]; then
    printf '%s' "${DATABASE_URL_DIRECT:-${DATABASE_URL}}"
    return
  fi
  printf 'postgres://%s:%s@devspace-postgres:5432/%s' \
    "${POSTGRES_USER:-devspace}" "${POSTGRES_PASSWORD}" "${POSTGRES_DB:-devspace}"
}

apply_secrets() {
  urls
  local extra_cors="${CORS_ORIGINS:-}"
  local ip
  ip="$(lan_ip || true)"
  if [[ -n "${ip}" ]]; then
    extra_cors="${extra_cors},${ADMIN_URL},${BOX_URL}"
  fi
  k create namespace "${NS}" --dry-run=client -o yaml | k apply -f -
  k -n "${NS}" create secret generic devspace-api \
    --from-literal=DATABASE_URL="$(database_url)" \
    --from-literal=DATABASE_URL_DIRECT="$(database_url_direct)" \
    --from-literal=BETTER_AUTH_SECRET="${BETTER_AUTH_SECRET}" \
    --from-literal=BETTER_AUTH_URL="${AUTH_URL}" \
    --from-literal=GATEWAY_INTERNAL_SECRET="${GATEWAY_INTERNAL_SECRET}" \
    --from-literal=CONNECTIONS_ENCRYPTION_KEY="${CONNECTIONS_ENCRYPTION_KEY}" \
    --from-literal=ADMIN_ORIGIN="${ADMIN_URL}" \
    --from-literal=DEVELOPER_ORIGIN="${BOX_URL}" \
    --from-literal=CORS_ORIGINS="${extra_cors}" \
    --from-literal=ADMIN_EMAIL="${ADMIN_EMAIL:-admin@devspace.local}" \
    --from-literal=ADMIN_PASSWORD="${ADMIN_PASSWORD:-change-me-admin}" \
    --from-literal=ADMIN_NAME="${ADMIN_NAME:-DevSpace Admin}" \
    --from-literal=CLIPROXY_URL="${CLIPROXY_URL:-http://devspace-mock-cliproxy:8317}" \
    --from-literal=CLIPROXY_API_KEY="${CLIPROXY_API_KEY:-local-cliproxy-dev-key}" \
    --from-literal=POSTGRES_USER="${POSTGRES_USER:-devspace}" \
    --from-literal=POSTGRES_PASSWORD="${POSTGRES_PASSWORD:-}" \
    --from-literal=POSTGRES_DB="${POSTGRES_DB:-devspace}" \
    --from-literal=REDIS_URL="${REDIS_URL:-}" \
    --dry-run=client -o yaml | k apply -f -

  mkdir -p "${WORK_DIR}"
  write_boot_js "devspace-admin-api" "${AUTH_URL}" "${WORK_DIR}/admin-boot.js"
  write_boot_js "devspace-dev-box-api" "${AUTH_URL}" "${WORK_DIR}/box-boot.js"
  k -n "${NS}" create configmap devspace-admin-boot --from-file=boot.js="${WORK_DIR}/admin-boot.js" --dry-run=client -o yaml | k apply -f -
  k -n "${NS}" create configmap devspace-box-boot --from-file=boot.js="${WORK_DIR}/box-boot.js" --dry-run=client -o yaml | k apply -f -

  local g3_ref="${DEVSPACE_G3_CODE_REF:-cursor/devspace-launcher-integration-8c87}"
  local openbot_ref="${DEVSPACE_DEVSIST_REF:-ea4a52c54676d94208d16059783b8ae7013e5949}"
  local g3_image="${DEVSPACE_G3_CODE_IMAGE:-$(fork_g3_image)}"
  local openbot_image="${DEVSPACE_DEVSIST_IMAGE:-$(fork_openbot_image)}"
  k -n "${NS}" create configmap devspace-fork-images \
    --from-literal=G3_CODE_IMAGE="${g3_image}" \
    --from-literal=DEVSIST_IMAGE="${openbot_image}" \
    --from-literal=G3_CODE_REF="${g3_ref}" \
    --from-literal=DEVSIST_REF="${openbot_ref}" \
    --from-literal=IMAGE_TAG="${IMAGE_TAG}" \
    --dry-run=client -o yaml | k apply -f -
}

write_work_kustomization() {
  mkdir -p "${WORK_DIR}"
  local overlay_path="${K3S_DIR}/overlays/${OVERLAY}"
  [[ -d "${overlay_path}" ]] || die "missing overlay ${overlay_path}"
  {
    printf 'apiVersion: kustomize.config.k8s.io/v1beta1\n'
    printf 'kind: Kustomization\n'
    printf 'namespace: %s\n' "${NS}"
    printf 'resources:\n'
    printf '  - ../overlays/%s\n' "${OVERLAY}"
    if [[ "${DATABASE_MODE}" == "in-cluster" ]]; then
      printf '  - ../components/postgres\n'
    fi
    if [[ "${REDIS_ENABLED}" == "1" ]]; then
      printf '  - ../components/redis\n'
    fi
    if [[ "${TLS_MODE}" == "cert-manager" ]]; then
      printf '  - ../components/cert-manager-issuer\n'
    fi
    if [[ "${CLIPROXY_URL:-}" == *"mock-cliproxy"* || -z "${CLIPROXY_URL:-}" ]]; then
      printf '  - ../components/mock-cliproxy\n'
    fi
    if [[ "${FORK_PREPULL}" == "1" ]]; then
      printf '  - ../components/fork-prepull\n'
    fi
    printf 'images:\n'
    local pair
    for pair in api mcp-gateway cloud mock-cliproxy ai-proxy admin dev-box \
      harness-test-echo harness-admin-control harness-servers-ops harness-skills \
      harness-brain harness-video harness-presentations harness-finance \
      harness-documents harness-diagrams harness-data harness-images harness-audio; do
      printf '  - name: %s/devspace-%s\n    newTag: "%s"\n' "${IMAGE_REGISTRY}" "${pair}" "${IMAGE_TAG}"
    done
  } > "${WORK_DIR}/kustomization.yaml"
}

build_manifest() {
  need_kustomize
  write_work_kustomization
  mkdir -p "${WORK_DIR}"
  # shellcheck disable=SC2086
  ${KUSTOMIZE} build "${WORK_DIR}" > "${WORK_DIR}/render.yaml"
  if [[ "${DOMAIN}" != "devspace.lan" ]]; then
    sed -i "s/devspace\\.lan/${DOMAIN}/g" "${WORK_DIR}/render.yaml"
  fi
  if have kubeconform; then
    kubeconform -strict -summary "${WORK_DIR}/render.yaml" || die "kubeconform failed"
  fi
}

wait_job() {
  local name="$1"
  local tries="${2:-60}"
  for _ in $(seq 1 "${tries}"); do
    local status
    status="$(k -n "${NS}" get job "${name}" -o jsonpath='{.status.succeeded}' 2>/dev/null || true)"
    if [[ "${status}" == "1" ]]; then
      log "job ${name} Complete"
      return 0
    fi
    local fail
    fail="$(k -n "${NS}" get job "${name}" -o jsonpath='{.status.failed}' 2>/dev/null || true)"
    if [[ "${fail}" != "" && "${fail}" != "0" ]]; then
      k -n "${NS}" logs "job/${name}" --tail=120 || true
      k -n "${NS}" get pods -l "job-name=${name}" -o yaml | tail -80 || true
      die "job ${name} failed"
    fi
    sleep 5
  done
  k -n "${NS}" logs "job/${name}" --tail=80 || true
  die "timed out waiting for job ${name}"
}

wait_ready() {
  log "waiting for Deployments"
  local dep
  for dep in devspace-api devspace-mcp-gateway devspace-ai-proxy devspace-admin devspace-dev-box; do
    k -n "${NS}" rollout status "deploy/${dep}" --timeout=180s
  done
  if [[ "${DATABASE_MODE}" == "in-cluster" ]]; then
    k -n "${NS}" rollout status "statefulset/devspace-postgres" --timeout=180s || true
    k -n "${NS}" rollout status "deploy/devspace-pgbouncer" --timeout=120s || true
  fi
}

print_urls() {
  urls
  cat <<EOF

DevSpace is up (${OVERLAY}, DATABASE_MODE=${DATABASE_MODE}, TLS_MODE=${TLS_MODE})

  API:        ${AUTH_URL}
  API /ready: ${AUTH_URL}/ready
  Admin UI:   ${ADMIN_URL}
  Dev Box UI: ${BOX_URL}
  AI proxy:   ${PROXY_URL}
  MCP:        ${MCP_URL}/mcp
  Cloud MCP:  ${CLOUD_URL}/mcp
  Admin login ${ADMIN_EMAIL:-admin@devspace.local}

Never run pnpm seed against this database.

EOF
  write_hosts_hint
}

cmd_up() {
  load_env
  validate_env
  fill_generated_secrets
  # reload after generated secrets
  load_env
  ensure_tag
  urls
  ensure_cluster
  detect_kube || true
  need_kubectl
  if [[ "${IMAGE_SOURCE}" == "local" ]]; then
    if [[ "${FORCE_BUILD:-0}" != "1" ]] && have docker \
      && docker image inspect "$(image_name api)" >/dev/null 2>&1 \
      && docker image inspect "$(fork_g3_image)" >/dev/null 2>&1 \
      && docker image inspect "$(fork_openbot_image)" >/dev/null 2>&1; then
      log "local images already present ($(image_name api)); skip stack rebuild (FORCE_BUILD=1 to rebuild)"
      if [[ "${FORCE_IMPORT:-0}" == "1" ]]; then
        import_local_images
      else
        log "skip stack import (FORCE_IMPORT=1 to re-import into containerd)"
        import_fork_images
      fi
    else
      build_local_images
      import_local_images
    fi
  else
    pull_ghcr_images
  fi
  apply_secrets
  node "${K3S_DIR}/render-harnesses.mjs"
  build_manifest
  k apply -f "${WORK_DIR}/render.yaml"
  k -n "${NS}" set env deploy/devspace-api \
    "LAUNCHER_K8S_USE_FIXTURE=${LAUNCHER_K8S_USE_FIXTURE:-0}" \
    "DEVSPACE_G3_CODE_IMAGE=${DEVSPACE_G3_CODE_IMAGE:-$(fork_g3_image)}" \
    "DEVSPACE_DEVSIST_IMAGE=${DEVSPACE_DEVSIST_IMAGE:-$(fork_openbot_image)}" \
    >/dev/null
  if [[ "${DATABASE_MODE}" == "in-cluster" ]]; then
    log "waiting for Postgres"
    k -n "${NS}" wait --for=condition=ready pod -l app=devspace-postgres --timeout=180s || sleep 10
  fi
  k -n "${NS}" delete job devspace-migrate --ignore-not-found
  sed "s|devspace-api:0.1.0|devspace-api:${IMAGE_TAG}|g" "${K3S_DIR}/base/migrate-job.yaml" | k apply -f -
  wait_job devspace-migrate 90
  wait_ready
  print_urls
  log "checking /ready"
  probe_ingress
}

probe_ingress() {
  local s code pf_pid=""
  s="$(scheme)"
  have curl || return 0
  local host_port
  for host_port in 80 8000; do
    code="$(curl -sS -o /dev/null -w '%{http_code}' -H "Host: api.${DOMAIN}" --connect-timeout 3 "${s}://127.0.0.1:${host_port}/ready" || true)"
    if [[ "${code}" == "200" ]]; then
      log "api.${DOMAIN}/ready = 200 (host :${host_port})"
      return 0
    fi
  done
  k -n kube-system port-forward svc/traefik 18080:80 >/tmp/devspace-traefik-pf.log 2>&1 &
  pf_pid=$!
  sleep 2
  code="$(curl -sS -o /dev/null -w '%{http_code}' -H "Host: api.${DOMAIN}" --connect-timeout 3 "http://127.0.0.1:18080/ready" || true)"
  kill "${pf_pid}" 2>/dev/null || true
  wait "${pf_pid}" 2>/dev/null || true
  if [[ "${code}" == "200" ]]; then
    log "api.${DOMAIN}/ready = 200 (port-forward traefik:80)"
    return 0
  fi
  log "Ingress /ready not reachable yet (add hosts, then curl ${AUTH_URL}/ready)"
}

cmd_down() {
  load_env
  need_kubectl
  detect_kube || die "no kubeconfig"
  ensure_tag
  node "${K3S_DIR}/render-harnesses.mjs"
  build_manifest
  local filtered="${WORK_DIR}/down.yaml"
  python3 - <<PY
from pathlib import Path
text = Path("${WORK_DIR}/render.yaml").read_text()
parts = []
for doc in text.split("\n---"):
    lines = [ln for ln in doc.splitlines() if ln.strip() and not ln.strip().startswith("#")]
    kind = ""
    for ln in lines:
        if ln.startswith("kind:"):
            kind = ln.split(":",1)[1].strip()
            break
    if kind in {"PersistentVolumeClaim", "PersistentVolume", "Namespace"}:
        continue
    parts.append(doc)
Path("${filtered}").write_text("\n---".join(parts))
PY
  k delete -f "${filtered}" --ignore-not-found
  k -n "${NS}" delete job devspace-migrate --ignore-not-found
  log "workloads removed; PVCs in ${NS} kept"
}

cmd_status() {
  load_env || true
  need_kubectl
  detect_kube || die "no kubeconfig"
  k get nodes -o wide
  echo
  k get pods -A
  echo
  k -n "${NS}" get ingress,svc,job,pvc 2>/dev/null || true
}

cmd_logs() {
  load_env
  need_kubectl
  detect_kube || die "no kubeconfig"
  local app="${1:-api}"
  case "${app}" in
    api) k -n "${NS}" logs deploy/devspace-api -f ;;
    gateway) k -n "${NS}" logs deploy/devspace-mcp-gateway -f ;;
    proxy) k -n "${NS}" logs deploy/devspace-ai-proxy -f ;;
    postgres) k -n "${NS}" logs sts/devspace-postgres -f ;;
    migrate) k -n "${NS}" logs job/devspace-migrate ;;
    admin) k -n "${NS}" logs deploy/devspace-admin -f ;;
    box|dev-box) k -n "${NS}" logs deploy/devspace-dev-box -f ;;
    *) k -n "${NS}" logs "deploy/devspace-${app}" -f ;;
  esac
}

cmd_upgrade() {
  load_env
  validate_env
  ensure_tag
  need_kubectl
  detect_kube || die "no kubeconfig"
  if [[ "${IMAGE_SOURCE}" == "local" ]]; then
    build_local_images
    import_local_images
  else
    pull_ghcr_images
  fi
  apply_secrets
  node "${K3S_DIR}/render-harnesses.mjs"
  build_manifest
  k apply -f "${WORK_DIR}/render.yaml"
  k -n "${NS}" delete job devspace-migrate --ignore-not-found
  sed "s|devspace-api:0.1.0|devspace-api:${IMAGE_TAG}|g" "${K3S_DIR}/base/migrate-job.yaml" | k apply -f -
  wait_job devspace-migrate 90
  local d
  for d in $(k -n "${NS}" get deploy -o name); do
    k -n "${NS}" rollout restart "${d}"
  done
  wait_ready
  print_urls
}

case "${CMD}" in
  up) cmd_up ;;
  down) cmd_down ;;
  status) cmd_status ;;
  logs) cmd_logs "${1:-api}" ;;
  upgrade) cmd_upgrade ;;
  -h|--help|help|"") usage; exit 0 ;;
  *) die "unknown command ${CMD}" ;;
esac
