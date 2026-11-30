"""List public candidate notices for the four priority territories."""
import json
import re
from concurrent.futures import ThreadPoolExecutor
from urllib.parse import urlencode
from urllib.request import urlopen

REGIONS = {"11": ("Сыктывкар", "Ухта"), "29": ("Коряжма",), "52": ("Нижегородская область",)}
GIS = "https://torgi.gov.ru/new"
INDEX = "https://torgiopen.ru"
METHOD = "продажа по минимально допустимой цене"
CADASTRAL = re.compile(r"\b\d{2}:\d{2}:\d+:\d+\b")


def get(url, **params):
    if params:
        url += "?" + urlencode(params)
    with urlopen(url, timeout=15) as response:
        return json.load(response)


def territory(code, address):
    if code == "52":
        return REGIONS[code][0]
    for name in REGIONS[code]:
        if re.search(r"\b" + name.lower().rstrip("а") + r"\w*\b", address.lower()):
            return name
    return None


def pages(url, params, start, counts, items):
    page = start
    while True:
        response = get(url, **params, page=page)
        yield from response[items]
        if page + 1 >= counts(response) + start:
            break
        page += 1


def official(code):
    for item in pages(GIS + "/api/public/lotcards/search",
                      {"dynSubjRF": code, "catCode": "7", "lotStatus": "APPLICATIONS_SUBMISSION",
                       "size": 100, "sort": "firstVersionPublicationDate,desc"},
                      0, lambda response: response["totalPages"], "content"):
        method = (item.get("biddForm") or {}).get("name", "")
        kind = (item.get("biddType") or {}).get("name", "")
        if method.lower() != METHOD or "приватизац" not in kind.lower():
            continue
        title = item.get("lotName") or ""
        description = item.get("lotDescription") or ""
        ident = item["id"]
        yield {"number": ident, "title": title, "method": method, "kind": kind,
               "source": GIS + "/public/lots/lot/" + ident,
               "detailApi": GIS + "/api/public/lotcards/" + ident,
               "cadastralHints": list(dict.fromkeys(CADASTRAL.findall(title + " " + description))),
               "territoryHint": territory(code, title + " " + description),
               "startsAt": item.get("biddStartTime"), "endsAt": item.get("biddEndTime"),
               "officialStatus": item.get("lotStatus")}


def indexed(code):
    for item in pages(INDEX + "/api/lots",
                      {"region": code, "channel": "gov_property", "category": "real_estate", "pageSize": 100},
                      1, lambda response: response["meta"]["totalPages"], "items"):
        title = item.get("title") or ""
        description = item.get("description") or ""
        address = item.get("address") or ""
        name = territory(code, address or (title + " " + description))
        source = item.get("primarySourceUrl") or ""
        if not name or item.get("transactionType") == "rent" or not source.startswith(GIS + "/public/lots/lot/"):
            continue
        ident = source.rsplit("/", 1)[-1]
        # The index sometimes labels stage 3 as an auction. Preserve it as a lead only.
        yield {"number": ident, "territoryHint": name, "title": title, "address": address,
               "source": source, "indexUrl": INDEX + "/api/lots/" + item["id"],
               "indexMethod": item.get("auctionForm"), "indexStatus": item.get("status"),
               "cadastralHints": list(dict.fromkeys(CADASTRAL.findall(title + " " + description))),
               "startsAt": item.get("biddingStart"), "endsAt": item.get("biddingEnd")}


def scan(code):
    results = {"regionCode": code, "official": None, "index": None, "errors": {}}
    for key, reader in (("official", official), ("index", indexed)):
        try:
            results[key] = list(reader(code))
        except (OSError, ValueError, KeyError, TypeError) as error:
            results["errors"][key] = str(error)
    return results


if __name__ == "__main__":
    with ThreadPoolExecutor(max_workers=3) as pool:
        print(json.dumps(list(pool.map(scan, REGIONS)), ensure_ascii=False, indent=2))
