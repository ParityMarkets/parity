#!/usr/bin/env bash
# Writes the standard JSON input of every Parity contract to contracts/verify/, for explorer verification.
#   bash deploy/verify-inputs.sh
# With an address file it also prints the forge command that verifies each deployed contract:
#   bash deploy/verify-inputs.sh broadcast/mainnet.env
cd "$(dirname "$0")/.."
export PATH="$HOME/.foundry/bin:$PATH"
mkdir -p verify
ZERO=0x0000000000000000000000000000000000000001
for c in src/ParityHook.sol:ParityHook src/AssetRegistry.sol:AssetRegistry src/MarketClock.sol:MarketClock \
  src/governance/ParityTimelock.sol:ParityTimelock src/ParityVault.sol:ParityVault src/vote/ParityLock.sol:ParityLock \
  src/vote/ParityVoter.sol:ParityVoter src/vote/FeeDistributor.sol:FeeDistributor src/vote/Bribes.sol:Bribes \
  src/token/ParitySplitter.sol:ParitySplitter src/token/ParityLockerPot.sol:ParityLockerPot; do
  name=${c##*:}
  forge verify-contract "$ZERO" "$c" --show-standard-json-input > "verify/$name.json"
  echo "verify/$name.json $(wc -c < "verify/$name.json" | tr -d ' ') bytes"
done
[ -n "${1:-}" ] || exit 0
set -a; source "$1"; [ -f "${1%.env}-args.env" ] && source "${1%.env}-args.env"; set +a
echo
echo "Verify on the explorer (Blockscout) once deployed:"
for v in PARITY_HOOK:ParityHook PARITY_REGISTRY:AssetRegistry PARITY_CLOCK:MarketClock PARITY_TIMELOCK:ParityTimelock PARITY_LOCK:ParityLock PARITY_VOTER:ParityVoter PARITY_DISTRIBUTOR:FeeDistributor PARITY_BRIBES:Bribes; do
  addr=${!v%%:*}; name=${v##*:}; args_var="ARGS_${name}"
  [ -n "${!v%%:*}" ] || continue
  echo "forge verify-contract ${!v} $name --verifier blockscout --verifier-url https://robinhoodchain.blockscout.com/api/ --constructor-args ${!args_var:-<from the args file>}"
done
