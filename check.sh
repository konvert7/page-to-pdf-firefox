#!/usr/bin/env bash
# The gate: nothing is submitted or handed over unless every step passes.
# The end-to-end check installs the built package, not the folder.
set -euo pipefail
cd "$(dirname "$0")"
bun test
mapfile -t not_shipped < not-shipped.txt
web-ext lint --ignore-files "${not_shipped[@]}" --warnings-as-errors=false
out="${1:-$(mktemp -d)}"
package="$(./package.sh "$out/package")"
python3 test/e2e/shipped_files.py "$package"
PAGE_TO_PDF_PACKAGE="$package" python3 test/e2e/check_fixture.py "$out"
