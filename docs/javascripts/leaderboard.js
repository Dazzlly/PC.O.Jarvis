(function () {
  "use strict";

  function resolveSupabaseUrl(candidate) {
    var fallback = "https://mtbtgpwzrbostweaanpr.supabase.co";
    if (!candidate || typeof candidate !== "string") return fallback;
    try {
      var parsed = new URL(candidate);
      if (parsed.protocol === "https:" && parsed.hostname) {
        return parsed.origin;
      }
    } catch (_) {
      // Fall back to default HTTPS origin on invalid override.
    }
    return fallback;
  }

  var SUPABASE_URL = resolveSupabaseUrl(window.OPENJARVIS_SUPABASE_URL);
  var SUPABASE_ANON_KEY = window.OPENJARVIS_SUPABASE_ANON_KEY || "";

  var PAGE_SIZE = 50;
  var allRows = [];
  var currentPage = 0;

  var MAX_ENERGY_WH_PER_TOKEN = 0.5;        // legit ≈ 0.001 Wh/tok
  var MAX_FLOPS_PER_TOKEN = 1e15;           // legit ≈ 1e11 /tok
  var MAX_DOLLAR_PER_TOKEN = 25.0 / 1e6;   // hard ceiling: $25/1M output

  function isOutlier(row) {
    var tokens = Number(row.total_tokens) || 0;
    if (tokens <= 0) return false;
    var energy = Number(row.energy_wh_saved) || 0;
    var flops = Number(row.flops_saved) || 0;
    var dollars = Number(row.dollar_savings) || 0;
    return (
      energy / tokens > MAX_ENERGY_WH_PER_TOKEN ||
      flops / tokens > MAX_FLOPS_PER_TOKEN ||
      dollars / tokens > MAX_DOLLAR_PER_TOKEN
    );
  }

  var MIN_TOKENS_FOR_TELEMETRY = 1000;

  function isMissingTelemetry(row) {
    var tokens = Number(row.total_tokens) || 0;
    var energy = Number(row.energy_wh_saved) || 0;
    var flops = Number(row.flops_saved) || 0;
    return tokens > MIN_TOKENS_FOR_TELEMETRY && energy === 0 && flops === 0;
  }

  function fmtLarge(n) {
    if (n >= 1e12) return (n / 1e12).toFixed(1) + "T";
    if (n >= 1e9) return (n / 1e9).toFixed(1) + "B";
    if (n >= 1e6) return (n / 1e6).toFixed(1) + "M";
    if (n >= 1e3) return (n / 1e3).toFixed(1) + "K";
    return n.toLocaleString();
  }

  function totalPages() {
    return Math.max(1, Math.ceil(allRows.length / PAGE_SIZE));
  }

  function renderStatusRow(tbody, message, isError) {
    var tr = document.createElement("tr");
    var td = document.createElement("td");
    td.colSpan = 7;
    td.style.textAlign = "center";
    td.style.padding = "48px";
    if (isError) {
      td.style.color = "var(--md-accent-fg-color)";
    } else {
      td.style.opacity = "0.5";
    }
    td.textContent = message;
    tr.appendChild(td);
    tbody.replaceChildren(tr);
  }

  function makeCell(className, text, title) {
    var td = document.createElement("td");
    if (className) td.className = className;
    if (title) td.title = title;
    td.textContent = text;
    return td;
  }

  function renderPage() {
    var tbody = document.getElementById("leaderboard-body");
    if (!tbody) return;

    var start = currentPage * PAGE_SIZE;
    var end = Math.min(start + PAGE_SIZE, allRows.length);
    var pageRows = allRows.slice(start, end);

    var fragment = document.createDocumentFragment();
    for (var j = 0; j < pageRows.length; j++) {
      var rank = start + j + 1;
      var rankClass = rank <= 3 ? " lb-rank-" + rank : "";
      var medal =
        rank === 1 ? "\uD83E\uDD47" : rank === 2 ? "\uD83E\uDD48" : rank === 3 ? "\uD83E\uDD49" : "";
      var row = pageRows[j];
      var missing = isMissingTelemetry(row);

      var tr = document.createElement("tr");

      var rankTd = document.createElement("td");
      var rankSpan = document.createElement("span");
      rankSpan.className = "lb-rank" + rankClass;
      rankSpan.textContent = String(medal || rank);
      rankTd.appendChild(rankSpan);
      tr.appendChild(rankTd);

      tr.appendChild(makeCell("lb-name", String(row.display_name || "Anonymous")));
      tr.appendChild(makeCell("lb-number", "$" + Number(row.dollar_savings || 0).toFixed(4)));

      if (missing) {
        tr.appendChild(makeCell("lb-number lb-missing", "\u2014", "Energy telemetry missing for this entry"));
        tr.appendChild(makeCell("lb-number lb-missing", "\u2014", "FLOPs telemetry missing for this entry"));
      } else {
        tr.appendChild(makeCell("lb-number", Number(row.energy_wh_saved || 0).toFixed(2)));
        tr.appendChild(makeCell("lb-number", fmtLarge(Number(row.flops_saved || 0))));
      }

      tr.appendChild(makeCell("lb-number", Number(row.total_calls || 0).toLocaleString()));
      tr.appendChild(makeCell("lb-number", Number(row.total_tokens || 0).toLocaleString()));

      fragment.appendChild(tr);
    }
    tbody.replaceChildren(fragment);

    renderPagination();
  }

  function renderPagination() {
    var container = document.getElementById("leaderboard-pagination");
    if (!container) return;

    var pages = totalPages();
    if (pages <= 1) {
      container.replaceChildren();
      return;
    }

    var prevBtn = document.createElement("button");
    prevBtn.type = "button";
    prevBtn.className = "lb-page-btn";
    prevBtn.id = "lb-prev";
    prevBtn.disabled = currentPage === 0;
    prevBtn.textContent = "\u2190 Prev";
    prevBtn.onclick = function () {
      if (currentPage > 0) {
        currentPage--;
        renderPage();
      }
    };

    var info = document.createElement("span");
    info.className = "lb-page-info";
    info.textContent = "Page " + (currentPage + 1) + " of " + pages;

    var nextBtn = document.createElement("button");
    nextBtn.type = "button";
    nextBtn.className = "lb-page-btn";
    nextBtn.id = "lb-next";
    nextBtn.disabled = currentPage >= pages - 1;
    nextBtn.textContent = "Next \u2192";
    nextBtn.onclick = function () {
      if (currentPage < pages - 1) {
        currentPage++;
        renderPage();
      }
    };

    container.replaceChildren(prevBtn, info, nextBtn);
  }

  function loadLeaderboard() {
    var tbody = document.getElementById("leaderboard-body");
    if (!tbody) return;

    if (!SUPABASE_URL || !SUPABASE_ANON_KEY) {
      renderStatusRow(tbody, "Leaderboard not configured yet.", false);
      return;
    }

    fetch(
      SUPABASE_URL +
        "/rest/v1/savings_entries?select=display_name,dollar_savings,energy_wh_saved,flops_saved,total_calls,total_tokens&methodology_version=gte.1&order=dollar_savings.desc&limit=1000",
      {
        headers: {
          apikey: SUPABASE_ANON_KEY,
          Authorization: "Bearer " + SUPABASE_ANON_KEY,
        },
      }
    )
      .then(function (res) {
        if (!res.ok) throw new Error("HTTP " + res.status);
        return res.json();
      })
      .then(function (rows) {
        if (!Array.isArray(rows) || !rows.length) {
          renderStatusRow(tbody, "No entries yet. Be the first to opt in!", false);
          return;
        }

        allRows = rows.filter(function (r) { return !isOutlier(r); });
        currentPage = 0;

        if (!allRows.length) {
          renderStatusRow(tbody, "No valid entries yet. Be the first to opt in!", false);
          renderPagination();
          return;
        }

        var totalMembers = allRows.length;
        var totalDollars = 0;
        var totalRequests = 0;
        var totalTokens = 0;
        for (var i = 0; i < allRows.length; i++) {
          totalDollars += Number(allRows[i].dollar_savings || 0);
          totalRequests += Number(allRows[i].total_calls || 0);
          totalTokens += Number(allRows[i].total_tokens || 0);
        }

        var elMembers = document.getElementById("stat-members");
        var elDollars = document.getElementById("stat-dollars");
        var elRequests = document.getElementById("stat-requests");
        var elTokens = document.getElementById("stat-tokens");

        if (elMembers) elMembers.textContent = totalMembers.toLocaleString();
        if (elDollars) elDollars.textContent = "$" + totalDollars.toFixed(2);
        if (elRequests) elRequests.textContent = totalRequests.toLocaleString();
        if (elTokens) elTokens.textContent = fmtLarge(totalTokens);

        renderPage();
      })
      .catch(function (err) {
        renderStatusRow(tbody, "Failed to load leaderboard: " + String(err), true);
      });
  }

  if (document.getElementById("leaderboard-body")) {
    loadLeaderboard();
    setInterval(loadLeaderboard, 60000);
  }
})();
