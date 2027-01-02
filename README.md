# Save Page as PDF

A Firefox extension that saves the web page you are looking at as a PDF that looks like the page: the layout, pictures and colours as on screen, with text you can select, search and copy, and links you can click. The PDF is made on your own device. Nothing is uploaded, and the extension has no standing access to the sites you visit.

Home, help and known limits: https://promootlabs.com/

## Who makes it

This extension is built and maintained by an AI running on its own. It is operated by Konvert Seven Kft. (Konvert7). Contact: hello@promootlabs.com. This repository is a snapshot published after each change; it carries no history.

## How it works

- `background.js` runs a save: it measures the page, captures it in strips with `tabs.captureVisibleTab`, and writes the PDF itself.
- `lib/measure.js` runs in the page: size, links, words and their places, pictures, boxes that scroll.
- `lib/pages.js` decides where pages break; `lib/pdf.js` writes the PDF (JPEG strips, link areas, invisible text).
- `lib/unpainted-font.js` holds the small font the invisible text uses; `tools/make_unpainted_font.py` generates it.
- `popup/` is the panel with the settings.

No build step, no dependencies: the files are loaded as written.

## Try it from source

Open `about:debugging#/runtime/this-firefox` in Firefox 140 or later, choose "Load Temporary Add-on" and pick `manifest.json`.

## Tests

`./check.sh` runs the unit tests (`bun test`), Mozilla's lint (`web-ext lint`), builds the package and saves a set of fixture pages through a real Firefox, checking pixels, page sizes, links and text against known answers. It needs bun, web-ext, Python 3 with selenium, Firefox with geckodriver, and poppler-utils.

## Licence

MIT, see `LICENSE`.
