#!/usr/bin/env bash
# Verifies the Pawn contracts on the Elysium explorer (Blockscout).
#
#   OWNER=0x… ./script/verify.sh <vault> <pawn>
# The other constructor values default to what the deploy script used.
set -euo pipefail
cd "$(dirname "$0")/.."
VAULT=${1:?Usage: OWNER=0x… ./script/verify.sh <vault> <pawn>}
PAWN=${2:?}
OWNER=${OWNER:?Set OWNER to the owner (the deployer by default)}
TREASURY=${TREASURY:-$OWNER}
V=(--chain 99901 --verifier blockscout --verifier-url https://elysium.kinetiq.xyz/api/ --watch)
forge verify-contract "$VAULT" src/PawnFeeVault.sol:PawnFeeVault "${V[@]}" --constructor-args "$(cast abi-encode 'constructor(address,address)' "$OWNER" "$TREASURY")"
forge verify-contract "$PAWN" src/Pawn.sol:Pawn "${V[@]}" --constructor-args "$(cast abi-encode 'constructor(address,address,uint16,uint16)' "$OWNER" "$VAULT" "${FEE_BPS:-100}" "${CREATOR_SHARE_BPS:-5000}")"
