const neo4j = require("neo4j-driver");

const URI = process.env.COGNODB_URI;
const USER = process.env.COGNODB_USER || "cognodb";
const PASSWORD = process.env.COGNODB_PASSWORD;

let driver = null;
let connectionError = null;

function getDriver() {
  if (driver) return driver;
  if (!URI || !PASSWORD) {
    connectionError =
      "Missing COGNODB_URI or COGNODB_PASSWORD environment variables. " +
      "Copy .env.example to .env and fill in your CognoDB Cloud connection details.";
    return null;
  }
  try {
    driver = neo4j.driver(URI, neo4j.auth.basic(USER, PASSWORD), {
      maxConnectionPoolSize: 20,
    });
    connectionError = null;
    return driver;
  } catch (err) {
    connectionError = err.message;
    return null;
  }
}

// Verifies connectivity once at boot so the server can report a clear
// status instead of failing confusingly on the first request.
async function verifyConnectivity() {
  const d = getDriver();
  if (!d) return { ok: false, error: connectionError };
  try {
    await d.verifyConnectivity();
    return { ok: true };
  } catch (err) {
    connectionError = err.message;
    return { ok: false, error: err.message };
  }
}

// Runs a read/write query with parameters (never string-concatenated Cypher).
async function runQuery(cypher, params = {}) {
  const d = getDriver();
  if (!d) {
    const err = new Error(connectionError || "CognoDB driver not initialized.");
    err.code = "DB_UNAVAILABLE";
    throw err;
  }
  const session = d.session();
  try {
    const result = await session.run(cypher, params);
    return result.records;
  } catch (err) {
    err.code = err.code || "DB_QUERY_FAILED";
    throw err;
  } finally {
    await session.close();
  }
}

async function closeDriver() {
  if (driver) {
    await driver.close();
    driver = null;
  }
}

module.exports = { getDriver, verifyConnectivity, runQuery, closeDriver };
