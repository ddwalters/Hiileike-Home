export function mount(root) {
  const controller = new AbortController();
  const { signal } = controller;

  const byId = (id) => root.querySelector("#" + id);
  const icon = (name, className = "") => `<span data-icon="${name}" class="${className}" aria-hidden="true"></span>`;
  const paths = {
    drive: "M5 4h14l3 11v3a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2v-3z M2 15h20 M6 17.5h.2 M9 17.5h.2",
    pulse: "M2 12h5l3-7 4 14 3-7h5",
    shield: "M12 2l8 4v6c0 4.5-3.5 7.5-8 10-4.5-2.5-8-5.5-8-10V6z M8.5 12l2.4 2.4 4.6-5",
    backup: "M3 11a9 9 0 1 1 2 6M3 5v6h6 M12 8v5l3 2",
    wrench: "M21 4a6 6 0 0 1-8 8l-7 8a2 2 0 0 1-3-3l8-7a6 6 0 0 1 8-8l-4 4 3 3z",
    layers: "M12 3l9 5-9 5-9-5z M3 12l9 5 9-5 M3 16l9 5 9-5",
    clock: "M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0 M12 7v5l3 2",
    server: "M3 4h18v7H3z M3 13h18v7H3z M6 7.5h.3 M6 16.5h.3 M11 7.5h6 M11 16.5h6",
    cloud: "M7 18a5 5 0 1 1 1-9.9A6.5 6.5 0 0 1 20.5 11a3.5 3.5 0 0 1-.5 7z",
    game: "M7 7h10a4 4 0 0 1 4 3l1 5a2.2 2.2 0 0 1-3.5 2.3L16 15H8l-2.5 2.3A2.2 2.2 0 0 1 2 15l1-5a4 4 0 0 1 4-3z M7 9v4 M5 11h4 M16 10h.2 M19 12h.2",
    box: "M12 3l8 4.5v9L12 21l-8-4.5v-9z M4 7.5l8 4.5 8-4.5 M12 12v9 M8 5.3l8 4.5",
    back: "M19 12H5 M11 6l-6 6 6 6",
    right: "M9 6l6 6-6 6",
  };

  function renderIcons(container = root) {
    for (const el of container.querySelectorAll("[data-icon]:empty")) {
      const shape = paths[el.dataset.icon];
      if (!shape) continue;
      const canvas = document.createElement("canvas");
      canvas.width = 72;
      canvas.height = 72;
      const ctx = canvas.getContext("2d");
      if (!ctx) continue;
      ctx.scale(3, 3);
      ctx.strokeStyle = getComputedStyle(el).color;
      ctx.lineWidth = 1.65;
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      ctx.stroke(new Path2D(shape));
      el.append(canvas);
    }
  }

  const sections = ["storage", "services", "maintenance"];
  const colors = ["var(--rose)", "var(--amber)", "var(--violet)", "var(--green)"];
  const symbols = { Minecraft: "game", Docker: "box", Other: "cloud", Security: "shield", Backups: "backup", Upkeep: "wrench" };
  const statuses = { healthy: "Healthy", degraded: "Degraded", offline: "Offline", running: "Running" };
  const rangeButtons = root.querySelectorAll("[data-range]");
  let data = { health: null, storage: null, maintenance: null };
  let range = 30;
  let refreshing = false;

  const escape = (value) => String(value ?? "").replace(/[&<>"']/g, (char) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  })[char]);
  const bytes = (value) => {
    if (!Number.isFinite(value)) return "Unavailable";
    if (value >= 1e12) return (value / 1e12).toFixed(2) + " TB";
    if (value >= 1e9) return (value / 1e9).toFixed(1) + " GB";
    return (value / 1e6).toFixed(1) + " MB";
  };
  const date = (value) => Number.isFinite(Date.parse(value)) ? new Date(value).toLocaleString() : "Unavailable";
  const relative = (value) => {
    const minutes = Math.floor((Date.now() - Date.parse(value)) / 60000);
    if (!Number.isFinite(minutes)) return "Unavailable";
    if (minutes < 1) return "Just now";
    if (minutes < 60) return minutes + "m ago";
    if (minutes < 1440) return Math.floor(minutes / 60) + "h ago";
    return Math.floor(minutes / 1440) + "d ago";
  };
  const updated = (snapshot, minutes) => {
    if (!snapshot) return "Readings unavailable";
    return (isStale(snapshot, minutes) ? "Stale reading · " : "Updated ") + date(snapshot.collectedAt);
  };
  const isStale = (snapshot, minutes) => !snapshot || Date.now() - Date.parse(snapshot.collectedAt) > minutes * 60000;
  const empty = (text) => `<p class="empty-state">${escape(text)}</p>`;
  const swatch = (color) => `<span class="swatch" style="--swatch:${color}" aria-hidden="true"></span>`;
  const chevron = '<span class="chevron" aria-hidden="true"></span>';
  const statusBadge = (state, label) => {
    const className = ["offline", "degraded", "healthy"].includes(state) ? state : "neutral";
    return `<span class="status ${className}">${escape(label)}</span>`;
  };

  function replaceRows(container, markup) {
    const open = new Set([...container.querySelectorAll("details[open]")].map((details) => details.dataset.key));
    const focused = document.activeElement?.closest("summary");
    const focusKey = container.contains(focused) ? focused.parentElement.dataset.key : null;
    container.innerHTML = markup;
    for (const details of container.querySelectorAll("details")) {
      details.open = open.has(details.dataset.key);
      if (focusKey === details.dataset.key) details.querySelector("summary").focus({ preventScroll: true });
    }
    renderIcons(container);
  }

  function renderStorage() {
    const storage = data.storage;
    byId("storage-timestamp").textContent = "mergerfs · /mnt/storage · " + updated(storage, 420);
    byId("summary-used").textContent = storage ? bytes(storage.used) : "—";
    byId("summary-total").textContent = storage ? "/ " + bytes(storage.total) : "";
    byId("summary-free").textContent = storage ? bytes(storage.free) + " available" : "Storage readings unavailable";
    const donut = byId("donut");
    if (!storage) {
      donut.style.removeProperty("--segments");
      donut.setAttribute("aria-label", "Storage readings unavailable");
      byId("donut-percent").textContent = "—";
      byId("capacity-legend").innerHTML = "";
      byId("storage-breakdown").innerHTML = empty("Waiting for the storage scan.");
      drawHistory();
      return;
    }

    const groups = storage.groups.map((group, index) => ({ ...group, color: colors[index % colors.length] }));
    const attributed = groups.reduce((sum, group) => sum + group.bytes, 0);
    const legend = [
      ...groups,
      { name: "Other used space", bytes: Math.max(storage.used - attributed, 0), color: "#8895a8" },
      { name: "Free to use", bytes: storage.free, color: "var(--cyan)" },
      { name: "Filesystem reserve", bytes: storage.reserve, color: "#465368" },
    ];
    const percent = storage.total > 0 ? Math.round(100 * storage.used / storage.total) : 0;
    byId("donut-percent").textContent = percent + "%";
    donut.setAttribute("aria-label", `${percent}% used, ${bytes(storage.free)} available, ${bytes(storage.reserve)} reserved`);
    let start = 0;
    const segments = legend.map((group) => {
      const end = storage.total ? Math.min(100, start + 100 * group.bytes / storage.total) : 0;
      const segment = `${group.color} ${start}% ${end}%`;
      start = end;
      return segment;
    });
    donut.style.setProperty("--segments", `conic-gradient(${segments.join(",")})`);
    byId("capacity-legend").innerHTML = legend.map((group) => `<li>${swatch(group.color)}<span class="legend-name">${escape(group.name)}</span><strong>${bytes(group.bytes)}</strong></li>`).join("");
    replaceRows(byId("storage-breakdown"), groups.map((group, index) => {
      const children = group.children.map((library, childIndex) => {
        if (!library.titles) {
          return `<div class="library-row breakdown-leaf"><span>${escape(library.name)}</span><span class="bytes">${bytes(library.bytes)}</span></div>`;
        }
        const top = library.titles[0]?.bytes ?? 1;
        const titles = library.titles.map((title) => `<li><span class="title-name">${escape(title.name)}
          <span class="meter" aria-hidden="true"><i style="--fill:${100 * title.bytes / top}%;--meter:${group.color}"></i></span></span><span>${bytes(title.bytes)}</span></li>`).join("");
        return `<details class="library-row" data-key="library-${index}-${childIndex}">
          <summary><span>${escape(library.name)}</span><span class="bytes">${bytes(library.bytes)}</span>${chevron}</summary>
          <p class="library-note">${library.titles.length} of ${escape(library.count)} titles, largest first</p><ol class="title-list">${titles}</ol></details>`;
      }).join("");
      return `<details class="breakdown-row" data-key="storage-${index}">
        <summary class="breakdown-summary">${swatch(group.color)}<span class="breakdown-name"><strong>${escape(group.name)}</strong></span><span class="bytes">${bytes(group.bytes)}</span>${chevron}</summary>
        <div class="storage-expand">${children}</div></details>`;
    }).join("") + (storage.scanErrors ? empty("Some entries were unreadable. Unattributed space is included in Other used space.") : ""));
    drawHistory();
  }

  function drawHistory() {
    const canvas = byId("history-chart");
    const note = byId("history-note");
    const cutoff = Date.now() - range * 86400000;
    const points = (data.health?.poolHistory ?? data.storage?.history ?? []).filter((point) => Date.parse(point.at) >= cutoff);
    canvas.hidden = points.length < 2;
    if (canvas.hidden) {
      note.textContent = "The trend appears after two readings. Storage is sampled every 30 minutes.";
      return;
    }
    const start = Date.parse(points[0].at), end = Date.parse(points.at(-1).at);
    const minutes = Math.max(1, Math.round((end - start) / 60000));
    const duration = minutes < 60 ? `${minutes} min` : minutes < 1440 ? `${Math.round(minutes / 60)} hr` : `${Math.round(minutes / 1440)} days`;
    const change = Math.abs(points.at(-1).used - points[0].used);
    note.textContent = `${points.length} readings · ${duration} recorded${change < 1e9 ? " · less than 1 GB change" : ""}`;
    if (!canvas.clientWidth) return;
    const width = canvas.clientWidth, height = canvas.clientHeight;
    const scale = window.devicePixelRatio || 1;
    canvas.width = Math.round(width * scale);
    canvas.height = Math.round(height * scale);
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.scale(scale, scale);
    const used = points.map((point) => point.used / 1e12);
    const min = Math.min(...used), max = Math.max(...used);
    const pad = Math.max((max - min) * .15, .005);
    const x1 = 55, x2 = width - 10, y1 = 12, y2 = height - 25;
    const coordinates = points.map((point, index) => [
      x1 + (x2 - x1) * (Date.parse(point.at) - start) / Math.max(end - start, 1),
      y2 - (y2 - y1) * (used[index] - min + pad) / (max - min + 2 * pad),
    ]);
    ctx.font = "11px system-ui";
    ctx.textBaseline = "middle";
    for (let index = 0; index <= 2; index++) {
      const y = y1 + (y2 - y1) * index / 2;
      ctx.beginPath();
      ctx.strokeStyle = "#303946";
      ctx.moveTo(x1, y);
      ctx.lineTo(x2, y);
      ctx.stroke();
      ctx.fillStyle = "#a0aabb";
      ctx.fillText(`${(max + pad - (max - min + 2 * pad) * index / 2).toFixed(max - min < .1 ? 3 : 2)} TB`, 0, y);
    }
    ctx.beginPath();
    for (const [index, [x, y]] of coordinates.entries()) {
      if (index === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.strokeStyle = "#ed8992";
    ctx.lineWidth = 2;
    ctx.lineJoin = "round";
    ctx.stroke();
    ctx.fillStyle = "#ed8992";
    for (const [x, y] of [coordinates[0], coordinates.at(-1)]) {
      ctx.beginPath();
      ctx.arc(x, y, 2.5, 0, 2 * Math.PI);
      ctx.fill();
    }
    ctx.fillStyle = "#a0aabb";
    const labelOptions = minutes < 1440 ? { hour: "numeric", minute: "2-digit" } : { month: "short", day: "numeric" };
    ctx.fillText(new Date(start).toLocaleString(undefined, labelOptions), x1, height - 9);
    ctx.textAlign = "right";
    ctx.fillText(new Date(end).toLocaleString(undefined, labelOptions), x2, height - 9);
    canvas.setAttribute("aria-label", `Storage used from ${used[0].toFixed(2)} to ${used.at(-1).toFixed(2)} terabytes`);
  }

  function reportRow(key, name, meta, symbol, state, label, detail) {
    return `<details data-key="${escape(key)}">
      <summary class="report-row">${icon(symbol, "panel-icon")}<span class="row-title"><strong>${escape(name)}</strong><small>${escape(meta)}</small></span>${statusBadge(state, label)}${chevron}</summary>
      <div class="report-detail">${detail}</div></details>`;
  }

  const activeFilters = { service: "All", notice: "All" };

  function renderReports(kind, rows) {
    const toolbar = byId(kind + "-filters");
    const categories = ["All", ...new Set(rows.map((row) => row.category))];
    if (!categories.includes(activeFilters[kind])) activeFilters[kind] = "All";
    const selected = activeFilters[kind];
    if ([...toolbar.children].map((button) => button.dataset.category).join() !== categories.join()) {
      toolbar.innerHTML = categories.map((name) => `<button type="button" data-category="${escape(name)}">${escape(name)}</button>`).join("");
    }
    for (const button of toolbar.children) button.setAttribute("aria-pressed", String(button.dataset.category === selected));
    const filtered = rows.filter((row) => selected === "All" || row.category === selected);
    const list = byId(kind + "-list");
    const markup = filtered.map((row) => {
      if (kind === "notice") {
        const label = row.state === "offline" ? "High" : "Review";
        return reportRow(row.name, row.name, row.category, symbols[row.category], row.state, label,
          `<h3>Details</h3><p>${escape(row.detail)}</p><h3>Next step</h3><p>${escape(row.action)}</p>`);
      }
      const metrics = Object.entries(row.metrics).map(([key, value]) => {
        const shown = /^(Started|Latest world backup file|World level data modified)$/.test(key) ? date(value) : value;
        return `<div><dt>${escape(key)}</dt><dd>${escape(shown)}</dd></div>`;
      }).join("");
      const changes = [...row.changes].reverse().map((change) =>
        `<p>${escape(date(change.at))} · ${escape(statuses[change.state])} · ${escape(change.restarts)} restarts</p>`).join("");
      return reportRow(row.id, row.name, row.category, symbols[row.category], row.state, statuses[row.state] ?? "Unknown",
        `<dl>${metrics}</dl><h3>Observed changes</h3>${changes || "<p>No state or restart changes recorded.</p>"}`);
    }).join("");
    const fallback = kind === "service" ? (data.health ? "No services found." : "Service readings unavailable.")
      : (data.maintenance ? "No open notices." : "Maintenance readings unavailable.");
    replaceRows(list, markup || empty(fallback));
  }

  function hostMetric(label, value, percent, color) {
    const meter = Number.isFinite(percent) ? `<div class="meter" aria-hidden="true"><i style="--fill:${Math.min(100, Math.max(0, percent))}%;--meter:${color}"></i></div>` : "";
    return `<div><span>${escape(label)}</span><strong>${escape(value)}</strong>${meter}</div>`;
  }

  function driveRow(name, subtitle, state, value) {
    return `<div><span><strong>${escape(name)}</strong><small>${escape(subtitle)}</small></span>${statusBadge(state, value)}</div>`;
  }

  const services = () => data.health?.services ?? [];
  function serviceNotice(row) {
    const latest = row.changes.at(-1);
    const recent = row.changes.find((change) => Date.now() - Date.parse(change.at) < 1800000);
    const isCrashLoop = recent && latest.restarts - recent.restarts >= 2;
    if (!["offline", "degraded"].includes(row.state) && !isCrashLoop) return [];

    return [{
      name: row.name + " · " + (isCrashLoop ? "Repeated restarts" : statuses[row.state]),
      category: "Upkeep", state: row.state === "offline" ? "offline" : "degraded",
      detail: `State: ${row.metrics["Container state"] ?? row.metrics["Unit state"]}. Restart count: ${row.metrics["Restart count"]}.`,
      action: "Review the service report and check the recent service logs.",
    }];
  }

  function notices() {
    return [...(data.maintenance?.notices ?? []), ...services().flatMap(serviceNotice)];
  }

  function renderHealth() {
    const health = data.health;
    const rows = services();
    const offline = rows.filter((row) => row.state === "offline").length;
    const degraded = rows.filter((row) => row.state === "degraded").length;
    byId("summary-services").textContent = health ? `${rows.length - offline} / ${rows.length}` : "—";
    byId("summary-service-issues").textContent = health ? `${degraded} degraded · ${offline} offline` : "Service readings unavailable";
    byId("health-timestamp").textContent = updated(health, 5);
    const host = health?.host;
    byId("host-metrics").innerHTML = host ? [
      hostMetric("CPU load", host.cpu == null ? "Unavailable" : host.cpu + "%", host.cpu, "var(--cyan)"),
      hostMetric("RAM used", `${bytes(host.memUsed)} / ${bytes(host.memTotal)}`, 100 * host.memUsed / host.memTotal, "var(--violet)"),
      hostMetric("CPU temperature", host.temperature == null ? "Unavailable" : host.temperature + "°C"),
      hostMetric("Host uptime", `${Math.floor(host.uptime / 86400)}d ${Math.floor(host.uptime / 3600) % 24}h`),
    ].join("") : empty("Waiting for host readings.");
    renderReports("service", rows);
  }

  function renderMaintenance() {
    const maintenance = data.maintenance;
    const alerts = notices();
    const security = alerts.filter((notice) => notice.category === "Security").length;
    byId("summary-maintenance").textContent = maintenance || alerts.length ? alerts.length : "—";
    byId("summary-security").textContent = maintenance ? `${security} security notices` : "Maintenance check unavailable";
    const backup = maintenance?.backups;
    const covered = backup?.coverage?.lore && backup?.coverage?.planner;
    byId("summary-backup").textContent = backup?.lastBackup ? relative(backup.lastBackup) : "—";
    byId("summary-backup-note").textContent = covered ? "Lore and Planner present" : "Coverage unverified";
    byId("backup-list").innerHTML = backup ? [
      driveRow("Latest completed backup", date(backup.lastBackup), covered ? "healthy" : "degraded", covered ? "Archive listed" : "Unverified"),
      driveRow("Last verified restore", date(backup.lastRestore), backup.lastRestore ? "healthy" : "degraded", backup.lastRestore ? "Recorded" : "Unrecorded"),
      driveRow("Next scheduled backup", backup.nextBackup || "Unavailable", "neutral", backup.nextBackup ? "Scheduled" : "Unknown"),
    ].join("") : empty("Backup readings unavailable.");
    const driveReadings = maintenance?.drives;
    if (driveReadings?.snapraidLogAt) {
      const parity = driveReadings.snapraidPassed === true ? "Last sync and scrub passed"
        : driveReadings.snapraidPassed === false ? "SnapRAID reported an error" : "Latest SnapRAID log";
      byId("drive-note").textContent = parity + " · " + date(driveReadings.snapraidLogAt);
    } else {
      byId("drive-note").textContent = "SnapRAID log unavailable";
    }
    byId("drive-list").innerHTML = driveReadings?.devices.length ? driveReadings.devices.map((row) => {
      const details = [];
      if (row.smartAt) {
        const stale = Date.now() - Date.parse(row.smartAt) > 90 * 60000;
        details.push(`${stale ? "Stale SMART sample" : "SMART sampled"} · ${relative(row.smartAt)}`);
        if (row.criticalWarnings?.length) details.push("Critical warning reported");
        else if (Array.isArray(row.criticalWarnings)) details.push("No NVMe critical warnings");
        if (row.pendingSectors != null) details.push(`${row.pendingSectors} pending sectors`);
        if (row.uncorrectableSectors != null) details.push(`${row.uncorrectableSectors} uncorrectable sectors`);
      } else {
        details.push("No SMART sample available");
      }
      const attention = row.criticalWarnings?.length || row.pendingSectors || row.uncorrectableSectors;
      return driveRow(row.name, details.join(" · "), attention ? "degraded" : "neutral", row.temperature == null ? "Unavailable" : row.temperature + "°C");
    }).join("")
      : empty("No readable host drive measurements.");
    renderReports("notice", alerts);
  }

  function route() {
    const [page, requestedSection, anchor] = location.hash.slice(1).split("/");
    const section = page === "analytics" && sections.includes(requestedSection) ? requestedSection : "storage";
    for (const id of sections) byId(id).hidden = id !== section;
    for (const link of root.querySelectorAll("[data-section-link]")) {
      if (link.dataset.sectionLink === section) link.setAttribute("aria-current", "page");
      else link.removeAttribute("aria-current");
    }
    const backups = byId("backups");
    const showBackups = section === "maintenance" && anchor === "backups";
    backups.classList.toggle("is-target", showBackups);
    if (showBackups) {
      backups.focus({ preventScroll: true });
      backups.scrollIntoView({ block: "nearest" });
    } else {
      window.scrollTo(0, 0);
    }
    if (section === "storage") drawHistory();
  }

  async function refresh() {
    if (refreshing || document.hidden) return;
    refreshing = true;
    const status = byId("analytics-status");
    try {
      const response = await fetch("/analytics/snapshot", { cache: "no-store", signal, redirect: "error" });
      if (response.status === 401 || response.status === 403) {
        data = { health: null, storage: null, maintenance: null };
        renderStorage();
        renderHealth();
        renderMaintenance();
        status.textContent = "Analytics access expired.";
        return;
      }
      if (!response.ok) throw new Error("Snapshot request failed");
      const next = await response.json();
      if (next.localPreview) {
        status.textContent = "Local preview · No homelab readings configured.";
        return;
      }

      const changed = (name) => data[name]?.collectedAt !== next[name]?.collectedAt;
      const storageChanged = changed("storage"), healthChanged = changed("health"), maintenanceChanged = changed("maintenance");
      data = next;
      if (storageChanged) renderStorage();
      if (healthChanged) {
        renderHealth();
        drawHistory();
      }
      if (healthChanged || maintenanceChanged) renderMaintenance();
      byId("storage-timestamp").textContent = "mergerfs · /mnt/storage · " + updated(data.storage, 420);
      byId("health-timestamp").textContent = updated(data.health, 5);
      const aptTimestamp = data.maintenance?.aptIndexAt ? " · APT index " + date(data.maintenance.aptIndexAt) : "";
      byId("maintenance-timestamp").textContent = updated(data.maintenance, 130) + aptTimestamp;
      const delayed = [["Host", data.health, 5], ["Maintenance", data.maintenance, 130], ["Storage", data.storage, 420]]
        .filter(([, snapshot, minutes]) => isStale(snapshot, minutes)).map(([name]) => name);
      status.textContent = delayed.length ? delayed.join(" · ") + " readings overdue or unavailable" : "Host 2 min · Maintenance 1 h · Storage 6 h";
    } catch {
      if (!signal.aborted) status.textContent = "Couldn’t refresh readings. Check timestamps.";
    } finally {
      refreshing = false;
    }
  }

  for (const kind of ["service", "notice"]) {
    byId(kind + "-filters").addEventListener("click", (event) => {
      const button = event.target.closest("[data-category]");
      if (!button) return;
      activeFilters[kind] = button.dataset.category;
      renderReports(kind, kind === "service" ? services() : notices());
    }, { signal });
  }
  for (const button of rangeButtons) {
    button.addEventListener("click", () => {
      range = Number(button.dataset.range);
      for (const option of rangeButtons) option.setAttribute("aria-pressed", String(option === button));
      drawHistory();
    }, { signal });
  }
  root.addEventListener("click", (event) => {
    const link = event.target.closest('a[href^="/analytics#"]');
    if (!link || event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;

    event.preventDefault();
    if (location.hash === link.hash) route();
    else location.hash = link.hash;
  }, { signal });
  window.addEventListener("hashchange", route, { signal });
  document.addEventListener("visibilitychange", refresh, { signal });
  const observer = new ResizeObserver(drawHistory);
  observer.observe(byId("history-chart"));
  const timer = setInterval(refresh, 60000);
  renderIcons();
  renderStorage();
  renderHealth();
  renderMaintenance();
  route();
  refresh();

  return {
    dispose() {
      controller.abort();
      observer.disconnect();
      clearInterval(timer);
    },
  };
}
