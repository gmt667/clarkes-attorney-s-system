// Starts the system. Usage: npm start
import { config, requireConfig } from "./config.js";
requireConfig();
const { createApp } = await import("./app.js");
const { migrate } = await import("./scripts/migrate.js");

await migrate({ quiet: true });
createApp().listen(config.PORT, config.HOST, () => {
  console.log(`Running. Open http://localhost:${config.PORT} in your browser. Press Ctrl+C to stop.`);
});
