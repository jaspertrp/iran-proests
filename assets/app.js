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
  // The types of protest on the map. Each has its own colour and its own shape, so a type never depends on colour alone.
  // The colours are checked to stay apart for people who see red and green alike. The same colours are in style.css.
  var TYPES = [
    { id: "street", one: "Protest in Iran", many: "Protests in Iran", color: "#ff3b3b", shape: "circle" },
    { id: "abroad", one: "Rally abroad", many: "Rallies abroad", color: "#f2c14e", shape: "circle" },
    { id: "strike", one: "Strike or economic protest", many: "Strikes and economic protests", color: "#6ab3fd", shape: "square" },
    { id: "prison", one: "Prison hunger strike", many: "Prison hunger strikes", color: "#9461e8", shape: "prison" },
    { id: "wall", one: "Wall slogan or poster", many: "Wall slogans and posters", color: "#5ef9f1", shape: "diamond" }
  ];
  // Index = the scope code in the data file.
  var GROUPS = ["in", "out", "in", "in", "in", "out", "in"];
  var TYPE_OF = [0, 1, 2, 3, 4, 4, 4];
  // The timeline stacks the types in this order, from the bottom up.
  var STACK = [0, 2, 3, 4, 1];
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
  var WATERS = [["Caspian Sea", 39.6, 51.2], ["Persian Gulf", 27.2, 51.3]];
  var TEHRAN = [35.6892, 51.389];
  var WORLD = [[-47, -128], [63, 179]];
  var IRAN = [[24.8, 43.6], [40, 63.6]];
  var ROW = 56;
  // Two days of the period every 80 ms: the whole period plays in about a quarter of a minute.
  var PLAY_STEP = 2;
  var PLAY_MS = 80;

  var data = null;
  var state = { view: "map", region: "", type: "", country: "", prov: "", media: false, fresh: false, embed: false, links: false, style: "small", base: "dark", sort: "new", q: "", from: 0, to: null, row: 0, key: "", prison: false };
  var base = [];        // the protests that pass the filters, whatever their day
  var baseAnyType = []; // the same, but for every type: for the numbers per type
  var visible = [];     // the protests of base inside the period shown
  var view = { byPlace: new Map(), types: [0, 0, 0, 0, 0], stats: { protests: 0, places: 0, cities: 0, countries: 0 }, countries: [], provinces: [] };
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

  // ---------- posts and videos ----------

  // A post on X, Telegram, Instagram or YouTube, or a video on Wikimedia Commons, can be shown inside the protest panel.
  // Nothing is loaded from those sites until the visitor asks for it.
  var MEDIA_LABEL = { x: "Post on X", t: "Post on Telegram", ig: "Post on Instagram", yt: "Video on YouTube", c: "Video on Wikimedia Commons" };
  var MEDIA_SITE = { x: "x.com", t: "t.me", ig: "instagram.com", yt: "youtube.com", c: "Wikimedia Commons" };
  var MEDIA_GONE = { "Deleted / unavailable": "removed", "Account suspended": "account suspended" };

  // The page that the Wayback Machine keeps a copy of, or null.
  function unarchive(link) {
    var kept = link.match(/^https?:\/\/web\.archive\.org\/web\/[^/]+\/(https?:\/.+)$/);
    return kept ? kept[1].replace(/^(https?:\/)(?!\/)/, "$1/") : null;
  }

  function mediaOfLink(link) {
    var m = link.match(/^https?:\/\/(?:www\.|mobile\.)?(?:x|twitter)\.com\/([A-Za-z0-9_]+)\/status(?:es)?\/(\d+)/);
    if (m) return { kind: "x", key: "x" + m[2], account: "@" + m[1], href: "https://x.com/" + m[1] + "/status/" + m[2], src: "https://platform.twitter.com/embed/Tweet.html?id=" + m[2] + "&theme=dark&dnt=true&lang=en" };
    m = link.match(/^https?:\/\/t\.me\/(?:s\/)?([A-Za-z0-9_]{4,})\/(\d+)/);
    if (m) return { kind: "t", key: "t" + m[1].toLowerCase() + "/" + m[2], account: m[1], href: "https://t.me/" + m[1] + "/" + m[2], src: "https://t.me/" + m[1] + "/" + m[2] + "?embed=1&mode=tme&dark=1" };
    m = link.match(/^https?:\/\/(?:www\.)?instagram\.com\/(?:[A-Za-z0-9_.]+\/)?(?:p|reel|tv)\/([A-Za-z0-9_-]+)/);
    if (m) return { kind: "ig", key: "ig" + m[1], account: "", href: "https://www.instagram.com/p/" + m[1] + "/", src: "https://www.instagram.com/p/" + m[1] + "/embed/" };
    m = link.match(/^https?:\/\/(?:www\.|m\.)?(?:youtube\.com\/(?:watch\?(?:[^#]*&)?v=|shorts\/|live\/)|youtu\.be\/)([A-Za-z0-9_-]{11})/);
    if (m) return { kind: "yt", key: "yt" + m[1], account: "", href: "https://www.youtube.com/watch?v=" + m[1], src: "https://www.youtube-nocookie.com/embed/" + m[1] };
    m = link.match(/^https?:\/\/commons\.wikimedia\.org\/wiki\/File:([^?#]+\.(?:webm|ogv|mp4))/i);
    if (m) return { kind: "c", key: "c" + m[1], account: "", href: "https://commons.wikimedia.org/wiki/File:" + m[1], src: "https://commons.wikimedia.org/wiki/Special:FilePath/" + m[1] };
    return null;
  }

  // The posts and videos of one protest, from its source links and its stored posts on X, each once.
  function mediaItems(urls, posts) {
    var items = [];
    var byKey = new Map();
    function add(link, archive) {
      var item = mediaOfLink(link);
      if (!item) return null;
      var seen = byKey.get(item.key);
      if (seen) { if (archive && !seen.archive) seen.archive = archive; return seen; }
      item.archive = archive;
      item.date = "";
      item.text = "";
      item.gone = "";
      byKey.set(item.key, item);
      items.push(item);
      return item;
    }
    urls.forEach(function (link) { var kept = unarchive(link); if (kept) add(kept, link); else add(link, ""); });
    posts.forEach(function (post) {
      var item = add(post[1] || "", "");
      if (!item) return;
      if (post[2] && !item.date) item.date = post[2];
      if (post[3] && !item.text) item.text = post[3];
      if (MEDIA_GONE[post[4]]) item.gone = MEDIA_GONE[post[4]];
    });
    return items;
  }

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
        type: TYPE_OF[r[4]],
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
    var posts = raw.xposts || {};
    protests.forEach(function (p) {
      p.mediaItems = mediaItems(p.urls, posts[String(p.row)] || []);
      p.media = p.mediaItems.some(function (item) { return !item.gone; });
    });

    var accs = new Map();
    var byRow = new Map();
    var lastDay = 0;
    protests.forEach(function (p, index) {
      p.index = index;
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
      // A prison and the town around it can share a place: the place then carries the name of the town.
      if (p.type === 3) bump(acc.prisons, p.name);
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
        total: acc.n,
        prison: mostUsed(acc.prisons) || "",
        prisonTotal: sumOf(acc.prisons),
        order: 0,
        arc: null
      };
      // A city abroad has a line to Tehran.
      if (place.group === "out") place.arc = arcOf(place.lat, place.lon);
      places.push(place);
      placeByKey.set(key, place);
    });
    // Places with many protests are drawn first, so a small pile is never hidden under a large one.
    places.sort(function (a, b) { return b.total - a.total; });
    places.forEach(function (place, order) { place.order = order; });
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
  function sumOf(counts) {
    var sum = 0;
    counts.forEach(function (count) { sum += count; });
    return sum;
  }

  function hasFilters() { return Boolean(state.region || state.type || state.country || state.prov || state.media || state.fresh || state.q); }

  function rank(counts) {
    var out = [];
    counts.forEach(function (count, name) { if (name !== "") out.push({ name: name, count: count }); });
    out.sort(function (a, b) { return b.count - a.count || a.name.localeCompare(b.name); });
    return out;
  }

  // Everything except the period. The period is applied afterwards, so the timeline can show the days around it.
  function recomputeBase() {
    var tokens = state.q.toLowerCase().split(/\s+/).filter(Boolean);
    baseAnyType = data.protests.filter(function (it) {
      if (state.region && it.group !== state.region) return false;
      if (state.country && it.country !== state.country) return false;
      if (state.prov && it.province !== state.prov) return false;
      if (state.media && !it.media) return false;
      if (state.fresh && !(it.row > freshRow)) return false;
      for (var i = 0; i < tokens.length; i++) { if (it.search.indexOf(tokens[i]) < 0) return false; }
      return true;
    });
    base = state.type ? baseAnyType.filter(function (it) { return TYPES[it.type].id === state.type; }) : baseAnyType;
  }

  function recomputeVisible() {
    var from = state.from;
    var to = lastShownDay();
    visible = isWhole() ? base : base.filter(function (it) { return it.day >= from && it.day <= to; });
    // The protests of every place, in the order of their days: the map draws them as one pile per place.
    var byPlace = new Map();
    var countries = new Map();
    var provinces = new Map();
    var places = 0;
    var cities = 0;
    visible.forEach(function (it) {
      if (it.group === "out") countries.set(it.country, (countries.get(it.country) || 0) + 1);
      else provinces.set(it.province, (provinces.get(it.province) || 0) + 1);
      if (it.placeKey === "") return;
      var list = byPlace.get(it.placeKey);
      if (!list) {
        list = [];
        byPlace.set(it.placeKey, list);
        if (it.group === "in") places += 1; else cities += 1;
      }
      list.push(it);
    });
    // The number per type does not follow the type that is picked, so the other types keep their numbers.
    var types = TYPES.map(function () { return 0; });
    baseAnyType.forEach(function (it) { if (it.day >= from && it.day <= to) types[it.type] += 1; });
    var byCountry = rank(countries);
    view = {
      byPlace: byPlace,
      types: types,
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
    state.prison = parts[0] === "prison";
    if ((parts[0] === "place" || parts[0] === "prison") && parts[1]) {
      try { state.key = decodeURIComponent(parts[1]); } catch (e) { state.key = parts[1]; }
    }
    state.view = params.get("view") === "list" ? "list" : "map";
    state.region = params.get("region") === "in" || params.get("region") === "out" ? params.get("region") : "";
    state.type = TYPES.some(function (type) { return type.id === params.get("type"); }) ? params.get("type") : "";
    state.country = params.get("country") || "";
    state.prov = params.get("prov") || "";
    state.media = params.get("media") === "1";
    state.sort = SORTS.some(function (sort) { return sort.id === params.get("sort"); }) ? params.get("sort") : "new";
    state.style = ["big", "dots"].indexOf(params.get("style")) >= 0 ? params.get("style") : "small";
    state.q = params.get("q") || "";
    state.base = BASES.indexOf(params.get("map")) > 0 ? params.get("map") : "dark";
    // "embed=1": the map alone, for a frame on another website. A click then opens the full site in a new tab.
    state.embed = params.get("embed") === "1";
  }

  function currentHash() {
    var params = new URLSearchParams();
    if (state.view === "list") params.set("view", "list");
    if (state.region) params.set("region", state.region);
    if (state.type) params.set("type", state.type);
    if (state.country) params.set("country", state.country);
    if (state.prov) params.set("prov", state.prov);
    if (state.media) params.set("media", "1");
    if (state.sort !== "new") params.set("sort", state.sort);
    if (state.style !== "small") params.set("style", state.style);
    if (state.q) params.set("q", state.q);
    if (state.base !== "dark") params.set("map", state.base);
    if (state.embed) params.set("embed", "1");
    var path = state.row ? "/protest/" + state.row : state.key ? (state.prison ? "/prison/" : "/place/") + encodeURIComponent(state.key) : "/";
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
  var canvas = null;      // draws the lines to Tehran
  var dotsLayer = null;   // draws the protests
  var linksLine = null;
  var linksDrawn = "";    // which lines are on the map now
  var linksOpacity = 0;
  var namesAt = 0;        // when the names were last written, to write them less often while the timeline plays
  var hoverRing = null;   // a ring around the dot or the pile under the pointer
  var hoverNote = null;   // the note that goes with that ring
  var hoverOn = "";       // what the ring is on now
  var zooming = false;      // true while the map moves to another zoom level
  var pendingFocus = null;  // where to move the map once that zoom is done
  var fitPending = false;   // the filters changed while the list was open: fit the map when it shows again
  var shownView = "map";    // the view that the last drawing was for
  // What the last drawing put on the map: every dot, to find the one under the pointer, and every pile, for the names.
  var drawn = {
    count: 0, radius: 0, left: 0, top: 0, cols: 0, rows: 0,
    xs: new Float32Array(0), ys: new Float32Array(0), who: new Int32Array(0), next: new Int32Array(0), head: new Int32Array(0),
    piles: [], byKey: new Map(), prisons: []
  };

  var GOLDEN_ANGLE = Math.PI * (3 - Math.sqrt(5));  // the turn from one dot to the next in a pile
  var SPACING = 1.3;   // the room of a dot in a pile that lies free, in dot radii: neighbours then just don't touch
  var CELL = 14;       // drawn dots are filed in squares of this many pixels, to find the one under the pointer fast
  var turns = { cos: [], sin: [] };

  function reducedMotion() { return window.matchMedia("(prefers-reduced-motion: reduce)").matches; }
  function narrowScreen() { return window.matchMedia("(max-width: 900px)").matches; }
  function coarsePointer() { return window.matchMedia("(pointer: coarse)").matches; }

  // The radius of one dot in pixels: small on the world map, large enough to click from the level of a country.
  function dotRadius(zoom) { return Math.min(4.5, 2 + 0.36 * Math.max(0, zoom - 2)); }

  // The protests of one place lie around it as a round pile: the first in the middle, later ones further out.
  // This gives the radius of that pile in pixels. Zoomed out, a pile is pressed together, so that a busy place
  // never covers a region. Zooming in gives it room, small piles first, until every dot lies free.
  function pileRadius(count, zoom) {
    if (count < 2) return 0;
    var free = SPACING * dotRadius(zoom) * Math.sqrt(count);
    if (zoom >= 10) return free;
    var pressed = (zoom <= 3 ? 0.8 : zoom <= 5 ? 1 : 1.25) * Math.min(16, 2.2 + 1.25 * Math.sqrt(count));
    var room = 5 * Math.pow(1.55, zoom - 3);
    return Math.min(free, Math.max(pressed, room));
  }

  // True when the dots of a pile lie free enough to click each of them.
  function liesFree(count, zoom) {
    return count < 2 || pileRadius(count, zoom) >= 0.85 * SPACING * dotRadius(zoom) * Math.sqrt(count);
  }

  // A curved line from Tehran to a city abroad, bowing north.
  // arcAt gives the point a share t of the way along it: 0 is Tehran, 1 the city.
  function arcAt(lat, lon, t) {
    var lat0 = TEHRAN[0];
    var lon0 = TEHRAN[1];
    var length = Math.hypot(lat - lat0, lon - lon0);
    var midLat = Math.min(80, (lat0 + lat) / 2 + length * 0.22);
    var midLon = (lon0 + lon) / 2;
    var u = 1 - t;
    return [u * u * lat0 + 2 * u * t * midLat + t * t * lat, u * u * lon0 + 2 * u * t * midLon + t * t * lon];
  }
  function arcOf(lat, lon, upTo) {
    var end = upTo === undefined ? 1 : upTo;
    var steps = 24;
    var out = [];
    for (var i = 0; i <= steps; i++) out.push(arcAt(lat, lon, end * i / steps));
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

  // Fits the map to the places that are shown. Abroad the map stops at the level of a country or region,
  // because one city is one place there and the land is drawn with less detail far from Iran.
  function fitShown() {
    var points = [];
    var insideIran = false;
    view.byPlace.forEach(function (list, key) {
      var place = data.placeByKey.get(key);
      points.push([place.lat, place.lon]);
      if (place.group === "in") insideIran = true;
    });
    if (points.length === 0) return;
    if (!hasFilters()) { fitTo(WORLD, 5); return; }
    fitTo(L.latLngBounds(points).pad(0.12), insideIran ? 9 : 7);
  }

  function initMap() {
    canvas = L.canvas({ padding: 0.4 });
    map = L.map("map", {
      minZoom: 0,
      maxZoom: MAX_ZOOM,
      renderer: canvas,
      maxBounds: [[-85, -230], [85, 230]],
      maxBoundsViscosity: 0.6
    });
    map.setView([30, 20], 2);
    map.attributionControl.setPrefix(false);
    map.createPane("land").style.zIndex = "100";
    namesPane = map.createPane("names");
    namesPane.style.zIndex = "300";
    map.createPane("dots").style.zIndex = "410";
    map.createPane("hover").style.zIndex = "440";
    placesPane = map.createPane("placenames");
    placesPane.style.zIndex = "450";
    baseLayer = new BaseLayer({ pane: "land", padding: 0.4 }).addTo(map);
    linksLine = L.polyline([], { renderer: canvas, interactive: false, weight: 0.8, opacity: 0.38, color: TYPES[1].color }).addTo(map);
    linksOpacity = 0.38;
    // The layer of the dots is added before the handlers below, so after a move it has drawn before the names are placed.
    dotsLayer = new DotsLayer({ pane: "dots", padding: 0.4 }).addTo(map);
    hoverRing = document.createElement("div");
    hoverRing.className = "hover-ring";
    hoverRing.hidden = true;
    map.getPane("hover").appendChild(hoverRing);
    hoverNote = L.tooltip({ direction: "top", className: "tip", opacity: 1, offset: [0, -2] });
    // While the map moves to another zoom level, the dots and the names are left alone: drawn halfway,
    // they would show at the wrong size and in the wrong place for a moment. The names are taken away
    // for that time, and everything is drawn again when the zoom is done.
    map.on("zoomstart", function () {
      zooming = true;
      clearHover();
      namesPane.style.opacity = "0";
      placesPane.style.opacity = "0";
    });
    map.on("movestart", clearHover);
    map.on("moveend", function () {
      if (!zooming) { drawLabels(); return; }
      zooming = false;
      paint();
      if (pendingFocus) {
        var next = pendingFocus;
        pendingFocus = null;
        focusOn(next[0], next[1], next[2]);
      }
    });
    map.on("resize", drawLabels);
    map.on("click", onMapClick);
    map.on("mousemove", onMapHover);
    map.on("mouseout", clearHover);
    new ResizeObserver(function () { map.invalidateSize(); }).observe($("map"));
    loadBasemap();
  }

  // ---------- the map under the protests ----------

  // The map draws its own land, water, borders, roads and names from files on this site (data/basemap.json for
  // the whole world, data/map/ for the detail from zoom level 5 on), so nothing is loaded from another website.
  var OSM = '© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>';
  var CREDIT_VECTOR = "Map: Natural Earth, " + OSM;
  var THEMES = {
    dark: {
      labels: "dark", credit: CREDIT_VECTOR,
      water: "#0b0f17", land: "#161d2b", border: "#2a3448", iran: "#1d2638", province: "#36415a", outline: "#9aa0ad",
      urban: "#222b3e", lake: "#0b0f17", river: "#21385a", rail: "#3a4459", roads: ["#5a6782", "#46516b", "#353f55"], countryLine: "#46526e",
      streets: ["#8591ad", "#6c7894", "#555f7a", "#444e67", "#353e54"], grounds: ["#172b23", "#1b2130", "#262039"]
    },
    light: {
      labels: "light", credit: CREDIT_VECTOR,
      water: "#c9d6e2", land: "#efede7", border: "#b9b3a6", iran: "#fbfaf6", province: "#d3cdc0", outline: "#5d6678",
      urban: "#e8e3d8", lake: "#c9d6e2", river: "#a8bfd3", rail: "#bcb6ab", roads: ["#d3a868", "#d9c7a6", "#ddd4c4"], countryLine: "#a69f92",
      streets: ["#d09443", "#dcbb86", "#d3c8b2", "#d6d0c2", "#dedad0"], grounds: ["#d7e9cd", "#e2e5d8", "#eae1f0"]
    },
    // The next two are pictures (data/tiles/), with the borders, roads and names drawn over them.
    terrain: {
      raster: "terrain", labels: "light", maxZoom: 12,
      credit: "Relief: Mapzen terrain tiles (USGS, NOAA and others); colours and borders: Natural Earth; streets: " + OSM,
      streets: ["rgba(150, 86, 30, 0.85)", "rgba(150, 100, 50, 0.7)", "rgba(110, 92, 74, 0.6)", "rgba(110, 92, 74, 0.5)", "rgba(110, 92, 74, 0.4)"],
      grounds: ["rgba(90, 150, 80, 0.25)", "rgba(90, 90, 90, 0.15)", "rgba(140, 100, 170, 0.18)"],
      water: "#c8d9e8", hint: "#e6dfcc", land: null, border: "rgba(70, 62, 50, 0.4)", iran: null, province: "rgba(70, 62, 50, 0.42)", outline: "#3a4152",
      urban: "rgba(110, 88, 76, 0.2)", lake: "#c4d6e6", river: "#7fa5c6", rail: "rgba(70, 62, 50, 0.45)",
      roads: ["rgba(150, 86, 30, 0.8)", "rgba(150, 100, 50, 0.6)", "rgba(150, 110, 70, 0.45)"], countryLine: "rgba(60, 54, 46, 0.72)"
    },
    satellite: {
      raster: "satellite", labels: "dark", maxZoom: 10,
      credit: "Imagery: NASA Blue Marble; borders: Natural Earth; streets: " + OSM,
      streets: ["rgba(255, 228, 160, 0.75)", "rgba(255, 228, 160, 0.55)", "rgba(255, 255, 255, 0.4)", "rgba(255, 255, 255, 0.3)", "rgba(255, 255, 255, 0.22)"],
      grounds: null,
      water: "#0a1730", hint: "#3a442f", land: null, border: "rgba(255, 255, 255, 0.3)", iran: null, province: "rgba(255, 255, 255, 0.3)", outline: "rgba(255, 255, 255, 0.92)",
      urban: null, lake: null, river: null, rail: null,
      roads: ["rgba(255, 228, 160, 0.6)", "rgba(255, 228, 160, 0.42)", "rgba(255, 228, 160, 0.28)"], countryLine: "rgba(255, 255, 255, 0.6)"
    }
  };
  var BASES = ["dark", "light", "terrain", "satellite"];
  var MAX_ZOOM = 14;
  // Width in pixels of the five kinds of street (motorway and trunk, primary, secondary, tertiary, residential) at zoom levels 10 to 14.
  var STREET_WIDTH = [[1.5, 1.9, 2.5, 3.4, 4.6], [1.1, 1.4, 1.9, 2.7, 3.8], [0, 1.0, 1.4, 2.0, 3.0], [0, 0, 0.9, 1.4, 2.2], [0, 0, 0, 0.8, 1.3]];
  var baseLayer = null;
  var coarse = null;       // the whole world, simplified: drawn below zoom level 5, and where the detail is not loaded yet
  var detail = null;       // which squares of detail exist: data/map/index.json
  var squares = new Map(); // "a/30_50" -> { state: "loading" | "ready" | "failed", shapes }
  var baseRedraw = 0;
  var shownBase = "";

  function themeOf() { return THEMES[state.base] || THEMES.dark; }

  // Latitude and longitude to the position on the map at zoom level 0, where the world is 256 pixels wide.
  var MERC = 256 / 360;
  function worldX(lon) { return (lon + 180) * MERC; }
  function worldY(lat) {
    var s = Math.sin(Math.max(-85.05, Math.min(85.05, lat)) * Math.PI / 180);
    return 128 - 128 * Math.log((1 + s) / (1 - s)) / (2 * Math.PI);
  }

  // A stored ring (first point, then steps, in whole numbers) to a list of positions at zoom level 0.
  function decode(flat, unit) {
    var out = new Float64Array(flat.length);
    var lat = 0;
    var lon = 0;
    for (var i = 0; i + 1 < flat.length; i += 2) {
      lat += flat[i];
      lon += flat[i + 1];
      out[i] = worldX(lon / unit);
      out[i + 1] = worldY(lat / unit);
    }
    return out;
  }

  var BaseLayer = L.Renderer.extend({
    _initContainer: function () {
      this._container = document.createElement("canvas");
      this._ctx = this._container.getContext("2d");
    },
    _destroyContainer: function () {
      L.DomUtil.remove(this._container);
      delete this._ctx;
      delete this._container;
    },
    _update: function () {
      if (this._map._animatingZoom && this._bounds) return;
      L.Renderer.prototype._update.call(this);
      var size = this._bounds.getSize();
      this._ratio = L.Browser.retina ? 2 : 1;
      L.DomUtil.setPosition(this._container, this._bounds.min);
      this._container.width = this._ratio * size.x;
      this._container.height = this._ratio * size.y;
      this._container.style.width = size.x + "px";
      this._container.style.height = size.y + "px";
      this.fire("update");
      drawBase();
    }
  });

  function loadBasemap() {
    fetch("data/basemap.json")
      .then(function (response) { return response.ok ? response.json() : null; })
      .then(function (raw) {
        if (!raw || !map) return;
        var polys = function (rings) { return rings.map(function (flat) { return [decode(flat, raw.unit)]; }); };
        var provinceRings = [];
        raw.provinces.forEach(function (province) { provinceRings = provinceRings.concat(province.rings); });
        coarse = { land: polys(raw.land), provinces: polys(provinceRings), lakes: polys(raw.lakes), iran: polys(raw.iran) };
        basemap = {
          countries: raw.labels.map(function (label) { return { kind: "country", text: label[0], lat: label[1], lon: label[2] }; }),
          provinces: raw.provinces.map(function (province) { return { kind: "province", text: PROVINCES[province.name] || province.name, lat: province.at[0], lon: province.at[1] }; }),
          waters: WATERS.map(function (water) { return { kind: "water", text: water[0], lat: water[1], lon: water[2] }; })
        };
        sortCountryNames();
        drawBase();
        drawLabels();
      })
      .catch(function () {});
    fetch("data/map/index.json")
      .then(function (response) { return response.ok ? response.json() : null; })
      .then(function (raw) {
        if (!raw || !map) return;
        detail = { levels: {} };
        ["a", "b", "c", "d"].forEach(function (level) {
          if (!raw[level]) return;
          detail.levels[level] = { size: raw[level].size, zoom: raw[level].zoom, unit: raw[level].unit || raw.unit, scale: raw[level].scale || 1, cells: new Set(raw[level].cells) };
        });
        drawBase();
      })
      .catch(function () {});
  }

  function loadSquare(id) {
    squares.set(id, { state: "loading", used: frame });
    fetch("data/map/" + id + ".json")
      .then(function (response) { if (!response.ok) throw new Error(); return response.json(); })
      .then(function (raw) {
        var unit = detail.levels[id.charAt(0)].unit;
        var line = function (flat) { return decode(flat, unit); };
        var poly = function (rings) { return rings.map(line); };
        var shapes = {
          land: (raw.land || []).map(poly),
          iran: (raw.iran || []).map(poly),
          lakes: (raw.lakes || []).map(function (f) { return { z: f[0], rings: poly(f[1]) }; }),
          urban: (raw.urban || []).map(function (f) { return { z: f[0], rings: poly(f[1]) }; }),
          borders: (raw.borders || []).map(line),
          prov: (raw.prov || []).map(line),
          iranline: (raw.iranline || []).map(line),
          rivers: (raw.rivers || []).map(function (f) { return { z: f[0], line: line(f[1]) }; }),
          rail: (raw.rail || []).map(function (f) { return { z: f[0], line: line(f[1]) }; }),
          roads: (raw.roads || []).map(function (f) { return { c: f[0], z: f[1], line: line(f[2]) }; }),
          // Only in the street levels (Iran, from OpenStreetMap): parks, cemeteries and universities, and the residential streets.
          grounds: (raw.grounds || []).map(function (f) { return { k: f[0], rings: [line(f[1])] }; }),
          streets: (raw.streets || []).map(line),
          towns: (raw.towns || []).map(function (t) { return { kind: t[5] === "l" ? "landmark" : "town", text: t[0], lat: t[1], lon: t[2], z: t[3] }; })
        };
        squares.set(id, { state: "ready", shapes: shapes, used: frame });
        // Several squares often arrive close together: the map is drawn again once for all of them.
        if (!baseRedraw) baseRedraw = requestAnimationFrame(function () { baseRedraw = 0; drawBase(); drawLabels(); });
      })
      .catch(function () { squares.set(id, { state: "failed", used: frame }); });
  }

  // The squares of one level in view, each with its place on the map at zoom level 0.
  // Squares that are missing are fetched; `empty` marks a square that does not exist (open sea, or outside Iran for the streets).
  function cellsInView(level) {
    var info = detail && detail.levels[level];
    if (!info) return [];
    var view = map.getBounds().pad(0.2);
    var size = info.size;
    var out = [];
    var iy0 = Math.max(Math.round(-60 / size), Math.floor(view.getSouth() / size));
    var ix0 = Math.max(Math.round(-180 / size), Math.floor(view.getWest() / size));
    for (var iy = iy0; iy * size < Math.min(85, view.getNorth()); iy += 1) {
      for (var ix = ix0; ix * size < Math.min(180, view.getEast()); ix += 1) {
        var lat = iy * size;
        var lon = ix * size;
        var key = Math.round(lat * info.scale) + "_" + Math.round(lon * info.scale);
        var id = level + "/" + key;
        var box = [worldX(lon), worldY(Math.min(lat + size, 85.05)), worldX(lon + size), worldY(Math.max(lat, -85.05))];
        if (!info.cells.has(key)) { out.push({ id: id, box: box, empty: true }); continue; }
        var square = squares.get(id);
        if (!square) loadSquare(id);
        else square.used = frame;
        out.push({ id: id, box: box, square: square && square.state === "ready" ? square.shapes : null });
      }
    }
    return out;
  }

  // Land, borders, rivers and the main roads: level "a" from zoom level 5, level "b" from 8.
  function squaresInView(zoom) {
    if (!detail || zoom < 5) return [];
    return cellsInView(zoom >= detail.levels.b.zoom ? "b" : "a");
  }

  // The streets of Iran: level "c" from zoom level 10, and level "d" (residential streets) from 13.
  function streetsInView(zoom, level) {
    if (!detail || !detail.levels[level] || zoom < detail.levels[level].zoom) return [];
    return cellsInView(level);
  }

  // Squares that have not been in view for a while are forgotten, so that a long visit does not fill the memory.
  function forgetSquares() {
    if (squares.size < 140) return;
    squares.forEach(function (square, id) { if (square.used < frame - 60) squares.delete(id); });
  }

  function drawBase() {
    if (!baseLayer || !baseLayer._ctx || !baseLayer._bounds || !map) return;
    var ctx = baseLayer._ctx;
    var bounds = baseLayer._bounds;
    var size = bounds.getSize();
    var ratio = baseLayer._ratio || 1;
    var t = themeOf();
    var zoom = map.getZoom();
    var scale = Math.pow(2, zoom);
    var origin = map.getPixelOrigin();
    frame += 1;
    var dx = -origin.x - bounds.min.x;
    var dy = -origin.y - bounds.min.y;
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    ctx.clearRect(0, 0, size.x, size.y);
    ctx.fillStyle = t.water;
    ctx.fillRect(0, 0, size.x, size.y);
    ctx.lineJoin = "round";
    ctx.lineCap = "round";

    var trace = function (pts, close) {
      ctx.moveTo(pts[0] * scale + dx, pts[1] * scale + dy);
      for (var i = 2; i < pts.length; i += 2) ctx.lineTo(pts[i] * scale + dx, pts[i + 1] * scale + dy);
      if (close) ctx.closePath();
    };
    var fillPolys = function (list, color, stroke, width) {
      if (!list.length) return;
      // Each shape is filled by itself: shapes of two squares overlap a little at the edge, and filled as one path
      // with holes ("evenodd") that overlap would become a hole.
      ctx.fillStyle = color;
      if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = width; }
      list.forEach(function (rings) {
        ctx.beginPath();
        rings.forEach(function (ring) { trace(ring, true); });
        ctx.fill("evenodd");
        if (stroke) ctx.stroke();
      });
    };
    var strokeLines = function (list, color, width, dash) {
      if (!list.length) return;
      ctx.beginPath();
      list.forEach(function (pts) { trace(pts, false); });
      ctx.strokeStyle = color;
      ctx.lineWidth = width;
      ctx.setLineDash(dash || []);
      ctx.stroke();
      ctx.setLineDash([]);
    };

    var strokePolys = function (list, color, width) {
      if (!list.length) return;
      ctx.beginPath();
      list.forEach(function (rings) { rings.forEach(function (ring) { trace(ring, true); }); });
      ctx.strokeStyle = color;
      ctx.lineWidth = width;
      ctx.stroke();
    };

    if (t.raster) {
      // A picture map: plain land until the pictures are there, then the pictures, then the lines over them.
      if (coarse) fillPolys(coarse.land, t.hint);
      drawRaster(ctx, t, zoom, scale, dx, dy, size, ratio);
      if (coarse && zoom < 5) {
        strokePolys(coarse.land, t.border, 0.7);
        strokePolys(coarse.provinces, t.province, 0.6);
        if (t.lake) fillPolys(coarse.lakes, t.lake);
      }
    } else if (coarse) {
      fillPolys(coarse.land, t.land, t.border, 0.7);
      fillPolys(coarse.provinces, t.iran, t.province, 0.6);
      fillPolys(coarse.lakes, t.lake);
    }
    if (coarse && zoom < 5) strokeLines(coarse.iran.map(function (rings) { return rings[0]; }), t.outline, 1.2);
    var inView = squaresInView(zoom);
    if (!inView.length) {
      if (coarse && zoom >= 5) strokeLines(coarse.iran.map(function (rings) { return rings[0]; }), t.outline, 1.2);
      return;
    }
    // Where a square of detail is ready (or holds only sea), the simplified world under it is covered with water first.
    var ready = [];
    ctx.fillStyle = t.water;
    inView.forEach(function (cell) {
      if (!cell.empty && !cell.square) return;
      var b = cell.box;
      if (!t.raster) ctx.fillRect(b[0] * scale + dx, b[1] * scale + dy, (b[2] - b[0]) * scale, (b[3] - b[1]) * scale);
      if (cell.square) ready.push(cell.square);
    });
    var pick = function (layer, test) {
      var out = [];
      ready.forEach(function (s) { s[layer].forEach(function (f) { if (!test || test(f)) out.push(f); }); });
      return out;
    };
    var shown = function (f) { return f.z <= zoom; };
    var w = zoom >= 10 ? 1.6 : zoom >= 8 ? 1.25 : 1;
    if (t.land) fillPolys(pick("land"), t.land);
    if (t.iran) fillPolys(pick("iran"), t.iran);
    if (t.urban) fillPolys(pick("urban", shown).map(function (f) { return f.rings; }), t.urban);
    if (t.lake) fillPolys(pick("lakes", shown).map(function (f) { return f.rings; }), t.lake);
    if (t.river) strokeLines(pick("rivers", shown).map(function (f) { return f.line; }), t.river, 0.9 * w);
    if (t.rail) strokeLines(pick("rail", shown).map(function (f) { return f.line; }), t.rail, 0.7 * w, [3, 2]);
    // From zoom level 10 on, Iran has its streets from OpenStreetMap; the coarser roads are then left out there.
    var cells = streetsInView(zoom, "c");
    var covered = cells.filter(function (cell) { return !cell.empty; });
    if (covered.length) {
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, 0, size.x, size.y);
      covered.forEach(function (cell) {
        var b = cell.box;
        ctx.rect(b[0] * scale + dx, b[1] * scale + dy, (b[2] - b[0]) * scale, (b[3] - b[1]) * scale);
      });
      ctx.clip("evenodd");
    }
    [2, 1, 0].forEach(function (c) {
      var width = (c === 0 ? 1.1 : c === 1 ? 0.8 : 0.6) * w;
      strokeLines(pick("roads", function (f) { return f.c === c && f.z <= zoom; }).map(function (f) { return f.line; }), t.roads[c], width);
    });
    if (covered.length) {
      ctx.restore();
      var level = Math.max(0, Math.min(4, Math.floor(zoom) - 10));
      var streets = [];
      covered.forEach(function (cell) { if (cell.square) streets.push(cell.square); });
      if (t.grounds && zoom >= 12) {
        [0, 1, 2].forEach(function (k) {
          var list = [];
          streets.forEach(function (sq) { sq.grounds.forEach(function (g) { if (g.k === k) list.push(g.rings); }); });
          fillPolys(list, t.grounds[k]);
        });
      }
      var small = [];
      streetsInView(zoom, "d").forEach(function (cell) { if (cell.square) cell.square.streets.forEach(function (line) { small.push(line); }); });
      if (small.length) strokeLines(small, t.streets[4], STREET_WIDTH[4][level]);
      [3, 2, 1, 0].forEach(function (c) {
        if (!STREET_WIDTH[c][level]) return;
        var list = [];
        streets.forEach(function (sq) { sq.roads.forEach(function (f) { if (f.c === c && f.z <= zoom) list.push(f.line); }); });
        strokeLines(list, t.streets[c], STREET_WIDTH[c][level]);
      });
    }
    forgetSquares();
    strokeLines(pick("prov"), t.province, 0.7);
    strokeLines(pick("borders"), t.countryLine, 0.9);
    strokeLines(pick("iranline"), t.outline, 1.3);
    // Squares that are still loading keep the simplified outline of Iran.
    if (coarse && inView.some(function (cell) { return !cell.empty && !cell.square; })) {
      strokeLines(coarse.iran.map(function (rings) { return rings[0]; }), t.outline, 1.2);
    }
  }

  // ---------- picture maps: terrain and satellite ----------

  // data/tiles/<name>/<zoom>/<column>/<row> holds pictures of 256 pixels, cut the way web maps cut the world.
  // Not every picture exists: open sea is left out from zoom level 5 on, and the deeper levels cover only Iran and
  // the places with protests. Where one is missing, the picture of a lower zoom level is enlarged.
  var rasters = {};          // name -> { state: "loading" | "ready" | "failed", ext, max, rows }
  var pictures = new Map();  // "terrain/6/40/25" -> { img, ok, used }
  var frame = 0;

  function loadRaster(name) {
    rasters[name] = { state: "loading" };
    fetch("data/tiles/" + name + "/index.json")
      .then(function (response) { if (!response.ok) throw new Error(); return response.json(); })
      .then(function (raw) {
        var set = rasters[name] = { state: "ready", ext: raw.ext, max: raw.max, rows: raw.z };
        // The whole world at the lowest levels is fetched at once (21 small pictures), so there is always something to show.
        for (var z = 0; z <= 2; z += 1) {
          for (var x = 0; x < Math.pow(2, z); x += 1) for (var y = 0; y < Math.pow(2, z); y += 1) picture(name, set, z, x, y);
        }
        drawBase();
      })
      .catch(function () { rasters[name] = { state: "failed" }; });
  }

  function hasTile(set, z, x, y) {
    var rows = set.rows[z];
    var runs = rows && rows[y];
    if (!runs) return false;
    for (var i = 0; i < runs.length; i += 2) if (x >= runs[i] && x <= runs[i + 1]) return true;
    return false;
  }

  function picture(name, set, z, x, y) {
    var key = name + "/" + z + "/" + x + "/" + y;
    var entry = pictures.get(key);
    if (!entry) {
      entry = { img: new Image(), ok: false, used: frame };
      entry.img.decoding = "async";
      entry.img.onload = function () {
        entry.ok = true;
        if (!baseRedraw) baseRedraw = requestAnimationFrame(function () { baseRedraw = 0; drawBase(); });
      };
      entry.img.src = "data/tiles/" + key + "." + set.ext;
      pictures.set(key, entry);
    }
    entry.used = frame;
    return entry;
  }

  function drawRaster(ctx, t, zoom, scale, dx, dy, size, ratio) {
    var name = t.raster;
    var set = rasters[name];
    if (!set) { loadRaster(name); return; }
    if (set.state !== "ready") return;
    // On a sharp screen the next zoom level is used, unless the visitor asked the browser to save data.
    var line = navigator.connection || {};
    var sharp = ratio > 1 && !line.saveData && !/2g/.test(line.effectiveType || "") ? 0.5 : 0;
    var zt = Math.max(0, Math.min(set.max, Math.round(zoom + sharp)));
    var n = Math.pow(2, zt);
    var ts = 256 / n; // the size of one picture on the map at zoom level 0
    var x0 = Math.floor(-dx / scale / ts);
    var x1 = Math.floor((size.x - dx) / scale / ts);
    var y0 = Math.max(0, Math.floor(-dy / scale / ts));
    var y1 = Math.min(n - 1, Math.floor((size.y - dy) / scale / ts));
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    for (var y = y0; y <= y1; y += 1) {
      for (var x = x0; x <= x1; x += 1) {
        var xw = ((x % n) + n) % n;
        var asked = false;
        for (var za = zt; za >= 0; za -= 1) {
          var shift = zt - za;
          var xa = Math.floor(xw / Math.pow(2, shift));
          var ya = Math.floor(y / Math.pow(2, shift));
          if (!hasTile(set, za, xa, ya)) continue;
          // Only the best picture there is gets fetched; while it loads, a lower zoom level already in memory stands in.
          var entry = asked ? pictures.get(name + "/" + za + "/" + xa + "/" + ya) : picture(name, set, za, xa, ya);
          asked = true;
          if (!entry || !entry.ok) continue;
          entry.used = frame;
          var part = 256 / Math.pow(2, shift);
          ctx.drawImage(entry.img, (xw - xa * Math.pow(2, shift)) * part, (y - ya * Math.pow(2, shift)) * part, part, part,
            x * ts * scale + dx, y * ts * scale + dy, ts * scale + 0.5, ts * scale + 0.5);
          break;
        }
      }
    }
    if (pictures.size > 600) pictures.forEach(function (entry, key) { if (entry.used < frame - 40) pictures.delete(key); });
  }

  // The names of towns in the squares of detail in view, the largest first.
  function townsInView(zoom) {
    var out = [];
    if (zoom < 5) return out;
    var streets = detail && detail.levels.c && zoom >= detail.levels.c.zoom ? detail.levels.c : null;
    var inStreets = function (town) {
      return streets.cells.has(Math.round(Math.floor(town.lat / streets.size) * streets.size * streets.scale) + "_" + Math.round(Math.floor(town.lon / streets.size) * streets.size * streets.scale));
    };
    squaresInView(zoom).forEach(function (cell) {
      if (cell.square) cell.square.towns.forEach(function (town) { if (town.z <= zoom && !(streets && inStreets(town))) out.push(town); });
    });
    streetsInView(zoom, "c").forEach(function (cell) {
      if (cell.square) cell.square.towns.forEach(function (town) { if (town.z <= zoom) out.push(town); });
    });
    return out;
  }

  var shownCredit = "";

  function applyTheme() {
    var t = themeOf();
    var node = $("map");
    if (node) {
      node.style.background = t.water;
      node.classList.toggle("map-light", t.labels === "light");
      node.classList.toggle("map-sat", state.base === "satellite");
      node.classList.toggle("dimmed", !!intro && t.labels === "light");
    }
    if (map) {
      if (shownCredit) map.attributionControl.removeAttribution(shownCredit);
      shownCredit = t.credit;
      map.attributionControl.addAttribution(shownCredit);
      map.setMaxZoom(t.maxZoom || MAX_ZOOM);
    }
    Array.prototype.forEach.call(document.querySelectorAll("[data-base]"), function (button) {
      button.setAttribute("aria-pressed", String(button.getAttribute("data-base") === state.base));
    });
    drawBase();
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
    place: "500 11px " + FONT_FAMILY,
    town: "400 10px " + FONT_FAMILY,
    landmark: "italic 400 10px " + FONT_FAMILY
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

  // Writes the names that fit. A place with more protests gets its name first, next to its pile of dots,
  // and no name may cover another name or another small pile. Names of countries, provinces and seas lie under the dots.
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
    drawn.piles.forEach(function (pile) {
      var at = L.point(pile.x - origin.x, pile.y - origin.y);
      if (inView(at)) shown.push({ place: pile.place, at: at, reach: pile.extent, core: pile.core, box: { x: at.x - pile.extent, y: at.y - pile.extent, w: 2 * pile.extent, h: 2 * pile.extent } });
    });
    shown.sort(function (a, b) { return b.place.total - a.place.total; });
    // No name covers the number of a prison.
    var bubbles = [];
    drawn.prisons.forEach(function (jail) {
      if (jail.bubble) bubbles.push({ x: jail.bubble.x - origin.x - 1, y: jail.bubble.y - origin.y - 1, w: jail.bubble.w + 2, h: jail.bubble.h + 2 });
    });

    // No name goes under the buttons, the legend or the day shown on the map.
    var taken = [];
    var frame = $("map").getBoundingClientRect();
    [".leaflet-control-zoom", "#mapctl", ".mapctl.styles", "#basectl", "#legend", "#day", ".leaflet-control-attribution"].forEach(function (selector) {
      var node = document.querySelector(selector);
      var rect = node ? node.getBoundingClientRect() : null;
      if (rect && rect.width > 0) taken.push({ x: rect.left - frame.left - 4, y: rect.top - frame.top - 4, w: rect.width + 8, h: rect.height + 8 });
    });
    var written = 0;
    var used = {};
    if (zoom >= 4) {
      var towns = {};
      shown.forEach(function (item) { var town = townOf(item.place); towns[town] = (towns[town] || 0) + 1; });
      var most = zoom < 5 ? 40 : 70;
      for (var i = 0; i < shown.length && written < most; i++) {
        var item = shown[i];
        var text = placeLabel(item.place, zoom, towns);
        if (text === "" || used[text]) continue;
        var width = textWidth(text, "place");
        var gap = item.reach + 3;
        var spots = [
          { x: item.at.x + gap, y: item.at.y - LABEL_HEIGHT / 2 },
          { x: item.at.x - gap - width, y: item.at.y - LABEL_HEIGHT / 2 },
          { x: item.at.x - width / 2, y: item.at.y - gap - LABEL_HEIGHT },
          { x: item.at.x - width / 2, y: item.at.y + gap }
        ];
        // The few largest places in view may write their name over much smaller piles; every other name keeps clear of them.
        var least = i < 6 ? item.core * 0.8 : 0;
        for (var k = 0; k < spots.length; k++) {
          var box = { x: spots[k].x, y: spots[k].y, w: width, h: LABEL_HEIGHT };
          if (box.x < 2 || box.y < 2 || box.x + box.w > size.x - 2 || box.y + box.h > size.y - 2) continue;
          var free = !taken.some(function (other) { return overlaps(box, other); }) && !bubbles.some(function (other) { return overlaps(box, other); }) && !shown.some(function (other) {
            if (other === item || other.core < least) return false;
            // A name may lie on a very large pile only when its own place lies on that pile too.
            if (other.reach > 40 && Math.hypot(item.at.x - other.at.x, item.at.y - other.at.y) < other.reach) return false;
            return overlaps(box, other.box);
          });
          if (!free) continue;
          taken.push(box);
          used[text] = true;
          written += 1;
          putLabel(placesPane, "place", text, box, origin);
          break;
        }
      }
    }

    taken = taken.concat(bubbles);
    var under = [];
    if (basemap) {
      if (zoom >= 5 && zoom <= 8) under = under.concat(basemap.waters);
      if (zoom >= 3 && zoom <= 7) under = under.concat(basemap.countries);
      if (zoom >= 6 && zoom <= 9) under = under.concat(basemap.provinces);
    }
    // Towns from the map itself come last, and only where no place with protests already carries a name.
    var townsWritten = 0;
    under = under.concat(townsInView(zoom).filter(function (town) { return !used[town.text]; }));

    under.forEach(function (item) {
      var minor = item.kind === "town" || item.kind === "landmark";
      if (minor && townsWritten >= 70) return;
      var at = map.latLngToContainerPoint([item.lat, item.lon]);
      if (!inView(at)) return;
      if (minor && shown.some(function (pile) { return Math.hypot(pile.at.x - at.x, pile.at.y - at.y) < pile.reach + 14; })) return;
      var width = textWidth(item.text, item.kind);
      var box = { x: at.x - width / 2, y: at.y - LABEL_HEIGHT / 2, w: width, h: LABEL_HEIGHT };
      if (box.x < 2 || box.y < 2 || box.x + box.w > size.x - 2 || box.y + box.h > size.y - 2) return;
      if (taken.some(function (other) { return overlaps(box, other); })) return;
      // A name with dots all over it can't be read, so it is left out.
      var covered = 0;
      for (var j = 0; j < shown.length && covered < 2; j++) { if (overlaps(box, shown[j].box)) covered += shown[j].reach > 40 ? 2 : 1; }
      if (covered >= (minor ? 1 : 2)) return;
      taken.push(box);
      if (minor) { townsWritten += 1; used[item.text] = true; }
      putLabel(namesPane, item.kind, item.text, box, origin);
    });
  }

  // ---------- the dots ----------

  // The layer that draws the protests. Leaflet moves and scales its canvas with the map, as it does for its own layers.
  var DotsLayer = L.Renderer.extend({
    _initContainer: function () {
      this._container = document.createElement("canvas");
      this._ctx = this._container.getContext("2d");
    },
    _destroyContainer: function () {
      L.DomUtil.remove(this._container);
      delete this._ctx;
      delete this._container;
    },
    // Leaflet calls this when the map has moved or has a new zoom level: the canvas takes its new place and is drawn again.
    _update: function () {
      if (this._map._animatingZoom && this._bounds) return;
      L.Renderer.prototype._update.call(this);
      var size = this._bounds.getSize();
      this._ratio = L.Browser.retina ? 2 : 1;
      L.DomUtil.setPosition(this._container, this._bounds.min);
      this._container.width = this._ratio * size.x;
      this._container.height = this._ratio * size.y;
      this._container.style.width = size.x + "px";
      this._container.style.height = size.y + "px";
      this.fire("update");
      drawDots();
    }
  });

  function drawShape(ctx, shape, x, y, r, outline) {
    ctx.beginPath();
    if (shape === "square") {
      var half = r * 0.89;
      ctx.rect(x - half, y - half, 2 * half, 2 * half);
    } else if (shape === "triangle") {
      ctx.moveTo(x, y - r * 1.4);
      ctx.lineTo(x + r * 1.21, y + r * 0.7);
      ctx.lineTo(x - r * 1.21, y + r * 0.7);
      ctx.closePath();
    } else if (shape === "diamond") {
      var reach = r * 1.25;
      ctx.moveTo(x, y - reach);
      ctx.lineTo(x + reach, y);
      ctx.lineTo(x, y + reach);
      ctx.lineTo(x - reach, y);
      ctx.closePath();
    } else {
      ctx.arc(x, y, r, 0, 6.2832);
    }
    ctx.fill();
    if (outline) ctx.stroke();
  }

  // A prison: a violet circle with a light triangle in it.
  function drawPrison(ctx, x, y, r) {
    ctx.fillStyle = TYPES[3].color;
    ctx.strokeStyle = "rgba(11, 15, 23, 0.9)";
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, 6.2832);
    ctx.fill();
    ctx.stroke();
    if (r < 5) return;
    ctx.fillStyle = "rgba(255, 255, 255, 0.92)";
    ctx.beginPath();
    ctx.moveTo(x, y - r * 0.52);
    ctx.lineTo(x + r * 0.48, y + r * 0.34);
    ctx.lineTo(x - r * 0.48, y + r * 0.34);
    ctx.closePath();
    ctx.fill();
  }

  // Draws every protest in view as its own dot, and remembers where each dot is.
  function drawDots() {
    if (!dotsLayer || !dotsLayer._ctx || !dotsLayer._bounds) return;
    var ctx = dotsLayer._ctx;
    var bounds = dotsLayer._bounds;
    var size = bounds.getSize();
    var ratio = dotsLayer._ratio || 1;
    ctx.setTransform(ratio, 0, 0, ratio, -bounds.min.x * ratio, -bounds.min.y * ratio);
    ctx.clearRect(bounds.min.x, bounds.min.y, size.x, size.y);
    drawn.count = 0;
    drawn.piles = [];
    drawn.byKey = new Map();
    drawn.prisons = [];
    if (!data || state.view !== "map") return;

    var zoom = map.getZoom();
    var radius = dotRadius(zoom);
    var shaped = radius >= 2.6;    // smaller than this, every dot is round: a shape of a few pixels can't be told apart
    var outline = radius >= 2.4;
    if (drawn.xs.length < visible.length) {
      drawn.xs = new Float32Array(visible.length);
      drawn.ys = new Float32Array(visible.length);
      drawn.who = new Int32Array(visible.length);
      drawn.next = new Int32Array(visible.length);
    }
    drawn.radius = radius;
    drawn.left = bounds.min.x;
    drawn.top = bounds.min.y;
    drawn.cols = Math.ceil(size.x / CELL) + 1;
    drawn.rows = Math.ceil(size.y / CELL) + 1;
    if (drawn.head.length < drawn.cols * drawn.rows) drawn.head = new Int32Array(drawn.cols * drawn.rows);
    drawn.head.fill(-1);

    ctx.lineWidth = 0.8;
    ctx.strokeStyle = "rgba(11, 15, 23, 0.85)";
    var chosen = selectedProtest();
    var chosenAt = null;
    var color = "";
    if (state.style !== "dots") { drawPlaces(ctx, bounds, zoom, chosen); return; }
    // A prison is one larger circle. The other protests of the same place lie around it, so the circle never covers them.
    // Zoomed out to the world, a prison stays small, so the dots around it can still be seen.
    var prisonRadius = zoom < 4 ? Math.max(3.4, 1.6 * radius) : Math.max(5.5, 1.9 * radius);
    var jails = [];
    drawn.prisons = [];
    data.places.forEach(function (place) {
      var list = view.byPlace.get(place.key);
      if (!list) return;
      var others = list;
      var jailed = 0;
      if (place.prisonTotal) {
        others = list.filter(function (it) { return it.type !== 3; });
        jailed = list.length - others.length;
      }
      var count = others.length;
      var centre = map.latLngToLayerPoint([place.lat, place.lon]);
      var hole = jailed ? prisonRadius + (count ? radius * 1.3 + 1.5 : 0) : 0;
      var reach = pileRadius(count, zoom);
      var outer = Math.sqrt(hole * hole + reach * reach);
      var extent = Math.max(count ? outer + radius : 0, jailed ? prisonRadius + 2 : 0);
      var margin = extent + (jailed ? 16 : 0);
      if (centre.x + margin < bounds.min.x || centre.x - margin > bounds.max.x || centre.y + margin < bounds.min.y || centre.y - margin > bounds.max.y) return;
      // core: how large the pile would be without its prison; names are ranked against that.
      var core = count ? reach + radius : prisonRadius;
      var pile = { place: place, x: centre.x, y: centre.y, count: count, extent: extent, core: core, free: liesFree(count, zoom), jailed: jailed };
      drawn.piles.push(pile);
      drawn.byKey.set(place.key, pile);
      if (jailed) jails.push(pile);
      while (turns.cos.length < count) {
        turns.cos.push(Math.cos(turns.cos.length * GOLDEN_ANGLE));
        turns.sin.push(Math.sin(turns.sin.length * GOLDEN_ANGLE));
      }
      for (var i = 0; i < count; i++) {
        var item = others[i];
        var distance = count > 1 || hole ? Math.sqrt(hole * hole + reach * reach * (i + 0.5) / count) : 0;
        var x = centre.x + distance * turns.cos[i];
        var y = centre.y + distance * turns.sin[i];
        var type = TYPES[item.type];
        if (type.color !== color) { color = type.color; ctx.fillStyle = color; }
        drawShape(ctx, shaped ? type.shape : "circle", x, y, radius, outline);
        if (item === chosen) chosenAt = [x, y, type];
        var col = Math.floor((x - drawn.left) / CELL);
        var row = Math.floor((y - drawn.top) / CELL);
        if (col < 0 || row < 0 || col >= drawn.cols || row >= drawn.rows) continue;
        var k = drawn.count;
        drawn.count += 1;
        drawn.xs[k] = x;
        drawn.ys[k] = y;
        drawn.who[k] = item.index;
        drawn.next[k] = drawn.head[row * drawn.cols + col];
        drawn.head[row * drawn.cols + col] = k;
      }
    });

    // The prisons lie on top of all dots.
    jails.forEach(function (pile) {
      drawPrison(ctx, pile.x, pile.y, prisonRadius);
      drawn.prisons.push({ place: pile.place, x: pile.x, y: pile.y, r: prisonRadius, count: pile.jailed, bubble: null });
    });
    // The protest that is open gets a white ring and lies on top. An open place or prison gets a ring around it.
    ctx.strokeStyle = "#ffffff";
    ctx.lineWidth = 2;
    var openJail = null;
    if (chosen && chosen.type === 3) openJail = chosen.placeKey;
    else if (state.key && !state.row && state.prison) openJail = state.key;
    if (openJail) {
      var jail = drawn.prisons.find(function (j) { return j.place.key === openJail; });
      if (jail) {
        ctx.beginPath();
        ctx.arc(jail.x, jail.y, jail.r + 3, 0, 6.2832);
        ctx.stroke();
      }
    } else if (chosenAt) {
      ctx.fillStyle = chosenAt[2].color;
      drawShape(ctx, shaped ? chosenAt[2].shape : "circle", chosenAt[0], chosenAt[1], radius, false);
      ctx.beginPath();
      ctx.arc(chosenAt[0], chosenAt[1], radius + 3.5, 0, 6.2832);
      ctx.stroke();
    } else if (state.key && !state.row) {
      var open = drawn.byKey.get(state.key);
      if (open) {
        ctx.beginPath();
        ctx.arc(open.x, open.y, open.extent + 3, 0, 6.2832);
        ctx.stroke();
      }
    }
  }

  // The size of a place's circle: the same small circle everywhere, or (style "big") a circle whose area grows with the
  // number of protests, up to a limit, so one busy place never covers a region.
  function placeRadius(count, zoom) {
    if (state.style === "big") {
      var scale = zoom <= 3 ? 0.8 : zoom <= 5 ? 1 : 1.25;
      return scale * Math.min(16, 2.2 + 1.25 * Math.sqrt(count));
    }
    return Math.min(5, 2.6 + 0.3 * Math.max(0, zoom - 3));
  }

  // One circle per place, in the colour of the kind of protest most common there.
  function drawPlaces(ctx, bounds, zoom, chosen) {
    ctx.lineWidth = 0.8;
    ctx.strokeStyle = "rgba(11, 15, 23, 0.85)";
    var tally = [0, 0, 0, 0, 0];
    data.places.forEach(function (place) {
      var list = view.byPlace.get(place.key);
      if (!list) return;
      var count = list.length;
      var r = placeRadius(count, zoom);
      var centre = map.latLngToLayerPoint([place.lat, place.lon]);
      if (centre.x + r < bounds.min.x || centre.x - r > bounds.max.x || centre.y + r < bounds.min.y || centre.y - r > bounds.max.y) return;
      tally[0] = tally[1] = tally[2] = tally[3] = tally[4] = 0;
      list.forEach(function (it) { tally[it.type] += 1; });
      var main = 0;
      for (var t = 1; t < 5; t++) if (tally[t] > tally[main]) main = t;
      ctx.fillStyle = TYPES[main].color;
      ctx.globalAlpha = state.style === "big" ? 0.85 : 1;
      ctx.beginPath();
      ctx.arc(centre.x, centre.y, r, 0, 6.2832);
      ctx.fill();
      ctx.globalAlpha = 1;
      ctx.stroke();
      var pile = { place: place, x: centre.x, y: centre.y, count: count, extent: r, core: r, free: true, jailed: 0, r: r };
      drawn.piles.push(pile);
      drawn.byKey.set(place.key, pile);
    });
    var openKey = chosen ? chosen.placeKey : state.key && !state.row ? state.key : "";
    var open = openKey ? drawn.byKey.get(openKey) : null;
    if (open) {
      ctx.strokeStyle = "#ffffff";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(open.x, open.y, open.r + 3, 0, 6.2832);
      ctx.stroke();
    }
  }

  // The place whose circle lies under a point; of overlapping circles, the one whose centre is nearest.
  function placeAt(point, slack) {
    var best = null;
    var bestDistance = Infinity;
    drawn.piles.forEach(function (pile) {
      var dx = pile.x - point.x;
      var dy = pile.y - point.y;
      var distance = Math.sqrt(dx * dx + dy * dy);
      if (distance <= pile.r + slack && distance < bestDistance) { best = pile; bestDistance = distance; }
    });
    return best;
  }

  // The dot nearest to a point of the map, if one lies within reach: its number in the last drawing, or -1.
  function dotAt(point, slack) {
    if (drawn.count === 0) return -1;
    var reach = drawn.radius + slack;
    var best = -1;
    var bestDistance = reach * reach;
    var col0 = Math.max(0, Math.floor((point.x - reach - drawn.left) / CELL));
    var col1 = Math.min(drawn.cols - 1, Math.floor((point.x + reach - drawn.left) / CELL));
    var row0 = Math.max(0, Math.floor((point.y - reach - drawn.top) / CELL));
    var row1 = Math.min(drawn.rows - 1, Math.floor((point.y + reach - drawn.top) / CELL));
    for (var row = row0; row <= row1; row++) {
      for (var col = col0; col <= col1; col++) {
        for (var k = drawn.head[row * drawn.cols + col]; k >= 0; k = drawn.next[k]) {
          var dx = drawn.xs[k] - point.x;
          var dy = drawn.ys[k] - point.y;
          var distance = dx * dx + dy * dy;
          // Of two dots at the same distance, the one drawn later lies on top.
          if (distance < bestDistance || (distance === bestDistance && k > best)) { bestDistance = distance; best = k; }
        }
      }
    }
    return best;
  }

  // The prison under a point (its circle or its bubble), if any.
  function prisonAt(point, slack) {
    var best = null;
    var bestDistance = Infinity;
    drawn.prisons.forEach(function (jail) {
      var dx = jail.x - point.x;
      var dy = jail.y - point.y;
      var distance = dx * dx + dy * dy;
      var b = jail.bubble;
      var onBubble = b && point.x >= b.x - slack && point.x <= b.x + b.w + slack && point.y >= b.y - slack && point.y <= b.y + b.h + slack;
      if ((distance <= (jail.r + slack) * (jail.r + slack) || onBubble) && distance < bestDistance) { best = jail; bestDistance = distance; }
    });
    return best;
  }

  function clearHover() {
    if (hoverOn === "") return;
    hoverOn = "";
    hoverRing.hidden = true;
    if (map.hasLayer(hoverNote)) map.removeLayer(hoverNote);
    map.getContainer().style.cursor = "";
  }

  function showHover(id, x, y, reach, text) {
    if (hoverOn === id) return;
    hoverOn = id;
    hoverRing.style.width = 2 * reach + "px";
    hoverRing.style.height = 2 * reach + "px";
    L.DomUtil.setPosition(hoverRing, L.point(Math.round(x - reach), Math.round(y - reach)));
    hoverRing.hidden = false;
    var label = document.createElement("span");
    label.textContent = text;
    hoverNote.setLatLng(map.layerPointToLatLng([x, y - reach])).setContent(label);
    if (!map.hasLayer(hoverNote)) hoverNote.addTo(map);
    map.getContainer().style.cursor = "pointer";
  }

  // Under the pointer: a dot that lies free says which protest it is; a pressed pile says how many it holds.
  function onMapHover(event) {
    if (zooming || !data) return;
    if (state.style !== "dots") {
      var at = placeAt(event.layerPoint, 2);
      if (!at) { clearHover(); return; }
      showHover("k" + at.place.key, at.x, at.y, at.r + 3, at.place.name + ": " + plural(at.count, "protest", "protests") + ". Click to see them");
      return;
    }
    var jail = prisonAt(event.layerPoint, 2);
    if (jail) {
      showHover("j" + jail.place.key, jail.x, jail.y, jail.r + 3, (jail.place.prison || jail.place.name) + ": " + plural(jail.count, "hunger strike", "hunger strikes") + ". Click to see them");
      return;
    }
    var k = dotAt(event.layerPoint, 3);
    if (k < 0) { clearHover(); return; }
    var protest = data.protests[drawn.who[k]];
    var pile = drawn.byKey.get(protest.placeKey);
    if (!pile) { clearHover(); return; }
    if (pile.free) showHover("p" + protest.row, drawn.xs[k], drawn.ys[k], drawn.radius + 3, formatDate(protest.date) + " · " + (protest.name || "Untitled"));
    else showHover("k" + pile.place.key, pile.x, pile.y, pile.extent + 2, pile.place.name + ": " + plural(pile.count, "protest", "protests") + ". Click to zoom in");
  }

  // A click on a dot that lies free opens that protest. A click on a pressed pile zooms in to where its dots lie free;
  // on a wide screen the list of that place opens beside the map as well.
  function onMapClick(event) {
    if (zooming || !data) return;
    if (state.style !== "dots") {
      var at = placeAt(event.layerPoint, coarsePointer() ? 8 : 2);
      if (!at) return;
      if (state.embed) { openPlace(at.place.key); return; }
      clearHover();
      state.row = 0;
      state.key = at.place.key;
      state.prison = false;
      expanded.place = false;
      refresh({ base: false, push: true });
      return;
    }
    var jail = prisonAt(event.layerPoint, coarsePointer() ? 8 : 2);
    if (jail) { clearHover(); openPrison(jail.place.key, true); return; }
    var k = dotAt(event.layerPoint, coarsePointer() ? 9 : 3);
    if (k < 0) return;
    var protest = data.protests[drawn.who[k]];
    var pile = drawn.byKey.get(protest.placeKey);
    if (!pile) return;
    clearHover();
    if (pile.free) { openProtest(protest.row, true, true); return; }
    if (state.embed) { openPlace(pile.place.key); return; }
    var zoom = Math.floor(map.getZoom()) + 1;
    while (zoom < map.getMaxZoom() && !liesFree(pile.count, zoom)) zoom += 1;
    if (!narrowScreen()) {
      state.row = 0;
      state.key = pile.place.key;
      state.prison = false;
      expanded.place = false;
      refresh({ base: false, push: true });
    }
    map.setView([pile.place.lat, pile.place.lon], zoom, { animate: !reducedMotion() });
  }

  function anyDotInView() {
    var size = map.getSize();
    var origin = map.containerPointToLayerPoint([0, 0]);
    return drawn.piles.some(function (pile) {
      var x = pile.x - origin.x;
      var y = pile.y - origin.y;
      return x >= 0 && y >= 0 && x <= size.x && y <= size.y;
    });
  }

  // Draws the protests in view, the lines to Tehran and the names.
  function paint() {
    if (!map || !data || zooming) return;
    var zoom = map.getZoom();
    var lines = [];
    var sum = 0;
    if (state.links || (intro && intro.phase === "lines")) {
      view.byPlace.forEach(function (list, key) {
        var place = data.placeByKey.get(key);
        if (!place.arc) return;
        lines.push(place.arc);
        sum += place.order + 1;
      });
    }
    // The lines are only set again when another set of cities is shown: while the timeline plays, most steps add none.
    var signature = lines.length + ":" + sum;
    if (signature !== linksDrawn && !(intro && intro.phase !== "lines")) { linksDrawn = signature; linksLine.setLatLngs(lines); }
    // Close to Tehran every line meets, so the lines fade as the map zooms in.
    var opacity = zoom <= 3 ? 0.38 : zoom <= 5 ? 0.24 : zoom <= 7 ? 0.12 : 0.06;
    if (opacity !== linksOpacity) { linksOpacity = opacity; linksLine.setStyle({ opacity: opacity }); }
    clearHover();
    drawDots();
    // Placing the names is the slowest part. While the timeline plays they are placed a few times a second, not at every step.
    var now = Date.now();
    if (!playTimer || now - namesAt > 320) { namesAt = now; drawLabels(); }
  }

  // ---------- the opening: lines to Tehran, then a spark along every line ----------

  // When the map opens, every city abroad is joined to Tehran for a few seconds. Then a spark runs
  // along every line to Tehran, taking the line away behind it; all sparks arrive at the same moment.
  // In Tehran the sparks fly out again and become the lion and sun, with "Javid Shah" under it.
  var INTRO_HOLD = 3000;
  var INTRO_FLY = 3000;
  var INTRO_LAND = 5400;

  // The line drawing of the lion and sun of Iran's historic flag, as lines of points. A point is two
  // letters for x and two for y, in base 36, on a grid of 1,296 steps across the width; a dash ends a line.
  var LION_RATIO = 0.6775;
  var LION_LINES = "2haz2k80315y3z404n325m226n1b7i0u9i07bj04co0bdb0m-k06zk46vk005l004kx68kx6wl070-db0nb6119c1o7k2p6a3y5e574q6v4e8o4cay-dc0ne10s-fd1bg80y-os0ypn1b-ga0yit6y-or0ym770-8i1b7g1t672p5b3o4m4q445s3p723h8k3eap-i07afd1c-pn1cn07c-zo2qzg2eyz27yc2axu2p-vy34w72nwu2cxg2gxt2p-vz35wo36x43bxi3qxj4axg4jx04vwi4ww34pug31ty2pt62hsr2hs52nrp2vr73cqt40qm4pqo5n-zn2syx30yj3cyd3uyb4jy54wxm5hwz5pw95ovp5gtr3jt53bsv3bss3e-i732j32y-mt32ly2y-j42yju6tk06z-l070l66slx2y-j06vi732-lz6ymt32-be3wbs3ac037c83hce3y-91389n3dai3z-et38e23gdc3z-903a8z3t8n4n8q5c-f54aeu3oeu3a-rj4mri4ern44s13nsj3dss3e-aw3ean3maj3z-ch3yct3hd03ed73mdc3z-rj4msr3j-st3jtg46tg4brs5t-9n4k9d3v-eg3ve64k-pj44q94m-fj44ht7d-ph44n67g-f54af55c-e54mdt4qdk50-9b5d9b4w9m4m-ei5dei4ye74m-nv7yq94m-rp5trg5arg4qrj4m-f65dfq60g26n-7a8681648q5e-qn5oq660o181-r16hqo5o-rr5urt61sl6puc7pup7t-9g788y6t8w6i9462-ej64ep6nem6we678-9u6eaa68ap68b86kbd6vbd7ob881av8dat8nav8qb78qbe8ybt91-cs8pcq8dcb7yc77eca6qci6gcw68dc68du6e-rl72r36i-ol8qr06i-h580h17pgb6pg56n-g16og67agi7t-dd6scq71-ab6tay72-rm74sf7n-op8vrj74-9j9d978u928b957s9g7a-e67aei7yei8he49d-k07djg7jj47i-ky7dk17d-l07dll7jlx7i-vs7gur7t-vt7gw48c-ly7im37omu7u-j37jiy7oi77u-td86sx7usg7o-sd7pp69m-mu7umz81no8c-ur7uvv8i-hd8bhn8ai67v-tf87ug8nul8t-769k7a907t88-pb9std88-g28agk8y-gm8zh28phc8c-od8znz8qno8c-vx8jwp9dx5a7x9bdx3c4wrcowdd1vpdguodptndq-cs8pce8qc88ybt91-qzbkr5bqtycov3cnvucbw5bzwcbiwdapwaabvy9svi9cux8wum8u-pfaoui8yul8u-oz9toi9bof90-9i9e8nam-ezame49e-6kbg6yao7v9s7w9m-bs9mbh9saq9u-cv9uc69sbu9m-hhb5g59yg29o-a49q9hb4-e5b5di9q-pcaop7akoz9u-atanaoacap9v-ctancyaccw9v-pfatuaa5ugb1-asaoa4c0-dic0ctao-3daq2haz-4baz3gaq-7jbg84au-gcbkfoav-bhawb6cg-c6aycgcg-0abj0sb51zb52haz-6jbh60b54tb54caz-izbwi7bchib4-qzbkr6bgufb2-hgb6hebmh0bogdbk-7ibg6kbi-8wbg8gc5-7jbh7ebw7ece-j1bwlfc1o5bkpdbi-qzbkpgbi-eubjfaca-0abj0tby21by2hc4-6ibj5zby4qby4cc4-fbcbfschgacigdc5gcbm-9ecs9tby-jackj0by-e5cudwc1-3icc4bc4-2ic53gcc-8gc57scg7gcg-9ecs8ud28id28ecw8gc5-i3cshkc6-ajd6aqcc-cvccczd8-faccfacyf1dbe6cv-7ech70dd-2icp3gci-4bck3hci-bscjbqdd-4cck5ud470dd-i4csiuctjacn-2hcp25d425dd2cdn-9ecs9jdg9pdnaid7-hndti0dui4dpi3ct-gmcwh0dj-d0dadhdpdsdte1dee4cw-tldqsgd8rtd2-bqddbadvaye0apdqajd7-bqddc1ducae2cge2cpdscyda-71eg70dd-8cdj7zea-fue7fjdj-2ddo37dq4adk4mdu4me44geb-fve8geejgvekh0e7h0dm-2cee27e52cdo-tmdsu9ewufgkunhdv3hwvvigw7jdw9kn-hmdui0ezi0fkhpfnh5fj-eee1emet-97eu9he4-7zea72eh-7zea80eu85f788fb8qf8-eneuf5f7fkfbfsf0fuea-2deg3iej4eec-4ef44mev4mem4ged-d7eedbf8-2beh27ew2cf6-anejajf8-byekbwfd-aifa9zfs9kfw9bfj97ev-emevehfhe8fudwfsdcfa-2df73kfb4df5-4ef64ifn3zg0-pxfqpofepcf8orf7obfe-3yg138g22jfy2afq2bf8-9ph194hc8yhc8th78ogo8sfa-ajfaaug0b1g8bcg5bwfe-dafacsg6cjg5byfe-jnfgk6fyl0ghm3gymph1-h4fkh6gch2go-g2gdftfq-9tin7eh16hg151gc4bga3zg2-lohnk7h1jdghj0g1-qjg6qxh5rbhus4iltsjf-ewgzeog7-svjtrvjgr4ixqci1pmgpp7gcovg7ocg7nrggnagu-h2gog4ge-g2ggg1h4fwhdfkhceyh0-dnhedjgk-ibgnish6jchkkji4-b0hhb4gp-cchiccgs-p1knp1jiooigo3i3nmhmnagw-9qh19wht-ewh1ethieihwe6htdohg-j9iii5huhih4-mph2mmham6hjlphn-cchjcvi4d5i6dnhg-hzish7i9gvhvgphi-9yhua5i0abi0azhi-b0hibji9bsi6cbhj-fwhug6ifgpiz-9uin9vhu-lliolaifl6i4-fij4f1i7-kiiajsii-kjiakoill1iy-i0ititirj9ij-jsijjtipkfjal0jmlojt-akjpa7jb9uio-hzithwixhcj0gqj0-gpj0gdj5fjj5-e4jueuk1f1jafij5-52o550nm54nc5omp66mf6um77vm78ymd98ly9vkjakjr-ljmdlolzljl3ljkbloju-svjuspkfsullssmcqvm7q0mfpgmroxncotnlovo5-dglddwkje2jv-tjm9tvk7-onkooulg-w1lgvuko-n6kumylvmlmt-9wmxatlrb8kz-ctm0cylud0la-onmcoflh-vtmcvslyvmll-cdlucbmdc4mo-lhmdkhm7jgm7ismfiamphqnbhmnmhoo5-o1manlncn0o4-v9mautnau7o4-bpmfado4-imo7innrj1najrn0kdmz-rnmyqun0q4ncpunopso7-61o762nr6dnc77n07vmz-94o68jo57joc-aco594o6-l4o7mxo5-rcocsgo5-sio5tdo9u6o5-2po952o5-52o55doa60o9-hoo5ado5-hoo5hzoailo9-nuo6n0o5-ovo5nxo6-pro9p6oaovo5-x5o9u7o5-k5ocl4o7";
  var lionShape = null;

  // Reads the lines once and puts a spark on them at every 1/48 of the width.
  function lionOf() {
    if (lionShape) return lionShape;
    var lines = LION_LINES.split("-").map(function (text) {
      var points = [];
      for (var i = 0; i + 3 < text.length; i += 4) {
        points.push([parseInt(text.slice(i, i + 2), 36) / 1295, parseInt(text.slice(i + 2, i + 4), 36) / 1295]);
      }
      return points;
    });
    // The same "random" numbers on every visit, so the lion always forms in the same way.
    var seed = 7;
    function next() { seed = (seed * 16807) % 2147483647; return seed / 2147483647; }
    var sparks = [];
    var step = 1 / 48;
    lines.forEach(function (points) {
      var due = 0;
      for (var i = 0; i < points.length - 1; i++) {
        var dx = points[i + 1][0] - points[i][0];
        var dy = points[i + 1][1] - points[i][1];
        var length = Math.sqrt(dx * dx + dy * dy);
        while (due <= length) {
          var share = length === 0 ? 0 : due / length;
          sparks.push({ x: points[i][0] + dx * share, y: points[i][1] + dy * share, wait: next(), turn: next() - 0.5 });
          due += step;
        }
        due -= length;
      }
    });
    lionShape = { lines: lines, sparks: sparks, spots: new Float32Array(sparks.length * 2) };
    return lionShape;
  }
  var intro = null;

  function startIntro() {
    if (reducedMotion() || state.embed || state.view !== "map" || state.row || state.key) return;
    intro = { phase: "lines", timer: 0, frame: 0, canvas: null, places: [], begun: 0 };
    // The golden lines and the lion are made of light: on a light map the map itself is dimmed for as long as they show.
    $("map").classList.toggle("dimmed", themeOf().labels === "light");
    linksDrawn = "";
    paint();
    intro.timer = window.setTimeout(flyIntro, INTRO_HOLD);
  }

  function stopIntro() {
    if (!intro) return;
    window.clearTimeout(intro.timer);
    window.cancelAnimationFrame(intro.frame);
    if (intro.canvas) intro.canvas.remove();
    $("map").classList.remove("dimmed");
    intro = null;
    linksDrawn = "";
  }

  function flyIntro() {
    if (!intro) return;
    view.byPlace.forEach(function (list, key) {
      var place = data.placeByKey.get(key);
      if (place.arc) intro.places.push(place);
    });
    if (intro.places.length === 0) { stopIntro(); paint(); return; }
    var box = $("map");
    intro.canvas = el("canvas", { class: "sparks", "aria-hidden": "true" });
    box.appendChild(intro.canvas);
    intro.phase = "fly";
    intro.begun = window.performance.now();
    intro.frame = window.requestAnimationFrame(introFrame);
  }

  function introFrame(now) {
    if (!intro) return;
    var canvasEl = intro.canvas;
    var box = $("map");
    var ratio = window.devicePixelRatio || 1;
    var w = box.clientWidth;
    var h = box.clientHeight;
    if (canvasEl.width !== Math.round(w * ratio) || canvasEl.height !== Math.round(h * ratio)) {
      canvasEl.width = Math.round(w * ratio);
      canvasEl.height = Math.round(h * ratio);
      canvasEl.style.width = w + "px";
      canvasEl.style.height = h + "px";
    }
    var ctx = canvasEl.getContext("2d");
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    ctx.clearRect(0, 0, w, h);
    var elapsed = now - intro.begun;
    var gold = "242, 193, 78";
    if (elapsed < INTRO_FLY) {
      // Slow at first, faster towards Tehran. Every spark covers the same share of its own line, so all arrive together.
      var p = elapsed / INTRO_FLY;
      var at = 1 - p * p * (3 - 2 * p);
      linksLine.setLatLngs(intro.places.map(function (place) { return arcOf(place.lat, place.lon, at); }));
      if (!zooming) {
        ctx.globalCompositeOperation = "lighter";
        ctx.lineCap = "round";
        intro.places.forEach(function (place) {
          var head = map.latLngToContainerPoint(arcAt(place.lat, place.lon, at));
          var tail = map.latLngToContainerPoint(arcAt(place.lat, place.lon, Math.min(1, at + 0.08)));
          if ((head.x < -40 || head.x > w + 40 || head.y < -40 || head.y > h + 40) && (tail.x < -40 || tail.x > w + 40 || tail.y < -40 || tail.y > h + 40)) return;
          var trail = ctx.createLinearGradient(tail.x, tail.y, head.x, head.y);
          trail.addColorStop(0, "rgba(" + gold + ", 0)");
          trail.addColorStop(1, "rgba(" + gold + ", 0.7)");
          ctx.strokeStyle = trail;
          ctx.lineWidth = 1.6;
          ctx.beginPath();
          ctx.moveTo(tail.x, tail.y);
          ctx.lineTo(head.x, head.y);
          ctx.stroke();
          ctx.fillStyle = "rgba(" + gold + ", 0.16)";
          ctx.beginPath();
          ctx.arc(head.x, head.y, 4.5, 0, 6.2832);
          ctx.fill();
          ctx.fillStyle = "rgba(255, 246, 216, 0.95)";
          ctx.beginPath();
          ctx.arc(head.x, head.y, 1.6, 0, 6.2832);
          ctx.fill();
        });
      }
    } else if (elapsed < INTRO_FLY + INTRO_LAND) {
      // All sparks are in Tehran: a flash, and then they fly out again and become the lion and sun.
      if (intro.phase === "fly") { intro.phase = "land"; linksLine.setLatLngs([]); }
      var since = elapsed - INTRO_FLY;
      var out = since > INTRO_LAND - 900 ? Math.max(0, (INTRO_LAND - since) / 900) : 1;
      var centre = map.latLngToContainerPoint(TEHRAN);
      var shape = lionOf();
      // The lion stands over Tehran, as large as the map allows, with room for the words under it.
      var size = Math.max(140, Math.min(380, w * 0.7, (h - 110) / LION_RATIO));
      var tall = size * LION_RATIO;
      var left = Math.max(8, Math.min(w - size - 8, centre.x - size / 2));
      var top = Math.max(8, Math.min(h - tall - 78, centre.y - tall * 0.55));
      var midX = left + size / 2;
      var midY = top + tall / 2 + 16;
      // A soft dark veil behind it, so that the lion stands out from the dots of the map.
      var veil = Math.min(1, since / 700) * out;
      ctx.globalCompositeOperation = "source-over";
      var shade = ctx.createRadialGradient(midX, midY, size * 0.2, midX, midY, size * 0.85);
      shade.addColorStop(0, "rgba(8, 11, 18, " + (0.82 * veil) + ")");
      shade.addColorStop(0.62, "rgba(8, 11, 18, " + (0.7 * veil) + ")");
      shade.addColorStop(1, "rgba(8, 11, 18, 0)");
      ctx.fillStyle = shade;
      ctx.fillRect(midX - size * 0.85, midY - size * 0.85, size * 1.7, size * 1.7);
      ctx.globalCompositeOperation = "lighter";
      // The flash in Tehran: it widens and fades.
      var q = Math.min(1, since / 1000);
      ctx.fillStyle = "rgba(255, 246, 216, " + (0.9 * (1 - q)) + ")";
      ctx.beginPath();
      ctx.arc(centre.x, centre.y, 3 + 5 * (1 - q), 0, 6.2832);
      ctx.fill();
      [0, 0.18].forEach(function (delay) {
        var k = Math.max(0, Math.min(1, (q - delay) / (1 - delay)));
        if (k <= 0) return;
        ctx.strokeStyle = "rgba(" + gold + ", " + (0.9 * (1 - k)) + ")";
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(centre.x, centre.y, 4 + 44 * Math.sqrt(k), 0, 6.2832);
        ctx.stroke();
      });
      // The lines of the drawing light up when most sparks are in their place.
      var lit = Math.max(0, Math.min(1, (since - 950) / 700)) * out;
      if (lit > 0) {
        ctx.strokeStyle = "rgba(" + gold + ", " + (0.6 * lit) + ")";
        ctx.lineWidth = 1.1;
        ctx.lineJoin = "round";
        ctx.lineCap = "round";
        ctx.beginPath();
        shape.lines.forEach(function (points) {
          points.forEach(function (point, i) {
            if (i === 0) ctx.moveTo(left + point[0] * size, top + point[1] * size);
            else ctx.lineTo(left + point[0] * size, top + point[1] * size);
          });
        });
        ctx.stroke();
      }
      // Every spark leaves Tehran after its own short wait, swings out in a curve and stops on the drawing.
      // At the end the sparks rise a little while they fade.
      var spots = shape.spots;
      shape.sparks.forEach(function (spark, i) {
        var u = Math.min(1, (since - 120 - spark.wait * 450) / 800);
        if (u <= 0) { spots[i * 2] = NaN; return; }
        var eased = 1 - Math.pow(1 - u, 3);
        var dx = left + spark.x * size - centre.x;
        var dy = top + spark.y * size - centre.y;
        var swing = Math.sin(u * 3.1416) * spark.turn * 0.5;
        spots[i * 2] = centre.x + dx * eased - dy * swing;
        spots[i * 2 + 1] = centre.y + dy * eased + dx * swing - (1 - out) * 12 * (0.4 + spark.wait);
      });
      // Four groups that twinkle out of step; for each group first the glow, then the bright core.
      for (var group = 0; group < 4; group++) {
        var twinkle = (0.74 + 0.26 * Math.sin(now / 170 + group * 1.571)) * out;
        for (var layer = 0; layer < 2; layer++) {
          var radius = layer === 0 ? 2.6 : 1.05;
          ctx.fillStyle = layer === 0 ? "rgba(" + gold + ", " + (0.13 * twinkle) + ")" : "rgba(255, 240, 190, " + (0.95 * twinkle) + ")";
          ctx.beginPath();
          for (var n = group; n < shape.sparks.length; n += 4) {
            if (isNaN(spots[n * 2])) continue;   // this spark has not left yet
            ctx.moveTo(spots[n * 2] + radius, spots[n * 2 + 1]);
            ctx.arc(spots[n * 2], spots[n * 2 + 1], radius, 0, 6.2832);
          }
          ctx.fill();
        }
      }
      // "Javid Shah" lights up under the lion, in Persian and in English, and fades away with it.
      var shown = Math.max(0, Math.min(1, (since - 1100) / 450)) * out;
      if (shown > 0) {
        ctx.globalCompositeOperation = "source-over";
        ctx.textAlign = "center";
        ctx.textBaseline = "alphabetic";
        ctx.save();
        ctx.translate(midX, top + tall + 52);
        ctx.shadowColor = "rgba(" + gold + ", " + (0.9 * shown) + ")";
        ctx.shadowBlur = 18;
        ctx.fillStyle = "rgba(255, 236, 170, " + shown + ")";
        ctx.font = "700 30px Vazirmatn, Tahoma, 'Segoe UI', sans-serif";
        ctx.fillText("جاوید شاه", 0, -20);
        ctx.font = "700 14px Inter, system-ui, sans-serif";
        ctx.fillStyle = "rgba(" + gold + ", " + shown + ")";
        if ("letterSpacing" in ctx) ctx.letterSpacing = "3px";
        ctx.fillText("JAVID SHAH", 0, 0);
        ctx.restore();
      }
    } else {
      stopIntro();
      paint();
      return;
    }
    intro.frame = window.requestAnimationFrame(introFrame);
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
    var jump = $("jump-news");
    if (jump) {
      var last = data.protests.reduce(function (best, it) { return !best || it.day > best.day ? it : best; }, null);
      var that = last ? data.protests.filter(function (it) { return it.day === last.day; }).length : 0;
      jump.hidden = !last || Boolean(state.row || state.key);
      if (last) $("jump-text").textContent = "Latest: " + formatDate(last.date) + ", " + plural(that, "protest", "protests") + (freshCount ? " \u00b7 " + fmt(freshCount) + " new since your last visit" : "");
    }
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
    $("kind").value = state.type;
    $("country").value = state.country;
    $("prov").value = state.prov;
    $("sort").value = state.sort;
    $("links").checked = state.links;
    $("media").checked = state.media;
    $("links-label").hidden = state.view !== "map";
    $("legend-links").hidden = !state.links;
    Array.prototype.forEach.call(document.querySelectorAll("[data-style]"), function (button) {
      button.setAttribute("aria-pressed", String(button.getAttribute("data-style") === state.style));
    });
    $("legend-note").textContent = state.style === "dots" ? "One dot is one protest"
      : state.style === "big" ? "One circle per place; a bigger circle means more protests. Colour: the most common kind there"
      : "One circle per place. Colour: the most common kind there";
    $("clear").hidden = !hasFilters();
  }

  var histBars = [];
  var histBase = null;
  var histShown = null;   // the first and last day whose bars are at full strength now

  function svg(tag, attrs) {
    var node = document.createElementNS("http://www.w3.org/2000/svg", tag);
    Object.keys(attrs).forEach(function (key) { node.setAttribute(key, attrs[key]); });
    return node;
  }

  // One bar per day, stacked by type. Heights follow the square root of the count,
  // because the largest days are more than ten times an ordinary day.
  function buildHist() {
    var n = data.lastDay + 1;
    var height = 36;
    var perType = TYPES.map(function () { return new Array(n).fill(0); });
    var totals = new Array(n).fill(0);
    base.forEach(function (it) { perType[it.type][it.day] += 1; totals[it.day] += 1; });
    var max = 1;
    for (var day = 0; day < n; day++) max = Math.max(max, totals[day]);
    var root = $("hist");
    root.setAttribute("viewBox", "0 0 " + n + " " + height);
    while (root.firstChild) root.removeChild(root.firstChild);
    histBars = [];
    for (var d = 0; d < n; d++) {
      if (totals[d] === 0) { histBars.push(null); continue; }
      var full = Math.max(1.5, height * Math.sqrt(totals[d] / max));
      var group = svg("g", {});
      var top = height;
      for (var s = 0; s < STACK.length; s++) {
        var part = (full * perType[STACK[s]][d]) / totals[d];
        if (part <= 0) continue;
        top -= part;
        group.appendChild(svg("rect", { x: d + 0.1, y: top, width: 0.8, height: part, fill: TYPES[STACK[s]].color }));
      }
      root.appendChild(group);
      histBars.push(group);
    }
    histBase = base;
    histShown = null;
  }

  function renderTimeline() {
    if (histBase !== base) buildHist();
    var from = state.from;
    var to = lastShownDay();
    // Days outside the period are dimmed. Only the bars that change are touched: while the timeline plays that is a few per step.
    var before = histShown;
    histBars.forEach(function (bar, day) {
      if (!bar) return;
      var inside = day >= from && day <= to;
      if (before && inside === (day >= before[0] && day <= before[1])) return;
      bar.setAttribute("opacity", inside ? "1" : "0.25");
    });
    histShown = [from, to];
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
  // The order of the list: newest first unless another order is chosen.
  var SORTS = [
    { id: "new", label: "Newest first" },
    { id: "old", label: "Oldest first" },
    { id: "place", label: "Place, A to Z" },
    { id: "region", label: "Country or province, A to Z" },
    { id: "kind", label: "Kind of protest" },
    { id: "sources", label: "Most sources first" }
  ];
  var orderedFor = null;
  var orderedList = [];
  function byText(a, b) { return a.localeCompare(b, "en", { sensitivity: "base" }); }
  function ordered() {
    if (state.view !== "list") return visible;
    if (orderedFor === visible && orderedList.sortKey === state.sort) return orderedList;
    var list = visible.slice();
    var newest = function (a, b) { return b.day - a.day || b.row - a.row; };
    var compare = {
      new: newest,
      old: function (a, b) { return a.day - b.day || a.row - b.row; },
      place: function (a, b) { return byText(a.name || "~", b.name || "~") || newest(a, b); },
      region: function (a, b) { return byText(regionOf(a) || "~", regionOf(b) || "~") || byText(a.name || "~", b.name || "~") || newest(a, b); },
      kind: function (a, b) { return a.type - b.type || newest(a, b); },
      sources: function (a, b) { return b.urls.length - a.urls.length || newest(a, b); }
    }[state.sort] || newest;
    list.sort(compare);
    list.sortKey = state.sort;
    orderedFor = visible;
    orderedList = list;
    return list;
  }

  function drawList() {
    var box = $("list");
    if (box.hidden) return;
    if (!listInner) { listInner = el("ol"); box.appendChild(listInner); }
    // A new set of filters or a new period starts the list from its top again; opening a protest does not.
    var signature = [state.region, state.type, state.country, state.prov, state.media, state.q, state.from, state.to, state.sort].join("|");
    if (listItems !== signature) { listItems = signature; box.scrollTop = 0; }
    var rows = ordered();
    $("list-count").textContent = rows.length === 0 ? "No protests match these filters" : plural(rows.length, "protest", "protests");
    listInner.style.height = rows.length * ROW + "px";
    var top = box.scrollTop - listInner.offsetTop;
    var first = Math.max(0, Math.floor(top / ROW) - 8);
    var last = Math.min(rows.length, Math.ceil((top + box.clientHeight) / ROW) + 8);
    listInner.textContent = "";
    for (var i = first; i < last; i++) listInner.appendChild(listRow(rows[i], i));
  }

  function listRow(it, index) {
    var region = regionOf(it);
    var where = (it.name || "Untitled") + (region !== "" && region !== it.name ? ", " + region : "");
    var button = el("button", { type: "button", class: "rowbtn" + (it.row === state.row ? " on" : ""), onclick: function () { openProtest(it.row, true); } },
      el("span", { class: "when", text: formatDate(it.date) }),
      el("span", { class: "body" },
        el("span", { class: "place" }, symbol(it.type), el("span", { text: where }), mediaMark(it)),
        el("span", { class: "what", text: it.what || TYPES[it.type].one })));
    var item = el("li", null, button);
    item.style.top = index * ROW + "px";
    return item;
  }

  // ---------- side panel ----------

  // The mark of a type: its colour and its shape.
  function symbol(type) {
    return el("span", { class: "sym " + TYPES[type].shape + " t-" + TYPES[type].id, "aria-hidden": "true" });
  }

  function tile(value, label) {
    return el("div", { class: "tile" }, el("strong", { text: fmt(value) }), el("span", { text: label }));
  }

  // The types with their marks and their numbers: the key to the map. A click shows one type only, a second click all again.
  function typeList() {
    return el("section", null,
      el("h3", { text: "Kinds of protest" }),
      el("ul", { class: "rank" }, TYPES.map(function (type, index) {
        var on = state.type === type.id;
        return el("li", null, el("button", { type: "button", class: on ? "on" : null, "aria-pressed": String(on), "data-key": "type-" + type.id, onclick: function () { setFilter({ type: on ? "" : type.id }, "if none"); } },
          el("span", { class: "with-sym" }, symbol(index), type.many), el("span", { class: "count", text: fmt(view.types[index]) })));
      })));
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

  // ---------- since your last visit ----------

  // Kept in this browser only, never sent anywhere: the highest record number that was there at the visit before
  // this one, and the day of that visit. Records above that number were added since, whatever day they are about.
  var VISIT = "iran-protests-visit";
  var freshRow = 0;     // 0: a first visit, or no memory in this browser; nothing is marked then
  var freshSince = "";
  var freshCount = 0;

  function markVisit() {
    var top = 0;
    data.protests.forEach(function (it) { if (it.row > top) top = it.row; });
    try {
      var now = Date.now();
      var saved = JSON.parse(window.localStorage.getItem(VISIT) || "null");
      if (!saved || typeof saved.row !== "number") saved = { row: top, at: now, before: 0, beforeAt: 0 };
      // After six hours a visit counts as a new one; within them the marks of this visit stay as they are.
      else if (now - saved.at > 6 * 3600 * 1000) saved = { row: Math.max(top, saved.row), at: now, before: saved.row, beforeAt: saved.at };
      window.localStorage.setItem(VISIT, JSON.stringify(saved));
      freshRow = saved.before || 0;
      freshSince = saved.beforeAt ? new Date(saved.beforeAt).toISOString().slice(0, 10) : "";
    } catch (e) { freshRow = 0; }
    freshCount = freshRow ? data.protests.filter(function (it) { return it.row > freshRow; }).length : 0;
    if (!freshCount) state.fresh = false;
  }

  function freshLine() {
    if (!freshCount) return null;
    return el("p", { class: "freshline" },
      el("span", { class: "tag gold", text: fmt(freshCount) + " new" }),
      el("span", { text: " since your last visit" + (freshSince ? " on " + formatDate(freshSince) : "") + ". " }),
      el("button", { type: "button", class: "link", "data-key": "fresh", onclick: function () { setFilter({ fresh: !state.fresh }, false); } }, state.fresh ? "Show all protests again" : "Show only these"));
  }

  // The side panel opens with the numbers in one row and, under them, the news: the newest protests first.
  var NEWS_STEP = 15;
  var PRISON = 3;   // the place of the prison hunger strikes in TYPES
  var newsShown = NEWS_STEP;
  var WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

  // One piece of news. The hunger strike of a day is one piece for all its prisons; it opens on the first of them.
  function newsItem(it, prisons) {
    var region = regionOf(it);
    var where = prisons > 1 ? "Hunger strike in " + fmt(prisons) + " prisons" : (it.name || "Untitled") + (region !== "" && region !== it.name ? ", " + region : "");
    return el("li", null, el("button", { type: "button", class: "newsitem", onclick: function () { openProtest(it.row, true); } },
      el("span", { class: "place" }, symbol(it.type), el("span", { text: where }), prisons > 1 ? null : mediaMark(it),
        freshRow && it.row > freshRow && prisons <= 1 ? el("span", { class: "tag gold fresh", text: "new" }) : null),
      el("span", { class: "what", text: it.what || TYPES[it.type].one })));
  }

  // The newest protests that pass the filters, a heading for every day, and under it what happened where.
  function newsSection() {
    var rows = visible.slice().sort(function (a, b) { return b.day - a.day || b.row - a.row; });
    if (rows.length === 0) return null;
    var perDay = new Map();
    var week = 0;
    rows.forEach(function (it) { perDay.set(it.day, (perDay.get(it.day) || 0) + 1); if (it.day > rows[0].day - 7) week += 1; });
    var entries = [];
    var strikes = new Map();
    rows.forEach(function (it) {
      if (it.type !== PRISON) { entries.push({ it: it, prisons: 0 }); return; }
      var entry = strikes.get(it.day);
      if (!entry) { entry = { it: it, prisons: 0 }; strikes.set(it.day, entry); entries.push(entry); }
      entry.prisons += 1;
      if (it.row < entry.it.row) entry.it = it;
    });
    var parts = [];
    var list = null;
    var day = null;
    entries.slice(0, newsShown).forEach(function (entry) {
      var it = entry.it;
      if (it.day !== day) {
        day = it.day;
        parts.push(el("h4", { class: "newsday" },
          el("span", { text: WEEKDAYS[new Date(it.date + "T00:00:00Z").getUTCDay()] + " " + formatDate(it.date) }),
          el("span", { class: "count", text: plural(perDay.get(day), "protest", "protests") })));
        list = el("ul", { class: "news" });
        parts.push(list);
      }
      list.appendChild(newsItem(it, entry.prisons));
    });
    return el("section", { class: "newsbox" },
      el("div", { class: "newshead" },
        el("h3", { text: state.fresh ? "New since your last visit" : "Latest protests" }),
        el("span", { class: "small muted" }, fmt(week) + " in the last 7 days \u00b7 ", el("a", { href: "feed.xml", target: "_blank", rel: "noopener", title: "Follow the latest protests in a feed reader" }, "Feed"))),
      freshLine(),
      el("div", { class: "newsfeed" }, parts),
      entries.length > newsShown ? el("button", { type: "button", class: "btn ghost", "data-key": "more-news", onclick: function () { newsShown += NEWS_STEP * 2; renderPanel(); } }, "Show older protests") : null);
  }

  function overviewPanel() {
    var s = view.stats;
    var narrowed = hasFilters() || !isWhole();
    return el("div", { class: "scroll" },
      el("div", { class: "head" },
        el("h2", { text: "One voice, everywhere" }),
        el("p", { class: "muted", text: "Since 28 December 2025, Iranians have protested against the regime inside Iran and in cities around the world. " + (state.style === "dots" ? "Each dot is one protest: click it to read what happened and where that is known from." : "Each circle is a place: click it to see its protests, what happened and where that is known from.") })),
      el("div", { class: "tiles" },
        tile(s.protests, s.protests === 1 ? "protest" : "protests"),
        s.places > 0 || s.protests === 0 ? tile(s.places, s.places === 1 ? "place in Iran" : "places in Iran") : null,
        s.cities > 0 || s.protests === 0 ? tile(s.cities, s.cities === 1 ? "city abroad" : "cities abroad") : null,
        s.countries > 0 || s.protests === 0 ? tile(s.countries, s.countries === 1 ? "country" : "countries") : null),
      narrowed ? el("p", { class: "small muted", text: "These numbers follow the filters and the period shown. All protests: " + fmt(data.protests.length) }) : null,
      newsSection(),
      el("div", null, el("button", { type: "button", class: "btn primary", "data-key": "next", disabled: visible.length === 0, onclick: function () { var rows = ordered(); if (rows[0]) openProtest(rows[0].row, true); } }, "Go through the protests")),
      typeList(),
      rankList("Countries abroad", view.countries, pickCountry, "countries"),
      rankList("Provinces of Iran", view.provinces, pickProvince, "provinces"),
      el("div", { class: "credit" },
        el("p", { text: "A protest is counted when a public source gives its place and its day, so the real number is higher. Counted are rallies and marches, strikes, prison hunger strikes, and slogans and posters on walls." }),
        data.announced > 0 ? el("p", { text: fmt(data.announced) + " rallies abroad are known only from a public event listing that announced them. They carry the tag \u201cAnnounced\u201d." }) : null,
        FORM_URL ? el("p", null, "Know one that is missing, or a better source? ", ext(formLink({ kind: FORM_NEW }), "Add it through the form")) : null,
        el("p", { text: "Main sources: Iran Human Rights Monitor, Iran International, HRANA, NCRI, Iran News Update, Iran Monitor, ISW-CTP, INSS, FDD, Vahid Online, Kayhan London, Independent Persian, Manoto, Hengaw, Wikipedia, the Crowd Counting Consortium, labour and retirees' channels, city assembly registers and local news. Each protest lists its own sources." }),
        el("p", { text: "This site sets no cookies and loads nothing from other websites. A post or video is fetched from X, Telegram, Instagram, YouTube or Wikimedia Commons only when you ask for it (or after you ticked \u201cShow posts right away\u201d); that website then sees your visit. What was new since your last visit is remembered in your own browser only." }),
        el("p", null, "Maps: Natural Earth; streets of Iran \u00a9 OpenStreetMap contributors; relief from the Mapzen terrain tiles (USGS, NOAA and others); satellite picture NASA Blue Marble. ", ext(REPO_URL + "#credits", "All credits")),
        el("p", null, "This map can be shown on another website, with a link back to this one. ", embedButton()),
        el("p", null, "Data as of " + formatDate(data.asOf) + ". Map: Jasper Roest - The Right Place. ", ext(REPO_URL, "Data and code on GitHub"))));
  }

  // Copies the lines of HTML that place the map, without the panel and the filters, in a page of another website.
  function embedButton() {
    var button = el("button", { type: "button", class: "link", "data-key": "embed" }, "Copy the embed code");
    button.addEventListener("click", function () {
      var code = '<iframe src="' + fullAddress("/?embed=1") + '" title="Map of protests by Iranians since 28 December 2025" width="100%" height="560" style="border:0" loading="lazy"></iframe>';
      var show = function (text) {
        button.textContent = text;
        window.setTimeout(function () { button.textContent = "Copy the embed code"; }, 2500);
      };
      if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(code).then(function () { show("Embed code copied"); }, function () { show("Could not copy"); });
      else show("Could not copy");
    });
    return button;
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

  // The list of a place. A prison at the place has a list of its own; the place's list shows the other protests
  // and a button to the prison.
  function placePanel(place) {
    var inPrison = place.prisonTotal > 0 && (state.prison || place.total === place.prisonTotal);
    var here = visible.filter(function (it) { return it.placeKey === place.key; });
    var items = here.filter(function (it) { return (it.type === 3) === inPrison; });
    var jailed = inPrison ? 0 : here.length - items.length;
    var total = inPrison ? place.prisonTotal : place.total - place.prisonTotal;
    var hidden = Math.max(0, total - items.length);
    var one = inPrison ? "hunger strike" : "protest";
    var many = inPrison ? "hunger strikes" : "protests";
    var title = inPrison ? place.prison || place.name : place.name;
    var shown = expanded.place ? items : items.slice(0, 100);
    var days = {};
    items.forEach(function (it) { days[it.day] = 1; });
    var first = items[0];
    var last = items[items.length - 1];
    var where = place.group === "in" ? [inPrison && place.name !== title ? place.name : "", place.region, "Iran"].filter(Boolean).join(", ") : place.country;
    return [
      el("div", { class: "bar" }, el("span", { class: "where", text: inPrison ? "Prison" : place.group === "in" ? "Place inside Iran" : "City abroad" }), closeButton()),
      el("div", { class: "scroll" },
        el("div", { class: "head" },
          el("h2", { dir: "auto", text: title }),
          where !== "" && where !== title ? el("p", { class: "muted", text: where }) : null),
        first && last
          ? el("p", { text: plural(items.length, one, many) + " on " + plural(Object.keys(days).length, "day", "days") + ", from " + formatDate(first.date) + " to " + formatDate(last.date) })
          : el("p", { text: "No " + many + " here match the filters and the period shown" }),
        hidden > 0 ? el("p", { class: "small muted", text: plural(hidden, "more " + one + " here falls", "more " + many + " here fall") + " outside the filters or the period shown" }) : null,
        jailed > 0 ? el("button", { type: "button", class: "btn outline jail", "data-key": "prison", onclick: function () { openPrison(place.key); } },
          el("span", { class: "with-sym" }, symbol(3), el("span", { text: plural(jailed, "hunger strike", "hunger strikes") + " in " + (place.prison || "the prison here") }))) : null,
        inPrison && place.total > place.prisonTotal ? el("button", { type: "button", class: "btn outline jail", "data-key": "town", onclick: function () { openPlace(place.key); } },
          "Other protests in " + place.name) : null,
        el("ol", null, shown.map(function (it) {
          return el("li", null, el("button", { type: "button", class: "dayrow", onclick: function () { openProtest(it.row, true); } },
            el("span", { class: "top-line" }, el("span", { class: "with-sym" }, symbol(it.type), el("span", { class: "num", text: formatDate(it.date) })), it.name !== title ? el("span", { class: "small muted", text: it.name }) : null),
            it.what !== "" ? el("span", { class: "clamp", text: it.what }) : null));
        })),
        items.length > 100 && !expanded.place ? el("button", { type: "button", class: "btn outline", onclick: function () { expanded.place = true; renderPanel(); } }, "Show all " + fmt(items.length)) : null,
        el("div", { class: "actions" },
          copyButton(),
          formButton("Add a protest here", { kind: FORM_NEW, place: title, country: place.country })))
    ];
  }

  function protestPanel(protest) {
    var rows = ordered();
    var position = rows.indexOf(protest);
    var previous = position > 0 ? rows[position - 1] : undefined;
    var following = position >= 0 && position < rows.length - 1 ? rows[position + 1] : undefined;
    var place = protest.placeKey ? data.placeByKey.get(protest.placeKey) : undefined;
    var where = [protest.province, protest.country].filter(function (part) { return part !== "" && part !== protest.name; });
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
            el("span", { class: "tag with-sym" }, symbol(protest.type), TYPES[protest.type].one),
            protest.state ? el("span", { class: "tag warn", title: STATE_NOTE[protest.state], text: STATE_LABEL[protest.state] }) : null,
            protest.announced ? el("span", { class: "tag warn", title: "Known only from a public event listing that announced this rally", text: "Announced" }) : null,
            protest.js ? el("span", { class: "tag gold", text: JS_LABEL[protest.js] }) : null)),
        protest.what !== "" ? el("p", { dir: "auto", text: protest.what }) : null,
        mediaSection(protest),
        el("section", null,
          el("h3", { text: "Sources" }),
          protest.source !== "" ? el("p", { class: "small muted", text: protest.source }) : null,
          protest.urls.length
            ? el("ol", { class: "sources" }, protest.urls.map(function (link) { return el("li", null, ext(link, linkLabel(link))); }))
            : el("p", { class: "small muted", text: protest.urlsText !== "" ? protest.urlsText : "No link is stored for this protest" })),
        protest.confirmation !== "" ? el("section", null, el("h3", { text: "How it was confirmed" }), el("p", null, linkify(protest.confirmation))) : null,
        protest.jsSource !== "" ? el("section", null, el("h3", { text: "Javid Shah" }), el("p", null, linkify(protest.jsSource))) : null,
        el("div", { class: "actions" },
          place && protest.type === 3 && place.prisonTotal
            ? el("button", { type: "button", class: "btn outline", onclick: function () { openPrison(place.key); } }, "All hunger strikes in " + (place.prison || place.name))
            : place ? el("button", { type: "button", class: "btn outline", onclick: function () { openPlace(place.key); } },
            // A place inside Iran can hold a few spots of one town; then it is not named after one of them here.
            place.group === "out" || protest.name === place.name || baseName(protest.name) === place.name ? "All protests in " + place.name : "All protests at this place") : null,
          copyButton(),
          formButton("Add a source or a correction", { kind: FORM_SOURCE, place: protest.name, country: protest.country, date: protest.date, row: protest.row })))
    ];
  }

  // ---------- posts and videos in the panel ----------

  var mediaOpen = new Set();    // the posts the visitor opened, so that a panel built again shows them again
  var mediaHeight = new Map();  // the height each post asked for, so that it does not jump when it is shown again
  var MEDIA_AUTO = "iran-protests-show-media";

  function mediaAuto() {
    try { return window.localStorage.getItem(MEDIA_AUTO) === "1"; } catch (e) { return false; }
  }

  function setMediaAuto(on) {
    try {
      if (on) window.localStorage.setItem(MEDIA_AUTO, "1");
      else window.localStorage.removeItem(MEDIA_AUTO);
    } catch (e) { /* the browser keeps nothing; the switch then holds for this page only */ }
  }

  // The small play mark beside a protest that has a post or video.
  function mediaMark(it) {
    return it.media ? el("span", { class: "vid", title: "With a post or video", "aria-label": "with a post or video", role: "img" }) : null;
  }

  function mediaFrame(item) {
    if (item.kind === "c") {
      var box = el("div", { class: "frame f-c" });
      var video = el("video", { controls: true, preload: "metadata", playsinline: true, src: item.src });
      video.addEventListener("error", function () {
        box.textContent = "";
        append(box, el("p", { class: "small muted" }, "This video does not play in this browser. ", ext(item.href, "Watch it on Wikimedia Commons")));
      });
      append(box, video);
      return box;
    }
    var frame = el("iframe", {
      src: item.src,
      title: MEDIA_LABEL[item.kind] + (item.account ? " by " + item.account : ""),
      loading: "lazy",
      referrerpolicy: "no-referrer",
      sandbox: "allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox allow-presentation",
      allow: "autoplay; encrypted-media; fullscreen; picture-in-picture",
      allowfullscreen: true,
      "data-media": item.key
    });
    var height = mediaHeight.get(item.key);
    if (height) frame.style.height = height + "px";
    return el("div", { class: "frame f-" + item.kind }, frame);
  }

  // A post loaded in the panel says how tall it wants to be: X and Telegram send a message for that, Instagram another.
  function onMediaMessage(event) {
    if (["https://platform.twitter.com", "https://t.me", "https://www.instagram.com"].indexOf(event.origin) < 0) return;
    var frame = Array.prototype.find.call(document.querySelectorAll("iframe[data-media]"), function (f) { return f.contentWindow === event.source; });
    if (!frame) return;
    var message = event.data;
    if (typeof message === "string") {
      try { message = JSON.parse(message); } catch (e) { return; }
    }
    if (!message || typeof message !== "object") return;
    var height = 0;
    var x = message["twttr.embed"];
    if (x && x.method === "twttr.private.resize" && x.params && x.params[0]) height = Number(x.params[0].height);
    else if (message.event === "resize") height = Number(message.height);
    else if (message.type === "MEASURE" && message.details) height = Number(message.details.height);
    if (!(height > 40 && height < 4000)) return;
    height = Math.ceil(height);
    frame.style.height = height + "px";
    mediaHeight.set(frame.getAttribute("data-media"), height);
  }

  function mediaCard(item, auto) {
    var card = el("div", { class: "post media" + (item.gone ? " gone" : "") },
      el("p", { class: "small muted", text: [MEDIA_LABEL[item.kind], item.account, item.date ? formatDate(item.date) : "", item.gone].filter(Boolean).join(" · ") }),
      item.text ? el("p", { dir: "auto", text: item.text }) : null);
    var links = el("p", { class: "small" }, ext(item.href, "Open on " + MEDIA_SITE[item.kind]), item.archive ? [" · ", ext(item.archive, "archived copy")] : null);
    if (item.gone) { append(card, links); return card; }
    var slot = el("div", { class: "slot" });
    function show() {
      mediaOpen.add(item.key);
      slot.textContent = "";
      append(slot, mediaFrame(item));
    }
    if (auto || mediaOpen.has(item.key)) show();
    else {
      append(slot, el("button", { type: "button", class: "btn outline play", "data-key": "media-" + item.key, title: "Loads it from " + MEDIA_SITE[item.kind], onclick: show },
        el("span", { class: "tri", "aria-hidden": "true" }), item.kind === "c" || item.kind === "yt" ? "Play the video" : "Show the post"));
    }
    append(card, [slot, links]);
    return card;
  }

  function mediaSection(protest) {
    var items = protest.mediaItems;
    if (!items.length) return null;
    var auto = mediaAuto();
    var shown = 0;
    return el("section", { class: "mediabox" },
      el("h3", { text: items.length === 1 ? (items[0].kind === "c" || items[0].kind === "yt" ? "Video" : "Post") : "Posts and videos" }),
      el("div", { class: "posts" }, items.map(function (item) {
        // With the switch on, the first three load at once and the rest wait for a click.
        var now = auto && !item.gone && shown < 3;
        if (now) shown += 1;
        return mediaCard(item, now);
      })),
      protest.media ? el("p", { class: "small muted", text: "A post loads from its own site only when you ask for it; that site then sees your visit. Some of these sites are blocked in Iran." }) : null,
      protest.media ? el("label", { class: "check small" },
        el("input", { type: "checkbox", "data-key": "media-auto", checked: auto, onchange: function (event) { setMediaAuto(event.target.checked); renderPanel(); } }),
        " Show posts right away on this device") : null);
  }

  var panelFor = "";
  var panelAt = 0;   // when the panel was last built, to build it less often while the timeline plays

  function renderPanel() {
    var panel = $("panel");
    var protest = selectedProtest();
    var place = protest ? undefined : selectedPlace();
    var id = protest ? "p" + protest.row : place ? (state.prison ? "j" : "k") + place.key : "overview";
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
    $("app").classList.toggle("embed", state.embed);
    $("open-full").hidden = !state.embed;
    if (state.embed) { state.view = "map"; state.row = 0; state.key = ""; $("open-full").href = fullAddress("/"); }
    $("map").hidden = state.view !== "map";
    $("map").parentNode.classList.toggle("as-list", state.view === "list");
    $("list").hidden = state.view !== "list";
    $("mapctl").hidden = state.view !== "map";
    $("legend").hidden = state.view !== "map";
    document.querySelector(".mapctl.styles").hidden = state.view !== "map";
    $("basectl").hidden = state.view !== "map";
    if (shownBase !== state.base) { shownBase = state.base; applyTheme(); }
    renderTimeline();
    if (intro && (state.view !== "map" || state.links || playTimer)) stopIntro();
    if (state.view === "map") {
      // The map measures itself again when it comes back from behind the list; a change of size it notices by itself.
      if (shownView !== "map") map.invalidateSize();
      paint();
    }
    shownView = state.view;
    // With "if none", the map only moves when no protest that passes the filters lies in view.
    if (o.fit === "if none" ? state.view !== "map" || !anyDotInView() : o.fit) {
      if (state.view === "map") fitShown();
      else fitPending = true;
    }
    // While the timeline plays, the numbers in the panel follow a few times a second, not at every step.
    var now = Date.now();
    // A protest with a post or video open is not built again while playing: that would load the post again.
    var holding = playTimer && state.row && panelFor === "p" + state.row && $("panel").querySelector("[data-media], video");
    if (!playTimer || (now - panelAt > 240 && !holding)) { panelAt = now; renderPanel(); }
    drawList();
    writeHash(Boolean(o.push));
  }

  function stopPlay() {
    if (!playTimer) return;
    window.clearInterval(playTimer);
    playTimer = 0;
    namesAt = 0;
    panelAt = 0;
  }

  // Opens the list of hunger strikes of the prison at a place. The map moves to it, unless it was picked on the map.
  function openPrison(key, onMap) {
    if (state.embed) { window.open(fullAddress("/prison/" + encodeURIComponent(key)), "_blank", "noopener"); return; }
    state.row = 0;
    state.key = key;
    state.prison = true;
    expanded.place = false;
    refresh({ base: false, push: true });
    var place = data.placeByKey.get(key);
    if (!onMap && place) focusOn(place.lat, place.lon, false);
  }

  // The address of the full site, for a link out of the embedded map.
  function fullAddress(path) { return location.href.split("#")[0] + "#" + path; }

  function openPlace(key) {
    if (state.embed) { window.open(fullAddress("/place/" + encodeURIComponent(key)), "_blank", "noopener"); return; }
    state.row = 0;
    state.key = key;
    state.prison = false;
    expanded.place = false;
    refresh({ base: false, push: true });
    var place = data.placeByKey.get(key);
    if (place) focusOn(place.lat, place.lon, false);
  }

  // Opens a protest. The map moves to it, unless the protest was picked on the map itself.
  function openProtest(row, push, onMap) {
    if (state.embed) { window.open(fullAddress("/protest/" + row), "_blank", "noopener"); return; }
    state.row = row;
    state.key = "";
    state.prison = false;
    refresh({ base: false, push: push });
    var protest = selectedProtest();
    if (!onMap && protest && protest.lat !== null && protest.lon !== null) focusOn(protest.lat, protest.lon, true);
  }

  function closePanel() {
    state.row = 0;
    state.key = "";
    state.prison = false;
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
    setFilter({ region: "", type: "", country: "", prov: "", media: false, fresh: false, q: "" }, true);
  }

  function setRange(from, to) {
    state.from = Math.max(0, Math.min(from, data.lastDay));
    state.to = to >= data.lastDay ? null : Math.max(state.from, to);
    refresh({ base: false });
  }

  function showWhole() { stopPlay(); setRange(0, data.lastDay); }

  // Playing moves the end of the period forward, so the protests add up day by day.
  // The day follows the clock: a slow device takes larger steps, and the whole period takes the same time everywhere.
  function togglePlay() {
    if (playTimer) { stopPlay(); refresh({ base: false }); return; }
    if (lastShownDay() >= data.lastDay) { state.to = state.from; }
    var firstDay = lastShownDay();
    var startedAt = Date.now();
    playTimer = window.setInterval(function () {
      var steps = Math.max(1, Math.round((Date.now() - startedAt) / PLAY_MS));
      var next = Math.min(data.lastDay, firstDay + steps * PLAY_STEP);
      if (next === lastShownDay()) return;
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
      searchTimer = window.setTimeout(function () { setFilter({ q: $("search").value.trim() }, "if none"); }, 200);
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
    $("kind").addEventListener("change", function () { setFilter({ type: $("kind").value }, "if none"); });
    $("country").addEventListener("change", function () {
      var name = $("country").value;
      setFilter(name ? { country: name, region: "out", prov: "" } : { country: "" }, true);
    });
    $("prov").addEventListener("change", function () {
      var name = $("prov").value;
      setFilter(name ? { prov: name, region: "in", country: "" } : { prov: "" }, true);
    });
    $("sort").addEventListener("change", function () { state.sort = $("sort").value; listItems = ""; refresh({ base: false }); });
    $("links").addEventListener("change", function () { state.links = $("links").checked; refresh({ base: false }); });
    $("media").addEventListener("change", function () { setFilter({ media: $("media").checked }, "if none"); });
    window.addEventListener("message", onMediaMessage);
    $("clear").addEventListener("click", clearFilters);
    $("jump-news").addEventListener("click", function () {
      var news = document.querySelector(".newsbox");
      if (news) news.scrollIntoView({ behavior: reducedMotion() ? "auto" : "smooth", block: "start" });
    });
    $("fit-world").addEventListener("click", function () { fitTo(WORLD, 5); });
    $("fit-iran").addEventListener("click", function () { fitTo(IRAN, 8); });
    Array.prototype.forEach.call(document.querySelectorAll("[data-style]"), function (button) {
      button.addEventListener("click", function () {
        if (state.style === button.getAttribute("data-style")) return;
        state.style = button.getAttribute("data-style");
        refresh({ base: false, push: true });
      });
    });
    var showBases = function (open) {
      $("base-menu").hidden = !open;
      $("base-toggle").setAttribute("aria-expanded", String(open));
    };
    $("base-toggle").addEventListener("click", function () { showBases($("base-menu").hidden); });
    document.addEventListener("click", function (event) { if (!$("basectl").contains(event.target)) showBases(false); });
    $("basectl").addEventListener("keydown", function (event) {
      if (event.key !== "Escape" || $("base-menu").hidden) return;
      event.stopPropagation();
      showBases(false);
      $("base-toggle").focus();
    });
    Array.prototype.forEach.call(document.querySelectorAll("[data-base]"), function (button) {
      button.addEventListener("click", function () {
        showBases(false);
        if (state.base === button.getAttribute("data-base")) return;
        state.base = button.getAttribute("data-base");
        refresh({ base: false, push: true });
      });
    });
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
      var rows = ordered();
      var position = rows.indexOf(protest);
      var next = event.key === "ArrowLeft" ? rows[position - 1] : position >= 0 ? rows[position + 1] : undefined;
      if (next) openProtest(next.row, false);
    });
  }

  function fillSelects() {
    var kind = $("kind");
    kind.appendChild(el("option", { value: "", text: "All kinds of protest" }));
    TYPES.forEach(function (type) { kind.appendChild(el("option", { value: type.id, text: type.many })); });
    var country = $("country");
    country.appendChild(el("option", { value: "", text: "All countries" }));
    data.countries.forEach(function (name) { country.appendChild(el("option", { value: name, text: name })); });
    var prov = $("prov");
    prov.appendChild(el("option", { value: "", text: "All provinces" }));
    var names = [];
    data.protests.forEach(function (p) { if (p.group === "in" && p.province && names.indexOf(p.province) < 0) names.push(p.province); });
    names.sort(function (a, b) { return a.localeCompare(b); }).forEach(function (name) { prov.appendChild(el("option", { value: name, text: name })); });
    var sort = $("sort");
    SORTS.forEach(function (option) { sort.appendChild(el("option", { value: option.id, text: option.label })); });
  }

  function start(raw) {
    data = buildData(raw);
    markVisit();
    $("app").classList.remove("loading");
    sortCountryNames();
    readHash();
    fillSelects();
    wire();
    if (FORM_URL) { $("add").href = formLink({ kind: FORM_NEW }); $("add").hidden = false; }
    refresh({});
    var protest = selectedProtest();
    var place = selectedPlace();
    if (protest && protest.lat !== null && protest.lon !== null) map.setView([protest.lat, protest.lon], 6, { animate: false });
    else if (place) map.setView([place.lat, place.lon], 6, { animate: false });
    else if (state.view === "map") fitShown();
    else fitPending = true;
    startIntro();
  }

  function load() {
    fetch("data/protests.json", { cache: "no-cache" })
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
