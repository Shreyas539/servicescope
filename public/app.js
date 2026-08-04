/* ServiceScope frontend -- vanilla JS, vis-network for graph rendering. */

const API = "/api";
const viewRoot = document.getElementById("view-root");
const viewTitle = document.getElementById("view-title");
const viewSubtitle = document.getElementById("view-subtitle");
const drawer = document.getElementById("drawer");
const drawerBody = document.getElementById("drawer-body");

const VIEW_META = {
  overview: {
    title: "Overview",
    subtitle:
      "Understand your microservice architecture — and what breaks before it does.",
  },
  impact: {
    title: "Incident impact",
    subtitle:
      "Pick anything — a service, database, cache or queue — and see what breaks if it goes down.",
  },
  explorer: {
    title: "Dependency explorer",
    subtitle: "What does this service actually depend on, at any depth?",
  },
  path: {
    title: "Path finder",
    subtitle: "Trace the shortest call chain between two services.",
  },
  teams: {
    title: "Team view",
    subtitle: "Who owns what, and who to page when it breaks.",
  },
  infra: {
    title: "Infrastructure",
    subtitle:
      "Every database, cache and queue, and everything that leans on it.",
  },
  cycles: {
    title: "Circular dependencies",
    subtitle:
      "Services that call each other in a loop — a deploy-order and outage-cascade risk.",
  },
};

const TYPE_COLOR = {
  Service: "#4ea1ff",
  Database: "#ffc145",
  Cache: "#ff8a3d",
  Queue: "#b980f0",
};

let network = null;

async function api(path) {
  const res = await fetch(`${API}${path}`);
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error || `Request failed (${res.status})`);
  return body;
}

// Helper to fetch and cache sorted services list
async function getSortedServices() {
  const graph = await api("/graph");
  return graph.nodes
    .filter((n) => n.type === "Service")
    .sort((a, b) => a.id.localeCompare(b.id));
}

// Helper to fetch all nodes (Services + Infra) sorted
async function getAllSortedNodes() {
  const graph = await api("/graph");
  return graph.nodes.sort((a, b) => a.id.localeCompare(b.id));
}

// ---------------------------------------------------------------------
async function boot() {
  wireNav();
  wireSearch();
  wireDrawer();
  await refreshHealthAndStats();
  renderView("overview");
}

async function refreshHealthAndStats() {
  const statusEl = document.getElementById("conn-status");
  const statsEl = document.getElementById("rail-stats");
  try {
    const health = await api("/health");
    statusEl.textContent = health.ok
      ? "Connected to CognoDB"
      : "CognoDB unreachable";
    statusEl.className = "rail-status " + (health.ok ? "ok" : "down");
  } catch {
    statusEl.textContent = "CognoDB unreachable";
    statusEl.className = "rail-status down";
  }
  try {
    const stats = await api("/stats");
    statsEl.innerHTML = `
      <div class="stat-box"><div class="num">${stats.services}</div><div class="label">Services</div></div>
      <div class="stat-box"><div class="num">${stats.infra}</div><div class="label">Infra nodes</div></div>
      <div class="stat-box"><div class="num">${stats.callEdges}</div><div class="label">Call edges</div></div>
      <div class="stat-box"><div class="num">${stats.teams}</div><div class="label">Teams</div></div>
    `;
    window.__stats = stats;
  } catch {
    statsEl.innerHTML = `<div class="stat-box" style="grid-column:span 2">No data yet</div>`;
  }
}

function wireNav() {
  document.querySelectorAll(".nav-item").forEach((btn) => {
    btn.addEventListener("click", () => renderView(btn.dataset.view));
  });
}
function setActiveNav(view) {
  document
    .querySelectorAll(".nav-item")
    .forEach((b) => b.classList.toggle("is-active", b.dataset.view === view));
}

// ---------------------------------------------------------------------
function wireSearch() {
  const input = document.getElementById("global-search");
  const results = document.getElementById("global-search-results");
  let debounce;
  input.addEventListener("input", () => {
    clearTimeout(debounce);
    const q = input.value.trim();
    if (!q) {
      results.hidden = true;
      return;
    }
    debounce = setTimeout(async () => {
      try {
        const rows = await api(`/nodes/search?q=${encodeURIComponent(q)}`);
        results.innerHTML = rows.length
          ? rows
              .map(
                (r) =>
                  `<div class="search-result" data-name="${r.name}"><span class="name">${r.name}</span><span class="type">${r.type}</span></div>`
              )
              .join("")
          : `<div class="search-result">No matches</div>`;
        results.hidden = false;
      } catch (err) {
        results.innerHTML = `<div class="search-result">${err.message}</div>`;
        results.hidden = false;
      }
    }, 220);
  });
  results.addEventListener("click", (e) => {
    const row = e.target.closest(".search-result[data-name]");
    if (!row) return;
    input.value = "";
    results.hidden = true;
    openNodeDrawer(row.dataset.name);
  });
  document.addEventListener("click", (e) => {
    if (!e.target.closest(".rail-search")) results.hidden = true;
  });
}

function wireDrawer() {
  document
    .getElementById("drawer-close")
    .addEventListener("click", closeDrawer);
}
function closeDrawer() {
  drawer.hidden = true;
}

// ---------------------------------------------------------------------
function renderView(view) {
  setActiveNav(view);
  const meta = VIEW_META[view];
  viewTitle.textContent = meta.title;
  viewSubtitle.textContent = meta.subtitle;
  closeDrawer();
  if (view === "overview") return renderOverview();
  if (view === "impact") return renderImpactView();
  if (view === "explorer") return renderExplorerView();
  if (view === "path") return renderPathView();
  if (view === "teams") return renderTeamsView();
  if (view === "infra") return renderInfraView();
  if (view === "cycles") return renderCyclesView();
}

function loading(msg = "Loading") {
  viewRoot.innerHTML = `<div class="loading-state">${msg}<span class="dots"></span></div>`;
}
function errorState(msg) {
  viewRoot.innerHTML = `<div class="card"><div class="error-state">${msg}</div></div>`;
}

// ---------------------------------------------------------------------
// Overview
// ---------------------------------------------------------------------
async function renderOverview() {
  loading("Pulling architecture stats from CognoDB");
  try {
    const stats = window.__stats || (await api("/stats"));
    const incidents = stats.incidents || [];
    const central = stats.mostCalled || [];

    viewRoot.innerHTML = `
      <div class="grid-2">
        <div class="card">
          <h2>Incident history</h2>
          ${
            incidents.length
              ? incidents
                  .map(
                    (i) => `
              <div class="incident-row" data-target="${i.target}">
                <span class="pill severity-${i.severity}">${i.severity}</span>
                <span class="incident-title">${i.title}</span>
                <span class="incident-meta">${i.occurredAt}</span>
              </div>`
                  )
                  .join("")
              : `<div class="empty-state">No incidents on record.</div>`
          }
          <p class="muted" style="margin-top:12px">Click an incident to run its impact analysis.</p>
        </div>
        <div class="card">
          <h2>Most-called services</h2>
          ${
            central.length
              ? `<table class="central-table">
                  <thead><tr><th>Service</th><th style="text-align:right">Callers</th></tr></thead>
                  <tbody>${central
                    .map(
                      (c) =>
                        `<tr><td class="name" data-node="${c.name}">${c.name}</td><td class="num">${c.callers}</td></tr>`
                    )
                    .join("")}</tbody>
                </table>`
              : `<div class="empty-state">No data yet.</div>`
          }
        </div>
      </div>
    `;
    viewRoot
      .querySelectorAll("[data-node]")
      .forEach((el) =>
        el.addEventListener("click", () => openNodeDrawer(el.dataset.node))
      );
    viewRoot.querySelectorAll("[data-target]").forEach((el) =>
      el.addEventListener("click", () => {
        renderView("impact");
        setTimeout(() => runImpactAnalysis(el.dataset.target), 0);
      })
    );
  } catch (err) {
    errorState(err.message);
  }
}

// ---------------------------------------------------------------------
// Incident impact (Updated to list all components in a select box)
// ---------------------------------------------------------------------
async function renderImpactView(preset) {
  viewRoot.innerHTML = `
    <div class="control-row">
      <div class="control">
        <label for="impact-select">Failing component</label>
        <select id="impact-select"><option value="">Loading components…</option></select>
      </div>
      <div class="control">
        <label for="impact-hops">Max hops</label>
        <select id="impact-hops">
          <option value="3">3</option>
          <option value="6" selected>6</option>
          <option value="8">8</option>
        </select>
      </div>
      <button class="btn" id="impact-run">Run impact analysis</button>
    </div>
    <div id="impact-result"></div>
  `;
  const select = document.getElementById("impact-select");
  try {
    const nodes = await getAllSortedNodes();
    select.innerHTML = nodes
      .map((n) => `<option value="${n.id}">${n.id} (${n.type})</option>`)
      .join("");
    if (preset) select.value = preset;
  } catch {
    select.innerHTML = `<option value="">Couldn't load components</option>`;
  }
  document
    .getElementById("impact-run")
    .addEventListener("click", () => runImpactAnalysis());
  if (select.value) runImpactAnalysis();
}

async function runImpactAnalysis(presetName) {
  const select = document.getElementById("impact-select");
  if (presetName && select) select.value = presetName;
  const name = presetName || select?.value;
  const maxHops = document.getElementById("impact-hops")?.value || 6;
  const resultEl = document.getElementById("impact-result");
  if (!name || !resultEl) return;
  resultEl.innerHTML = `<div class="loading-state">Tracing blast radius<span class="dots"></span></div>`;
  try {
    const data = await api(
      `/impact/${encodeURIComponent(name)}?maxHops=${maxHops}`
    );
    resultEl.innerHTML = `
      <div class="metric-strip">
        <div class="metric-box"><div class="num">${
          data.affected.length
        }</div><div class="label">Services affected</div></div>
        <div class="metric-box"><div class="num">${
          data.publicApisImpacted.length
        }</div><div class="label">Public APIs down</div></div>
        <div class="metric-box"><div class="num">${
          data.infraImplicated.length
        }</div><div class="label">Infra implicated</div></div>
        <div class="metric-box"><div class="num">${
          data.teamsToNotify.length
        }</div><div class="label">Teams to notify</div></div>
      </div>
      <div class="card">
        <h2>Blast radius from ${data.target}</h2>
        <div class="graph-wrap">
          <div class="shockwave"><span></span><span></span><span></span></div>
          <div id="network-canvas"></div>
        </div>
        <div class="legend">
          <span><span class="dot" style="background:var(--accent-critical)"></span>Epicenter</span>
          <span><span class="dot" style="background:var(--accent-degraded)"></span>1–2 hops</span>
          <span><span class="dot" style="background:var(--accent-info)"></span>3–4 hops</span>
          <span><span class="dot" style="background:var(--accent-healthy)"></span>5+ hops</span>
        </div>
      </div>
      <div class="grid-2" style="margin-top:16px">
        <div class="card">
          <h2>Teams to notify</h2>
          ${
            data.teamsToNotify.length
              ? data.teamsToNotify
                  .map(
                    (t) =>
                      `<div class="dep-row"><span class="name">${t.name}</span><span class="rel">${t.channel}</span></div>`
                  )
                  .join("")
              : `<div class="muted" style="font-size:12.5px">No owning teams found among affected services.</div>`
          }
        </div>
        <div class="card">
          <h2>Infrastructure implicated</h2>
          ${
            data.infraImplicated.length
              ? data.infraImplicated
                  .map(
                    (i) =>
                      `<div class="dep-row"><span class="name" data-node="${i.name}">${i.name}</span><span class="rel">${i.type}</span></div>`
                  )
                  .join("")
              : `<div class="muted" style="font-size:12.5px">None.</div>`
          }
        </div>
      </div>
    `;
    resultEl
      .querySelectorAll("[data-node]")
      .forEach((el) =>
        el.addEventListener("click", () => openNodeDrawer(el.dataset.node))
      );
    drawImpactGraph(data);
  } catch (err) {
    resultEl.innerHTML = `<div class="card"><div class="error-state">${err.message}</div></div>`;
  }
}

function hopColor(hops) {
  if (hops === 0) return "#ff3b30";
  if (hops <= 2) return "#ffc145";
  if (hops <= 4) return "#4ea1ff";
  return "#2fd675";
}

function drawImpactGraph(data) {
  const nodeMap = new Map();
  nodeMap.set(data.target, { id: data.target, hops: 0, isEpicenter: true });
  data.affected.forEach((n) =>
    nodeMap.set(n.name, { id: n.name, hops: n.hops, isEpicenter: false })
  );
  const nodes = new vis.DataSet(
    [...nodeMap.values()].map((n) => ({
      id: n.id,
      label: n.id,
      color: {
        background: hopColor(n.hops),
        border: n.isEpicenter ? "#ffffff" : "transparent",
      },
      font: { color: "#edeff3", face: "JetBrains Mono", size: 12 },
      shape: "dot",
      size: n.isEpicenter ? 22 : 12,
      borderWidth: n.isEpicenter ? 3 : 0,
    }))
  );
  const edges = new vis.DataSet(
    data.edges.map((e) => ({
      from: e.from,
      to: e.to,
      color: { color: "#2c3648" },
      arrows: "to",
    }))
  );
  mountNetwork(nodes, edges);
}

// ---------------------------------------------------------------------
// Dependency explorer (Updated with select dropdown)
// ---------------------------------------------------------------------
async function renderExplorerView() {
  viewRoot.innerHTML = `
    <div class="control-row">
      <div class="control">
        <label for="explorer-select">Service</label>
        <select id="explorer-select"><option value="">Loading services…</option></select>
      </div>
      <button class="btn secondary" id="explorer-run">Explore dependencies</button>
    </div>
    <div id="explorer-result"></div>
  `;

  const select = document.getElementById("explorer-select");
  try {
    const services = await getSortedServices();
    select.innerHTML = services
      .map((s) => `<option value="${s.id}">${s.id}</option>`)
      .join("");
  } catch {
    select.innerHTML = `<option value="">Couldn't load services</option>`;
  }

  document
    .getElementById("explorer-run")
    .addEventListener("click", () => runExplorer());

  if (select.value) runExplorer();
}

async function runExplorer() {
  const select = document.getElementById("explorer-select");
  const name = select?.value;
  const resultEl = document.getElementById("explorer-result");
  if (!name || !resultEl) return;

  resultEl.innerHTML = `<div class="loading-state">Walking the dependency graph<span class="dots"></span></div>`;
  try {
    const data = await api(
      `/dependency-explorer/${encodeURIComponent(name)}?maxHops=6`
    );
    resultEl.innerHTML = `
      <div class="card">
        <h2>${data.dependencies.length} things ${data.origin} depends on</h2>
        <div class="graph-wrap">
          <div id="network-canvas"></div>
        </div>
        <div class="legend">
          <span><span class="dot" style="background:#4ea1ff"></span>Service</span>
          <span><span class="dot" style="background:#ffc145"></span>Database</span>
          <span><span class="dot" style="background:#ff8a3d"></span>Cache</span>
          <span><span class="dot" style="background:#b980f0"></span>Queue</span>
        </div>
      </div>
    `;
    const nodeMap = new Map();
    nodeMap.set(data.origin, {
      id: data.origin,
      type: "Service",
      isOrigin: true,
    });
    data.dependencies.forEach((d) =>
      nodeMap.set(d.name, { id: d.name, type: d.type, isOrigin: false })
    );
    const nodes = new vis.DataSet(
      [...nodeMap.values()].map((n) => ({
        id: n.id,
        label: n.id,
        shape: "dot",
        size: n.isOrigin ? 22 : 12,
        borderWidth: n.isOrigin ? 3 : 0,
        color: {
          background: TYPE_COLOR[n.type] || "#8890a0",
          border: n.isOrigin ? "#fff" : "transparent",
        },
        font: { color: "#edeff3", face: "JetBrains Mono", size: 12 },
      }))
    );
    const edges = new vis.DataSet(
      data.edges.map((e) => ({
        from: e.from,
        to: e.to,
        label: e.relType,
        font: { color: "#8890a0", size: 8, face: "JetBrains Mono" },
        color: { color: "#2c3648" },
        arrows: "to",
      }))
    );
    mountNetwork(nodes, edges);
  } catch (err) {
    resultEl.innerHTML = `<div class="card"><div class="error-state">${err.message}</div></div>`;
  }
}

// ---------------------------------------------------------------------
// Path finder (Updated with dual select dropdowns)
// ---------------------------------------------------------------------
async function renderPathView() {
  viewRoot.innerHTML = `
    <div class="control-row">
      <div class="control">
        <label for="path-from">From service</label>
        <select id="path-from"><option value="">Loading services…</option></select>
      </div>
      <div class="control">
        <label for="path-to">To service</label>
        <select id="path-to"><option value="">Loading services…</option></select>
      </div>
      <button class="btn secondary" id="path-run">Find shortest path</button>
    </div>
    <div id="path-result"></div>
  `;

  const fromSelect = document.getElementById("path-from");
  const toSelect = document.getElementById("path-to");

  try {
    const services = await getSortedServices();
    const optionsHtml = services
      .map((s) => `<option value="${s.id}">${s.id}</option>`)
      .join("");

    fromSelect.innerHTML = optionsHtml;
    toSelect.innerHTML = optionsHtml;

    // Default to the second service in the list for "To service"
    if (services.length > 1) {
      toSelect.selectedIndex = 1;
    }
  } catch {
    fromSelect.innerHTML = `<option value="">Couldn't load services</option>`;
    toSelect.innerHTML = `<option value="">Couldn't load services</option>`;
  }

  document.getElementById("path-run").addEventListener("click", runPathFinder);
}

async function runPathFinder() {
  const from = document.getElementById("path-from").value;
  const to = document.getElementById("path-to").value;
  const resultEl = document.getElementById("path-result");
  if (!from || !to) return;

  resultEl.innerHTML = `<div class="loading-state">Searching for a call path<span class="dots"></span></div>`;
  try {
    const data = await api(
      `/path?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`
    );
    resultEl.innerHTML = `
      <div class="card">
        <h2>${data.hops}-hop path from ${data.from} to ${data.to}</h2>
        <div class="graph-wrap" style="height:340px"><div id="network-canvas"></div></div>
      </div>
    `;
    const nodes = new vis.DataSet(
      data.nodes.map((n, i) => ({
        id: n.id,
        label: n.label,
        shape: "dot",
        size: i === 0 || i === data.nodes.length - 1 ? 20 : 13,
        color: {
          background:
            i === 0
              ? "#ff3b30"
              : i === data.nodes.length - 1
              ? "#2fd675"
              : "#4ea1ff",
        },
        font: { color: "#edeff3", face: "JetBrains Mono", size: 12 },
      }))
    );
    const edges = new vis.DataSet(
      data.edges.map((e) => ({
        from: e.from,
        to: e.to,
        color: { color: "#4ea1ff" },
        arrows: "to",
      }))
    );
    mountNetwork(nodes, edges, { hierarchical: true });
  } catch (err) {
    resultEl.innerHTML = `<div class="card"><div class="error-state">${err.message}</div></div>`;
  }
}

// ---------------------------------------------------------------------
// Team view
// ---------------------------------------------------------------------
async function renderTeamsView() {
  viewRoot.innerHTML = `
    <div class="control-row">
      <div class="control">
        <label for="team-select">Team</label>
        <select id="team-select"><option value="">Loading teams…</option></select>
      </div>
      <button class="btn secondary" id="team-run">Show ownership</button>
    </div>
    <div id="team-result"></div>
  `;
  const select = document.getElementById("team-select");
  try {
    const rows = await api("/teams");
    select.innerHTML = rows
      .map(
        (r) =>
          `<option value="${r.name}">${r.name} — owns ${r.serviceCount}</option>`
      )
      .join("");
  } catch {
    select.innerHTML = `<option value="">Couldn't load teams</option>`;
  }
  document.getElementById("team-run").addEventListener("click", runTeamView);
  if (select.value) runTeamView();
}

async function runTeamView() {
  const name = document.getElementById("team-select").value;
  const resultEl = document.getElementById("team-result");
  if (!name) return;
  resultEl.innerHTML = `<div class="loading-state">Loading ownership<span class="dots"></span></div>`;
  try {
    const data = await api(`/team/${encodeURIComponent(name)}`);
    resultEl.innerHTML = `
      <div class="card">
        <h2>${data.team.name} · ${data.team.channel}</h2>
        ${data.services
          .map(
            (s) => `<div class="dep-row">
              <span class="name" data-node="${s.name}"><span class="dot-status ${s.status}"></span> ${s.name}</span>
              <span class="rel">${s.language}</span>
            </div>`
          )
          .join("")}
      </div>
    `;
    resultEl
      .querySelectorAll("[data-node]")
      .forEach((el) =>
        el.addEventListener("click", () => openNodeDrawer(el.dataset.node))
      );
  } catch (err) {
    resultEl.innerHTML = `<div class="card"><div class="error-state">${err.message}</div></div>`;
  }
}

// ---------------------------------------------------------------------
// Infrastructure directory
// ---------------------------------------------------------------------
async function renderInfraView() {
  loading("Loading infrastructure inventory");
  try {
    const graph = await api("/graph");
    const infraNodes = graph.nodes.filter((n) => n.type !== "Service");
    const byType = { Database: [], Cache: [], Queue: [] };
    infraNodes.forEach((n) => byType[n.type] && byType[n.type].push(n));

    viewRoot.innerHTML = Object.entries(byType)
      .map(
        ([type, nodes]) => `
      <div class="card">
        <h2>${type} (${nodes.length})</h2>
        ${nodes
          .map(
            (n) => `<div class="dep-row">
              <span class="name" data-node="${n.id}">${n.id}</span>
              <span class="rel">${n.engine || ""}</span>
            </div>`
          )
          .join("")}
      </div>`
      )
      .join("");
    viewRoot
      .querySelectorAll("[data-node]")
      .forEach((el) =>
        el.addEventListener("click", () => openNodeDrawer(el.dataset.node))
      );
  } catch (err) {
    errorState(err.message);
  }
}

// ---------------------------------------------------------------------
// Circular dependencies
// ---------------------------------------------------------------------
async function renderCyclesView() {
  loading("Scanning the call graph for cycles");
  try {
    const data = await api("/cycles");
    viewRoot.innerHTML = `
      <div class="card">
        <h2>${data.cycles.length} circular dependenc${
      data.cycles.length === 1 ? "y" : "ies"
    } found</h2>
        ${
          data.cycles.length
            ? data.cycles
                .map(
                  (chain) => `
              <div class="cycle-chain">
                ${chain
                  .map(
                    (n, i) =>
                      `${
                        i > 0 ? '<span class="arrow">&rarr;</span>' : ""
                      }<span class="node" data-node="${n}">${n}</span>`
                  )
                  .join("")}
              </div>`
                )
                .join("")
            : `<div class="empty-state">No cycles detected in the current CALLS graph.</div>`
        }
        <p class="muted" style="margin-top:14px">
          A cycle here means these services can't be deployed, restarted, or reasoned about in
          isolation — an outage in any one of them can cascade back around the loop.
        </p>
      </div>
    `;
    viewRoot
      .querySelectorAll("[data-node]")
      .forEach((el) =>
        el.addEventListener("click", () => openNodeDrawer(el.dataset.node))
      );
  } catch (err) {
    errorState(err.message);
  }
}

// ---------------------------------------------------------------------
// vis-network mount helper
// ---------------------------------------------------------------------
function mountNetwork(nodes, edges, opts = {}) {
  const container = document.getElementById("network-canvas");
  if (!container) return;
  if (network) {
    network.destroy();
    network = null;
  }
  const options = {
    nodes: { borderWidth: 0 },
    edges: { smooth: { type: "continuous" }, width: 1 },
    physics: opts.hierarchical
      ? false
      : {
          barnesHut: {
            gravitationalConstant: -4200,
            springLength: 90,
            springConstant: 0.03,
          },
          stabilization: { iterations: 120 },
        },
    layout: opts.hierarchical
      ? {
          hierarchical: {
            direction: "LR",
            sortMethod: "directed",
            levelSeparation: 130,
            nodeSpacing: 60,
          },
        }
      : {},
    interaction: { hover: true, tooltipDelay: 100 },
  };
  network = new vis.Network(container, { nodes, edges }, options);
  network.on("click", (params) => {
    if (params.nodes && params.nodes.length) openNodeDrawer(params.nodes[0]);
  });
}

// ---------------------------------------------------------------------
// Node detail drawer
// ---------------------------------------------------------------------
async function openNodeDrawer(name) {
  drawer.hidden = false;
  drawerBody.innerHTML = `<div class="loading-state">Loading ${name}<span class="dots"></span></div>`;
  try {
    const data = await api(`/node/${encodeURIComponent(name)}`);
    const n = data.node;
    const isService = data.type === "Service";
    drawerBody.innerHTML = `
      <div class="brand-sub" style="margin-bottom:2px">${data.type}${
      n.engine ? " · " + n.engine : ""
    }</div>
      <h2 style="font-family:var(--font-display);font-size:20px;margin:0 0 4px;text-transform:none">${
        n.name
      }</h2>
      ${
        n.description
          ? `<p class="muted" style="margin:0 0 10px">${n.description}</p>`
          : ""
      }
      ${
        isService
          ? `<div class="legend" style="margin-bottom:14px">
              <span><span class="dot-status ${n.status}"></span> ${n.status}</span>
              <span>${n.language}</span>
              <span>v${n.version}</span>
            </div>`
          : ""
      }

      ${
        data.incidents && data.incidents.length
          ? `<div class="card" style="padding:14px 16px;margin-bottom:14px">
              <h2 style="font-size:12.5px">Incident history</h2>
              ${data.incidents
                .map(
                  (i) =>
                    `<div class="dep-row"><span class="name">${i.title}</span><span class="rel">${i.severity}</span></div>`
                )
                .join("")}
              <button class="btn" id="drawer-impact-btn" style="margin-top:8px">Run impact analysis →</button>
            </div>`
          : `<button class="btn secondary" id="drawer-impact-btn" style="margin-bottom:14px">Run impact analysis →</button>`
      }

      ${
        data.teams && data.teams.length
          ? `<div class="card" style="padding:14px 16px;margin-bottom:14px"><h2 style="font-size:12.5px">Owned by</h2>${data.teams
              .map((t) => `<span class="pill">${t}</span>`)
              .join(" ")}</div>`
          : ""
      }

      ${section("Calls", data.calls)}
      ${section("Called by", data.calledBy)}
      ${section("Uses", data.uses)}
      ${section("Publishes to", data.publishesTo)}
      ${section("Consumes from", data.consumesFrom)}
      ${section("Consumers", data.consumers)}
    `;
    drawerBody
      .querySelectorAll("[data-node]")
      .forEach((el) =>
        el.addEventListener("click", () => openNodeDrawer(el.dataset.node))
      );
    const impactBtn = document.getElementById("drawer-impact-btn");
    if (impactBtn) {
      impactBtn.addEventListener("click", () => {
        closeDrawer();
        renderView("impact");
        setTimeout(() => runImpactAnalysis(n.name), 0);
      });
    }
  } catch (err) {
    drawerBody.innerHTML = `<div class="error-state">${err.message}</div>`;
  }
}

function section(title, items) {
  if (!items || !items.length) return "";
  return `
    <div class="card" style="padding:14px 16px;margin-bottom:14px">
      <h2 style="font-size:12.5px">${title} (${items.length})</h2>
      ${items
        .map(
          (i) =>
            `<div class="dep-row"><span class="name" data-node="${i}">${i}</span></div>`
        )
        .join("")}
    </div>
  `;
}

boot();
