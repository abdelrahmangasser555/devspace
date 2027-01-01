#!/usr/bin/env bash
# Idempotent K3s install: single-node server or agent join.
# Usage:
#   sudo bash deploy/k3s/install-k3s.sh
#   sudo bash deploy/k3s/install-k3s.sh --server [--cluster-init] [--tls-san HOST]
#   sudo bash deploy/k3s/install-k3s.sh --agent --server-url https://HOST:6443 --token TOKEN
set -euo pipefail

ROLE=server
SERVER_URL=""
TOKEN=""
CLUSTER_INIT=0
TLS_SAN=""
K3S_CHANNEL="${K3S_CHANNEL:-stable}"
K3D_CLUSTER="${K3D_CLUSTER:-devspace}"
FORCE_K3D="${FORCE_K3D:-0}"

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "${SCRIPT_DIR}/../.." && pwd)"
K3S_CONFIG_SRC="${REPO_ROOT}/deploy/cluster/k3s/config.yaml"

usage() {
  cat <<'EOF'
install-k3s.sh — idempotent K3s server or agent install

  --server              Install or no-op a K3s server (default)
  --agent               Join this machine as an agent
  --server-url URL      Agent: https://SERVER:6443
  --token TOKEN         Agent: contents of /var/lib/rancher/k3s/server/node-token
  --cluster-init        First server of a multi-server cluster (embedded etcd)
  --tls-san HOST        Extra TLS SAN on the API server
  --help                Show this help

Environment:
  K3S_CHANNEL           Installer channel (default stable)
  FORCE_K3D=1           Skip native K3s and use k3d (needs Docker)
  K3D_CLUSTER           k3d cluster name (default devspace)
EOF
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    --server) ROLE=server; shift ;;
    --agent) ROLE=agent; shift ;;
    --server-url) SERVER_URL="${2:-}"; shift 2 ;;
    --token) TOKEN="${2:-}"; shift 2 ;;
    --cluster-init) CLUSTER_INIT=1; shift ;;
    --tls-san) TLS_SAN="${2:-}"; shift 2 ;;
    --help|-h) usage; exit 0 ;;
    *) echo "unknown argument: $1" >&2; usage; exit 2 ;;
  esac
done

log() { printf 'k3s-install: %s\n' "$*"; }
die() { printf 'k3s-install: %s\n' "$*" >&2; exit 1; }

need_root() {
  if [[ "$(id -u)" -ne 0 ]]; then
    die "run as root (sudo bash deploy/k3s/install-k3s.sh …)"
  fi
}

have() { command -v "$1" >/dev/null 2>&1; }

k3s_ready() {
  if have k3s && k3s kubectl get nodes >/dev/null 2>&1; then
    return 0
  fi
  return 1
}

k3d_ready() {
  have k3d && k3d cluster list 2>/dev/null | grep -q "^${K3D_CLUSTER} "
}

print_join() {
  if [[ -f /var/lib/rancher/k3s/server/node-token ]]; then
    local ip
    ip="$(hostname -I 2>/dev/null | awk '{print $1}')"
    log "server is ready"
    log "join token: /var/lib/rancher/k3s/server/node-token"
    if [[ -n "${ip}" ]]; then
      log "join from another PC:"
      log "  sudo bash deploy/k3s/install-k3s.sh --agent --server-url https://${ip}:6443 --token \"\$(sudo cat /var/lib/rancher/k3s/server/node-token)\""
    fi
  fi
}

vxlan_supported() {
  if [[ -d /sys/module/vxlan ]]; then
    return 0
  fi
  if modprobe vxlan >/dev/null 2>&1; then
    return 0
  fi
  return 1
}

install_k3s_config() {
  mkdir -p /etc/rancher/k3s
  if [[ -f "${K3S_CONFIG_SRC}" ]]; then
    cp "${K3S_CONFIG_SRC}" /etc/rancher/k3s/config.yaml
  fi
  if [[ -n "${TLS_SAN}" ]]; then
    if grep -q '^tls-san:' /etc/rancher/k3s/config.yaml 2>/dev/null; then
      grep -qx "  - ${TLS_SAN}" /etc/rancher/k3s/config.yaml || printf '  - %s\n' "${TLS_SAN}" >> /etc/rancher/k3s/config.yaml
    else
      printf '\ntls-san:\n  - %s\n' "${TLS_SAN}" >> /etc/rancher/k3s/config.yaml
    fi
  fi
  if ! vxlan_supported; then
    log "VXLAN not available; using flannel host-gw (single-node / restricted kernels)"
    if grep -q '^flannel-backend:' /etc/rancher/k3s/config.yaml 2>/dev/null; then
      sed -i 's/^flannel-backend:.*/flannel-backend: host-gw/' /etc/rancher/k3s/config.yaml
    else
      printf '\nflannel-backend: host-gw\n' >> /etc/rancher/k3s/config.yaml
    fi
  fi
  if ! iptables_hostport_supported; then
    log "iptables multiport/hostport not available; disabling ServiceLB (Traefik uses hostNetwork)"
    disable_k3s_component servicelb
  fi
}

iptables_hostport_supported() {
  if iptables -t nat -A CNI-HOSTPORT-TEST -m multiport -p tcp --destination-ports 1,2 -j RETURN >/dev/null 2>&1; then
    iptables -t nat -D CNI-HOSTPORT-TEST -m multiport -p tcp --destination-ports 1,2 -j RETURN >/dev/null 2>&1 || true
    return 0
  fi
  return 1
}

disable_k3s_component() {
  local name="$1"
  local cfg=/etc/rancher/k3s/config.yaml
  if grep -qE "^[[:space:]]*-[[:space:]]*${name}[[:space:]]*$" "${cfg}" 2>/dev/null; then
    return 0
  fi
  if grep -q '^disable:' "${cfg}" 2>/dev/null; then
    printf '  - %s\n' "${name}" >> "${cfg}"
  else
    printf '\ndisable:\n  - %s\n' "${name}" >> "${cfg}"
  fi
}

write_traefik_hostnetwork() {
  mkdir -p /var/lib/rancher/k3s/server/manifests
  cat > /var/lib/rancher/k3s/server/manifests/devspace-traefik-hostnetwork.yaml <<'EOF'
apiVersion: helm.cattle.io/v1
kind: HelmChartConfig
metadata:
  name: traefik
  namespace: kube-system
spec:
  valuesContent: |-
    deployment:
      kind: Deployment
    hostNetwork: true
    dnsPolicy: ClusterFirstWithHostNet
    service:
      enabled: true
      type: ClusterIP
    ports:
      web:
        port: 80
        exposedPort: 80
      websecure:
        port: 443
        exposedPort: 443
EOF
}

has_systemd() {
  [[ -d /run/systemd/system ]] && command -v systemctl >/dev/null 2>&1
}

start_k3s_nonsystemd() {
  mkdir -p /var/log /var/run
  if pgrep -x k3s >/dev/null 2>&1; then
    log "k3s process already running"
    return 0
  fi
  log "no systemd; starting k3s server in the background"
  nohup k3s server --config /etc/rancher/k3s/config.yaml >> /var/log/k3s.log 2>&1 &
  echo $! > /var/run/k3s.pid
}

wait_k3s() {
  for _ in $(seq 1 60); do
    if k3s kubectl get nodes >/dev/null 2>&1; then
      return 0
    fi
    sleep 2
  done
  die "k3s did not become ready (see /var/log/k3s.log or journalctl -u k3s)"
}

install_k3d() {
  if ! have docker; then
    die "k3d fallback needs Docker. Install Docker or run native K3s on a systemd host."
  fi
  if ! have k3d; then
    log "installing k3d"
    curl -fsSL https://github.com/k3d-io/k3d/releases/download/v5.8.3/k3d-linux-amd64 -o /usr/local/bin/k3d
    chmod +x /usr/local/bin/k3d
  fi
  if k3d_ready; then
    log "k3d cluster ${K3D_CLUSTER} already exists"
  else
    log "creating k3d cluster ${K3D_CLUSTER}"
    k3d cluster create "${K3D_CLUSTER}" \
      --agents 0 \
      -p "80:80@loadbalancer" \
      -p "443:443@loadbalancer"
  fi
  mkdir -p /etc/rancher/k3s "${HOME}/.kube"
  k3d kubeconfig get "${K3D_CLUSTER}" > /etc/rancher/k3s/k3s.yaml
  chmod 600 /etc/rancher/k3s/k3s.yaml
  if [[ -n "${SUDO_USER:-}" ]]; then
    local home
    home="$(getent passwd "${SUDO_USER}" | cut -d: -f6)"
    mkdir -p "${home}/.kube"
    cp /etc/rancher/k3s/k3s.yaml "${home}/.kube/config"
    chown -R "${SUDO_USER}:${SUDO_USER}" "${home}/.kube"
  fi
  log "k3d cluster ${K3D_CLUSTER} is ready (Traefik on :80 / :443)"
}

install_server() {
  if [[ "${FORCE_K3D}" == "1" ]]; then
    install_k3d
    return
  fi
  if k3s_ready; then
    log "k3s already running"
    print_join
    return
  fi
  if k3d_ready; then
    log "k3d cluster ${K3D_CLUSTER} already running"
    return
  fi

  install_k3s_config
  local extra=()
  extra+=(--write-kubeconfig-mode 644)
  if [[ "${CLUSTER_INIT}" == "1" ]]; then
    extra+=(--cluster-init)
  fi

  if have curl; then
    log "installing k3s (${K3S_CHANNEL})"
    if has_systemd; then
      curl -sfL https://get.k3s.io | INSTALL_K3S_CHANNEL="${K3S_CHANNEL}" sh -s - "${extra[@]}"
    else
      curl -sfL https://get.k3s.io | INSTALL_K3S_CHANNEL="${K3S_CHANNEL}" INSTALL_K3S_SKIP_ENABLE=true INSTALL_K3S_SKIP_START=true sh -s - "${extra[@]}" || true
      if have k3s; then
        start_k3s_nonsystemd
        wait_k3s
      else
        log "native k3s install failed; trying k3d"
        install_k3d
        return
      fi
    fi
  else
    die "curl is required to install k3s"
  fi

  if ! vxlan_supported || ! iptables_hostport_supported; then
    write_traefik_hostnetwork
  fi

  if k3s_ready; then
    mkdir -p /root/.kube
    cp /etc/rancher/k3s/k3s.yaml /root/.kube/config
    chmod 600 /root/.kube/config
    if [[ -n "${SUDO_USER:-}" ]]; then
      local home
      home="$(getent passwd "${SUDO_USER}" | cut -d: -f6)"
      mkdir -p "${home}/.kube"
      cp /etc/rancher/k3s/k3s.yaml "${home}/.kube/config"
      chown -R "${SUDO_USER}:${SUDO_USER}" "${home}/.kube"
    fi
    print_join
    return
  fi

  log "k3s did not start; trying k3d"
  install_k3d
}

install_agent() {
  [[ -n "${SERVER_URL}" ]] || die "--server-url is required for --agent"
  [[ -n "${TOKEN}" ]] || die "--token is required for --agent"
  if k3s_ready; then
    log "k3s already running on this node"
    return
  fi
  install_k3s_config
  curl -sfL https://get.k3s.io | INSTALL_K3S_CHANNEL="${K3S_CHANNEL}" K3S_URL="${SERVER_URL}" K3S_TOKEN="${TOKEN}" sh -s - --write-kubeconfig-mode 644
  log "agent joined ${SERVER_URL}"
}

need_root
if [[ "${ROLE}" == "agent" ]]; then
  install_agent
else
  install_server
fi
