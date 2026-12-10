#!/usr/bin/env bash
# The Parity token's fee contracts: the locker pot and the splitter, from the bot wallet. The pot pays the lockers of
# ParityLock, so core.sh comes first.
#   ./deploy/token.sh <bot wallet> <payee wallet> <dev wallet> <launch factory> <lock> [--broadcast]
# The splitter's address is the one to give the launch as its fee recipient.
cd "$(dirname "$0")/.."
source deploy/lib.sh
need_addr bot "${1:-}"; need_addr payee "${2:-}"; need_addr dev "${3:-}"; need_addr factory "${4:-}"; need_addr lock "${5:-}"
export PAYEE=$2 DEV=$3 FACTORY=$4 LOCK=$5 OUT="broadcast/${NAME:-mainnet}-token.env"
step1 "$1" payee "$PAYEE" "dev (launches the token)" "$DEV" factory "$FACTORY" lock "$LOCK"
run_script script/Token.s.sol:Token "$1" "${6:-}"
[ "${6:-}" = "--broadcast" ] || exit 0
echo "4/4  read back from the chain ($OUT)"
set -a; source "$OUT"; set +a
echo "     pot      $PARITY_LOCKER_POT  splitter $(cast call "$PARITY_LOCKER_POT" 'splitter()(address)' --rpc-url "$RPC")  lock $(cast call "$PARITY_LOCKER_POT" 'lock()(address)' --rpc-url "$RPC")  setter $(cast call "$PARITY_LOCKER_POT" 'setter()(address)' --rpc-url "$RPC")  dev $(cast call "$PARITY_LOCKER_POT" 'expectedDeployer()(address)' --rpc-url "$RPC")  weekly $(cast call "$PARITY_LOCKER_POT" 'weeklyRateBps()(uint16)' --rpc-url "$RPC") target $(cast call "$PARITY_LOCKER_POT" 'targetShareBps()(uint16)' --rpc-url "$RPC")"
echo "     splitter $PARITY_SPLITTER  pot $(cast call "$PARITY_SPLITTER" 'pot()(address)' --rpc-url "$RPC")  payee $(cast call "$PARITY_SPLITTER" 'payee()(address)' --rpc-url "$RPC")  shares $(cast call "$PARITY_SPLITTER" 'payeeBps()(uint16)' --rpc-url "$RPC")/$(cast call "$PARITY_SPLITTER" 'potBps()(uint16)' --rpc-url "$RPC")"
echo "     fee recipient for the launch: $PARITY_SPLITTER"
