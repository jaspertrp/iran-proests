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
| `data/map/` | The detailed map from zoom level 5 on: land, borders, built-up areas, rivers, roads, railways and towns, in squares (`a/` for zoom 5 to 7, `b/` from zoom 8), listed in `index.json`. |
| `tools/build_data.py` | Makes `data/protests.json` from an export of the protest database. |
| `tools/build_basemap.py` | Makes `data/basemap.json` from Natural Earth files. |
| `tools/build_detail.py` | Makes `data/map/` from Natural Earth files. |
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

The map comes in a dark and a light version (the Dark and Light buttons; `?map=light` in the address). Everything it draws is on this site, so a visitor's browser contacts no other website for the map. `data/map/` only needs a new build when Natural Earth changes: download the files named at the top of `tools/build_detail.py` into an empty folder and run `python3 -I tools/build_detail.py <that folder> data/map` (about two minutes).

`data/basemap.json` only needs a new build when a protest is added in a country that has no name on the map yet. Download the three files named at the top of `tools/build_basemap.py` into an empty folder and run `python3 -I tools/build_basemap.py <that folder> data/protests.json data/basemap.json`.

## The form for additions

The site can show buttons that open a form for a missing protest, a source or a correction. Put the public link of the form in `FORM_URL` at the top of `assets/app.js`. While `FORM_URL` is empty, the buttons are not shown.

## Privacy

The site sets no cookies, has no trackers and loads nothing from other websites: the map draws its own land and borders. GitHub Pages hosts the site and logs visits, as it does for every site it hosts. A source link opens the source's own website.

## Credits

- Sources of the protests: named with every protest on the site.
- Land, borders, lakes, built-up areas, rivers, roads, railways and towns: [Natural Earth](https://www.naturalearthdata.com/), public domain. Country borders follow the set that the Netherlands recognises.
- Map library: [Leaflet](https://leafletjs.com/), BSD 2-Clause licence (`assets/leaflet/LICENSE`).

## Map styles

The buttons on the map switch between three ways of drawing: **Places** (default: one small circle per place, in the colour of the kind of protest most common there), **By size** (one circle per place, its area growing with the number of protests) and **Each protest** (one dot per protest). The choice is kept in the address as `style=big` or `style=dots`.

## List and opening

- The side panel opens with the four totals in one row and, under them, the news: the newest protests first, a heading per day, fifteen at a time ("Show older protests"). The news follows the filters and the period. The hunger strike of a day is one item for all its prisons.

- The list follows every filter above it (where, kind, country, province, search and period). It is sorted newest first; the Sort menu also gives oldest first, place, country or province, kind, and most sources first. The order is kept in the address (`sort=`), and the arrows of an open protest follow it.
- When the map opens, every city abroad is joined to Tehran. After three seconds a spark runs along each line to Tehran, taking the line away behind it, and all sparks arrive together. In Tehran the sparks fly out again and become the lion and sun of Iran's historic flag, drawn in light, with "Javid Shah" (in Persian and English) under it; after a few seconds it fades. The drawing is kept in `assets/app.js` as lines of points (`LION_LINES`). With "reduce motion" switched on in the system, this is left out. The "Lines to Tehran" box still shows the lines for good; it is not kept in the address, so a shared link always opens with the sparks.
