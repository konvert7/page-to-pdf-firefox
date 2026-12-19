import { normaliseOptions } from "../lib/options.js";

const form = document.getElementById("settings");
const button = document.getElementById("save");
const status = document.getElementById("status");

function showOptions(options) {
  form.elements.paper.value = options.paper;
  form.elements.margin.value = options.margin;
  form.elements.sharpness.value = options.sharpness;
  form.elements.askWhere.checked = options.askWhere;
}

function readOptions() {
  return normaliseOptions({
    paper: form.elements.paper.value,
    margin: form.elements.margin.value,
    sharpness: form.elements.sharpness.value,
    askWhere: form.elements.askWhere.checked,
  });
}

function showStatus(state, detail) {
  status.dataset.state = state;
  status.textContent = state === "done" ? `Saved to your downloads: ${detail}` : detail;
  button.disabled = state === "working";
}

form.addEventListener("change", () => browser.storage.local.set({ options: readOptions() }));

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  const [tab] = await browser.tabs.query({ active: true, currentWindow: true });
  showStatus("working", "Starting");
  browser.runtime.sendMessage({ type: "save", tabId: tab.id, options: readOptions() });
});

browser.runtime.onMessage.addListener((message) => {
  if (message?.type === "status") showStatus(message.state, message.detail);
});

const { options } = await browser.storage.local.get("options");
showOptions(normaliseOptions(options));
