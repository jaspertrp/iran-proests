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
import json
import sys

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
    print("protests", len(rows), "| texts", len(strings), "| posts on X", sum(len(v) for v in xposts.values()), "on", len(xposts), "protests",
          "| NCRI texts replaced", replaced, "| known only from a listing", announced)


if __name__ == "__main__":
    if len(sys.argv) < 3:
        sys.exit(__doc__)
    main(sys.argv[1], sys.argv[2], sys.argv[3] if len(sys.argv) > 3 else datetime.date.today().isoformat())
