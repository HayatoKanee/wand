import { mountTask } from "@wand/sdk/dom";
import { pickups } from "../../src/pickup/task.ts";
import "../style.css";
import "./pickups.css";

mountTask(document.getElementById("root")!, pickups);
