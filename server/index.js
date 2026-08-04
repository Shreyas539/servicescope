require("dotenv").config();
const path = require("path");
const express = require("express");
const cors = require("cors");
const apiRouter = require("./routes");
const { verifyConnectivity, closeDriver } = require("./db");

const app = express();
const PORT = process.env.PORT || 8080;

app.use(cors());
app.use(express.json());
app.use("/api", apiRouter);

// Fallback error handler: never leak stack traces, always return
// something the frontend can render as a graceful empty/error state.
app.use((err, req, res, next) => {
  console.error(err);
  const status = err.code === "DB_UNAVAILABLE" ? 503 : 500;
  res.status(status).json({
    error:
      err.code === "DB_UNAVAILABLE"
        ? "Can't reach the CognoDB instance. Check your .env connection details and that the instance is running."
        : "Something went wrong running that query.",
  });
});

app.use(express.static(path.join(__dirname, "..", "public")));

app.listen(PORT, async () => {
  const status = await verifyConnectivity();
  console.log(`ServiceScope server listening on http://localhost:${PORT}`);
  if (status.ok) {
    console.log("Connected to CognoDB Cloud.");
  } else {
    console.warn(
      `Warning: not connected to CognoDB (${status.error}). The API will return 503s until this is fixed.`
    );
  }
});

process.on("SIGTERM", async () => {
  await closeDriver();
  process.exit(0);
});
