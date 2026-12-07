#!/usr/bin/env bash
# Parity's protocol contracts: timelock, registry, clock, hook, lock, votes, fee distributor and bribes.
#   ./deploy/core.sh <deployer> <admin> <guardian> <keeper> <lock setter> [--broadcast]
# Dry run without --broadcast. Writes broadcast/${NAME:-mainnet}.env and reads every address back from the chain.
cd "$(dirname "$0")/.."
source deploy/lib.sh
need_addr deployer "${1:-}"; need_addr admin "${2:-}"; need_addr guardian "${3:-}"; need_addr keeper "${4:-}"; need_addr "lock setter" "${5:-}"
export DEPLOYER=$1 ADMIN=$2 GUARDIAN=$3 KEEPER=$4 LOCK_SETTER=$5
export OUT="broadcast/${NAME:-mainnet}.env" ARGS_OUT="broadcast/${NAME:-mainnet}-args.env"
step1 "$DEPLOYER" admin "$ADMIN" guardian "$GUARDIAN" keeper "$KEEPER" "lock setter" "$LOCK_SETTER"
START=$(cast block-number --rpc-url "$RPC")
run_script script/Deploy.s.sol:Deploy "$DEPLOYER" "${6:-}"
[ "${6:-}" = "--broadcast" ] || exit 0
echo "PARITY_START_BLOCK=$START" >> "$OUT"
echo "4/4  read back from the chain ($OUT)"
set -a; source "$OUT"; set +a
for v in PARITY_TIMELOCK PARITY_REGISTRY PARITY_CLOCK PARITY_HOOK PARITY_LOCK PARITY_VOTER PARITY_DISTRIBUTOR PARITY_BRIBES; do
  a=${!v:-}; [ -n "$a" ] || continue
  printf "     %-20s %s  code %s bytes\n" "$v" "$a" $(( ($(cast code "$a" --rpc-url "$RPC" | wc -c) - 3) / 2 ))
done
echo "     hook owner       $(cast call "$PARITY_HOOK" 'owner()(address)' --rpc-url "$RPC")"
echo "     hook distributor $(cast call "$PARITY_HOOK" 'distributor()(address)' --rpc-url "$RPC")"
echo "     timelock admin   $(cast call "$PARITY_TIMELOCK" 'admin()(address)' --rpc-url "$RPC"), delay $(cast call "$PARITY_TIMELOCK" 'delay()(uint256)' --rpc-url "$RPC") s"
echo "     NVDA listed      $(cast call "$PARITY_REGISTRY" 'isListed(address)(bool)' 0xd0601CE157Db5bdC3162BbaC2a2C8aF5320D9EEC --rpc-url "$RPC")"
