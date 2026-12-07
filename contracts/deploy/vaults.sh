#!/usr/bin/env bash
# Managed vaults for NVDA/USDG and SPY/USDG, handed to the timelock.
#   ./deploy/vaults.sh <deployer> <hook> <timelock> <guardian> [--broadcast]
cd "$(dirname "$0")/.."
source deploy/lib.sh
need_addr deployer "${1:-}"; need_addr hook "${2:-}"; need_addr timelock "${3:-}"; need_addr guardian "${4:-}"
export PARITY_HOOK=$2 PARITY_TIMELOCK=$3 GUARDIAN=$4
export OUT="broadcast/${NAME:-mainnet}.env"
step1 "$1" hook "$PARITY_HOOK" timelock "$PARITY_TIMELOCK" guardian "$GUARDIAN"
run_script script/Vaults.s.sol:Vaults "$1" "${5:-}"
[ "${5:-}" = "--broadcast" ] || exit 0
echo "4/4  read back from the chain ($OUT)"
V=$(grep '^PARITY_VAULTS=' "$OUT" | tail -1 | cut -d= -f2)
for v in ${V//,/ }; do
  echo "     $(cast call "$v" 'symbol()(string)' --rpc-url "$RPC") $v  hook $(cast call "$v" 'hook()(address)' --rpc-url "$RPC")  owner $(cast call "$v" 'owner()(address)' --rpc-url "$RPC")"
done
