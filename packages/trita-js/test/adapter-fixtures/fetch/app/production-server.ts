import { serve } from "srvx";
import app from "./server.tsx";

/** The production server of this fixture: srvx, with the fetch handler of the app. */
serve({ fetch: (request) => app.fetch(request) });
