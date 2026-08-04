// Synthetic microservice topology, shaped like a real e-commerce platform.
// Names, ownership and incident history are invented for the demo.

const services = [
  { name: "api-gateway", language: "Node.js", status: "healthy", version: "4.2.0", description: "Public edge gateway — routes and rate-limits all inbound traffic." },
  { name: "auth-service", language: "Go", status: "healthy", version: "2.8.1", description: "Authentication and token issuance." },
  { name: "session-service", language: "Go", status: "healthy", version: "1.4.0", description: "Session storage and validation." },
  { name: "user-service", language: "Java", status: "healthy", version: "3.6.2", description: "User profiles and account data." },
  { name: "order-service", language: "Java", status: "healthy", version: "5.1.0", description: "Order creation and lifecycle." },
  { name: "payment-service", language: "Java", status: "healthy", version: "3.2.1", description: "Payment authorization and capture." },
  { name: "inventory-service", language: "Go", status: "healthy", version: "2.3.0", description: "Stock levels and reservation." },
  { name: "notification-service", language: "Node.js", status: "healthy", version: "1.7.0", description: "Fan-out for order and payment events." },
  { name: "email-service", language: "Node.js", status: "healthy", version: "1.2.0", description: "Transactional email delivery." },
  { name: "sms-service", language: "Node.js", status: "healthy", version: "1.1.0", description: "Transactional SMS delivery." },
  { name: "refund-service", language: "Java", status: "healthy", version: "2.0.0", description: "Refund processing." },
  { name: "invoice-service", language: "Java", status: "healthy", version: "1.9.0", description: "Invoice generation." },
  { name: "shipping-service", language: "Go", status: "healthy", version: "2.1.0", description: "Carrier integration and label generation." },
  { name: "catalog-service", language: "Java", status: "healthy", version: "4.0.0", description: "Product catalog." },
  { name: "search-service", language: "Python", status: "degraded", version: "1.5.0", description: "Product search index and ranking." },
  { name: "recommendation-service", language: "Python", status: "healthy", version: "1.3.0", description: "Personalized product recommendations." },
  { name: "cart-service", language: "Node.js", status: "healthy", version: "2.4.0", description: "Shopping cart state." },
  { name: "review-service", language: "Java", status: "healthy", version: "1.6.0", description: "Product reviews and ratings." },
  { name: "analytics-service", language: "Python", status: "healthy", version: "2.0.0", description: "Event aggregation for reporting." },
  { name: "reporting-service", language: "Python", status: "healthy", version: "1.4.0", description: "Business reporting dashboards." },
  { name: "fraud-detection-service", language: "Python", status: "degraded", version: "1.8.0", description: "Real-time fraud scoring for payments." },
  { name: "pricing-service", language: "Java", status: "healthy", version: "2.2.0", description: "Price calculation." },
  { name: "promotion-service", language: "Java", status: "healthy", version: "1.5.0", description: "Discounts and promotional codes." },
  { name: "rate-limiter-service", language: "Go", status: "healthy", version: "1.0.4", description: "Shared rate-limiting for the gateway." },
  { name: "feature-flag-service", language: "Go", status: "healthy", version: "1.2.0", description: "Feature flag evaluation." },
  { name: "config-service", language: "Go", status: "healthy", version: "1.1.0", description: "Centralized configuration." },
  { name: "audit-log-service", language: "Java", status: "healthy", version: "1.0.0", description: "Immutable audit trail for compliance." },
  { name: "webhook-dispatcher", language: "Node.js", status: "healthy", version: "1.3.0", description: "Outbound webhooks to partner systems." },
  { name: "loyalty-service", language: "Java", status: "healthy", version: "1.1.0", description: "Loyalty points and tiers." },
  { name: "tax-service", language: "Java", status: "healthy", version: "1.0.0", description: "Tax calculation by jurisdiction." },
];

const databases = [
  { name: "payments-db", engine: "PostgreSQL" },
  { name: "inventory-db", engine: "PostgreSQL" },
  { name: "catalog-db", engine: "PostgreSQL" },
  { name: "analytics-db", engine: "PostgreSQL" },
  { name: "config-db", engine: "PostgreSQL" },
  { name: "loyalty-db", engine: "PostgreSQL" },
  { name: "audit-db", engine: "PostgreSQL" },
  { name: "users-db", engine: "PostgreSQL" },
  { name: "search-index", engine: "Elasticsearch" },
];

const caches = [{ name: "redis-cluster", engine: "Redis" }];

const queues = [
  { name: "kafka-order-events", engine: "Kafka" },
  { name: "kafka-payment-events", engine: "Kafka" },
  { name: "kafka-notification-events", engine: "Kafka" },
  { name: "kafka-audit-events", engine: "Kafka" },
];

const teams = [
  { name: "Platform", channel: "#platform-oncall" },
  { name: "Payments", channel: "#payments-oncall" },
  { name: "Fulfillment", channel: "#fulfillment-oncall" },
  { name: "Growth", channel: "#growth-oncall" },
  { name: "Trust & Safety", channel: "#trust-safety-oncall" },
  { name: "Comms", channel: "#comms-oncall" },
];

// (Service)-[:CALLS]->(Service) -- synchronous service-to-service calls.
// Two intentional cycles are seeded here for the circular-dependency demo:
//   order-service -> payment-service -> fraud-detection-service -> order-service
//   pricing-service -> promotion-service -> pricing-service
const calls = [
  ["api-gateway", "auth-service"],
  ["api-gateway", "user-service"],
  ["api-gateway", "order-service"],
  ["api-gateway", "catalog-service"],
  ["api-gateway", "search-service"],
  ["api-gateway", "cart-service"],
  ["api-gateway", "rate-limiter-service"],

  ["auth-service", "session-service"],
  ["auth-service", "user-service"],

  ["user-service", "loyalty-service"],

  ["order-service", "payment-service"],
  ["order-service", "inventory-service"],
  ["order-service", "pricing-service"],
  ["order-service", "notification-service"],
  ["order-service", "feature-flag-service"],

  ["payment-service", "fraud-detection-service"],
  ["payment-service", "tax-service"],
  ["payment-service", "feature-flag-service"],

  ["fraud-detection-service", "order-service"], // cycle: closes order -> payment -> fraud -> order

  ["refund-service", "payment-service"],
  ["refund-service", "notification-service"],

  ["invoice-service", "payment-service"],
  ["invoice-service", "tax-service"],

  ["pricing-service", "promotion-service"],
  ["promotion-service", "pricing-service"], // cycle: pricing <-> promotion

  ["tax-service", "pricing-service"],

  ["shipping-service", "inventory-service"],
  ["shipping-service", "notification-service"],

  ["notification-service", "email-service"],
  ["notification-service", "sms-service"],

  ["webhook-dispatcher", "notification-service"],

  ["recommendation-service", "catalog-service"],
  ["recommendation-service", "user-service"],

  ["search-service", "catalog-service"],

  ["cart-service", "catalog-service"],
  ["cart-service", "pricing-service"],

  ["review-service", "catalog-service"],
  ["review-service", "user-service"],
];

// (Service)-[:USES]->(Database | Cache)
const uses = [
  ["auth-service", "users-db"],
  ["user-service", "users-db"],
  ["session-service", "redis-cluster"],
  ["payment-service", "payments-db"],
  ["payment-service", "redis-cluster"],
  ["refund-service", "payments-db"],
  ["invoice-service", "payments-db"],
  ["inventory-service", "inventory-db"],
  ["catalog-service", "catalog-db"],
  ["review-service", "catalog-db"],
  ["search-service", "search-index"],
  ["recommendation-service", "redis-cluster"],
  ["cart-service", "redis-cluster"],
  ["rate-limiter-service", "redis-cluster"],
  ["fraud-detection-service", "redis-cluster"],
  ["analytics-service", "analytics-db"],
  ["reporting-service", "analytics-db"],
  ["feature-flag-service", "config-db"],
  ["config-service", "config-db"],
  ["audit-log-service", "audit-db"],
  ["loyalty-service", "loyalty-db"],
];

// (Service)-[:PUBLISHES_TO]->(Queue)
const publishesTo = [
  ["order-service", "kafka-order-events"],
  ["payment-service", "kafka-payment-events"],
  ["notification-service", "kafka-notification-events"],
  ["audit-log-service", "kafka-audit-events"],
];

// (Service)-[:CONSUMES_FROM]->(Queue)
const consumesFrom = [
  ["notification-service", "kafka-order-events"],
  ["notification-service", "kafka-payment-events"],
  ["email-service", "kafka-notification-events"],
  ["sms-service", "kafka-notification-events"],
  ["webhook-dispatcher", "kafka-notification-events"],
  ["analytics-service", "kafka-order-events"],
  ["analytics-service", "kafka-payment-events"],
  ["analytics-service", "kafka-audit-events"],
];

// (Service)-[:OWNED_BY]->(Team)
const ownedBy = [
  ["api-gateway", "Platform"],
  ["auth-service", "Platform"],
  ["session-service", "Platform"],
  ["user-service", "Platform"],
  ["rate-limiter-service", "Platform"],
  ["feature-flag-service", "Platform"],
  ["config-service", "Platform"],

  ["payment-service", "Payments"],
  ["refund-service", "Payments"],
  ["invoice-service", "Payments"],
  ["tax-service", "Payments"],

  ["order-service", "Fulfillment"],
  ["inventory-service", "Fulfillment"],
  ["shipping-service", "Fulfillment"],

  ["catalog-service", "Growth"],
  ["search-service", "Growth"],
  ["recommendation-service", "Growth"],
  ["cart-service", "Growth"],
  ["review-service", "Growth"],
  ["pricing-service", "Growth"],
  ["promotion-service", "Growth"],
  ["loyalty-service", "Growth"],
  ["reporting-service", "Growth"],
  ["analytics-service", "Growth"],

  ["fraud-detection-service", "Trust & Safety"],
  ["audit-log-service", "Trust & Safety"],

  ["notification-service", "Comms"],
  ["email-service", "Comms"],
  ["sms-service", "Comms"],
  ["webhook-dispatcher", "Comms"],
];

// Static incident history, shown on the Overview and used to pre-fill the
// Incident Impact view. Not modeled as graph nodes -- these are scenarios
// *about* the graph, not part of the architecture itself.
const incidentScenarios = [
  {
    id: "INC-1042",
    title: "Redis Cluster connection pool exhausted",
    target: "redis-cluster",
    targetLabel: "Cache",
    severity: "critical",
    occurredAt: "2026-07-30 10:15",
  },
  {
    id: "INC-1039",
    title: "Payment Service deployment stuck in crash loop",
    target: "payment-service",
    targetLabel: "Service",
    severity: "critical",
    occurredAt: "2026-07-21 14:02",
  },
  {
    id: "INC-1031",
    title: "Kafka order-events topic under-replicated",
    target: "kafka-order-events",
    targetLabel: "Queue",
    severity: "high",
    occurredAt: "2026-07-09 03:47",
  },
  {
    id: "INC-1022",
    title: "Catalog Postgres instance hit connection limit",
    target: "catalog-db",
    targetLabel: "Database",
    severity: "medium",
    occurredAt: "2026-06-28 19:20",
  },
];

module.exports = {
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
  incidentScenarios,
};
