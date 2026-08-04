require("dotenv").config();
const neo4j = require("neo4j-driver");
const {
  services,
  databases,
  caches,
  queues,
  teams,
  calls,
  uses,
  publishesTo,
  consumesFrom,
  ownedBy,
} = require("./data");

const URI = process.env.COGNODB_URI;
const USER = process.env.COGNODB_USER || "cognodb";
const PASSWORD = process.env.COGNODB_PASSWORD;

function pairs(list) {
  return list.map(([from, to]) => ({ from, to }));
}

async function main() {
  if (!URI || !PASSWORD) {
    console.error(
      "Missing COGNODB_URI or COGNODB_PASSWORD. Copy .env.example to .env and fill in your CognoDB Cloud details."
    );
    process.exit(1);
  }

  const driver = neo4j.driver(URI, neo4j.auth.basic(USER, PASSWORD));

  try {
    await driver.verifyConnectivity();
    console.log("Connected to CognoDB Cloud.");

    const session = driver.session();
    try {
      console.log("Clearing existing data...");
      await session.run("MATCH (n) DETACH DELETE n");

      console.log("Creating constraints...");
      await session.run(
        "CREATE CONSTRAINT service_name IF NOT EXISTS FOR (s:Service) REQUIRE s.name IS UNIQUE"
      );
      await session.run(
        "CREATE CONSTRAINT database_name IF NOT EXISTS FOR (d:Database) REQUIRE d.name IS UNIQUE"
      );
      await session.run(
        "CREATE CONSTRAINT cache_name IF NOT EXISTS FOR (c:Cache) REQUIRE c.name IS UNIQUE"
      );
      await session.run(
        "CREATE CONSTRAINT queue_name IF NOT EXISTS FOR (q:Queue) REQUIRE q.name IS UNIQUE"
      );
      await session.run(
        "CREATE CONSTRAINT team_name IF NOT EXISTS FOR (t:Team) REQUIRE t.name IS UNIQUE"
      );

      console.log(`Loading ${services.length} services...`);
      await session.run(
        `UNWIND $rows AS row
         CREATE (s:Service {name: row.name, language: row.language, status: row.status,
                             version: row.version, description: row.description})`,
        { rows: services }
      );

      console.log(`Loading ${databases.length} databases...`);
      await session.run(
        `UNWIND $rows AS row CREATE (d:Database {name: row.name, engine: row.engine})`,
        { rows: databases }
      );

      console.log(`Loading ${caches.length} caches...`);
      await session.run(
        `UNWIND $rows AS row CREATE (c:Cache {name: row.name, engine: row.engine})`,
        { rows: caches }
      );

      console.log(`Loading ${queues.length} queues...`);
      await session.run(
        `UNWIND $rows AS row CREATE (q:Queue {name: row.name, engine: row.engine})`,
        { rows: queues }
      );

      console.log(`Loading ${teams.length} teams...`);
      await session.run(
        `UNWIND $rows AS row CREATE (t:Team {name: row.name, channel: row.channel})`,
        { rows: teams }
      );

      console.log(`Loading ${calls.length} CALLS edges...`);
      await session.run(
        `UNWIND $rows AS row
         MATCH (a:Service {name: row.from}), (b:Service {name: row.to})
         CREATE (a)-[:CALLS]->(b)`,
        { rows: pairs(calls) }
      );

      console.log(`Loading ${uses.length} USES edges...`);
      await session.run(
        `UNWIND $rows AS row
   MATCH (s:Service {name: row.from})
   MATCH (x {name: row.to})
   WHERE x:Database OR x:Cache
   CREATE (s)-[:USES]->(x)`,
        { rows: pairs(uses) }
      );

      console.log(`Loading ${publishesTo.length} PUBLISHES_TO edges...`);
      await session.run(
        `UNWIND $rows AS row
         MATCH (s:Service {name: row.from}), (q:Queue {name: row.to})
         CREATE (s)-[:PUBLISHES_TO]->(q)`,
        { rows: pairs(publishesTo) }
      );

      console.log(`Loading ${consumesFrom.length} CONSUMES_FROM edges...`);
      await session.run(
        `UNWIND $rows AS row
         MATCH (s:Service {name: row.from}), (q:Queue {name: row.to})
         CREATE (s)-[:CONSUMES_FROM]->(q)`,
        { rows: pairs(consumesFrom) }
      );

      console.log(`Loading ${ownedBy.length} OWNED_BY edges...`);
      await session.run(
        `UNWIND $rows AS row
         MATCH (s:Service {name: row.from}), (t:Team {name: row.to})
         CREATE (s)-[:OWNED_BY]->(t)`,
        { rows: pairs(ownedBy) }
      );

      const summary = await session.run(`
        MATCH (s:Service) WITH count(s) AS services
        MATCH (n) WHERE n:Database OR n:Cache OR n:Queue WITH services, count(n) AS infra
        MATCH (t:Team) WITH services, infra, count(t) AS teams
        MATCH ()-[r]->() RETURN services, infra, teams, count(r) AS edges
      `);
      const row = summary.records[0];
      console.log("Seed complete:", {
        services: row.get("services").toNumber(),
        infraNodes: row.get("infra").toNumber(),
        teams: row.get("teams").toNumber(),
        edges: row.get("edges").toNumber(),
      });
    } finally {
      await session.close();
    }
  } catch (err) {
    console.error("Seeding failed:", err.message);
    process.exitCode = 1;
  } finally {
    await driver.close();
  }
}

main();
