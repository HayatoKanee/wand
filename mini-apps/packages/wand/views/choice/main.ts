import { choiceConfig, choiceTask } from "../../src/choice-task.js";
import { mountTask } from "../../src/dom.js";
import "../view.css";
import "./choice.css";

const config = choiceConfig.parse(
  JSON.parse(decodeURIComponent(document.body.dataset.wand!)),
);
const dispose = mountTask(document.getElementById("root")!, choiceTask(config));
window.addEventListener("pagehide", dispose, { once: true });
