#!/usr/bin/env bash
# Fails if the client copy of @devdigest/shared drifted from the canonical server copy.
# server/src/vendor/shared is canonical; client/src/vendor/shared must be byte-identical.
# Fix a failure with:  cp -R server/src/vendor/shared/. client/src/vendor/shared/
set -euo pipefail
cd "$(dirname "$0")/.."

if diff -r server/src/vendor/shared client/src/vendor/shared; then
  echo "shared contracts in sync"
else
  echo
  echo "ERROR: client/src/vendor/shared differs from server/src/vendor/shared (canonical)."
  echo "Sync with: cp -R server/src/vendor/shared/. client/src/vendor/shared/"
  exit 1
fi
