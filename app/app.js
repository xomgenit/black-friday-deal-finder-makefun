/* DealBeacon front end — presentation only.
   Reads the checked deals from data.js, shows the best price per product
   first, and keeps every price exactly as checked. No network loads. */
(function () {
  "use strict";

  /* ---------- small helpers ---------- */

  function pick(obj, names) {
    for (var i = 0; i < names.length; i++) {
      var v = obj[names[i]];
      if (v !== undefined && v !== null && v !== "") return v;
    }
    return undefined;
  }

  function toMoney(v) {
    if (typeof v === "number" && isFinite(v)) return v;
    if (typeof v === "string") {
      var n = parseFloat(v.replace(/[^0-9.\-]/g, ""));
      return isFinite(n) ? n : NaN;
    }
    return NaN;
  }

  function fmtMoney(n) {
    if (!isFinite(n)) return "—";
    var whole = Math.round(n) === n;
    return "$" + n.toLocaleString("en-US", {
      minimumFractionDigits: whole ? 0 : 2,
      maximumFractionDigits: 2
    });
  }

  function esc(s) {
    return String(s == null ? "" : s)
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  }

  function slugify(s) {
    return String(s || "deal").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
  }

  /* Group key: the same product at two stores should land in one group,
     even when one listing adds "(newest model)" or extra punctuation. */
  function groupKey(name) {
    return String(name || "")
      .toLowerCase()
      .replace(/\([^)]*\)/g, " ")
      .replace(/[^a-z0-9]+/g, " ")
      .replace(/\b(newest model|new model|2026 model)\b/g, " ")
      .replace(/\s+/g, " ")
      .trim();
  }

  function verdictKey(rawVerdict, pct) {
    var v = String(rawVerdict || "").toLowerCase();
    if (/record|new low|lowest|all.time low|historic low/.test(v)) return "record";
    if (/strong|great|excellent|genuine|real deal/.test(v)) return "strong";
    if (/routine|inflated|fake|ordinary|meh|weak/.test(v)) return "routine";
    if (isFinite(pct) && pct >= 45) return "strong";
    return "routine";
  }

  var VERDICT_LABEL = { record: "Record low", strong: "Strong price", routine: "Routine sale" };

  function checkedText(raw) {
    if (raw === undefined || raw === null || raw === "") return "";
    var s = String(raw).trim();
    var d = new Date(s);
    if (!isNaN(d.getTime()) && /^\d{4}-\d{2}-\d{2}/.test(s)) {
      var months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
      return d.getUTCDate() + " " + months[d.getUTCMonth()] + " " + d.getUTCFullYear();
    }
    return s;
  }

  /* ---------- load + normalise the checked deals ---------- */

  function rawDealsFromGlobals() {
    var candidates = [];
    try { if (typeof DEALS !== "undefined") candidates.push(DEALS); } catch (e) {}
    try { if (typeof deals !== "undefined") candidates.push(deals); } catch (e) {}
    try { if (typeof DEAL_DATA !== "undefined") candidates.push(DEAL_DATA); } catch (e) {}
    try { if (typeof DATA !== "undefined") candidates.push(DATA); } catch (e) {}
    try { if (typeof PRODUCTS !== "undefined") candidates.push(PRODUCTS); } catch (e) {}
    candidates.push(window.DEALS, window.deals, window.DEAL_DATA, window.DATA, window.PRODUCTS);
    for (var i = 0; i < candidates.length; i++) {
      var c = candidates[i];
      if (Array.isArray(c) && c.length) return c;
      if (c && Array.isArray(c.deals) && c.deals.length) return c.deals;
      if (c && Array.isArray(c.items) && c.items.length) return c.items;
    }
    return null;
  }

  function normalise(raw, index) {
    var name = pick(raw, ["name", "title", "product", "productName", "item", "label"]) || "Unnamed deal";
    var store = pick(raw, ["store", "retailer", "merchant", "shop", "seller"]) || "Store";
    var sale = toMoney(pick(raw, ["salePrice", "price", "sale", "now", "currentPrice", "dealPrice", "sale_price"]));
    var usual = toMoney(pick(raw, ["usualPrice", "wasPrice", "was", "listPrice", "msrp", "retailPrice", "originalPrice", "before", "usual_price"]));
    var saving = (isFinite(usual) && isFinite(sale)) ? usual - sale : NaN;
    var pct = toMoney(pick(raw, ["discount", "pct", "percentOff", "off", "discountPct", "percent"]));
    if (!isFinite(pct) && isFinite(saving) && isFinite(usual) && usual > 0) {
      pct = Math.round((saving / usual) * 100);
    }
    var rawVerdict = pick(raw, ["verdict", "label", "rating", "signal", "dealVerdict", "verdictLabel"]);
    var vk = verdictKey(rawVerdict, pct);
    var id = pick(raw, ["id", "slug", "key"]) || slugify(name + "-" + store) || ("deal-" + index);
    return {
      id: String(id),
      name: String(name),
      store: String(store),
      sale: sale,
      usual: usual,
      saving: saving,
      pct: pct,
      cat: String(pick(raw, ["category", "cat", "dept", "department"]) || "Deals"),
      checked: checkedText(pick(raw, ["checked", "checkedAt", "checkedOn", "checkedDate", "date", "lastChecked", "checked_at"])),
      source: String(pick(raw, ["source", "via", "readFrom", "priceSource", "sourceName"]) || ""),
      verdictKey: vk,
      verdictLabel: rawVerdict ? String(rawVerdict) : VERDICT_LABEL[vk],
      score: toMoney(pick(raw, ["score", "dealScore", "deal_score"])),
      url: String(pick(raw, ["url", "link", "href", "storeUrl", "productUrl"]) || "#"),
      why: String(pick(raw, ["evidence", "why", "note", "reason", "verdictReason", "detail", "blurb", "description"]) || ""),
      code: String(pick(raw, ["code", "promo", "promoCode", "condition"]) || ""),
      group: groupKey(name)
    };
  }

  function start(rawList) {
    var deals = rawList.map(normalise).filter(function (d) { return isFinite(d.sale); });

    /* Best price per product for the grid; every store kept for detail. */
    var groups = {};
    deals.forEach(function (d) {
      if (!groups[d.group]) groups[d.group] = [];
      groups[d.group].push(d);
    });
    var best = Object.keys(groups).map(function (g) {
      var list = groups[g].slice().sort(function (a, b) {
        if (a.sale !== b.sale) return a.sale - b.sale;
        return (b.saving || 0) - (a.saving || 0);
      });
      var top = list[0];
      top.alsoAt = list.slice(1).map(function (x) { return x.store; });
      top.allStores = list;
      return top;
    });

    /* ---------- hero stats, all computed from the data ---------- */

    var stores = {};
    deals.forEach(function (d) { stores[d.store] = true; });
    var recordCount = best.filter(function (d) { return d.verdictKey === "record"; }).length;
    var totalSaving = best.reduce(function (sum, d) { return sum + (isFinite(d.saving) ? d.saving : 0); }, 0);
    var biggest = best.reduce(function (m, d) { return Math.max(m, isFinite(d.saving) ? d.saving : 0); }, 0);
    var checkedCounts = {};
    deals.forEach(function (d) { if (d.checked) checkedCounts[d.checked] = (checkedCounts[d.checked] || 0) + 1; });
    var checkedDate = Object.keys(checkedCounts).sort(function (a, b) { return checkedCounts[b] - checkedCounts[a]; })[0] || "";

    var lede = document.getElementById("hero-lede");
    lede.innerHTML =
      "<strong>" + deals.length + " deals checked" + (checkedDate ? " " + esc(checkedDate) : "") +
      "</strong> across " + Object.keys(stores).length + " stores — " + recordCount +
      " of them at a record low, <strong>" + esc(fmtMoney(totalSaving)) + " in total savings</strong>. " +
      "Every price below was read from a deals source that names the store.";

    document.getElementById("hero-stats").innerHTML =
      '<div class="stat"><b>' + deals.length + '</b><span>deals checked</span></div>' +
      '<div class="stat"><b>' + Object.keys(stores).length + '</b><span>stores</span></div>' +
      '<div class="stat"><b>' + recordCount + '</b><span>record lows</span></div>' +
      '<div class="stat stat-total"><b>' + esc(fmtMoney(totalSaving)) + '</b><span>total savings</span></div>' +
      '<div class="stat"><b>' + esc(fmtMoney(biggest)) + '</b><span>biggest saving</span></div>' +
      (checkedDate ? '<div class="stat"><b>' + esc(checkedDate) + '</b><span>prices checked</span></div>' : "");

    document.getElementById("footer-checked").textContent =
      checkedDate ? "Prices checked " + checkedDate + ". Confirm at the store before you pay." : "";

    /* ---------- filters ---------- */

    var qEl = document.getElementById("q");
    var catEl = document.getElementById("f-cat");
    var storeEl = document.getElementById("f-store");
    var discEl = document.getElementById("f-disc");
    var verdictEl = document.getElementById("f-verdict");
    var sortEl = document.getElementById("f-sort");
    var gridEl = document.getElementById("grid");
    var emptyEl = document.getElementById("empty");
    var showingEl = document.getElementById("showing");
    var detailEl = document.getElementById("detail");

    function fillSelect(el, values) {
      values.sort().forEach(function (v) {
        var o = document.createElement("option");
        o.value = v; o.textContent = v;
        el.appendChild(o);
      });
    }
    var cats = {}, storeNames = {};
    best.forEach(function (d) { cats[d.cat] = true; storeNames[d.store] = true; });
    fillSelect(catEl, Object.keys(cats));
    fillSelect(storeEl, Object.keys(storeNames));

    /* URL params let a screenshot (or a shared link) open a filtered view. */
    var params = new URLSearchParams(window.location.search);
    if (params.get("q")) qEl.value = params.get("q");
    if (params.get("cat")) catEl.value = params.get("cat");
    if (params.get("store")) storeEl.value = params.get("store");
    if (params.get("min")) discEl.value = params.get("min");
    if (params.get("verdict")) verdictEl.value = params.get("verdict");
    if (params.get("sort")) sortEl.value = params.get("sort");

    function cardHtml(d) {
      var badge = '<span class="badge badge-' + d.verdictKey + '">' + esc(d.verdictLabel) + "</span>";
      var off = isFinite(d.pct) ? '<span class="off-pill">' + Math.round(d.pct) + "% off</span>" : "";
      var was = isFinite(d.usual) ? '<span class="price-was">' + esc(fmtMoney(d.usual)) + "</span>" : "";
      var save = isFinite(d.saving) && d.saving > 0
        ? '<p class="save-line">You save ' + esc(fmtMoney(d.saving)) + "</p>" : "";
      var checked = d.checked ? '<p class="checked-line">Checked ' + esc(d.checked) + "</p>" : "";
      var also = d.alsoAt && d.alsoAt.length
        ? '<p class="also-line"><span class="best-tag">Best price</span> Also at ' + esc(d.alsoAt.join(", ")) + " — compare inside</p>" : "";
      var score = isFinite(d.score) ? '<p class="score-line">Deal score ' + Math.round(d.score) + " / 100</p>" : "";
      return '<article class="card">' +
        '<div class="card-top"><span class="card-cat">' + esc(d.cat) + "</span>" + badge + "</div>" +
        '<h3><a href="#deal/' + encodeURIComponent(d.id) + '">' + esc(d.name) + "</a></h3>" +
        '<p class="card-store">at <strong>' + esc(d.store) + "</strong></p>" +
        '<div class="price-row"><span class="price-now">' + esc(fmtMoney(d.sale)) + "</span>" + was + off + "</div>" +
        save + checked + also + score +
        '<div class="card-actions">' +
          '<a class="btn-why" href="#deal/' + encodeURIComponent(d.id) + '">Why it\'s a deal</a>' +
          '<a class="btn-shop" href="' + esc(d.url) + '" target="_blank" rel="noopener">Shop at ' + esc(d.store) + " ↗</a>" +
        "</div></article>";
    }

    function render() {
      var q = qEl.value.trim().toLowerCase();
      var cat = catEl.value, store = storeEl.value;
      var minDisc = parseFloat(discEl.value) || 0;
      var verdict = verdictEl.value, sort = sortEl.value;

      var list = best.filter(function (d) {
        if (cat && d.cat !== cat) return false;
        if (store && d.store !== store) return false;
        if (verdict && d.verdictKey !== verdict) return false;
        if (minDisc && (!isFinite(d.pct) || d.pct < minDisc)) return false;
        if (q) {
          var hay = (d.name + " " + d.store + " " + d.cat).toLowerCase();
          if (hay.indexOf(q) === -1) return false;
        }
        return true;
      });

      list.sort(function (a, b) {
        if (sort === "discount") return (b.pct || 0) - (a.pct || 0);
        if (sort === "price-low") return a.sale - b.sale;
        if (sort === "price-high") return b.sale - a.sale;
        if (sort === "score") return (b.score || 0) - (a.score || 0);
        return (b.saving || 0) - (a.saving || 0); /* biggest saving first */
      });

      gridEl.innerHTML = list.map(cardHtml).join("");
      emptyEl.hidden = list.length > 0;
      showingEl.textContent = "Showing " + list.length + " of " + best.length + " deals" +
        (best.length !== deals.length ? " (" + deals.length + " store listings, best price shown)" : "");
    }

    [qEl, catEl, storeEl, discEl, verdictEl, sortEl].forEach(function (el) {
      el.addEventListener("input", render);
      el.addEventListener("change", render);
    });
    document.getElementById("clear").addEventListener("click", function () {
      qEl.value = ""; catEl.value = ""; storeEl.value = "";
      discEl.value = "0"; verdictEl.value = ""; sortEl.value = "saving";
      render();
    });

    /* ---------- detail view with cross-store comparison ---------- */

    function showDetail(d) {
      var rows = (d.allStores || [d]).map(function (x) {
        var bestMark = x === d ? ' class="best-row"' : "";
        var tag = x === d ? " — best price" : "";
        return "<tr" + bestMark + "><td>" + esc(x.store) + tag + "</td><td>" + esc(fmtMoney(x.sale)) +
          "</td><td>" + (isFinite(x.usual) ? esc(fmtMoney(x.usual)) : "—") + "</td><td>" +
          (isFinite(x.pct) ? Math.round(x.pct) + "% off" : "—") + "</td><td>" +
          '<a href="' + esc(x.url) + '" target="_blank" rel="noopener">Shop ↗</a></td></tr>';
      }).join("");
      var why = d.why ? "<p>" + esc(d.why) + "</p>" : "<p>Verdict based on the checked sale price against the usual price shown here.</p>";
      var sourceLine = d.source ? "<p><strong>Price read from:</strong> " + esc(d.source) + "</p>" : "";
      var codeLine = d.code ? "<p><strong>Code / condition:</strong> " + esc(d.code) + "</p>" : "";
      var scoreLine = isFinite(d.score) ? "<p><strong>Deal score:</strong> " + Math.round(d.score) + " / 100</p>" : "";

      detailEl.innerHTML =
        '<button type="button" class="back-btn" id="back-btn">← Back to all deals</button>' +
        '<div class="card-top" style="margin-top:14px"><span class="card-cat">' + esc(d.cat) + "</span>" +
        '<span class="badge badge-' + d.verdictKey + '">' + esc(d.verdictLabel) + "</span></div>" +
        "<h2>" + esc(d.name) + "</h2>" +
        '<p class="card-store">Best price at <strong>' + esc(d.store) + "</strong></p>" +
        '<div class="price-row"><span class="price-now">' + esc(fmtMoney(d.sale)) + "</span>" +
        (isFinite(d.usual) ? '<span class="price-was">' + esc(fmtMoney(d.usual)) + "</span>" : "") +
        (isFinite(d.pct) ? '<span class="off-pill">' + Math.round(d.pct) + "% off</span>" : "") + "</div>" +
        (isFinite(d.saving) && d.saving > 0 ? '<p class="save-line">You save ' + esc(fmtMoney(d.saving)) + "</p>" : "") +
        '<div class="detail-grid"><div>' +
          "<h3>Why it's a deal</h3>" + why + scoreLine + codeLine +
          (d.checked ? "<p><strong>Checked:</strong> " + esc(d.checked) + "</p>" : "") + sourceLine +
          '<p><a class="btn-shop" href="' + esc(d.url) + '" target="_blank" rel="noopener">Shop at ' + esc(d.store) + " ↗</a></p>" +
        "</div><div>" +
          "<h3>Compare stores</h3>" +
          '<table class="compare-table"><thead><tr><th>Store</th><th>Sale price</th><th>Usual</th><th>Off</th><th></th></tr></thead><tbody>' +
          rows + "</tbody></table>" +
          "<p>Same product, every store we checked. The best price is highlighted.</p>" +
        "</div></div>";
      detailEl.hidden = false;
      gridEl.hidden = true;
      emptyEl.hidden = true;
      document.getElementById("hero").hidden = true;
      document.getElementById("filters").hidden = true;
      document.getElementById("back-btn").addEventListener("click", function () {
        window.location.hash = "";
        detailEl.hidden = true;
        gridEl.hidden = false;
        document.getElementById("hero").hidden = false;
        document.getElementById("filters").hidden = false;
        render();
      });
      window.scrollTo(0, 0);
    }

    function route() {
      var m = window.location.hash.match(/^#deal\/(.+)$/);
      var wanted = m ? decodeURIComponent(m[1]) : params.get("deal");
      if (wanted) {
        var found = best.filter(function (d) { return d.id === wanted; })[0] ||
          deals.filter(function (d) { return d.id === wanted; })[0];
        if (found) {
          var groupBest = best.filter(function (d) { return d.group === found.group; })[0] || found;
          showDetail(groupBest);
          return;
        }
      }
      detailEl.hidden = true;
      gridEl.hidden = false;
      document.getElementById("hero").hidden = false;
      document.getElementById("filters").hidden = false;
    }
    window.addEventListener("hashchange", route);

    render();
    route();
  }

  /* data.js may be a classic script (globals) or an ES module (exports). */
  var raw = rawDealsFromGlobals();
  if (raw) {
    start(raw);
  } else if (typeof importScripts === "undefined") {
    import("./data.js").then(function (mod) {
      var list = mod.DEALS || mod.deals || mod.default || mod.DATA || [];
      if (list && !Array.isArray(list) && Array.isArray(list.deals)) list = list.deals;
      start(Array.isArray(list) ? list : []);
    }).catch(function () { start([]); });
  }
})();
