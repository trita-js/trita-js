// First: a component can call a server function as soon as it hydrates.
import "./call-server-function.ts";
import { hydrateDocument } from "./hydrate-document.ts";

void hydrateDocument();
