"""End-to-end check with known answers: saves the bands fixture through real Firefox and inspects the PDF.

The fixture is six 500px colour bands (3000px tall), a fixed black bar 40px high, two web links and one mail link.
"""
import functools, http.server, os, re, subprocess, sys, tempfile, threading, time

import save_pages

FIXTURE_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), "fixture")
BANDS = [(224, 0, 0), (0, 160, 0), (0, 0, 224), (224, 224, 0), (0, 224, 224), (224, 0, 224)]
BLACK = (0, 0, 0)
WHITE = (255, 255, 255)
INNER_LINK_WORD = "inside"
COLOUR_TOLERANCE = 12
failures = []


def check(name, actual, expected):
    ok = actual == expected
    print(("PASS " if ok else "FAIL ") + name + ("" if ok else f": got {actual!r}, expected {expected!r}"))
    if not ok:
        failures.append(name)


def serve_fixture():
    handler = functools.partial(http.server.SimpleHTTPRequestHandler, directory=FIXTURE_DIR)
    handler.log_message = lambda *args: None
    server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    return f"http://127.0.0.1:{server.server_address[1]}/"


def page_sizes(pdf):
    info = subprocess.run(["pdfinfo", "-l", "99", pdf], capture_output=True, text=True, check=True).stdout
    return [(float(w), float(h)) for w, h in re.findall(r"Page\s+\d+ size:\s+([\d.]+) x ([\d.]+) pts", info)]


def page_pixels(pdf, page):
    """Renders one page at 96 dpi, so one pixel is one CSS pixel of an unscaled page."""
    ppm = subprocess.run(["pdftoppm", "-r", "96", "-f", str(page), "-l", str(page), pdf], capture_output=True, check=True).stdout
    header = re.match(rb"P6\s+(\d+)\s+(\d+)\s+255\s", ppm)
    width, height = int(header.group(1)), int(header.group(2))
    body = ppm[header.end():]
    return width, height, lambda x, y: tuple(body[(y * width + x) * 3:(y * width + x) * 3 + 3])


def nearest(colour, candidates):
    """Which of the colours a pixel belongs to. For questions of place (where a bar begins), which must not
    depend on how hard the JPEG setting smears an edge row; fidelity of colour is `near`'s question."""
    return min(candidates, key=lambda candidate: sum((a - b) ** 2 for a, b in zip(colour, candidate)))


def near(colour, expected):
    return all(abs(a - b) <= COLOUR_TOLERANCE for a, b in zip(colour, expected))


def link_targets(pdf):
    raw = open(pdf, "rb").read().decode("latin-1")
    return re.findall(r"/URI \(([^)]*)\)", raw)


def save(driver, url, out, start=save_pages.press_save_shortcut, keep_as=None, **options):
    save_pages.set_options(driver, {"paper": "continuous", "margin": "none", "sharpness": "small", "askWhere": False, **options})
    name = save_pages.save(driver, url, out, start)
    if not name:
        raise SystemExit("FAIL no PDF was produced")
    saved = os.path.join(out, name)
    renamed = os.path.join(out, f"{keep_as or options.get('paper', 'continuous')}.pdf")
    os.rename(saved, renamed)
    return name, renamed


def check_continuous(driver, url, out):
    name, pdf = save(driver, url, out)
    check("file name is the page title made safe", name, "Bands fixture page.pdf")
    sizes = page_sizes(pdf)
    check("continuous: one page", len(sizes), 1)
    check("continuous: 3000px tall page is 2250pt", round(sizes[0][1], 1), 2250.0)
    width, height, pixel = page_pixels(pdf, 1)
    check("continuous: renders 3000 pixels tall", height, 3000)
    for index, colour in enumerate(BANDS):
        check(f"continuous: band {index + 1} has its colour", near(pixel(width // 2, index * 500 + 250), colour), True)
    check("fixed bar is drawn at the top", near(pixel(width // 2, 20), BLACK), True)
    check("fixed bar is not repeated further down", near(pixel(width // 2, 520), BANDS[1]), True)
    check("band edge is where the page put it", [near(pixel(width // 2, 497), BANDS[0]), near(pixel(width // 2, 503), BANDS[1])], [True, True])
    check("web links are clickable, the mail link is left out",
          sorted(link_targets(pdf)), ["https://example.com/first", "https://example.com/second?x=%281%29"])


def check_a4(driver, url, out):
    _, pdf = save(driver, url, out, paper="a4", margin="normal")
    sizes = page_sizes(pdf)
    check("A4: every page is A4", set(sizes), {(595.28, 841.89)})
    width, height, pixel = page_pixels(pdf, 1)
    check("A4: margin is white", near(pixel(10, 10), (255, 255, 255)), True)
    check("A4: content starts inside the margin", near(pixel(width // 2, 52), BLACK), True)
    check("A4: both web links survive paging", len(link_targets(pdf)), 2)


def check_popup_button(driver, url, out):
    _, pdf = save(driver, url, out, start=save_pages.press_popup_save_button, keep_as="popup")
    status = save_pages.last_status(driver)
    check("popup button: the extension reports done", status and status["state"], "done")
    check("popup button: whole page saved, no warning", status and status["detail"], "1 page, 0.1 MB")
    _, height, _ = page_pixels(pdf, 1)
    check("popup button: renders 3000 pixels tall", height, 3000)


def pane_scroll_top(driver):
    return driver.execute_script("return document.querySelector('.pane').scrollTop;")


def check_inner_scroll(driver, url, out, label="inner scroll", started_at=0, named="Inner scroll fixture.pdf"):
    """The fixture is a 50px black bar above a pane that scrolls on its own and holds the six bands."""
    name, pdf = save(driver, url, out, keep_as=label.replace(" ", "-"))
    check(f"{label}: the file is named after the title the page had when saving began", name, named)
    check(f"{label}: the pane is scrolled back to where it was", pane_scroll_top(driver), started_at)
    status = save_pages.last_status(driver)
    check(f"{label}: the user is told the box's content was saved", status and status["detail"],
          "1 page, 0.1 MB. This page scrolls inside a box: the content of that box was saved, without what surrounds it.")
    width, height, pixel = page_pixels(pdf, 1)
    check(f"{label}: renders the pane's 3000 pixels", height, 3000)
    for index, colour in enumerate(BANDS):
        check(f"{label}: band {index + 1} has its colour", near(pixel(width // 2, index * 500 + 250), colour), True)
    for edge in (500, 1000, 1500, 2000, 2500):
        above, below = BANDS[edge // 500 - 1], BANDS[edge // 500]
        check(f"{label}: band edge at {edge} is where the pane put it",
              [near(pixel(width // 2, edge - 3), above), near(pixel(width // 2, edge + 3), below)], [True, True])
    check(f"{label}: the bar outside the pane is left out", near(pixel(width // 2, 20), BANDS[0]), True)
    check(f"{label}: link inside the pane is clickable", link_targets(pdf), ["https://example.com/inside"])
    check(f"{label}: the link's words can be found", INNER_LINK_WORD in text_of(pdf), True)


def check_bars_over_the_pane(driver, url, out):
    """A white bar 30px high lies fixed over the pane's top and one 40px high over its bottom, as cookie banners do.
    A black block 60px high sticks 100px below the pane's top while the pane scrolls; it rests 200px down the content.

    The bottom bar's edge falls inside a JPEG block, so its first row may be off by one."""
    _, pdf = save(driver, url, out, keep_as="overlaid")
    width, height, pixel = page_pixels(pdf, 1)
    check("bars over the pane: renders the pane's 3000 pixels", height, 3000)
    white_rows = [y for y in range(height) if nearest(pixel(width // 2, y), [WHITE, *BANDS]) == WHITE]
    check("bars over the pane: the top bar is drawn once, at the top", [y for y in white_rows if y < 1500][-1:], [29])
    check("bars over the pane: the bottom bar is drawn once, at the end", abs(min((y for y in white_rows if y >= 1500), default=0) - 2960) <= 1, True)
    check("bars over the pane: no bar anywhere else", abs(len(white_rows) - 70) <= 1, True)
    black_rows = [y for y in range(height) if near(pixel(1050, y), BLACK)]
    check("sticky block inside the pane: drawn once, where it rests", [abs(min(black_rows, default=-9) - 200) <= 1, abs(len(black_rows) - 60) <= 2], [True, True])
    check("sticky block inside the pane: sticks again after the save",
          driver.execute_script("const s = document.querySelector('.stuck'); return [s.style.top, getComputedStyle(s).top];"), ["100px", "100px"])


def words_with_boxes(pdf):
    """Every word poppler finds, with its box in points from the top left of its page."""
    xml = subprocess.run(["pdftotext", "-bbox", pdf, "-"], capture_output=True, text=True, check=True).stdout
    return {word: tuple(float(n) for n in box) for *box, word in
            re.findall(r'<word xMin="(-?[\d.]+)" yMin="(-?[\d.]+)" xMax="(-?[\d.]+)" yMax="(-?[\d.]+)">([^<]*)</word>', xml)}


def text_of(pdf, page=None):
    pages = ["-f", str(page), "-l", str(page)] if page else []
    return subprocess.run(["pdftotext", *pages, pdf, "-"], capture_output=True, text=True, check=True).stdout


def embedded_fonts(pdf):
    """For each font poppler lists in the file: is its font file embedded?"""
    rows = subprocess.run(["pdffonts", pdf], capture_output=True, text=True, check=True).stdout.splitlines()[2:]
    return [row.split()[-5] for row in rows]


def reader_complaints(pdf):
    """What poppler writes to its error output while reading the text and drawing the first page."""
    text = subprocess.run(["pdftotext", pdf, "-"], capture_output=True, text=True)
    picture = subprocess.run(["pdftoppm", "-r", "20", "-f", "1", "-l", "1", pdf], capture_output=True)
    return (text.stderr + picture.stderr.decode()).strip()


def text_in_firefox_viewer(driver, pdf):
    """What a reader gets who selects everything on the first page in Firefox's own PDF viewer."""
    driver.get("file://" + pdf)
    deadline = time.time() + 20
    while time.time() < deadline:
        if driver.execute_script("return document.querySelectorAll('.textLayer span').length;"):
            return re.sub(r"\s+", " ", driver.execute_script(
                "const layer = document.querySelector('.textLayer'); const all = document.createRange(); all.selectNodeContents(layer);"
                "getSelection().removeAllRanges(); getSelection().addRange(all); return getSelection().toString();"))
        time.sleep(0.5)
    return ""


def check_text(driver, url, out):
    """The fixture holds known words: three plain ones, Greek, Japanese, an emoji, four kinds of hidden text,
    a word cut off by its container, a word that wraps inside itself, one word 2000px down,
    and words inside web components (shadow trees: open, closed, slotted, cut off).
    A Hebrew line and a Hebrew word between English ones; a Hebrew line with vowel points; a Hebrew line with wide gaps between its words. A white word on the white page.
    One web component sits at 1780px, across the place where the first A4 page ends (about 1793px in a 1280px wide window), and holds a link.
    The page scrolls smoothly and has a black bar 20px high that sticks to the top."""
    _, pdf = save(driver, url, out, keep_as="text")
    on_page = driver.execute_script(
        "const r = document.createRange(); const t = document.getElementById('plain').firstChild;"
        "r.setStart(t, 0); r.setEnd(t, 5); const b = r.getBoundingClientRect(); return [b.left, b.top, b.right, b.bottom];")
    text = text_of(pdf)
    check("text: the font's file is embedded in the PDF", embedded_fonts(pdf), ["yes"])
    check("text: poppler reads and draws the PDF without a complaint", reader_complaints(pdf), "")
    check("text: neighbouring words are found with spaces between them", "alpha bravo charlie" in text, True)
    box = words_with_boxes(pdf).get("alpha", (0, 0, 0, 0))
    check("text: a word lies where the page shows it", [abs(got - wanted * 0.75) <= 1.5 for got, wanted in zip(box, on_page)], [True] * 4)
    check("text: hidden, transparent, screen-reader-only and cut-off text is left out",
          [word for word in ("hiddennone", "hiddenvisibility", "hiddenopacity", "hiddenreader", "outsidewindow") if word in text], [])
    check("text: the visible start of a cut-off line is kept", "inside" in text, True)
    check("text: Greek and Japanese survive", ["Ελληνικά" in text, "日本語のテキスト" in text], [True, True])
    without_direction_marks = re.sub("[\u202a-\u202e\u2066-\u2069]", "", text)
    check("text: right-to-left words read in their own order, alone and between left-to-right words",
          ["שלום עולם" in without_direction_marks, "עברית" in without_direction_marks], [True, True])
    check("text: in a right-to-left word with vowel points each point follows its letter",
          ["שָׁלוֹם" in without_direction_marks, "עִבְרִי" in without_direction_marks], [True, True])
    check("text: an emoji is skipped without losing its neighbours", ["smile" in text, "face" in text], [True, True])
    check("text: a word that wraps is found in its pieces", "wrappedwordthatbreaksacrosslines" in re.sub(r"\s", "", text), True)
    check("text: words inside web components (open, closed, slotted) are found",
          [word for word in ("openshadowword", "closedshadowword", "slottedword", "shadowshown") if word not in text], [])
    check("text: cut-off text inside a web component is left out", "shadowcutoff" in text, False)
    check("web component: a link inside it is clickable", link_targets(pdf), ["https://example.com/in-a-shadow-tree"])
    width, height, pixel = page_pixels(pdf, 1)
    left, top, right, bottom = (round(pt / 0.75) for pt in words_with_boxes(pdf).get("whiteonwhite", (0, 0, 0, 0)))
    check("text: a white word on white has its place in the text", right - left > 50 and bottom - top > 10, True)
    check("text: nothing of the text layer is painted (the white word's place stays white)",
          [(x, y) for x in range(left, right, 3) for y in range(top, bottom, 3) if not near(pixel(x, y), (255, 255, 255))], [])
    check("smoothly scrolling page: the bar that sticks to the top is drawn at the top, nowhere else",
          [y for y in range(5, height, 5) if near(pixel(900, y), BLACK)], [5, 10, 15])
    _, paged = save(driver, url, out, paper="a4", keep_as="text-a4")
    check("text on A4: each word is on the page that shows it",
          ["alpha" in text_of(paged, 1), "zulu" in text_of(paged, 1), "zulu" in text_of(paged, 2)], [True, False, True])
    top_of_line = words_with_boxes(paged).get("shadowstraddle", (0, -99, 0, 0))[1]
    check("text on A4: a line inside a web component is not cut by the page break", -0.5 <= top_of_line <= 6, True)
    check("text on A4: the link inside a web component survives paging", link_targets(paged), ["https://example.com/in-a-shadow-tree"])
    seen = text_in_firefox_viewer(driver, pdf)
    check("text: selected in Firefox's own viewer, the words come with their spaces", ["alpha bravo charlie" in seen, "日本語" in seen], [True, True])
    check("text: in Firefox's own viewer right-to-left words read in their own order, with their spaces",
          ["שלום עולם" in seen, "mixed עברית words" in seen], [True, True])
    check("text: in Firefox's own viewer vowel points stay on their letters", ["שָׁלוֹם עִבְרִי" in seen], [True])
    check("text: in Firefox's own viewer a right-to-left line with wide gaps keeps its word order", "רחוק מאוד כאן" in seen, True)


def check_picture_in_a_web_component(driver, url, out):
    """A red picture 200px high sits in a closed shadow tree at 1700px, across the place where the first A4 page ends
    (about 1793px in a 1280px wide window). Nothing else is on the page, so only the picture can move the break."""
    _, pdf = save(driver, url, out, paper="a4", keep_as="media-a4")
    red_rows = []
    for page in (1, 2):
        width, height, pixel = page_pixels(pdf, page)
        red_rows.append(sum(1 for y in range(height) if near(pixel(width * 250 // 1280, y), (255, 0, 0))))
    check("picture inside a web component: kept whole, on the second A4 page", [red_rows[0], abs(red_rows[1] - 124) <= 4], [0, True])


def main():
    out = sys.argv[1] if len(sys.argv) > 1 else tempfile.mkdtemp()
    os.makedirs(out, exist_ok=True)
    url = serve_fixture()
    driver = save_pages.start_firefox(os.path.abspath(out))
    try:
        check_continuous(driver, url + "bands.html", out)
        check_a4(driver, url + "bands.html", out)
        check_popup_button(driver, url + "bands.html", out)
        check_inner_scroll(driver, url + "inner.html", out)
        check_inner_scroll(driver, url + "inner-shifting.html", out, label="shifting page", started_at=300, named="Inner scroll fixture, page shifts its elements.pdf")
        check_bars_over_the_pane(driver, url + "inner-overlaid.html", out)
        check_text(driver, url + "text.html", out)
        check_picture_in_a_web_component(driver, url + "media.html", out)
    finally:
        driver.quit()
    print(f"{len(failures)} failed")
    sys.exit(1 if failures else 0)


if __name__ == "__main__":
    main()
