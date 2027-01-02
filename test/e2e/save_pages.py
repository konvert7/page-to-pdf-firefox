"""Loads the extension into a real Firefox, saves each URL as PDF (keyboard shortcut, or the popup's button), and writes the PDFs to OUT.

Usage: save_pages.py OUT_DIR PAPER MARGIN SHARPNESS URL [URL...]
"""
import json, os, sys, time
from selenium import webdriver
from selenium.common.exceptions import TimeoutException
from selenium.webdriver.common.action_chains import ActionChains
from selenium.webdriver.common.keys import Keys
from selenium.webdriver.firefox.options import Options
from selenium.webdriver.firefox.service import Service

EXTENSION_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
WHAT_TO_INSTALL = os.environ.get("PAGE_TO_PDF_PACKAGE", EXTENSION_DIR)
EXTENSION_ID = "page-to-pdf@promootlabs.com"
TOOLBAR_WIDGET_ID = "page-to-pdf_promootlabs_com-browser-action"
TOOLBAR_BUTTON_ID = "page-to-pdf_promootlabs_com-BAP"
SAVE_TIMEOUT_SECONDS = int(os.environ.get("SAVE_TIMEOUT_SECONDS", "90"))


def start_firefox(download_dir):
    options = Options()
    options.add_argument("-headless")
    options.add_argument("--width=1280")
    options.add_argument("--height=900")
    options.set_preference("browser.download.folderList", 2)
    options.set_preference("browser.download.dir", download_dir)
    options.set_preference("browser.download.useDownloadDir", True)
    options.set_preference("browser.download.alwaysOpenPanel", False)
    driver = webdriver.Firefox(options=options, service=Service(service_args=["--allow-system-access"], log_output=os.devnull))
    driver.install_addon(WHAT_TO_INSTALL, temporary=True)
    driver.set_page_load_timeout(45)
    driver.set_script_timeout(20)
    return driver


def set_options(driver, stored):
    """Writes settings through the extension's own popup page, as a user's choice would."""
    with driver.context(driver.CONTEXT_CHROME):
        uuid = driver.execute_script(
            "return WebExtensionPolicy.getByID(arguments[0]).mozExtensionHostname;", EXTENSION_ID)
    driver.get(f"moz-extension://{uuid}/popup/popup.html")
    driver.execute_async_script(
        "const done = arguments[arguments.length - 1];"
        "browser.storage.local.set({options: arguments[0]}).then(() => done(true));", stored)


def last_status(driver):
    """Reads what the extension last reported. Leaves the saved page, so call it only after giving up."""
    with driver.context(driver.CONTEXT_CHROME):
        uuid = driver.execute_script(
            "return WebExtensionPolicy.getByID(arguments[0]).mozExtensionHostname;", EXTENSION_ID)
    driver.get(f"moz-extension://{uuid}/popup/popup.html")
    return driver.execute_async_script(
        "const done = arguments[arguments.length - 1];"
        "browser.storage.local.get('lastStatus').then((s) => done(s.lastStatus || null));")


def press_save_shortcut(driver):
    with driver.context(driver.CONTEXT_CHROME):
        ActionChains(driver).key_down(Keys.CONTROL).key_down(Keys.ALT).send_keys("p").key_up(Keys.ALT).key_up(Keys.CONTROL).perform()


def press_popup_save_button(driver):
    """Clicks the toolbar button as a user would, waits for the real popup panel, and clicks its save button."""
    with driver.context(driver.CONTEXT_CHROME):
        driver.execute_script("CustomizableUI.addWidgetToArea(arguments[0], CustomizableUI.AREA_NAVBAR);", TOOLBAR_WIDGET_ID)
        driver.find_element("id", TOOLBAR_BUTTON_ID).click()
        deadline = time.time() + 10
        while not driver.execute_script(
                "const popup = document.querySelector('.webextension-popup-browser');"
                "return Boolean(popup && popup.closest('panel')?.state === 'open' && popup.currentURI?.spec.endsWith('/popup/popup.html'));"):
            if time.time() > deadline:
                raise SystemExit("FAIL the popup did not open from the toolbar button")
            time.sleep(0.2)
        time.sleep(0.5)
        # The popup is a separate process; a frame script is the one way to click inside it from here.
        driver.execute_script(
            "document.querySelector('.webextension-popup-browser').messageManager.loadFrameScript("
            "'data:,content.document.getElementById(\"save\").click()', false);")


def finished_pdfs(download_dir):
    names = os.listdir(download_dir)
    if any(name.endswith(".part") for name in names):
        return set()
    return {name for name in names if name.endswith(".pdf")}


def save(driver, url, download_dir, start=press_save_shortcut):
    before = finished_pdfs(download_dir)
    try:
        driver.get(url)
    except TimeoutException:
        print("page still loading after 45 s; saving what is there:", url, file=sys.stderr)
    time.sleep(2)
    start(driver)
    deadline = time.time() + SAVE_TIMEOUT_SECONDS
    while time.time() < deadline:
        new = finished_pdfs(download_dir) - before
        if new:
            time.sleep(0.5)
            return new.pop()
        time.sleep(0.5)
    print("no PDF; extension said:", last_status(driver), file=sys.stderr)
    return None


def main():
    out, paper, margin, sharpness, *urls = sys.argv[1:]
    os.makedirs(out, exist_ok=True)
    driver = start_firefox(os.path.abspath(out))
    results = []
    try:
        set_options(driver, {"paper": paper, "margin": margin, "sharpness": sharpness, "askWhere": False})
        for url in urls:
            started = time.time()
            name = save(driver, url, out)
            results.append({"url": url, "file": name, "seconds": round(time.time() - started, 1),
                            "bytes": os.path.getsize(os.path.join(out, name)) if name else 0})
    finally:
        driver.quit()
    print(json.dumps(results, indent=1))
    sys.exit(0 if all(r["file"] for r in results) else 1)


if __name__ == "__main__":
    main()
