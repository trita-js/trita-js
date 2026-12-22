import { serve } from "@hono/node-server";
import app from "@/server";

const server = serve(
  { fetch: app.fetch, port: Number(process.env.PORT ?? 3000) },
  (info) => {
    console.log(`listening on http://localhost:${info.port}`);
  },
);

for (const signal of ["SIGTERM", "SIGINT"] as const) {
  process.once(signal, () => server.close(() => process.exit(0)));
}
