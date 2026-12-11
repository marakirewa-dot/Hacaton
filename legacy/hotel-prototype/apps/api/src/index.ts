import { buildApp } from "./app.js";

const server = buildApp();
const port = Number(process.env.PORT ?? "8080");
try {
  await server.listen({ host: "0.0.0.0", port });
} catch (error) {
  server.log.error(error);
  process.exitCode = 1;
}
