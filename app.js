// Startup file for cPanel's Application Manager (Phusion Passenger), which looks for app.js here.
// Passenger loads it with require(), so it must not use top-level await: it loads the real
// start-up file instead. Passenger takes over the port; HOST and PORT in .env are not used then.
// Elsewhere, start the system with `npm start`.
import("./server/index.js").catch(err => {
  console.error(err);
  process.exit(1);
});
