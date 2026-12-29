#!/usr/bin/env bash
# Upload server functions so that nothing another chat put live is lost:
# the LIVE copy plus only your own merged change. How and why: docs/UPLOAD_FUNCTIONS.md
#
#   scripts/upload-function.sh --change <merge commit> --which
#   scripts/upload-function.sh --change <merge commit> <function> [<function> ...]
#
# It always runs the newest tool from origin/staging, so it also works from an old branch that
# does not have this file yet:
#   git fetch origin staging && git show origin/staging:scripts/upload-function.sh | bash -s -- --change <merge commit> <function>
set -euo pipefail

repo=$(git rev-parse --show-toplevel)
ref=${UPLOAD_TOOL_REF:-origin/staging}
git -C "$repo" fetch --quiet origin staging
tool=$(mktemp -d "${TMPDIR:-/tmp}/upload-tool-XXXXXX")
trap 'rm -rf "$tool"' EXIT
git -C "$repo" archive "$ref" scripts/upload-function | tar -x -C "$tool"
main="$tool/scripts/upload-function/upload-function.ts"

code=0
if command -v deno >/dev/null 2>&1; then
   deno run --allow-all --quiet --no-config "$main" "$@" || code=$?
else
   node --experimental-strip-types --no-warnings "$main" "$@" || code=$?
fi
exit "$code"
