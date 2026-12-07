#!/usr/bin/env bash
# After the launch: the lock's setter records the Parity token in ParityLock (once).
#   ./deploy/set-lock-token.sh <lock setter> <lock> <token> [--broadcast]
cd "$(dirname "$0")/.."
source deploy/lib.sh
need_addr setter "${1:-}"; need_addr lock "${2:-}"; need_addr token "${3:-}"
export PARITY_LOCK=$2 TOKEN=$3
step1 "$1" lock "$PARITY_LOCK" token "$TOKEN"
run_script script/Deploy.s.sol:SetLockToken "$1" "${4:-}"
[ "${4:-}" = "--broadcast" ] || exit 0
echo "4/4  read back from the chain"
echo "     lock token $(cast call "$PARITY_LOCK" 'token()(address)' --rpc-url "$RPC")"
