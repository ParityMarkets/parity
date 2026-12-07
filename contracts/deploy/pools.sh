#!/usr/bin/env bash
# Opens the flagship pools NVDA/USDG and SPY/USDG through the hook at the Chainlink price, and optionally seeds them.
#   ./deploy/pools.sh <deployer> <hook> [nvda stock] [nvda usdg] [spy stock] [spy usdg] [--broadcast]
# Amounts are plain decimals ("2.5" NVDA, "300" USDG); leave them out to open the pools without liquidity.
cd "$(dirname "$0")/.."
source deploy/lib.sh
need_addr deployer "${1:-}"; need_addr hook "${2:-}"
DEPLOYER=$1; export PARITY_HOOK=$2; shift 2
MODE=""; AMTS=()
for a in "$@"; do if [ "$a" = "--broadcast" ]; then MODE=--broadcast; else AMTS+=("$a"); fi; done
units() { cast parse-units "$1" "$2"; }
if [ ${#AMTS[@]} -eq 4 ]; then
  export NVDA_SEED_STOCK=$(units "${AMTS[0]}" 18) NVDA_SEED_USDG=$(units "${AMTS[1]}" 6) SPY_SEED_STOCK=$(units "${AMTS[2]}" 18) SPY_SEED_USDG=$(units "${AMTS[3]}" 6)
elif [ ${#AMTS[@]} -ne 0 ]; then echo "give all four amounts or none"; exit 1; fi
step1 "$DEPLOYER" hook "$PARITY_HOOK" seed "${AMTS[*]:-none}"
run_script script/Pools.s.sol:Pools "$DEPLOYER" "$MODE"
[ "$MODE" = "--broadcast" ] || exit 0
echo "4/4  read back from the chain"
USDG=0x5fc5360D0400a0Fd4f2af552ADD042D716F1d168
lc() { echo "$1" | tr 'A-F' 'a-f'; }
for pair in "NVDA 0xd0601CE157Db5bdC3162BbaC2a2C8aF5320D9EEC" "SPY 0x117cc2133c37B721F49dE2A7a74833232B3B4C0C"; do
  set -- $pair
  if [[ "$(lc "$2")" < "$(lc $USDG)" ]]; then C0=$2; C1=$USDG; else C0=$USDG; C1=$2; fi
  ID=$(cast keccak "$(cast abi-encode 'f(address,address,uint24,int24,address)' "$C0" "$C1" 8388608 10 "$PARITY_HOOK")")
  echo "     $1/USDG $ID"
  echo "        slot0     $(cast call 0xF3334192D15450CdD385c8B70e03f9A6bD9E673b 'getSlot0(bytes32)(uint160,int24,uint24,uint24)' "$ID" --rpc-url "$RPC" | tr '\n' ' ')"
  echo "        liquidity $(cast call 0xF3334192D15450CdD385c8B70e03f9A6bD9E673b 'getLiquidity(bytes32)(uint128)' "$ID" --rpc-url "$RPC")"
done
