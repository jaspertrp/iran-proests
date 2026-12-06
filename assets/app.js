/* Map of protests by Iranians since 28 December 2025.
   Plain JavaScript and Leaflet; the data is one JSON file (data/protests.json). */
(function () {
  "use strict";

  // Public link of the form "Add a protest or a source".
  // While this is empty the add buttons are not shown.
  var FORM_URL = "";
  var FORM_NEW = "New protest";
  var FORM_SOURCE = "Source for a protest on the map";
  // Where the code and the data of this site are kept. On GitHub Pages the site's own address names the repository.
  var REPO_URL = (function () {
    var owner = location.hostname.match(/^([a-z0-9-]+)\.github\.io$/i);
    var name = location.pathname.split("/")[1];
    return owner && name ? "https://github.com/" + owner[1] + "/" + name : "https://github.com/jaspertrp/iran-protests";
  })();

  var START = Date.UTC(2025, 11, 28);
  var DAY_MS = 86400000;
  var MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  // Index = the scope code in the data file.
  var GROUPS = ["in", "out", "in", "in", "in", "out", "in"];
  var KINDS = ["street", "street", "strike", "prison", "wall", "wall", "wall"];
  var KIND_ORDER = ["street", "strike", "prison", "wall"];
  var KIND_LABEL = {
    street: "Protests and rallies",
    strike: "Strikes and economic protests",
    prison: "Prison hunger strikes",
    wall: "Wall slogans and posters"
  };
  var STATE_LABEL = ["", "Day taken from post time", "Attempted: banned or blocked"];
  var STATE_NOTE = ["", "The source gives no day, so the day is the one the report was posted on", "The authorities banned or blocked this rally"];
  var JS_LABEL = ["", "Javid Shah chanted", "Javid Shah written"];
  // Four provinces have a second spelling in the data. The map shows one name for each.
  var PROVINCES = {
    Hamedan: "Hamadan",
    Esfahan: "Isfahan",
    "Khorasan Razavi": "Razavi Khorasan",
    "Sistan and Baluchistan": "Sistan and Baluchestan"
  };
  var SOCIAL = { "x.com": 1, "twitter.com": 1, "t.me": 1, "instagram.com": 1, "facebook.com": 1, "youtube.com": 1 };
  // A first part of an address that names a kind of post, not an account.
  var POST_PATHS = { p: "post", i: "post", share: "post", reel: "video", reels: "video", tv: "video", watch: "video", shorts: "video", live: "video" };
  var RED = "#ff3b3b";
  var GOLD = "#f2c14e";
  // The map draws its own land, borders and names (data/basemap.json), so nothing is loaded from another website.
  var LAND = { fill: "#161d2b", border: "#2a3448", iran: "#1d2638", province: "#36415a", outline: "#9aa0ad", water: "#0b0f17" };
  var WATERS = [["Caspian Sea", 39.6, 51.2], ["Persian Gulf", 27.2, 51.3]];
  var TEHRAN = [35.6892, 51.389];
  var WORLD = [[-47, -128], [63, 179]];
  var IRAN = [[24.8, 43.6], [40, 63.6]];
  var ROW = 56;
  // Two days of the period every 80 ms: the whole period plays in about a quarter of a minute.
  var PLAY_STEP = 2;
  var PLAY_MS = 80;

  var data = null;
  var state = { view: "map", region: "", kind: "", country: "", prov: "", js: false, links: true, q: "", from: 0, to: null, row: 0, key: "" };
  var base = [];
  var visible = [];
  var view = { counts: new Map(), stats: { protests: 0, places: 0, cities: 0, countries: 0 }, countries: [], provinces: [] };
  var expanded = { countries: false, provinces: false, place: false };
  var playTimer = 0;
  var searchTimer = 0;

  function $(id) { return document.getElementById(id); }

  // ---------- small helpers ----------

  function append(node, child) {
    if (child === null || child === undefined || child === false) return;
    if (Array.isArray(child)) { child.forEach(function (c) { append(node, c); }); return; }
    node.appendChild(child.nodeType ? child : document.createTextNode(String(child)));
  }

  // Builds an element. Text always goes in as text, never as HTML.
  function el(tag, props) {
    var node = document.createElement(tag);
    if (props) {
      Object.keys(props).forEach(function (key) {
        var value = props[key];
        if (value === null || value === undefined || value === false) return;
        if (key === "class") node.className = value;
        else if (key === "text") node.textContent = value;
        else if (key.slice(0, 2) === "on") node.addEventListener(key.slice(2), value);
        else node.setAttribute(key, value === true ? "" : String(value));
      });
    }
    for (var i = 2; i < arguments.length; i++) append(node, arguments[i]);
    return node;
  }

  function isoOfDay(day) { return new Date(START + day * DAY_MS).toISOString().slice(0, 10); }

  function formatDate(iso) {
    var p = iso.split("-");
    if (p.length < 3) return iso;
    return Number(p[2]) + " " + (MONTHS[Number(p[1]) - 1] || "") + " " + p[0];
  }

  function formatDay(day) { return formatDate(isoOfDay(day)); }
  function fmt(n) { return n.toLocaleString("en-US"); }
  function plural(n, one, many) { return fmt(n) + " " + (n === 1 ? one : many); }

  function safeUrl(link) {
    try {
      var url = new URL(link);
      return url.protocol === "http:" || url.protocol === "https:" ? url.href : "";
    } catch (e) {
      return "";
    }
  }

  // A post is named by its account, an article by the words in its address.
  function linkLabel(link) {
    try {
      var url = new URL(link);
      var host = url.hostname.replace(/^www\./, "");
      var parts = url.pathname.split("/").filter(Boolean).map(function (part) {
        try { return decodeURIComponent(part); } catch (e) { return part; }
      });
      // A copy kept by the Wayback Machine is named after the page it keeps.
      if (host === "web.archive.org") {
        var kept = url.pathname.match(/^\/web\/[^/]+\/(https?:\/.+)$/);
        if (kept) return linkLabel(kept[1].replace(/^(https?:\/)(?!\/)/, "$1/")) + " (archived copy)";
      }
      if (SOCIAL[host]) {
        var first = parts[0] === "s" ? parts[1] : parts[0];
        if (!first) return host;
        return POST_PATHS[first] ? host + " " + POST_PATHS[first] : host + "/" + first;
      }
      // The last part of the address that reads as words, not as a number or a code.
      var words = "";
      for (var i = parts.length - 1; i >= 0 && words === ""; i--) {
        var candidate = parts[i].replace(/\.[a-z0-9]{2,5}$/i, "").replace(/[-_+]+/g, " ").trim();
        if (candidate.length > 8 && /\s/.test(candidate) && /[a-z\u0600-\u06ff]{4}/i.test(candidate)) words = candidate;
      }
      if (words === "") return host;
      return host + ": " + (words.length > 56 ? words.slice(0, 56).trim() + "\u2026" : words);
    } catch (e) {
      return link;
    }
  }

  function ext(href, label) {
    var url = safeUrl(href);
    if (!url) return document.createTextNode(label);
    return el("a", { href: url, target: "_blank", rel: "noopener noreferrer" }, label);
  }

  // Text with the links in it made clickable.
  function linkify(text) {
    return text.split(/(https?:\/\/\S+)/).map(function (part, index) {
      if (index % 2 === 0) return part;
      var tail = (part.match(/[.,;)]+$/) || [""])[0];
      var link = tail ? part.slice(0, -tail.length) : part;
      return [ext(link, linkLabel(link)), tail];
    });
  }

  function formLink(values) {
    var url = new URL(FORM_URL);
    if (values.kind) url.searchParams.set("Kind", values.kind);
    if (values.place) url.searchParams.set("Name", values.place);
    if (values.country) url.searchParams.set("Country", values.country);
    if (values.date) url.searchParams.set("Date", values.date);
    if (values.row) url.searchParams.set("Protest row ID", String(values.row));
    return url.toString();
  }

  function formButton(label, values) {
    if (!FORM_URL) return null;
    return el("a", { class: "btn outline", href: formLink(values), target: "_blank", rel: "noopener noreferrer" }, label);
  }

  // ---------- data ----------

  // One decimal of a degree is about 11 km: suburbs and squares of one city abroad become one dot.
  // Inside Iran two decimals keep neighbourhoods and nearby towns apart.
  function cell(value, digits) {
    var scale = Math.pow(10, digits);
    var rounded = Math.round((value + 1e-9) * scale) / scale;
    return String(rounded === 0 ? 0 : rounded);
  }

  function baseName(name) {
    var cut = name.indexOf(" (");
    return (cut > 0 ? name.slice(0, cut) : name).trim();
  }

  function bump(counts, key) { if (key !== "") counts.set(key, (counts.get(key) || 0) + 1); }

  function mostUsed(counts) {
    var best = "";
    var bestCount = 0;
    counts.forEach(function (count, key) {
      if (count > bestCount || (count === bestCount && key.length < best.length)) { best = key; bestCount = count; }
    });
    return best;
  }

  function regionOf(p) { return p.group === "in" ? p.province : p.country; }

  function buildData(raw) {
    var S = raw.strings;
    var protests = raw.rows.map(function (r) {
      var group = GROUPS[r[4]];
      var lat = r[2];
      var lon = r[3];
      var name = S[r[7]];
      var province = PROVINCES[S[r[8]]] || S[r[8]];
      var country = S[r[9]];
      var what = S[r[10]];
      var source = S[r[11]];
      var located = lat !== null && lon !== null;
      return {
        row: r[0],
        day: r[1],
        date: isoOfDay(r[1]),
        lat: lat,
        lon: lon,
        group: group,
        kind: KINDS[r[4]],
        state: r[5],
        js: r[6],
        name: name,
        province: province,
        country: country,
        what: what,
        source: source,
        urls: S[r[12]].split(/ \| |; (?=http)/).map(function (u) { return u.trim(); }).filter(function (u) { return u.indexOf("http") === 0; }),
        urlsText: S[r[12]],
        announced: r[15] === 1,
        confirmation: S[r[13]],
        jsSource: S[r[14]],
        placeKey: !located ? "" : group === "in" ? "i" + cell(lat, 2) + "_" + cell(lon, 2) : "a" + cell(lat, 1) + "_" + cell(lon, 1),
        search: [name, province, country, what, source].join(" ").toLowerCase()
      };
    });
    protests.sort(function (a, b) { return a.day - b.day || a.row - b.row; });

    var accs = new Map();
    var byRow = new Map();
    var lastDay = 0;
    protests.forEach(function (p) {
      byRow.set(p.row, p);
      if (p.day > lastDay) lastDay = p.day;
      if (p.placeKey === "") return;
      var acc = accs.get(p.placeKey);
      if (!acc) {
        acc = { group: p.group, lat: 0, lon: 0, n: 0, names: new Map(), prisons: new Map(), regions: new Map(), countries: new Map() };
        accs.set(p.placeKey, acc);
      }
      acc.lat += p.lat;
      acc.lon += p.lon;
      acc.n += 1;
      // A prison and the town around it can share a dot: the dot then carries the name of the town.
      if (p.kind === "prison") bump(acc.prisons, p.name);
      else bump(acc.names, p.group === "in" ? p.name : baseName(p.name));
      bump(acc.regions, regionOf(p));
      bump(acc.countries, p.country);
    });
    var places = [];
    var placeByKey = new Map();
    accs.forEach(function (acc, key) {
      var place = {
        key: key,
        group: acc.group,
        lat: acc.lat / acc.n,
        lon: acc.lon / acc.n,
        name: mostUsed(acc.names) || mostUsed(acc.prisons) || "Unnamed place",
        region: mostUsed(acc.regions),
        country: mostUsed(acc.countries),
        total: acc.n
      };
      places.push(place);
      placeByKey.set(key, place);
    });
    // Large dots are drawn first, so a small dot is never hidden under a large one.
    places.sort(function (a, b) { return b.total - a.total; });
    var countries = [];
    var seen = {};
    protests.forEach(function (p) {
      if (p.group === "out" && p.country !== "" && !seen[p.country]) { seen[p.country] = 1; countries.push(p.country); }
    });
    countries.sort(function (a, b) { return a.localeCompare(b); });
    var announced = protests.filter(function (p) { return p.announced; }).length;
    return { asOf: raw.asOf, protests: protests, places: places, placeByKey: placeByKey, byRow: byRow, lastDay: lastDay, countries: countries, announced: announced, xposts: raw.xposts || {} };
  }

  // ---------- state ----------

  function lastShownDay() { return state.to === null ? data.lastDay : Math.min(state.to, data.lastDay); }
  function isWhole() { return state.from === 0 && lastShownDay() === data.lastDay; }
  function hasFilters() { return Boolean(state.region || state.kind || state.country || state.prov || state.js || state.q); }

  function rank(counts) {
    var out = [];
    counts.forEach(function (count, name) { if (name !== "") out.push({ name: name, count: count }); });
    out.sort(function (a, b) { return b.count - a.count || a.name.localeCompare(b.name); });
    return out;
  }

  // Everything except the period. The period is applied afterwards, so the timeline can show the days around it.
  function recomputeBase() {
    var tokens = state.q.toLowerCase().split(/\s+/).filter(Boolean);
    base = data.protests.filter(function (it) {
      if (state.region && it.group !== state.region) return false;
      if (state.kind && it.kind !== state.kind) return false;
      if (state.country && it.country !== state.country) return false;
      if (state.prov && it.province !== state.prov) return false;
      if (state.js && it.js === 0) return false;
      for (var i = 0; i < tokens.length; i++) { if (it.search.indexOf(tokens[i]) < 0) return false; }
      return true;
    });
  }

  function recomputeVisible() {
    var from = state.from;
    var to = lastShownDay();
    visible = isWhole() ? base : base.filter(function (it) { return it.day >= from && it.day <= to; });
    var counts = new Map();
    var countries = new Map();
    var provinces = new Map();
    var places = 0;
    var cities = 0;
    visible.forEach(function (it) {
      if (it.group === "out") countries.set(it.country, (countries.get(it.country) || 0) + 1);
      else provinces.set(it.province, (provinces.get(it.province) || 0) + 1);
      if (it.placeKey === "") return;
      var before = counts.get(it.placeKey) || 0;
      if (before === 0) { if (it.group === "in") places += 1; else cities += 1; }
      counts.set(it.placeKey, before + 1);
    });
    var byCountry = rank(countries);
    view = {
      counts: counts,
      stats: { protests: visible.length, places: places, cities: cities, countries: byCountry.length },
      countries: byCountry,
      provinces: rank(provinces)
    };
  }

  function selectedProtest() { return state.row ? data.byRow.get(state.row) : undefined; }

  function selectedPlace() {
    var protest = selectedProtest();
    var key = protest ? protest.placeKey : state.key;
    return key ? data.placeByKey.get(key) : undefined;
  }

  // ---------- address (the part after #) ----------

  function readHash() {
    var hash = location.hash.replace(/^#/, "");
    var cut = hash.indexOf("?");
    var path = cut < 0 ? hash : hash.slice(0, cut);
    var params = new URLSearchParams(cut < 0 ? "" : hash.slice(cut + 1));
    var parts = path.split("/").filter(Boolean);
    state.row = parts[0] === "protest" ? Number(parts[1]) || 0 : 0;
    state.key = "";
    if (parts[0] === "place" && parts[1]) {
      try { state.key = decodeURIComponent(parts[1]); } catch (e) { state.key = parts[1]; }
    }
    state.view = params.get("view") === "list" ? "list" : "map";
    state.region = params.get("region") === "in" || params.get("region") === "out" ? params.get("region") : "";
    state.kind = KIND_ORDER.indexOf(params.get("kind")) >= 0 ? params.get("kind") : "";
    state.country = params.get("country") || "";
    state.prov = params.get("prov") || "";
    state.js = params.get("js") === "1";
    state.links = params.get("links") !== "0";
    state.q = params.get("q") || "";
  }

  function currentHash() {
    var params = new URLSearchParams();
    if (state.view === "list") params.set("view", "list");
    if (state.region) params.set("region", state.region);
    if (state.kind) params.set("kind", state.kind);
    if (state.country) params.set("country", state.country);
    if (state.prov) params.set("prov", state.prov);
    if (state.js) params.set("js", "1");
    if (!state.links) params.set("links", "0");
    if (state.q) params.set("q", state.q);
    var path = state.row ? "/protest/" + state.row : state.key ? "/place/" + encodeURIComponent(state.key) : "/";
    var query = params.toString();
    return "#" + path + (query ? "?" + query : "");
  }

  function writeHash(push) {
    var next = currentHash();
    var now = location.hash === "" ? "#/" : location.hash;
    if (next === now) return;
    if (push) history.pushState(null, "", next);
    else history.replaceState(null, "", next);
  }

  // ---------- map ----------

  var map = null;
  var basemap = null;
  var namesPane = null;   // names of countries, provinces and seas, under the dots
  var placesPane = null;  // names of places, over the dots
  var canvas = null;
  var dotLayer = null;
  var linksLine = null;
  var ring = null;
  var dots = new Map();
  var zooming = false;      // true while the map moves to another zoom level
  var pendingFocus = null;  // where to move the map once that zoom is done
  var fitPending = false;   // the filters changed while the list was open: fit the map when it shows again

  function reducedMotion() { return window.matchMedia("(prefers-reduced-motion: reduce)").matches; }

  // The area of a dot grows with the number of protests, up to a limit, so one busy place never covers a region.
  function radiusOf(count, zoom) {
    var scale = zoom <= 3 ? 0.8 : zoom <= 5 ? 1 : 1.25;
    return scale * Math.min(16, 2.2 + 1.25 * Math.sqrt(count));
  }

  // A curved line from Tehran to a city abroad, bowing north.
  function arcOf(lat, lon) {
    var lat0 = TEHRAN[0];
    var lon0 = TEHRAN[1];
    var length = Math.hypot(lat - lat0, lon - lon0);
    var midLat = Math.min(80, (lat0 + lat) / 2 + length * 0.22);
    var midLon = (lon0 + lon) / 2;
    var steps = 24;
    var out = [];
    for (var i = 0; i <= steps; i++) {
      var t = i / steps;
      var u = 1 - t;
      out.push([u * u * lat0 + 2 * u * t * midLat + t * t * lat, u * u * lon0 + 2 * u * t * midLon + t * t * lon]);
    }
    return out;
  }

  // The view is fitted at a quarter zoom step, so the area fills the map as far as it can.
  // Every zoom after that lands on a whole level again.
  function fitTo(bounds, maxZoom) {
    if (!map) return;
    var size = map.getSize();
    if (size.x === 0 || size.y === 0) return;
    map.options.zoomSnap = 0.25;
    map.fitBounds(bounds, { animate: false, maxZoom: maxZoom });
    map.options.zoomSnap = 1;
  }

  // Fits the map to the dots that are shown. Abroad the map stops at the level of a country or region,
  // because one city is one dot there and the land is drawn with less detail far from Iran.
  function fitShown() {
    var points = [];
    var insideIran = false;
    dots.forEach(function (dot) {
      if (!dot.shown) return;
      points.push([dot.place.lat, dot.place.lon]);
      if (dot.place.group === "in") insideIran = true;
    });
    if (points.length === 0) return;
    if (!hasFilters()) { fitTo(WORLD, 5); return; }
    fitTo(L.latLngBounds(points).pad(0.12), insideIran ? 9 : 7);
  }

  function initMap() {
    canvas = L.canvas({ padding: 0.4, tolerance: 4 });
    map = L.map("map", {
      minZoom: 0,
      maxZoom: 12,
      renderer: canvas,
      maxBounds: [[-85, -230], [85, 230]],
      maxBoundsViscosity: 0.6
    });
    map.setView([30, 20], 2);
    map.attributionControl.setPrefix(false);
    map.attributionControl.addAttribution("Land and borders: Natural Earth");
    linksLine = L.polyline([], { renderer: canvas, interactive: false, weight: 0.8, opacity: 0.38, color: GOLD }).addTo(map);
    dotLayer = L.layerGroup().addTo(map);
    ring = L.circleMarker(TEHRAN, { renderer: canvas, radius: 10, weight: 2, fill: false, opacity: 0, interactive: false, color: "#ffffff" }).addTo(map);
    // While the map moves to another zoom level, the dots and the names are left alone: drawn halfway,
    // they would show at the wrong size and in the wrong place for a moment. The names are taken away
    // for that time, and everything is drawn again when the zoom is done.
    map.on("zoomstart", function () {
      zooming = true;
      namesPane.style.opacity = "0";
      placesPane.style.opacity = "0";
    });
    var zoomDone = function () {
      if (!zooming) return;
      zooming = false;
      paint();
      if (pendingFocus) {
        var next = pendingFocus;
        pendingFocus = null;
        focusOn(next[0], next[1], next[2]);
      }
    };
    map.on("zoomend", zoomDone);
    map.on("moveend", function () {
      if (zooming) zoomDone();
      else drawLabels();
    });
    map.on("resize", drawLabels);
    new ResizeObserver(function () { map.invalidateSize(); }).observe($("map"));
    map.createPane("land").style.zIndex = "100";
    namesPane = map.createPane("names");
    namesPane.style.zIndex = "300";
    placesPane = map.createPane("placenames");
    placesPane.style.zIndex = "450";
    loadBasemap();
  }

  // A ring is stored as whole numbers: the first point, then the step to every next point.
  function ringOf(flat, unit) {
    var out = [];
    var lat = 0;
    var lon = 0;
    for (var i = 0; i + 1 < flat.length; i += 2) {
      lat += flat[i];
      lon += flat[i + 1];
      out.push([lat / unit, lon / unit]);
    }
    return out;
  }

  // Land, borders, the provinces of Iran and the larger lakes, drawn under the protests.
  function loadBasemap() {
    fetch("data/basemap.json")
      .then(function (response) { return response.ok ? response.json() : null; })
      .then(function (raw) {
        if (!raw || !map) return;
        var renderer = L.canvas({ pane: "land", padding: 0.4 });
        var shapes = function (rings) { return rings.map(function (flat) { return [ringOf(flat, raw.unit)]; }); };
        var style = function (extra) {
          var options = { pane: "land", renderer: renderer, interactive: false, fillOpacity: 1, weight: 0.7 };
          Object.keys(extra).forEach(function (key) { options[key] = extra[key]; });
          return options;
        };
        var provinceRings = [];
        raw.provinces.forEach(function (province) { provinceRings = provinceRings.concat(province.rings); });
        L.polygon(shapes(raw.land), style({ color: LAND.border, fillColor: LAND.fill })).addTo(map);
        L.polygon(shapes(provinceRings), style({ color: LAND.province, fillColor: LAND.iran, weight: 0.6 })).addTo(map);
        L.polygon(shapes(raw.lakes), style({ stroke: false, fillColor: LAND.water })).addTo(map);
        L.polygon(shapes(raw.iran), style({ color: LAND.outline, fill: false, weight: 1.2 })).addTo(map);
        basemap = {
          countries: raw.labels.map(function (label) { return { kind: "country", text: label[0], lat: label[1], lon: label[2] }; }),
          provinces: raw.provinces.map(function (province) { return { kind: "province", text: PROVINCES[province.name] || province.name, lat: province.at[0], lon: province.at[1] }; }),
          waters: WATERS.map(function (water) { return { kind: "water", text: water[0], lat: water[1], lon: water[2] }; })
        };
        sortCountryNames();
        drawLabels();
      })
      .catch(function () {});
  }

  // Where two country names would touch, the country with more protests keeps its name.
  function sortCountryNames() {
    if (!basemap || !data) return;
    var totals = {};
    data.protests.forEach(function (p) { if (p.group === "out") totals[p.country] = (totals[p.country] || 0) + 1; });
    basemap.countries.sort(function (a, b) { return (totals[b.text] || 0) - (totals[a.text] || 0); });
  }

  // ---------- names on the map ----------

  var FONT_FAMILY = 'Inter, system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif';
  var LABEL_FONT = {
    country: "600 12px " + FONT_FAMILY,
    province: "400 11px " + FONT_FAMILY,
    water: "italic 400 11px " + FONT_FAMILY,
    place: "500 11px " + FONT_FAMILY
  };
  var LABEL_HEIGHT = 14;
  var measureContext = document.createElement("canvas").getContext("2d");
  var textWidths = {};

  function textWidth(text, kind) {
    var key = kind + "|" + text;
    if (textWidths[key] === undefined) {
      measureContext.font = LABEL_FONT[kind];
      textWidths[key] = Math.ceil(measureContext.measureText(text).width) + 2;
    }
    return textWidths[key];
  }

  function overlaps(a, b) { return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h; }

  function putLabel(pane, kind, text, box, origin) {
    var node = document.createElement("div");
    node.className = "maplabel " + kind;
    node.textContent = text;
    L.DomUtil.setPosition(node, L.point(Math.round(box.x + origin.x), Math.round(box.y + origin.y)));
    pane.appendChild(node);
  }

  // Zoomed out, a place carries the name of its town. Zoomed in on a town with several places,
  // each place carries the name of its own spot in that town.
  function placeLabel(place, zoom, towns) {
    var name = place.name;
    var cut = name.indexOf(" (");
    if (cut > 0) {
      var town = name.slice(0, cut);
      var spot = name.slice(cut + 2).replace(/\)$/, "");
      if (zoom < 10 || towns[town] < 2) name = town;
      else name = /^[a-z]/.test(spot) ? town + " " + spot : spot;
    }
    return name.length > 30 ? name.slice(0, 29).trim() + "\u2026" : name;
  }

  function townOf(place) {
    var cut = place.name.indexOf(" (");
    return cut > 0 ? place.name.slice(0, cut) : place.name;
  }

  // Writes the names that fit. A place with more protests gets its name first, next to its dot,
  // and no name may cover another name or another dot. Names of countries, provinces and seas lie under the dots.
  function drawLabels() {
    if (!map || !namesPane || !placesPane || zooming) return;
    namesPane.textContent = "";
    placesPane.textContent = "";
    namesPane.style.opacity = "1";
    placesPane.style.opacity = "1";
    if (state.view !== "map") return;
    var zoom = map.getZoom();
    var size = map.getSize();
    var origin = map.containerPointToLayerPoint([0, 0]);
    var inView = function (at) { return at.x > -60 && at.y > -20 && at.x < size.x + 60 && at.y < size.y + 20; };

    var shown = [];
    dots.forEach(function (dot) {
      if (!dot.shown) return;
      var at = map.latLngToContainerPoint(dot.marker.getLatLng());
      if (inView(at)) shown.push({ dot: dot, at: at, box: { x: at.x - dot.radius, y: at.y - dot.radius, w: 2 * dot.radius, h: 2 * dot.radius } });
    });
    shown.sort(function (a, b) { return b.dot.place.total - a.dot.place.total; });

    // No name goes under the buttons, the legend or the day shown on the map.
    var taken = [];
    var frame = $("map").getBoundingClientRect();
    [".leaflet-control-zoom", "#mapctl", "#legend", "#day", ".leaflet-control-attribution"].forEach(function (selector) {
      var node = document.querySelector(selector);
      var rect = node ? node.getBoundingClientRect() : null;
      if (rect && rect.width > 0) taken.push({ x: rect.left - frame.left - 4, y: rect.top - frame.top - 4, w: rect.width + 8, h: rect.height + 8 });
    });
    var written = 0;
    if (zoom >= 4) {
      var towns = {};
      shown.forEach(function (item) { var town = townOf(item.dot.place); towns[town] = (towns[town] || 0) + 1; });
      var used = {};
      var most = zoom < 5 ? 40 : 70;
      for (var i = 0; i < shown.length && written < most; i++) {
        var item = shown[i];
        var text = placeLabel(item.dot.place, zoom, towns);
        if (text === "" || used[text]) continue;
        var width = textWidth(text, "place");
        var gap = item.dot.radius + 3;
        var spots = [
          { x: item.at.x + gap, y: item.at.y - LABEL_HEIGHT / 2 },
          { x: item.at.x - gap - width, y: item.at.y - LABEL_HEIGHT / 2 },
          { x: item.at.x - width / 2, y: item.at.y - gap - LABEL_HEIGHT },
          { x: item.at.x - width / 2, y: item.at.y + gap }
        ];
        // The few largest places in view may write their name over much smaller dots; every other name keeps clear of all dots.
        var least = i < 6 ? item.dot.radius * 0.8 : 0;
        for (var k = 0; k < spots.length; k++) {
          var box = { x: spots[k].x, y: spots[k].y, w: width, h: LABEL_HEIGHT };
          if (box.x < 2 || box.y < 2 || box.x + box.w > size.x - 2 || box.y + box.h > size.y - 2) continue;
          var free = !taken.some(function (other) { return overlaps(box, other); }) &&
            !shown.some(function (other) { return other !== item && other.dot.radius >= least && overlaps(box, other.box); });
          if (!free) continue;
          taken.push(box);
          used[text] = true;
          written += 1;
          putLabel(placesPane, "place", text, box, origin);
          break;
        }
      }
    }

    var under = [];
    if (basemap) {
      if (zoom >= 5 && zoom <= 8) under = under.concat(basemap.waters);
      if (zoom >= 3 && zoom <= 7) under = under.concat(basemap.countries);
      if (zoom >= 6 && zoom <= 9) under = under.concat(basemap.provinces);
    }
    under.forEach(function (item) {
      var at = map.latLngToContainerPoint([item.lat, item.lon]);
      if (!inView(at)) return;
      var width = textWidth(item.text, item.kind);
      var box = { x: at.x - width / 2, y: at.y - LABEL_HEIGHT / 2, w: width, h: LABEL_HEIGHT };
      if (box.x < 2 || box.y < 2 || box.x + box.w > size.x - 2 || box.y + box.h > size.y - 2) return;
      if (taken.some(function (other) { return overlaps(box, other); })) return;
      // A name with dots all over it can't be read, so it is left out.
      var covered = 0;
      for (var j = 0; j < shown.length && covered < 2; j++) { if (overlaps(box, shown[j].box)) covered += 1; }
      if (covered >= 2) return;
      taken.push(box);
      putLabel(namesPane, item.kind, item.text, box, origin);
    });
  }

  function buildDots() {
    dotLayer.clearLayers();
    dots = new Map();
    data.places.forEach(function (place) {
      var marker = L.circleMarker([place.lat, place.lon], {
        renderer: canvas,
        radius: 3,
        weight: 0.8,
        color: "#0b0f17",
        fillColor: place.group === "in" ? RED : GOLD,
        fillOpacity: 0.85,
        bubblingMouseEvents: false
      });
      marker.bindTooltip(function () {
        var label = document.createElement("span");
        var where = place.region !== "" && place.region !== place.name ? ", " + place.region : "";
        label.textContent = place.name + where + ": " + plural(view.counts.get(place.key) || 0, "protest", "protests");
        return label;
      }, { direction: "top", offset: [0, -4], className: "tip" });
      marker.on("click", function () { openPlace(place.key); });
      dots.set(place.key, { place: place, marker: marker, arc: place.group === "out" ? arcOf(place.lat, place.lon) : [], shown: false, radius: 3 });
    });
  }

  // Sizes the dots for the protests in view, and shows only the places that have any.
  function paint() {
    if (!map || !data || zooming) return;
    var zoom = map.getZoom();
    var lines = [];
    dots.forEach(function (dot) {
      var count = view.counts.get(dot.place.key) || 0;
      if (count <= 0) {
        if (dot.shown) { dotLayer.removeLayer(dot.marker); dot.shown = false; }
        return;
      }
      var radius = radiusOf(count, zoom);
      if (radius !== dot.radius) { dot.marker.setRadius(radius); dot.radius = radius; }
      if (!dot.shown) { dotLayer.addLayer(dot.marker); dot.shown = true; }
      if (state.links && dot.place.group === "out") lines.push(dot.arc);
    });
    linksLine.setLatLngs(lines);
    // Close to Tehran every line meets, so the lines fade as the map zooms in.
    linksLine.setStyle({ opacity: zoom <= 3 ? 0.38 : zoom <= 5 ? 0.24 : zoom <= 7 ? 0.12 : 0.06 });
    var place = selectedPlace();
    var chosen = place ? dots.get(place.key) : undefined;
    if (chosen) {
      ring.setLatLng(chosen.marker.getLatLng());
      ring.setRadius((chosen.shown ? chosen.radius : 3) + 5);
      ring.setStyle({ opacity: 1 });
      ring.bringToFront();
    } else {
      ring.setStyle({ opacity: 0 });
    }
    drawLabels();
  }

  function focusOn(lat, lon, zoomIn) {
    if (!map || state.view !== "map") return;
    if (zooming) { pendingFocus = [lat, lon, zoomIn]; return; }
    var at = L.latLng(lat, lon);
    var animate = !reducedMotion();
    if (zoomIn && map.getZoom() < 5) map.setView(at, 6, { animate: animate });
    else if (!map.getBounds().pad(-0.12).contains(at)) map.panTo(at, { animate: animate });
  }

  // ---------- header, filters, timeline ----------

  function renderHeader() {
    var s = view.stats;
    var parts = [];
    if (s.places > 0) parts.push(plural(s.places, "place", "places") + " inside Iran");
    if (s.cities > 0) parts.push(plural(s.cities, "city", "cities") + " in " + plural(s.countries, "country", "countries") + " abroad");
    $("summary").textContent = plural(s.protests, "protest", "protests") + (parts.length ? " in " + parts.join(" and ") : "");
    $("tab-map").setAttribute("aria-pressed", String(state.view === "map"));
    $("tab-list").setAttribute("aria-pressed", String(state.view === "list"));
    if ($("search").value !== state.q && document.activeElement !== $("search")) $("search").value = state.q;
  }

  function renderFilters() {
    document.querySelectorAll(".chips .chip").forEach(function (chip) {
      var on = chip.getAttribute("data-region") === state.region;
      chip.classList.toggle("on", on);
      chip.setAttribute("aria-pressed", String(on));
    });
    $("kind").value = state.kind;
    $("country").value = state.country;
    $("js").checked = state.js;
    $("links").checked = state.links;
    $("links-label").hidden = state.view !== "map";
    $("legend-links").hidden = !state.links;
    $("prov-chip").hidden = !state.prov;
    $("prov-chip").textContent = state.prov ? "Province: " + state.prov + "  ×" : "";
    $("clear").hidden = !hasFilters();
  }

  var histBars = [];
  var histBase = null;

  function svg(tag, attrs) {
    var node = document.createElementNS("http://www.w3.org/2000/svg", tag);
    Object.keys(attrs).forEach(function (key) { node.setAttribute(key, attrs[key]); });
    return node;
  }

  // One bar per day: red for inside Iran, gold on top for abroad.
  // Heights follow the square root of the count, because the largest days are more than ten times an ordinary day.
  function buildHist() {
    var n = data.lastDay + 1;
    var height = 36;
    var inside = new Array(n).fill(0);
    var abroad = new Array(n).fill(0);
    base.forEach(function (it) { if (it.group === "in") inside[it.day] += 1; else abroad[it.day] += 1; });
    var max = 1;
    for (var day = 0; day < n; day++) max = Math.max(max, inside[day] + abroad[day]);
    var root = $("hist");
    root.setAttribute("viewBox", "0 0 " + n + " " + height);
    while (root.firstChild) root.removeChild(root.firstChild);
    histBars = [];
    for (var d = 0; d < n; d++) {
      var total = inside[d] + abroad[d];
      if (total === 0) { histBars.push(null); continue; }
      var h = Math.max(1.5, height * Math.sqrt(total / max));
      var hIn = (h * inside[d]) / total;
      var hOut = h - hIn;
      var group = svg("g", {});
      if (hIn > 0) group.appendChild(svg("rect", { x: d + 0.1, y: height - hIn, width: 0.8, height: hIn, fill: RED }));
      if (hOut > 0) group.appendChild(svg("rect", { x: d + 0.1, y: height - hIn - hOut, width: 0.8, height: hOut, fill: GOLD }));
      root.appendChild(group);
      histBars.push(group);
    }
    histBase = base;
  }

  function renderTimeline() {
    if (histBase !== base) buildHist();
    var from = state.from;
    var to = lastShownDay();
    histBars.forEach(function (bar, day) { if (bar) bar.setAttribute("opacity", day < from || day > to ? "0.25" : "1"); });
    $("from").max = String(data.lastDay);
    $("to").max = String(data.lastDay);
    $("from").value = String(from);
    $("to").value = String(to);
    // When both ends sit on one day at the right, the first-day handle goes on top, so it can still be dragged back.
    $("from").style.zIndex = from === to && from > data.lastDay / 2 ? "2" : "1";
    var span = Math.max(1, data.lastDay);
    $("fill").style.left = (from / span) * 100 + "%";
    $("fill").style.width = ((to - from) / span) * 100 + "%";
    $("period").textContent = formatDay(from) + " to " + formatDay(to);
    $("whole").hidden = isWhole();
    $("whole-note").hidden = !isWhole();
    // The triangle carries a mark that keeps phones from drawing it as a coloured emoji.
    $("play").textContent = playTimer ? "\u275a\u275a Pause" : "\u25b6\ufe0e Play";
    var day = $("day");
    day.hidden = !(state.view === "map" && !isWhole());
    if (!day.hidden) {
      day.textContent = "";
      append(day, [el("strong", { text: formatDay(to) }), el("span", { text: plural(view.stats.protests, "protest", "protests") + " since " + formatDay(from) })]);
    }
    var empty = $("empty");
    empty.hidden = visible.length > 0;
    if (!empty.hidden) {
      empty.textContent = "";
      append(empty, [
        "No protests match these filters",
        hasFilters() ? el("button", { type: "button", class: "btn outline", onclick: clearFilters }, "Clear filters") : null,
        isWhole() ? null : el("button", { type: "button", class: "btn outline", onclick: showWhole }, "Show whole period")
      ]);
    }
  }

  // ---------- list ----------

  var listInner = null;
  var listItems = null;

  // Only the rows in view are drawn: the list can hold more than ten thousand protests.
  function drawList() {
    var box = $("list");
    if (box.hidden) return;
    if (!listInner) { listInner = el("ol"); box.appendChild(listInner); }
    // A new set of filters or a new period starts the list from its top again; opening a protest does not.
    var signature = [state.region, state.kind, state.country, state.prov, state.js, state.q, state.from, state.to].join("|");
    if (listItems !== signature) { listItems = signature; box.scrollTop = 0; }
    listInner.style.height = visible.length * ROW + "px";
    var first = Math.max(0, Math.floor(box.scrollTop / ROW) - 8);
    var last = Math.min(visible.length, Math.ceil((box.scrollTop + box.clientHeight) / ROW) + 8);
    listInner.textContent = "";
    for (var i = first; i < last; i++) listInner.appendChild(listRow(visible[i], i));
  }

  function listRow(it, index) {
    var region = regionOf(it);
    var where = (it.name || "Untitled") + (region !== "" && region !== it.name ? ", " + region : "");
    var button = el("button", { type: "button", class: "rowbtn" + (it.row === state.row ? " on" : ""), onclick: function () { openProtest(it.row, true); } },
      el("span", { class: "when", text: formatDate(it.date) }),
      el("span", { class: "body" },
        el("span", { class: "place" }, el("span", { class: "dot " + (it.group === "in" ? "red" : "gold") }), el("span", { text: where })),
        el("span", { class: "what", text: it.what || KIND_LABEL[it.kind] })));
    var item = el("li", null, button);
    item.style.top = index * ROW + "px";
    return item;
  }

  // ---------- side panel ----------

  function tile(value, label, tone) {
    return el("div", { class: "tile" + (tone ? " " + tone : "") }, el("strong", { text: fmt(value) }), el("span", null, tone ? el("span", { class: "dot " + tone }) : null, label));
  }

  function rankList(title, items, onPick, slot) {
    if (items.length === 0) return null;
    var shown = expanded[slot] ? items : items.slice(0, 8);
    return el("section", null,
      el("h3", { text: title }),
      el("ul", { class: "rank" }, shown.map(function (item) {
        return el("li", null, el("button", { type: "button", onclick: function () { onPick(item.name); } },
          el("span", { text: item.name }), el("span", { class: "count", text: fmt(item.count) })));
      })),
      items.length > 8 ? el("button", { type: "button", class: "btn ghost", onclick: function () { expanded[slot] = !expanded[slot]; renderPanel(); } },
        expanded[slot] ? "Show fewer" : "Show all " + items.length) : null);
  }

  function overviewPanel() {
    var s = view.stats;
    var narrowed = hasFilters() || !isWhole();
    return el("div", { class: "scroll" },
      el("div", { class: "head" },
        el("h2", { text: "One voice, everywhere" }),
        el("p", { class: "muted", text: "Since 28 December 2025, Iranians have protested against the regime inside Iran and in cities around the world. Each dot is a place where they did." })),
      el("div", { class: "tiles" },
        tile(s.protests, s.protests === 1 ? "protest" : "protests"),
        s.places > 0 || s.protests === 0 ? tile(s.places, s.places === 1 ? "place inside Iran" : "places inside Iran", "red") : null,
        s.cities > 0 || s.protests === 0 ? tile(s.cities, s.cities === 1 ? "city abroad" : "cities abroad", "gold") : null,
        s.countries > 0 || s.protests === 0 ? tile(s.countries, s.countries === 1 ? "country abroad" : "countries abroad") : null),
      narrowed ? el("p", { class: "small muted", text: "These numbers follow the filters and the period shown. All protests: " + fmt(data.protests.length) }) : null,
      el("div", null, el("button", { type: "button", class: "btn primary", "data-key": "next", disabled: visible.length === 0, onclick: function () { if (visible[0]) openProtest(visible[0].row, true); } }, "Go through the protests")),
      rankList("Countries abroad", view.countries, pickCountry, "countries"),
      rankList("Provinces of Iran", view.provinces, pickProvince, "provinces"),
      el("div", { class: "credit" },
        el("p", { text: "A protest is counted when a public source gives its place and its day, so the real number is higher. Counted are rallies and marches, strikes, prison hunger strikes, and slogans and posters on walls." }),
        data.announced > 0 ? el("p", { text: fmt(data.announced) + " rallies abroad are known only from a public event listing that announced them. They carry the tag \u201cAnnounced\u201d." }) : null,
        FORM_URL ? el("p", null, "Know one that is missing, or a better source? ", ext(formLink({ kind: FORM_NEW }), "Add it through the form")) : null,
        el("p", { text: "Main sources: Iran Human Rights Monitor, Iran International, HRANA, NCRI, Iran Monitor, ISW-CTP, INSS, FDD, Vahid Online, Kayhan London, Independent Persian, Manoto, Hengaw, Wikipedia, the Crowd Counting Consortium, labour and retirees' channels, city assembly registers and local news. Each protest lists its own sources." }),
        el("p", null, "Data as of " + formatDate(data.asOf) + ". Map: Jasper Roest - The Right Place. ", ext(REPO_URL, "Data and code on GitHub"))));
  }

  // Copies the address of the protest or place that is open.
  function copyButton() {
    var button = el("button", { type: "button", class: "btn outline", "data-key": "copy" }, "Copy link");
    button.addEventListener("click", function () {
      var show = function (text) {
        button.textContent = text;
        window.setTimeout(function () { button.textContent = "Copy link"; }, 2500);
      };
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(location.href).then(function () { show("Link copied"); }, function () { show("Copy it from the address bar"); });
      } else {
        show("Copy it from the address bar");
      }
    });
    return button;
  }

  function closeButton() {
    return el("button", { type: "button", class: "icon", "data-key": "close", "aria-label": "Close panel", title: "Close panel", onclick: closePanel }, "✕");
  }

  function placePanel(place) {
    var items = visible.filter(function (it) { return it.placeKey === place.key; });
    var hidden = Math.max(0, place.total - items.length);
    var shown = expanded.place ? items : items.slice(0, 100);
    var days = {};
    items.forEach(function (it) { days[it.day] = 1; });
    var first = items[0];
    var last = items[items.length - 1];
    var where = place.group === "in" ? [place.region, "Iran"].filter(Boolean).join(", ") : place.country;
    return [
      el("div", { class: "bar" }, el("span", { class: "where", text: place.group === "in" ? "Place inside Iran" : "City abroad" }), closeButton()),
      el("div", { class: "scroll" },
        el("div", { class: "head" },
          el("h2", { dir: "auto", text: place.name }),
          where !== "" && where !== place.name ? el("p", { class: "muted", text: where }) : null),
        first && last
          ? el("p", { text: plural(items.length, "protest", "protests") + " on " + plural(Object.keys(days).length, "day", "days") + ", from " + formatDate(first.date) + " to " + formatDate(last.date) })
          : el("p", { text: "No protests here match the filters and the period shown" }),
        hidden > 0 ? el("p", { class: "small muted", text: plural(hidden, "more protest here falls", "more protests here fall") + " outside the filters or the period shown" }) : null,
        el("ol", null, shown.map(function (it) {
          return el("li", null, el("button", { type: "button", class: "dayrow", onclick: function () { openProtest(it.row, true); } },
            el("span", { class: "top-line" }, el("span", { class: "num", text: formatDate(it.date) }), it.name !== place.name ? el("span", { class: "small muted", text: it.name }) : null),
            it.what !== "" ? el("span", { class: "clamp", text: it.what }) : null));
        })),
        items.length > 100 && !expanded.place ? el("button", { type: "button", class: "btn outline", onclick: function () { expanded.place = true; renderPanel(); } }, "Show all " + fmt(items.length)) : null,
        el("div", { class: "actions" },
          copyButton(),
          formButton("Add a protest here", { kind: FORM_NEW, place: place.name, country: place.country })))
    ];
  }

  function protestPanel(protest) {
    var position = visible.indexOf(protest);
    var previous = position > 0 ? visible[position - 1] : undefined;
    var following = position >= 0 && position < visible.length - 1 ? visible[position + 1] : undefined;
    var place = protest.placeKey ? data.placeByKey.get(protest.placeKey) : undefined;
    var where = [protest.province, protest.country].filter(function (part) { return part !== "" && part !== protest.name; });
    var posts = data.xposts[String(protest.row)] || [];
    return [
      el("div", { class: "bar" },
        el("span", { class: "where", text: (position >= 0 ? fmt(position + 1) + " of " + fmt(visible.length) + " · " : "") + "record " + protest.row }),
        el("button", { type: "button", class: "icon", "data-key": "previous", "aria-label": "Previous protest", title: "Previous protest", disabled: !previous, onclick: function () { if (previous) openProtest(previous.row, false); } }, "←"),
        el("button", { type: "button", class: "icon", "data-key": "next", "aria-label": "Next protest", title: "Next protest", disabled: !following, onclick: function () { if (following) openProtest(following.row, false); } }, "→"),
        closeButton()),
      el("div", { class: "scroll" },
        el("div", { class: "head" },
          el("p", { class: "small muted num", text: formatDate(protest.date) }),
          el("h2", { dir: "auto", text: protest.name || "Untitled" }),
          where.length ? el("p", { class: "muted", text: where.join(", ") }) : null,
          el("div", { class: "tags" },
            el("span", { class: "tag", text: KIND_LABEL[protest.kind] }),
            protest.state ? el("span", { class: "tag warn", title: STATE_NOTE[protest.state], text: STATE_LABEL[protest.state] }) : null,
            protest.announced ? el("span", { class: "tag warn", title: "Known only from a public event listing that announced this rally", text: "Announced" }) : null,
            protest.js ? el("span", { class: "tag gold", text: JS_LABEL[protest.js] }) : null)),
        protest.what !== "" ? el("p", { dir: "auto", text: protest.what }) : null,
        el("section", null,
          el("h3", { text: "Sources" }),
          protest.source !== "" ? el("p", { class: "small muted", text: protest.source }) : null,
          protest.urls.length
            ? el("ol", { class: "sources" }, protest.urls.map(function (link) { return el("li", null, ext(link, linkLabel(link))); }))
            : el("p", { class: "small muted", text: protest.urlsText !== "" ? protest.urlsText : "No link is stored for this protest" })),
        protest.confirmation !== "" ? el("section", null, el("h3", { text: "How it was confirmed" }), el("p", null, linkify(protest.confirmation))) : null,
        protest.jsSource !== "" ? el("section", null, el("h3", { text: "Javid Shah" }), el("p", null, linkify(protest.jsSource))) : null,
        posts.length ? el("section", null,
          el("h3", { text: "Posts on X" }),
          el("div", { class: "posts" }, posts.map(function (post) {
            var account = post[0] ? "@" + post[0].replace(/^@/, "") : "Post";
            // "Could not load" only says that the post did not open when it was checked; the link may still work.
            var status = post[4] && post[4] !== "Could not load" ? post[4] : "";
            return el("div", { class: "post" },
              el("p", { class: "small muted", text: account + (post[2] ? " · " + formatDate(post[2]) : "") + (status ? " · " + status : "") }),
              post[3] ? el("p", { dir: "auto", text: post[3] }) : null,
              el("p", null, ext(post[1], "Open the post")));
          }))) : null,
        el("div", { class: "actions" },
          place ? el("button", { type: "button", class: "btn outline", onclick: function () { openPlace(place.key); } },
            // A dot inside Iran can hold a few spots of one town; then it is not named after one of them here.
            place.group === "out" || protest.name === place.name || baseName(protest.name) === place.name ? "All protests in " + place.name : "All protests at this place") : null,
          copyButton(),
          formButton("Add a source or a correction", { kind: FORM_SOURCE, place: protest.name, country: protest.country, date: protest.date, row: protest.row })))
    ];
  }

  var panelFor = "";

  function renderPanel() {
    var panel = $("panel");
    var protest = selectedProtest();
    var place = protest ? undefined : selectedPlace();
    var id = protest ? "p" + protest.row : place ? "k" + place.key : "overview";
    var scroll = panel.querySelector(".scroll");
    var keep = panelFor === id && scroll ? scroll.scrollTop : 0;
    // The panel is built again on every change. The button that had the keyboard focus gets it back.
    var active = document.activeElement;
    var focusKey = active instanceof HTMLElement && panel.contains(active) ? active.getAttribute("data-key") : null;
    panel.textContent = "";
    if (protest) append(panel, protestPanel(protest));
    else if (place) append(panel, placePanel(place));
    else if (state.row || state.key) {
      append(panel, [
        el("div", { class: "bar" }, el("span", { class: "where", text: "Not found" }), closeButton()),
        el("div", { class: "scroll" }, el("p", { text: state.row ? "There is no protest with the record number " + state.row : "This place is not on the map" }))
      ]);
    } else append(panel, overviewPanel());
    panel.classList.toggle("overlay", Boolean(state.row || state.key));
    panelFor = id;
    scroll = panel.querySelector(".scroll");
    if (scroll && keep) scroll.scrollTop = keep;
    if (focusKey) {
      var target = [focusKey, "next", "close"].map(function (key) { return panel.querySelector('[data-key="' + key + '"]:not([disabled])'); }).find(Boolean);
      if (target) target.focus({ preventScroll: true });
    }
  }

  // ---------- actions ----------

  // Redraws everything that depends on the filters, the period or the selection.
  function refresh(options) {
    var o = options || {};
    if (o.base !== false) recomputeBase();
    recomputeVisible();
    renderHeader();
    renderFilters();
    $("map").hidden = state.view !== "map";
    $("list").hidden = state.view !== "list";
    $("mapctl").hidden = state.view !== "map";
    $("legend").hidden = state.view !== "map";
    renderTimeline();
    if (state.view === "map") { map.invalidateSize(); paint(); }
    if (o.fit) {
      if (state.view === "map") fitShown();
      else fitPending = true;
    }
    renderPanel();
    drawList();
    writeHash(Boolean(o.push));
  }

  function stopPlay() { if (playTimer) { window.clearInterval(playTimer); playTimer = 0; } }

  function openPlace(key) {
    state.row = 0;
    state.key = key;
    expanded.place = false;
    refresh({ base: false, push: true });
    var place = data.placeByKey.get(key);
    if (place) focusOn(place.lat, place.lon, false);
  }

  function openProtest(row, push) {
    state.row = row;
    state.key = "";
    refresh({ base: false, push: push });
    var protest = selectedProtest();
    if (protest && protest.lat !== null && protest.lon !== null) focusOn(protest.lat, protest.lon, true);
  }

  function closePanel() {
    state.row = 0;
    state.key = "";
    refresh({ base: false, push: true });
  }

  function setFilter(patch, fit) {
    Object.keys(patch).forEach(function (key) { state[key] = patch[key]; });
    refresh({ fit: fit });
  }

  function pickCountry(name) { setFilter({ country: name, region: "out", prov: "" }, true); }
  function pickProvince(name) { setFilter({ prov: name, region: "in", country: "" }, true); }

  function clearFilters() {
    $("search").value = "";
    setFilter({ region: "", kind: "", country: "", prov: "", js: false, q: "" }, true);
  }

  function setRange(from, to) {
    state.from = Math.max(0, Math.min(from, data.lastDay));
    state.to = to >= data.lastDay ? null : Math.max(state.from, to);
    refresh({ base: false });
  }

  function showWhole() { stopPlay(); setRange(0, data.lastDay); }

  // Playing moves the end of the period forward, so the protests add up day by day.
  function togglePlay() {
    if (playTimer) { stopPlay(); renderTimeline(); return; }
    if (lastShownDay() >= data.lastDay) { state.to = state.from; }
    playTimer = window.setInterval(function () {
      var next = Math.min(data.lastDay, lastShownDay() + PLAY_STEP);
      if (next >= data.lastDay) stopPlay();
      setRange(state.from, next);
    }, PLAY_MS);
    refresh({ base: false });
  }

  function wire() {
    $("tab-map").addEventListener("click", function () {
      state.view = "map";
      refresh({ base: false });
      // The map catches up with what happened while the list was open: other filters, or another protest or place.
      if (fitPending) { fitPending = false; fitShown(); }
      var place = selectedPlace();
      if (place) focusOn(place.lat, place.lon, Boolean(state.row));
    });
    $("tab-list").addEventListener("click", function () { state.view = "list"; refresh({ base: false }); });
    $("search").addEventListener("input", function () {
      window.clearTimeout(searchTimer);
      searchTimer = window.setTimeout(function () { setFilter({ q: $("search").value.trim() }, false); }, 200);
    });
    document.querySelectorAll(".chips .chip").forEach(function (chip) {
      chip.addEventListener("click", function () {
        var region = chip.getAttribute("data-region");
        setFilter({ region: region, country: region === "in" ? "" : state.country, prov: region === "out" ? "" : state.prov }, true);
      });
    });
    $("more").addEventListener("click", function () {
      var open = $("extra").classList.toggle("open");
      $("more").setAttribute("aria-expanded", String(open));
    });
    $("kind").addEventListener("change", function () { setFilter({ kind: $("kind").value }, false); });
    $("country").addEventListener("change", function () {
      var name = $("country").value;
      setFilter(name ? { country: name, region: "out", prov: "" } : { country: "" }, true);
    });
    $("js").addEventListener("change", function () { setFilter({ js: $("js").checked }, false); });
    $("links").addEventListener("change", function () { state.links = $("links").checked; refresh({ base: false }); });
    $("prov-chip").addEventListener("click", function () { setFilter({ prov: "" }, true); });
    $("clear").addEventListener("click", clearFilters);
    $("fit-world").addEventListener("click", function () { fitTo(WORLD, 5); });
    $("fit-iran").addEventListener("click", function () { fitTo(IRAN, 8); });
    $("play").addEventListener("click", togglePlay);
    $("whole").addEventListener("click", showWhole);
    $("from").addEventListener("input", function () {
      stopPlay();
      var to = lastShownDay();
      setRange(Math.min(Number($("from").value), to), to);
    });
    $("to").addEventListener("input", function () {
      stopPlay();
      setRange(state.from, Math.max(Number($("to").value), state.from));
    });
    $("list").addEventListener("scroll", function () { window.requestAnimationFrame(drawList); }, { passive: true });
    window.addEventListener("resize", drawList);
    window.addEventListener("popstate", function () { readHash(); refresh({ fit: false }); });
    // Escape closes the open protest or place. The left and right arrow keys step through the protests while one is open.
    window.addEventListener("keydown", function (event) {
      if (event.key === "Escape" && (state.row || state.key)) { closePanel(); return; }
      var protest = selectedProtest();
      if (!protest || (event.key !== "ArrowLeft" && event.key !== "ArrowRight")) return;
      var target = event.target;
      if (target instanceof HTMLElement && (target.tagName === "INPUT" || target.tagName === "SELECT" || target.tagName === "TEXTAREA" || target.closest(".leaflet-container"))) return;
      var position = visible.indexOf(protest);
      var next = event.key === "ArrowLeft" ? visible[position - 1] : position >= 0 ? visible[position + 1] : undefined;
      if (next) openProtest(next.row, false);
    });
  }

  function fillSelects() {
    var kind = $("kind");
    kind.appendChild(el("option", { value: "", text: "All kinds of protest" }));
    KIND_ORDER.forEach(function (k) { kind.appendChild(el("option", { value: k, text: KIND_LABEL[k] })); });
    var country = $("country");
    country.appendChild(el("option", { value: "", text: "All countries" }));
    data.countries.forEach(function (name) { country.appendChild(el("option", { value: name, text: name })); });
  }

  function start(raw) {
    data = buildData(raw);
    $("app").classList.remove("loading");
    sortCountryNames();
    readHash();
    fillSelects();
    buildDots();
    wire();
    if (FORM_URL) { $("add").href = formLink({ kind: FORM_NEW }); $("add").hidden = false; }
    refresh({});
    var protest = selectedProtest();
    var place = selectedPlace();
    if (protest && protest.lat !== null && protest.lon !== null) map.setView([protest.lat, protest.lon], 6, { animate: false });
    else if (place) map.setView([place.lat, place.lon], 6, { animate: false });
    else if (state.view === "map") fitShown();
    else fitPending = true;
  }

  function load() {
    fetch("data/protests.json")
      .then(function (response) {
        if (!response.ok) throw new Error("The data file answered with status " + response.status);
        return response.json();
      })
      .then(start)
      .catch(function (error) {
        $("summary").textContent = "Couldn't load the protests";
        $("empty").textContent = "Couldn't load the protests";
        var panel = $("panel");
        panel.textContent = "";
        append(panel, el("div", { class: "scroll" },
          el("p", { text: "Couldn't load the protests" }),
          el("p", { class: "small muted", text: String(error && error.message ? error.message : error) }),
          el("div", null, el("button", { type: "button", class: "btn outline", onclick: function () { location.reload(); } }, "Try again"))));
      });
  }

  initMap();
  fitTo(WORLD, 5);
  load();
})();
