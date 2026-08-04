# ServiceScope — Incident Impact Analyzer

"At 10:15am, the Redis cluster goes down. What breaks, which APIs go dark,
and which teams need to be paged — right now, not after someone manually
greps through fifteen repos?"

ServiceScope answers that by modeling a microservice architecture as a graph
— services, databases, caches, queues, and the teams that own them — on
[CognoDB Cloud](https://console.cognodb.com), and letting a non-technical
person visually trace the blast radius of any failure, the shortest call
path between two services, and circular dependencies that make deploys risky.

## 1. Why a graph database?

Every feature here is a traversal, not a lookup:

- **"What breaks if this fails?"** is a reverse walk across _four different
  relationship types at once_ (`CALLS`, `USES`, `PUBLISHES_TO`,
  `CONSUMES_FROM`) to an unknown depth — expressed as one bounded Cypher
  pattern. In Postgres this is a recursive CTE that has to union four
  different edge tables together at every recursion level, and still can't
  cheaply report each result's hop distance.
- **"Is there a circular dependency?"** has no clean SQL answer at all —
  detecting an arbitrary-length cycle needs either a fixed-depth self-join
  per possible cycle length, or procedural code walking the adjacency table.
  In Cypher it's `MATCH p=(s:Service)-[:CALLS*2..6]->(s) RETURN p`.
- **"What's the shortest path between these two services?"** is
  `shortestPath()` in one line versus a bidirectional BFS written in
  application code.
- **"If Redis goes down, which teams do I page?"** chains a reverse
  dependency walk straight into ownership — one query, not a traversal
  followed by a second lookup stitched together in the API layer.

## 2. Data model

OWNED_BY

(:Service) ────────► (:Team {name, channel})
│ │ │
│ │ └── CALLS ──────────► (:Service)
│ │
│ └── USES ───────────────► (:Database {name, engine})
│ └────► (:Cache {name, engine})
│
├── PUBLISHES_TO ──────────► (:Queue {name, engine})
└── CONSUMES_FROM ─────────► (:Queue)

- **`Service`** is the only node type with rich properties (`language`,
  `status`, `version`, `description`) — everything else is deliberately
  thin, since the point of this graph is the shape of the connections, not
  the payload on each node.
- **`Database`**, **`Cache`**, and **`Queue`** are separate labels rather
  than one generic `Infrastructure` label, so each can carry its own `engine`
  property (`PostgreSQL`, `Elasticsearch`, `Redis`, `Kafka`) and each gets its
  own dedicated view (Infrastructure directory) without a type-discriminator
  column.
- **`CALLS`** vs. **`USES`/`PUBLISHES_TO`/`CONSUMES_FROM`** are kept as
  distinct relationship types even though several views treat them
  uniformly as "reaches into" — this preserves the actual communication
  pattern (synchronous call vs. shared datastore vs. async event) for views
  that care about the distinction (Dependency Explorer labels each edge by
  type; Path Finder deliberately only follows `CALLS`, since "communication
  path" means synchronous calls, not shared infrastructure).

**A modeling decision worth calling out:** the original sketch for this app
included `API` and `Environment` as separate node labels. Both were cut.
"Which APIs are public-facing" is answered more precisely — and more
graph-natively — by asking which services are transitively reachable from
`api-gateway` via `CALLS`, computed at query time, than by a static
`isPublic` flag that would need to be kept in sync by hand. `Environment`
never had a distinct query built for it, so a label with no unique edges
attached would have been dead weight in the schema. Fewer labels, each of
them load-bearing, felt like better judgment than modeling everything the
sketch mentioned.

The seed dataset (`seed/data.js`) is a synthetic but realistic 30-service
e-commerce platform — gateway, auth, checkout, fulfillment, growth, and
trust-and-safety domains — with 9 databases, 1 shared Redis cluster, 4 Kafka
topics, and 6 owning teams. Two dependency cycles are seeded on purpose for
the Circular Dependencies view: `order-service → payment-service →
fraud-detection-service → order-service`, and a tighter
`pricing-service ↔ promotion-service` loop. A small, static incident history
(`incidentScenarios` in the same file) powers the Overview and pre-fills the
Incident Impact view — these are scenarios _about_ the graph, so they're
kept as plain data rather than graph nodes.

## 3. Getting a CognoDB Cloud instance

1. Go to [console.cognodb.com/signup](https://console.cognodb.com/signup) and
   create a free account (no credit card required).
2. From the console, create a free **`c0`** instance and pick a region.
3. Copy the connection URI (`bolt+s://<instance-id>.databases.cognodb.cloud`)
   and the generated password for the `cognodb` user — **shown only once.**
4. Copy `.env.example` to `.env` and fill in your values:

COGNODB_URI=bolt+s://.databases.cognodb.cloud
COGNODB_USER=cognodb
COGNODB_PASSWORD=password

CognoDB speaks openCypher over Bolt, so this app connects with the official
`neo4j-driver` package — no custom SDK.

## 4. Run it locally

bash
npm install
npm run seed # loads services, infra, teams, and every relationship
npm start # serves the API + frontend at http://localhost:8080

If CognoDB isn't reachable (missing `.env`, wrong password, paused
instance), the app stays up and every view shows a clear error state instead
of a blank screen — check the terminal for the specific error.

## 5. The main queries, explained

Every query is parameterised through the driver (`session.run(cypher, params)`)
— no string-concatenated Cypher. The one documented exception is the
variable-length hop bound (`*1..N`): Cypher's range syntax doesn't accept a
parameter there, so `server/routes.js` clamps any client-supplied depth to a
plain integer between 1 and 8 before it's used in the query string. Every
actual value — service names, team names — still goes through a bound
parameter.

**Incident impact** (`GET /api/impact/:name`) — the flagship query, walking
backward across every "depends on"-shaped relationship at once:

cypher:
MATCH (target {name: $name})
MATCH path = (affected:Service)-[:CALLS|USES|PUBLISHES_TO|CONSUMES_FROM*1..6]->(target)
WHERE affected.name <> $name
WITH affected, min(length(path)) AS hops
RETURN affected.name AS name, hops

**Circular dependency detection** (`GET /api/cycles`):

cypher:
MATCH p = (s:Service)-[:CALLS*2..6]->(s)
RETURN [n IN nodes(p) | n.name] AS names
LIMIT 50

(The API deduplicates rotations of the same cycle — a triangle like
`A → B → C → A` is found once per starting node, and the server collapses
those into a single result.)

**Shortest communication path** (`GET /api/path?from=&to=`):

cypher:
MATCH (a:Service {name: $from}), (b:Service {name:$to})
MATCH path = shortestPath((a)-[:CALLS*..15]-(b))
RETURN [n IN nodes(path) | n.name] AS nodeNames, length(path) AS hops

**Dependency explorer** (`GET /api/dependency-explorer/:name`) — the forward
version of the impact query, showing everything a service depends on:

cypher:
MATCH (origin:Service {name: $name})
MATCH path = (origin)-[:CALLS|USES|PUBLISHES_TO|CONSUMES_FROM*1..6]->(dep)
WHERE dep.name <> $name
RETURN dep.name AS name, min(length(path)) AS hops, labels(dep) AS labels

## 6. Project structure

servicescope/
├── docs/
│ ├── overview.png
│ ├── impact-analysis.png
│ └── dependency-explorer.png
├── server/
│ ├── index.js Express entry point, static file serving, error handling
│ ├── db.js CognoDB driver singleton + connectivity check
│ └── routes.js All API endpoints and Cypher queries
├── seed/
│ ├── data.js Synthetic topology (services, infra, teams, edges, incidents)
│ └── seed.js Loads data.js into CognoDB via parameterised Cypher
├── public/
│ ├── index.html App shell
│ ├── styles.css Design tokens + layout
│ └── app.js Views, vis-network graph rendering, API calls
├── .env.example
└── package.json

Stack: Node.js + Express for the API, the official `neo4j-driver` for
CognoDB, vanilla JS + [vis-network](https://visjs.github.io/vis-network/) for
the frontend — no build step, so there's nothing to compile before it runs
against the live API.

## 7. Error handling

- The server verifies connectivity at boot and logs a clear warning if
  CognoDB is unreachable, without crashing.
- Every database-backed API route returns `503` on a connection failure and
  `500` on a query failure, both with a plain-language message — never a
  stack trace.
- The frontend renders a dedicated error state per view instead of a blank
  screen or a silent console failure.

## 8. Deploying

Any Node host works (Render, Railway, Fly.io, a small VM). Set the three
`COGNODB_*` environment variables plus `PORT`, then `npm install && npm start`.
Express serves both the API and the static frontend, so there's nothing else
to deploy separately.

## 9. Keeping the instance alive

Demo link -- https://servicescope-1.onrender.com/

Per the assignment, the CognoDB `c0` instance backing the demo link above
will be kept running until a decision is made on this submission.
