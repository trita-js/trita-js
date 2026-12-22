import { serve } from "srvx";
import app from "./server";

// srvx listens on PORT (3000 by default).
const server = serve({ fetch: (request) => app.fetch(request), gracefulShutdown: false });

// Let running requests finish when the process has to stop.
for (const signal of ["SIGTERM", "SIGINT"] as const) {
  process.once(signal, async () => {
    await server.close();
    process.exit(0);
  });
}
