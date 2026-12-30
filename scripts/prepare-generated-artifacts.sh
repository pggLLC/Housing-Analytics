#!/usr/bin/env bash
# Build shared generated artifacts from this checkout before CI or publication.
# Source data and its scientific derived outputs remain committed PR inputs.
set -euo pipefail
node scripts/compute-inventory.mjs --write
npm run -s paper:build
npm run -s audit:file-manifest
python3 scripts/rebuild_manifest.py
node scripts/audit/refresh-inventory-mtimes.mjs
node scripts/validate-schemas.js
