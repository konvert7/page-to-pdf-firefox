#!/usr/bin/env bash
# Builds the file that is submitted: package.sh OUT_DIR writes OUT_DIR/save-page-as-pdf.zip
set -euo pipefail
cd "$(dirname "$0")"
mapfile -t not_shipped < not-shipped.txt
web-ext build --overwrite-dest --artifacts-dir "$1" --filename save-page-as-pdf.zip --ignore-files "${not_shipped[@]}" >/dev/null
echo "$1/save-page-as-pdf.zip"
