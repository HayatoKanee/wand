import { App } from "@modelcontextprotocol/ext-apps";
import { summaryState } from "../src/summary-state.js";

const app = new App({ name: "Wand summary", version: "1.0.0" }, {});
const heading = document.querySelector("h1")!;
const details = document.querySelector("p")!;
const refresh = document.querySelector("button")!;
const name = document.body.dataset.read!;
let sequence = 0;

function render(value: unknown) {
  const result = summaryState.safeParse(value);
  heading.textContent = result.success
    ? result.data.summary
    : "Summary unavailable";
  details.textContent = result.success ? (result.data.details ?? "") : "";
}

app.ontoolresult = (result) => {
  sequence++;
  render(result.isError ? undefined : result.structuredContent);
  refresh.disabled = false;
};
app.onteardown = () => {
  sequence++;
  refresh.disabled = true;
  return {};
};

refresh.onclick = async () => {
  const request = ++sequence;
  refresh.disabled = true;
  try {
    const result = await app.callServerTool({ name, arguments: {} });
    if (request === sequence)
      render(result.isError ? undefined : result.structuredContent);
  } catch {
    if (request === sequence) render(undefined);
  } finally {
    if (request === sequence) refresh.disabled = false;
  }
};

void app.connect().catch(() => render(undefined));
