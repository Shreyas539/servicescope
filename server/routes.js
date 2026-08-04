const express = require("express");
const { runQuery, verifyConnectivity } = require("./db");
const { incidentScenarios } = require("../seed/data");

const router = express.Router();

// See DepGraph's routes.js for the full rationale: Cypher's variable-length
// relationship syntax (`*1..N`) cannot take a bound parameter, so any
// client-supplied depth is clamped to a plain integer in [1,8] before it's
// used in the query string. Every actual value (names, ids) is still passed
// as a bound parameter, never concatenated.
function clampHops(value, fallback = 6) {
  const n = parseInt(value, 10);
  if (Number.isNaN(n)) return fallback;
  return Math.min(Math.max(n, 1), 8);
}

const REACH_TYPES = "CALLS|USES|PUBLISHES_TO|CONSUMES_FROM";

function asNum(v) {
  if (v && typeof v.toNumber === "function") return v.toNumber();
  return v;
}
function nodeProps(node) {
  return node ? { ...node.properties } : null;
}
function primaryLabel(node) {
  if (!node || !node.labels) return null;
  const known = ["Service", "Database", "Cache", "Queue", "Team"];
  return node.labels.find((l) => known.includes(l)) || node.labels[0];
}

// ---------------------------------------------------------------------
router.get("/health", async (req, res) => {
  const status = await verifyConnectivity();
  res.status(status.ok ? 200 : 503).json(status);
});

// ---------------------------------------------------------------------
router.get("/incidents", (req, res) => {
  res.json(incidentScenarios);
});

// ---------------------------------------------------------------------
router.get("/stats", async (req, res, next) => {
  try {
    const [counts] = await runQuery(`
      MATCH (s:Service) WITH count(s) AS services
      OPTIONAL MATCH (n) WHERE (n:Database) OR (n:Cache) OR (n:Queue)
      WITH services, count(n) AS infra
      OPTIONAL MATCH (t:Team)
      WITH services, infra, count(t) AS teams
      OPTIONAL MATCH ()-[c:CALLS]->()
      RETURN services, infra, teams, count(c) AS callEdges
    `);

    const central = await runQuery(`
      MATCH (s:Service)<-[:CALLS]-(caller:Service)
      WITH s, count(distinct caller) AS callers
      ORDER BY callers DESC
      LIMIT 8
      RETURN s.name AS name, s.language AS language, callers
    `);

    res.json({
      services: asNum(counts.get("services")),
      infra: asNum(counts.get("infra")),
      teams: asNum(counts.get("teams")),
      callEdges: asNum(counts.get("callEdges")),
      mostCalled: central.map((r) => ({
        name: r.get("name"),
        language: r.get("language"),
        callers: asNum(r.get("callers")),
      })),
      incidents: incidentScenarios,
    });
  } catch (err) {
    next(err);
  }
});

// ---------------------------------------------------------------------
// GET /api/graph?language=Java&type=Service -- full architecture map,
// optionally filtered. Powers the Overview's "Architecture Map".
// ---------------------------------------------------------------------
router.get("/graph", async (req, res, next) => {
  try {
    const nodeRows = await runQuery(`
      MATCH (n)
      WHERE (n:Service) OR (n:Database) OR (n:Cache) OR (n:Queue)
      RETURN n, labels(n) AS labels
    `);
    const edgeRows = await runQuery(`
      MATCH (a)-[r]->(b)
      WHERE type(r) IN ["CALLS", "USES", "PUBLISHES_TO", "CONSUMES_FROM"]
      RETURN a.name AS from, b.name AS to, type(r) AS relType
    `);
    res.json({
      nodes: nodeRows.map((r) => ({
        id: r.get("n").properties.name,
        label: r.get("n").properties.name,
        type: primaryLabel({ labels: r.get("labels") }),
        language: r.get("n").properties.language || null,
        status: r.get("n").properties.status || null,
        engine: r.get("n").properties.engine || null,
      })),
      edges: edgeRows.map((r) => ({
        from: r.get("from"),
        to: r.get("to"),
        relType: r.get("relType"),
      })),
    });
  } catch (err) {
    next(err);
  }
});

// ---------------------------------------------------------------------
router.get("/nodes/search", async (req, res, next) => {
  try {
    const q = req.query.q || "";
    const rows = await runQuery(
      `
      MATCH (n)
      WHERE ((n:Service) OR (n:Database) OR (n:Cache) OR (n:Queue)) AND toLower(n.name) CONTAINS toLower($q)
      RETURN n.name AS name, labels(n) AS labels
      ORDER BY n.name
      LIMIT 20
      `,
      { q }
    );
    res.json(
      rows.map((r) => ({
        name: r.get("name"),
        type: primaryLabel({ labels: r.get("labels") }),
      }))
    );
  } catch (err) {
    next(err);
  }
});

// ---------------------------------------------------------------------
// GET /api/node/:name -- detail panel for any Service/Database/Cache/Queue
// ---------------------------------------------------------------------
router.get("/node/:name", async (req, res, next) => {
  try {
    const { name } = req.params;
    const rows = await runQuery(
      `
      MATCH (n {name: $name})
      WHERE (n:Service) OR (n:Database) OR (n:Cache) OR (n:Queue)
      OPTIONAL MATCH (n)-[:CALLS]->(callee:Service)
      OPTIONAL MATCH (n)<-[:CALLS]-(caller:Service)
      OPTIONAL MATCH (n)-[:USES]->(infraUsed) WHERE (infraUsed:Database) OR (infraUsed:Cache)
      OPTIONAL MATCH (n)-[:PUBLISHES_TO]->(pub:Queue)
      OPTIONAL MATCH (n)-[:CONSUMES_FROM]->(sub:Queue)
      OPTIONAL MATCH (n)-[:OWNED_BY]->(team:Team)
      OPTIONAL MATCH (n)<-[:USES|PUBLISHES_TO|CONSUMES_FROM]-(consumer:Service)
      RETURN n, labels(n) AS labels,
             callee.name AS callee,
             caller.name AS caller,
             infraUsed.name AS infraUsed,
             pub.name AS pub,
             sub.name AS sub,
             team.name AS team,
             consumer.name AS consumer
      `,
      { name }
    );

    if (!rows.length || !rows[0].get("n")) {
      return res.status(404).json({ error: `"${name}" not found.` });
    }

    const calls = new Set();
    const calledBy = new Set();
    const uses = new Set();
    const publishesTo = new Set();
    const consumesFrom = new Set();
    const teams = new Set();
    const consumers = new Set();

    rows.forEach((r) => {
      if (r.get("callee")) calls.add(r.get("callee"));
      if (r.get("caller")) calledBy.add(r.get("caller"));
      if (r.get("infraUsed")) uses.add(r.get("infraUsed"));
      if (r.get("pub")) publishesTo.add(r.get("pub"));
      if (r.get("sub")) consumesFrom.add(r.get("sub"));
      if (r.get("team")) teams.add(r.get("team"));
      if (r.get("consumer")) consumers.add(r.get("consumer"));
    });

    const targetRow = rows[0];
    const relatedIncidents = incidentScenarios.filter((i) => i.target === name);

    res.json({
      node: nodeProps(targetRow.get("n")),
      type: primaryLabel({ labels: targetRow.get("labels") }),
      calls: Array.from(calls),
      calledBy: Array.from(calledBy),
      uses: Array.from(uses),
      publishesTo: Array.from(publishesTo),
      consumesFrom: Array.from(consumesFrom),
      teams: Array.from(teams),
      consumers: Array.from(consumers),
      incidents: relatedIncidents,
    });
  } catch (err) {
    next(err);
  }
});

// ---------------------------------------------------------------------
// GET /api/impact/:name?maxHops=6  -- INCIDENT IMPACT ANALYSIS (flagship)
// "If this node goes down, what breaks?" Walks backward across every
// dependency-shaped edge type (CALLS, USES, PUBLISHES_TO, CONSUMES_FROM)
// to find every Service that transitively reaches the failing node.
// ---------------------------------------------------------------------
router.get("/impact/:name", async (req, res, next) => {
  try {
    const { name } = req.params;
    const maxHops = clampHops(req.query.maxHops, 6);

    const targetRows = await runQuery(
      `MATCH (n {name: $name}) WHERE (n:Service) OR (n:Database) OR (n:Cache) OR (n:Queue)
       RETURN n, labels(n) AS labels`,
      { name }
    );
    if (!targetRows.length) {
      return res.status(404).json({ error: `"${name}" not found.` });
    }
    const targetType = primaryLabel({ labels: targetRows[0].get("labels") });

    const affectedRows = await runQuery(
      `
      MATCH (target {name: $name})
      MATCH path = (affected:Service)-[:${REACH_TYPES}*1..${maxHops}]->(target)
      WHERE affected.name <> $name
      WITH affected, min(length(path)) AS hops
      RETURN affected.name AS name, hops
      ORDER BY hops ASC, name ASC
      `,
      { name }
    );
    const affectedNames = affectedRows.map((r) => r.get("name"));

    const edgeRows = await runQuery(
      `
      MATCH (target {name: $name})
      MATCH path = (affected:Service)-[:${REACH_TYPES}*1..${maxHops}]->(target)
      UNWIND relationships(path) AS rel
      WITH DISTINCT startNode(rel) AS a, endNode(rel) AS b, type(rel) AS relType
      RETURN a.name AS from, b.name AS to, relType
      `,
      { name }
    );

    let infraImplicated = [];
    let teamsToNotify = [];
    let publicApisImpacted = [];

    if (affectedNames.length) {
      const infraRows = await runQuery(
        `
        MATCH (s:Service) WHERE s.name IN $names
        MATCH (s)-[:USES|PUBLISHES_TO|CONSUMES_FROM]->(infra)
        RETURN DISTINCT infra.name AS name, labels(infra) AS labels
        `,
        { names: affectedNames }
      );
      infraImplicated = infraRows.map((r) => ({
        name: r.get("name"),
        type: primaryLabel({ labels: r.get("labels") }),
      }));

      const teamRows = await runQuery(
        `
        MATCH (s:Service) WHERE s.name IN $names
        MATCH (s)-[:OWNED_BY]->(t:Team)
        RETURN DISTINCT t.name AS name, t.channel AS channel
        `,
        { names: affectedNames }
      );
      teamsToNotify = teamRows.map((r) => ({
        name: r.get("name"),
        channel: r.get("channel"),
      }));

      const publicRows = await runQuery(
        `
        MATCH (gw:Service {name: "api-gateway"})
        OPTIONAL MATCH (gw)-[:CALLS*0..8]->(pub:Service)
        RETURN pub.name AS name
        `
      );

      const publicSet = new Set(
        publicRows.map((r) => r.get("name")).filter(Boolean)
      );
      publicSet.add("api-gateway");

      const checkNames = affectedNames.concat(
        targetType === "Service" ? [name] : []
      );
      publicApisImpacted = Array.from(
        new Set(checkNames.filter((n) => publicSet.has(n)))
      );
    }

    res.json({
      target: name,
      targetType,
      maxHops,
      affected: affectedRows.map((r) => ({
        name: r.get("name"),
        hops: asNum(r.get("hops")),
      })),
      infraImplicated,
      teamsToNotify,
      publicApisImpacted,
      edges: edgeRows.map((r) => ({
        from: r.get("from"),
        to: r.get("to"),
        relType: r.get("relType"),
      })),
    });
  } catch (err) {
    next(err);
  }
});

// ---------------------------------------------------------------------
// GET /api/dependency-explorer/:name?maxHops=6
// Forward traversal: everything this service depends on, at any depth,
// across service calls, databases, caches and queues.
// ---------------------------------------------------------------------
router.get("/dependency-explorer/:name", async (req, res, next) => {
  try {
    const { name } = req.params;
    const maxHops = clampHops(req.query.maxHops, 6);

    const exists = await runQuery(`MATCH (s:Service {name: $name}) RETURN s`, {
      name,
    });
    if (!exists.length) {
      return res.status(404).json({ error: `Service "${name}" not found.` });
    }

    const depRows = await runQuery(
      `
      MATCH (origin:Service {name: $name})
      MATCH path = (origin)-[:${REACH_TYPES}*1..${maxHops}]->(dep)
      WHERE dep.name <> $name
      WITH dep, min(length(path)) AS hops, labels(dep) AS labels
      RETURN dep.name AS name, hops, labels
      ORDER BY hops ASC, name ASC
      `,
      { name }
    );

    const edgeRows = await runQuery(
      `
      MATCH (origin:Service {name: $name})
      MATCH path = (origin)-[:${REACH_TYPES}*1..${maxHops}]->(dep)
      UNWIND relationships(path) AS rel
      WITH DISTINCT startNode(rel) AS a, endNode(rel) AS b, type(rel) AS relType
      RETURN a.name AS from, b.name AS to, relType
      `,
      { name }
    );

    res.json({
      origin: name,
      maxHops,
      dependencies: depRows.map((r) => ({
        name: r.get("name"),
        hops: asNum(r.get("hops")),
        type: primaryLabel({ labels: r.get("labels") }),
      })),
      edges: edgeRows.map((r) => ({
        from: r.get("from"),
        to: r.get("to"),
        relType: r.get("relType"),
      })),
    });
  } catch (err) {
    next(err);
  }
});

// ---------------------------------------------------------------------
// GET /api/path?from=&to=  -- shortest CALLS path between two services
// ---------------------------------------------------------------------
router.get("/path", async (req, res, next) => {
  try {
    const { from, to } = req.query;
    if (!from || !to)
      return res.status(400).json({ error: "Both from and to are required." });

    const rows = await runQuery(
      `
      MATCH (a:Service {name: $from}), (b:Service {name: $to})
      MATCH path = shortestPath((a)-[:CALLS*..15]-(b))
      RETURN [n IN nodes(path) | n.name] AS nodeNames, length(path) AS hops
      `,
      { from, to }
    );
    if (!rows.length) {
      return res
        .status(404)
        .json({ error: `No call path found between "${from}" and "${to}".` });
    }
    const r = rows[0];
    const names = r.get("nodeNames");
    res.json({
      from,
      to,
      hops: asNum(r.get("hops")),
      nodes: names.map((n) => ({ id: n, label: n })),
      edges: names.slice(0, -1).map((n, i) => ({ from: n, to: names[i + 1] })),
    });
  } catch (err) {
    next(err);
  }
});

// ---------------------------------------------------------------------
router.get("/teams", async (req, res, next) => {
  try {
    const rows = await runQuery(`
      MATCH (t:Team)
      OPTIONAL MATCH (t)<-[:OWNED_BY]-(s:Service)
      RETURN t.name AS name, t.channel AS channel, count(distinct s) AS serviceCount
      ORDER BY serviceCount DESC
    `);
    res.json(
      rows.map((r) => ({
        name: r.get("name"),
        channel: r.get("channel"),
        serviceCount: asNum(r.get("serviceCount")),
      }))
    );
  } catch (err) {
    next(err);
  }
});

router.get("/team/:name", async (req, res, next) => {
  try {
    const { name } = req.params;
    const rows = await runQuery(
      `
      MATCH (t:Team {name: $name})
      OPTIONAL MATCH (t)<-[:OWNED_BY]-(s:Service)
      RETURN t, s.name AS sName, s.language AS sLanguage, s.status AS sStatus
      `,
      { name }
    );
    if (!rows.length || !rows[0].get("t")) {
      return res.status(404).json({ error: `Team "${name}" not found.` });
    }

    const services = [];
    const seenS = new Set();
    rows.forEach((r) => {
      const sName = r.get("sName");
      if (sName && !seenS.has(sName)) {
        seenS.add(sName);
        services.push({
          name: sName,
          language: r.get("sLanguage"),
          status: r.get("sStatus"),
        });
      }
    });

    res.json({
      team: nodeProps(rows[0].get("t")),
      services,
    });
  } catch (err) {
    next(err);
  }
});

// ---------------------------------------------------------------------
// GET /api/cycles -- circular dependency detection over CALLS edges.
// ---------------------------------------------------------------------
router.get("/cycles", async (req, res, next) => {
  try {
    const rows = await runQuery(`
      MATCH p = (s:Service)-[:CALLS*2..6]->(s)
      RETURN [n IN nodes(p) | n.name] AS names
      LIMIT 50
    `);

    const seen = new Set();
    const cycles = [];
    for (const row of rows) {
      const names = row.get("names");
      const ring = names.slice(0, -1); // drop the repeated closing node
      const minIdx = ring.reduce(
        (best, n, i) => (n < ring[best] ? i : best),
        0
      );
      const rotated = [...ring.slice(minIdx), ...ring.slice(0, minIdx)];
      const key = rotated.join(">");
      if (!seen.has(key)) {
        seen.add(key);
        cycles.push([...rotated, rotated[0]]);
      }
    }
    res.json({ cycles });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
