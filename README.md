# Iranians stand united against the regime

An interactive map of protests by Iranians since 28 December 2025, inside Iran and in cities around the world. Every protest has a place, a day and its sources.

Site: https://jaspertrp.github.io/iran-protests/

Map and data: Jasper Roest, The Right Place.

## What is counted

- A protest by Iranians that a public source reports with a place and a day: a rally or march, a strike or economic protest, a prison hunger strike, or a slogan or poster on a wall.
- One protest per place, per day, per kind.
- Not counted: pro-regime rallies, anti-war protests, and reports that could not be placed or dated with enough certainty.
- Each protest shows where it comes from. Three tags mark the weaker cases:
  - **Announced**: a rally abroad that is known only from a public event listing that announced it.
  - **Day taken from post time**: the source gives no day, so the day is the one the report was posted on.
  - **Attempted**: the authorities banned or blocked the rally.
- A dot is one protest. Its colour and shape tell the kind:

  | Kind | Colour | Shape |
  | --- | --- | --- |
  | Protest in Iran | red | circle |
  | Rally abroad | gold | circle |
  | Strike or economic protest | blue | square |
  | Prison hunger strike | violet | triangle (one larger circle per prison in the 'Each protest' view) |
  | Wall slogan or poster | light blue-green | diamond |

- The protests of one place lie around it as a round pile, the first in the middle and later ones further out. Zoomed out, a pile is pressed together; a click on it zooms in to where every dot lies free. A click on a dot opens that protest.
- Inside Iran a place is a square of 0.01 degree (about 1 km), so neighbourhoods and nearby towns stay apart. Abroad a place is a square of 0.1 degree (about 10 km), so one city is one place.

## Posts and videos

A protest whose sources include a post on X, Telegram or Instagram, a YouTube video or a video on Wikimedia Commons shows it in its panel under "Posts and videos". It is not loaded until the visitor clicks "Show the post" or "Play the video"; only then does the browser contact that site, which then sees the visit. The switch "Show posts right away on this device" loads the first three at once and is kept in the visitor's own browser. A post that was found removed when it was checked shows its text and links only.

The site's security policy allows frames from platform.twitter.com, t.me, www.instagram.com and www.youtube-nocookie.com, and video from commons.wikimedia.org and upload.wikimedia.org. Nothing else is loaded from another site.

The filter "With a post or video" (`media=1` in the address) shows only the protests that have one. A small gold triangle marks them in the list and the news.

## Files

| File | What it is |
| --- | --- |
| `index.html`, `assets/style.css`, `assets/app.js` | The site. Plain HTML, CSS and JavaScript; there is no build step. |
| `assets/leaflet/` | Leaflet 1.9.4, the map library, with its licence. |
| `data/protests.json` | The protests. |
| `data/basemap.json` | Land, borders, the provinces of Iran, lakes and country names, drawn under the protests when zoomed out. |
| `data/map/` | The detailed map from zoom level 5 on, in squares listed in `index.json`: land, borders, built-up areas, rivers, roads, railways and towns (`a/` for zoom 5 to 7, `b/` from zoom 8), and for Iran the streets, parks, universities and names of quarters from OpenStreetMap (`c/` from zoom 10, `d/` with the residential streets from zoom 13). |
| `tools/build_data.py` | Makes `data/protests.json` from an export of the protest database. |
| `feed.xml` | An Atom feed with one entry per day for the fourteen newest days, written by `tools/build_data.py`. |
| `manifest.webmanifest`, `icon-*.png` | Name and icons for when a visitor adds the site to a phone's home screen. |
| `tools/build_basemap.py` | Makes `data/basemap.json` from Natural Earth files. |
| `tools/build_detail.py` | Makes `data/map/` from Natural Earth files. |
| `data/tiles/terrain/`, `data/tiles/satellite/` | The pictures of the Terrain and Satellite maps, 256 pixels each, as `<zoom>/<column>/<row>`, with an `index.json` that lists which exist. |
| `tools/streets/` | Makes `data/map/c/` and `data/map/d/` from the OpenStreetMap file for Iran: `extract.py`, `build_streets.py`. |
| `tools/tiles/` | Makes those pictures: `fetch_tiles.py`, `prep_ne1.py`, `build_terrain.py`, `finish.py`. |
| `assets/thumb-*.webp` | The four small pictures in the map chooser. |
| `og.png`, `favicon.svg` | Preview image for shared links, and the site icon. |
| `.nojekyll` | Tells GitHub Pages to serve the files as they are. |

To look at the site on your own computer, serve the folder (`python3 -m http.server`) and open http://localhost:8000/. Opening `index.html` straight from disk does not work, because the browser then refuses to read the data files.

## The data file

`data/protests.json` holds:

- `asOf`: the date of the data.
- `first`: the first day of the period, `2025-12-28`.
- `strings`: every text once. Rows point to a text by its position in this list.
- `rows`: one list per protest:

  | Position | Content |
  | --- | --- |
  | 0 | Record number |
  | 1 | Day, counted from `first` (0 = 28 December 2025) |
  | 2, 3 | Latitude and longitude, or `null` |
  | 4 | Kind of record: 0 protest inside Iran, 1 protest abroad, 2 strike or economic protest, 3 prison hunger strike, 4 wall slogan inside Iran, 5 wall slogan abroad, 6 poster or sticker inside Iran |
  | 5 | 0, or 1 day taken from post time, or 2 attempted |
  | 6 | "Javid Shah": 0 not stated, 1 chanted, 2 written |
  | 7 to 14 | Texts: place, province, country, what happened, source, source links (separated by ` \| `), how it was confirmed, source for "Javid Shah" |
  | 15 | 1 if the rally is known only from a listing that announced it |

- `xposts`: per record number, the posts on X about that protest: account, link, date, a short description, and a status if the post is gone.

## Updating the data

1. Export the protests and the posts from the database to a JSON file with two lists, `rows` and `xposts` (the layout is at the top of `tools/build_data.py`).
2. Run `python3 tools/build_data.py export.json data/protests.json 2026-12-06`, with the date of the data.
3. Commit `data/protests.json` and push. The site shows the new data a minute or two later.

The export itself is not kept here, because it also holds the reports that are not counted.

The Map button offers four maps: Dark, Light, Terrain and Satellite (`?map=light`, `?map=terrain` or `?map=satellite` in the address). Everything they draw is on this site, so a visitor's browser contacts no other website for the map.

- **Dark and Light** are drawn from shapes: `data/basemap.json` and `data/map/`.
- **Terrain** is a set of pictures: Natural Earth land-cover colours, shaded with relief that is worked out from open elevation data. It covers the world to zoom level 6, the surroundings of every place with protests to level 7 and Iran to level 9.
- **Satellite** is NASA's Blue Marble, in pictures: the world to zoom level 6, the surroundings of every place with protests to level 7 and Iran to level 8, where the imagery ends (about 500 metres per pixel). The map does not zoom in further than level 10 on this one.
- **Streets in Iran.** From zoom level 10 on, all four maps draw the roads of Iran from OpenStreetMap, down to tertiary roads, with parks, cemeteries, universities and the names of towns, quarters and villages. From zoom level 13 the residential streets are added within 7 km of every place that has protests. The Dark and Light maps zoom in to level 14, Terrain to 12 and Satellite to 10. Street names are not drawn. Outside Iran the map keeps the main roads of Natural Earth.
- Open sea has no pictures from zoom level 5 on, and zooming in past the last level enlarges the pictures; the borders, roads and names stay sharp because they are drawn over them.

To make the streets again: download `iran-latest.osm.pbf` from download.geofabrik.de/asia/iran.html, then in an empty working folder run `python3 -I tools/streets/extract.py <the .osm.pbf file>` (needs `pip install osmium`; about five minutes) and `python3 -I tools/streets/build_streets.py data/protests.json out` (about ten minutes). Copy `out/c` and `out/d` to `data/map/`, and put the two entries of `out/streets.json` into `data/map/index.json` as `"c"` and `"d"`, each with `"scale": 10000`. The residential streets follow the places with protests, so make them again when protests are added in new towns.

To make the pictures again (about 800 MB of downloads, half an hour): in an empty working folder, put Natural Earth's `ne_10m_land.geojson` and `ne_10m_lakes.geojson` in `../ne/` and the unpacked `NE1_HR_LC.tif` (naciscdn.org/naturalearth/10m/raster/NE1_HR_LC.zip) in `ne1/`, then run `fetch_tiles.py <data/protests.json>`, `prep_ne1.py`, `build_terrain.py wanted.json out/terrain`, `finish.py out`, and copy `out/terrain` and `out/satellite` to `data/tiles/`. `data/map/` only needs a new build when Natural Earth changes: download the files named at the top of `tools/build_detail.py` into an empty folder and run `python3 -I tools/build_detail.py <that folder> data/map` (about two minutes).

`data/basemap.json` only needs a new build when a protest is added in a country that has no name on the map yet. Download the three files named at the top of `tools/build_basemap.py` into an empty folder and run `python3 -I tools/build_basemap.py <that folder> data/protests.json data/basemap.json`.

## News, feed and embedding

- **New since your last visit.** The news marks the records that were added since the visitor's previous visit and can show only those. The memory for this is in the visitor's own browser (see Privacy).
- **Feed.** `feed.xml` is an Atom feed with one entry per day for the fourteen newest days. `tools/build_data.py` writes it together with the data; the address of the site is in `SITE` at the top of that script.
- **Embedding.** `#/?embed=1` shows the map alone, with the timeline and a link to the full site, for a frame on another website; a click on a place opens the full site in a new tab, and the opening does not play. Other settings can be added, such as `#/?embed=1&map=light&region=in`. "Copy the embed code" at the bottom of the panel gives the HTML.
- **Phones.** A line above the map names the latest day with protests and jumps to the news.

## The form for additions

The site can show buttons that open a form for a missing protest, a source or a correction. Put the public link of the form in `FORM_URL` at the top of `assets/app.js`. While `FORM_URL` is empty, the buttons are not shown.

## Privacy

The site sets no cookies, has no trackers and loads nothing from other websites: all four maps, with their pictures, streets and names, are files on the site itself. A post or video (X, Telegram, Instagram, YouTube, Wikimedia Commons) is fetched only after the visitor presses its button. The browser's own storage keeps two small things on the visitor's device and nowhere else: whether posts may load without asking, and the highest record number of the previous visit, so that the news can mark what was added since ("new since your last visit"; a visit counts as a new one after six hours). GitHub Pages hosts the site and logs visits, as it does for every site it hosts. A source link opens the source's own website.

## Credits

- Sources of the protests: named with every protest on the site.
- Land, borders, lakes, built-up areas, rivers, roads, railways and towns: [Natural Earth](https://www.naturalearthdata.com/), public domain.
- Streets, parks, universities and the names of quarters and villages in Iran (`data/map/c/` and `data/map/d/`): © [OpenStreetMap](https://www.openstreetmap.org/copyright) contributors, from the Geofabrik extract of 9 December 2026. These two folders are a database derived from OpenStreetMap and are available under the [Open Database Licence](https://opendatacommons.org/licenses/odbl/).
- Terrain map, colours: Natural Earth I land cover (Tom Patterson, Natural Earth), public domain.
- Terrain map, relief: worked out from the [terrain tiles](https://registry.opendata.aws/terrain-tiles/) that Mapzen made and Amazon hosts as open data. Their sources ask for these credits:
  - ArcticDEM terrain data DEM(s) were created from DigitalGlobe, Inc., imagery and funded under National Science Foundation awards 1043681, 1559691, and 1542736;
  - Australia terrain data © Commonwealth of Australia (Geoscience Australia) 2017;
  - Austria terrain data © offene Daten Österreichs – Digitales Geländemodell (DGM) Österreich;
  - Canada terrain data contains information licensed under the Open Government Licence – Canada;
  - Europe terrain data produced using Copernicus data and information funded by the European Union - EU-DEM layers;
  - Global ETOPO1 terrain data U.S. National Oceanic and Atmospheric Administration;
  - Mexico terrain data source: INEGI, Continental relief, 2016;
  - New Zealand terrain data Copyright 2011 Crown copyright (c) Land Information New Zealand and the New Zealand Government (All rights reserved);
  - Norway terrain data © Kartverket;
  - United Kingdom terrain data © Environment Agency copyright and/or database right 2015. All rights reserved;
  - United States 3DEP (formerly NED) and global GMTED2010 and SRTM terrain data courtesy of the U.S. Geological Survey.
- Satellite map: NASA Blue Marble (NASA Earth Observatory), public domain; the tiles were cut by the ModestMaps project. Country borders follow the set that the Netherlands recognises.
- Map library: [Leaflet](https://leafletjs.com/), BSD 2-Clause licence (`assets/leaflet/LICENSE`).

## Map styles

The buttons on the map switch between three ways of drawing: **Places** (default: one small circle per place, in the colour of the kind of protest most common there), **By size** (one circle per place, its area growing with the number of protests) and **Each protest** (one dot per protest). The choice is kept in the address as `style=big` or `style=dots`.

## List and opening

- The side panel opens with the four totals in one row and, under them, the news: the newest protests first, a heading per day, fifteen at a time ("Show older protests"). The news follows the filters and the period. The hunger strike of a day is one item for all its prisons.

- The list follows every filter above it (where, kind, country, province, search and period). It is sorted newest first; the Sort menu also gives oldest first, place, country or province, kind, and most sources first. The order is kept in the address (`sort=`), and the arrows of an open protest follow it.
- When the map opens, every city abroad is joined to Tehran. After three seconds a spark runs along each line to Tehran, taking the line away behind it, and all sparks arrive together. In Tehran the sparks fly out again and become the lion and sun of Iran's historic flag, drawn in light, with "Javid Shah" (in Persian and English) under it; after a few seconds it fades. The drawing is kept in `assets/app.js` as lines of points (`LION_LINES`). With "reduce motion" switched on in the system, this is left out. The "Lines to Tehran" box still shows the lines for good; it is not kept in the address, so a shared link always opens with the sparks.
