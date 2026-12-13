import { greet } from "@sic/shared";
import { buildApp } from "./app.js";

const port = Number(process.env.PORT ?? 3000);
const app = buildApp();

// Kubernetes sends SIGTERM before stopping a pod: finish in-flight requests, then exit.
for (const signal of ["SIGTERM", "SIGINT"] as const) {
  process.on(signal, () => {
    app.log.info({ signal }, "shutting down");
    app.close().then(
      () => process.exit(0),
      (err: unknown) => {
        app.log.error(err);
        process.exit(1);
      },
    );
  });
}

// 0.0.0.0 so the port is reachable from outside the container.
app.listen({ port, host: "0.0.0.0" }).then(
  () => app.log.info(greet("gym")),
  (err: unknown) => {
    app.log.error(err);
    process.exit(1);
  },
);
