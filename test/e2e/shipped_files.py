"""Fails unless the package holds exactly the files the extension needs (Mozilla's signature folder aside)."""
import sys
import zipfile

SHIPPED = {
    "LICENSE", "manifest.json", "background.js", "icons/icon.svg",
    "lib/assemble.js", "lib/measure.js", "lib/options.js", "lib/pages.js", "lib/pdf.js",
    "lib/scrollers.js", "lib/unpainted-font.js",
    "popup/popup.css", "popup/popup.html", "popup/popup.js",
}

found = {name for name in zipfile.ZipFile(sys.argv[1]).namelist() if not name.endswith("/") and not name.startswith("META-INF/")}
if found != SHIPPED:
    sys.exit(f"package contents differ: unexpected {sorted(found - SHIPPED)}, missing {sorted(SHIPPED - found)}")
print(f"package holds the {len(SHIPPED)} expected files")
