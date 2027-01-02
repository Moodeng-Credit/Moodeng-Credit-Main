#!/bin/bash
# The tests of the server functions (Deno). `pnpm test` runs only the website's tests.
#
#   scripts/test-functions.sh                 all of them
#   scripts/test-functions.sh gradeSize       only the files with this in their path
#
# Every file runs in its own process: many tests set environment variables or swap fetch, and in one process they
# would change each other. No types are checked here (--no-check): one old error in a shared file would stop them all.
# TELEGRAM_API_TOKEN is a stand-in. Without it the code sends nothing, and the tests that look at the posts fail.
set -uo pipefail
cd "$(dirname "$0")/.."

command -v deno >/dev/null || { echo 'Deno is not installed: https://deno.com'; exit 1; }
jobs=${TEST_JOBS:-$(getconf _NPROCESSORS_ONLN 2>/dev/null || echo 4)}
out=$(mktemp -d)
trap 'rm -rf "$out"' EXIT
export out

find supabase/functions -name '*.test.ts' | grep -F -- "${1:-}" | sort > "$out/files"
total=$(wc -l < "$out/files" | tr -d ' ')
[ "$total" -gt 0 ] || { echo "No test file with '${1:-}' in its path."; exit 1; }

one() {
   log="$out/$(echo "$1" | tr '/' '_').log"
   if env -i PATH="$PATH" HOME="$HOME" ${DENO_DIR:+DENO_DIR="$DENO_DIR"} TZ=UTC NO_COLOR=1 TELEGRAM_API_TOKEN=test \
      deno test --no-check --no-lock --config supabase/functions/deno.json -A "$1" > "$log" 2>&1; then
      rm -f "$log"
   else
      echo "$1" >> "$out/failed"
   fi
}
export -f one

# Everything they import is fetched once, before they run side by side.
xargs deno cache --no-check --no-lock --config supabase/functions/deno.json < "$out/files" > "$out/cache" 2>&1 || { tail -20 "$out/cache"; exit 1; }
xargs -P "$jobs" -I {} bash -c 'one "$1"' _ {} < "$out/files"

if [ -s "$out/failed" ]; then
   for f in $(sort "$out/failed"); do
      echo "==================== $f"
      sed -n '/^ *ERRORS/,$p' "$out/$(echo "$f" | tr '/' '_').log" | grep . | head -80 || true
      # No ERRORS part = the file did not even start.
      grep -q '^ *ERRORS' "$out/$(echo "$f" | tr '/' '_').log" || tail -30 "$out/$(echo "$f" | tr '/' '_').log"
   done
   echo
   echo "FAILED: $(wc -l < "$out/failed" | tr -d ' ') of $total files"
   sort "$out/failed"
   exit 1
fi
echo "ok: $total files"
