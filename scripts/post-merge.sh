#!/bin/bash
set -e
pnpm install --frozen-lockfile
pnpm --filter db push

# Rebuild shared library declarations so downstream packages (dashboard,
# api-server) always see up-to-date types after a merge.
pnpm --filter @workspace/api-client-react exec tsc -p tsconfig.json
pnpm --filter @workspace/object-storage-web exec tsc -p tsconfig.json 2>/dev/null || true
