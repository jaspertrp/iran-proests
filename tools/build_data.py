"""Builds data/protests.json, the data file of the map, from an export of the protest database.

Use: python3 tools/build_data.py <export.json> <data/protests.json> [date of the data, YYYY-MM-DD]

The export holds two lists:
  rows:   [row id, place, date, country, province, scope, state, Javid Shah, what happened, source,
           source links, confirmation, Javid Shah source, latitude, longitude]
  xposts: [row id, account, link, date posted, description, status]

Only counted protests are published. Left out are reports marked Uncertain and the two kinds of record
that are not protests by Iranians (non-Iranian celebrations, regime images torn down abroad).
A description that is text copied from an NCRI statement is replaced by a plain line; the source link stays.
"""
import collections
import datetime
import html
import json
import os
import sys

# The address of the site, for the links in the feed.
SITE = "https://jaspertrp.github.io/iran-protests/"

# The position in this list is the scope code in the data file.
SCOPES = [
    "Inside Iran",
    "Diaspora / abroad",
    "Strikes / economic protests – inside Iran",
    "Prison hunger strike",
    "Graffiti – inside Iran",
    "Graffiti – abroad",
    "Posters / stickers – inside Iran",
]
SCOPE = {name: code for code, name in enumerate(SCOPES)}
STATE = {"": 0, "Inferred": 1, "Attempted": 2}
JAVID_SHAH = {"": 0, "Not stated": 0, "Chanted": 1, "Written (graffiti)": 2}
FIRST = datetime.date(2025, 12, 28)


def public_text(what):
    if what.startswith("Reported by NCRI:"):
        return "Protest reported in a statement by NCRI"
    if what.startswith("Rally reported by NCRI:"):
        return "Rally reported by NCRI in its report on its supporters' events"
    return what.strip()


def write_feed(rows, strings, path, today):
    """feed.xml next to index.html: one entry per day for the fourteen newest days, for people who follow the site in a feed reader."""
    per_day = collections.defaultdict(list)
    for r in rows:
        per_day[r[1]].append(r)
    entries = []
    for number in sorted(per_day, reverse=True)[:14]:
        date = FIRST + datetime.timedelta(days=number)
        items = sorted(per_day[number], key=lambda r: -r[0])
        prisons = [r for r in items if r[4] == SCOPE["Prison hunger strike"]]
        others = [r for r in items if r[4] != SCOPE["Prison hunger strike"]]
        places = {(strings[r[7]], strings[r[9]]) for r in items}
        lines = []
        if prisons:
            lines.append('<li><a href="%s#/protest/%d">Hunger strike in %d prison%s</a></li>' % (SITE, prisons[-1][0], len(prisons), "" if len(prisons) == 1 else "s"))
        for r in others[:40]:
            region = strings[r[8]] or strings[r[9]]
            where = strings[r[7]] + (", " + region if region and region != strings[r[7]] else "")
            lines.append('<li><a href="%s#/protest/%d">%s</a>: %s</li>' % (SITE, r[0], html.escape(where), html.escape(strings[r[10]])))
        if len(others) > 40:
            lines.append("<li>and %d more on the map</li>" % (len(others) - 40))
        title = "%s %d %s %d: %d protest%s in %d place%s" % (date.strftime("%A"), date.day, date.strftime("%B"), date.year, len(items), "" if len(items) == 1 else "s", len(places), "" if len(places) == 1 else "s")
        # A day keeps getting reports for a while: the newest three days carry the day of this build, older days their own.
        updated = today if (datetime.date.fromisoformat(today) - date).days <= 3 else (date + datetime.timedelta(days=3)).isoformat()
        entries.append("  <entry>\n    <title>%s</title>\n    <link href=\"%s\"/>\n    <id>%sday/%s</id>\n    <updated>%sT06:00:00Z</updated>\n    <content type=\"html\">%s</content>\n  </entry>" % (
            html.escape(title), SITE, SITE, date.isoformat(), updated, html.escape("<ul>" + "".join(lines) + "</ul>")))
    feed = """<?xml version="1.0" encoding="utf-8"?>
<feed xmlns="http://www.w3.org/2005/Atom">
  <title>Iranians stand united against the regime: latest protests</title>
  <subtitle>Protests by Iranians since 28 December 2025, inside Iran and in cities around the world, with the sources for each one.</subtitle>
  <link href="%s"/>
  <link rel="self" type="application/atom+xml" href="%sfeed.xml"/>
  <id>%s</id>
  <updated>%sT06:00:00Z</updated>
  <author><name>Jasper Roest - The Right Place</name></author>
%s
</feed>
""" % (SITE, SITE, SITE, today, "\n".join(entries))
    with open(path, "w", encoding="utf-8") as f:
        f.write(feed)


def main(source, target, today):
    with open(source, encoding="utf-8") as f:
        raw = json.load(f)
    strings, index = [], {}

    def sid(text):
        text = text.strip()
        if text not in index:
            index[text] = len(strings)
            strings.append(text)
        return index[text]

    sid("")
    rows, kept, replaced, announced = [], set(), 0, 0
    for r in sorted(raw["rows"], key=lambda r: r[0]):
        row, name, date, country, province, scope, state, js, what, source_name, links, confirmation, js_source, lat, lon = r
        if scope not in SCOPE or state == "Uncertain" or not date:
            continue
        year, month, day = map(int, date.split("-"))
        text = public_text(what)
        replaced += text != what.strip()
        located = lat != "" and lon != ""
        # A rally that is known only from a listing that announced it, with no report that it took place.
        listed_only = confirmation.strip().startswith("Event listing only")
        announced += listed_only
        rows.append([
            row,
            (datetime.date(year, month, day) - FIRST).days,
            round(float(lat), 4) if located else None,
            round(float(lon), 4) if located else None,
            SCOPE[scope], STATE[state], JAVID_SHAH[js],
            sid(name), sid(province), sid(country), sid(text), sid(source_name), sid(links), sid(confirmation), sid(js_source),
            1 if listed_only else 0,
        ])
        kept.add(row)
    xposts = collections.defaultdict(list)
    for row, account, link, posted, text, status in raw["xposts"]:
        if row in kept and link.startswith("http"):
            xposts[str(row)].append([account, link, posted, text, "" if status == "Available" else status])
    for posts in xposts.values():
        posts.sort(key=lambda post: post[2])
    out = {"asOf": today, "first": FIRST.isoformat(), "strings": strings, "rows": rows, "xposts": xposts}
    with open(target, "w", encoding="utf-8") as f:
        json.dump(out, f, ensure_ascii=False, separators=(",", ":"))
    # data/protests.json sits in <site>/data/, so the feed goes one folder up, next to index.html.
    write_feed(rows, strings, os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(target))), "feed.xml"), today)
    print("protests", len(rows), "| texts", len(strings), "| posts on X", sum(len(v) for v in xposts.values()), "on", len(xposts), "protests",
          "| NCRI texts replaced", replaced, "| known only from a listing", announced)


if __name__ == "__main__":
    if len(sys.argv) < 3:
        sys.exit(__doc__)
    main(sys.argv[1], sys.argv[2], sys.argv[3] if len(sys.argv) > 3 else datetime.date.today().isoformat())
