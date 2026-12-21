import { app } from "./app.ts";
import { init, close } from "./store.ts";
await init();
const server = app.listen(
  Number(process.env.PORT || 3030),
  process.env.HOST || "127.0.0.1",
  () => console.log("Twiggy ready on port", process.env.PORT || 3030),
);
for (const signal of ["SIGINT", "SIGTERM"])
  process.on(signal, () => {
    server.close();
    server.closeAllConnections();
    void close().then(() => process.exit(0));
  });
