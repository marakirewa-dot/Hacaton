"""Build the Krasnodar directory from local public data. See REGIONAL-CATALOG.md."""
import argparse
import csv
import datetime
import io
import json
from collections import Counter, defaultdict
from decimal import Decimal
from pathlib import Path
import re
from xml.etree import ElementTree as ET
from zipfile import ZipFile

ROOT = Path(__file__).resolve().parents[1]
# Confirmed company identities in the association directory. Never merge by name.
MEMBERS = {
    "2308255485": "m2", "2311236806": "m4", "2310011849": "m6",
    "2311064931": "m10", "2311194296": "dk-avanta",
}
SOURCES = {
    "msp": "https://rmsp.nalog.ru/search.html?mode=extended",
    "active": "https://pb.nalog.ru/search-ext.html",
    "staff": "https://www.nalog.gov.ru/opendata/7707329152-sshr2019/",
    "income": "https://www.nalog.gov.ru/opendata/7707329152-revexp/",
    "revenue": "https://tochno.st/datasets/rfsd",
}
SMALL = {"Микропредприятие", "Малое предприятие"}
MEDIUM = "Среднее предприятие"
FORMS = re.compile(r'^(?:[ЗОНП]?АО|ООО|МУП|ГУП|СПК|КФХ)(?=$|[\s"«])')


def validate_inn(inn):
    factors = (2, 4, 10, 3, 5, 9, 4, 6, 8)
    if not re.fullmatch(r"[0-9]{10}", inn) or sum(
        int(c) * w for c, w in zip(inn, factors)
    ) % 11 % 10 != int(inn[9]):
        raise ValueError(f"Bad company INN {inn!r}")


def sheet(path):
    # The two FNS workbooks use inline cells (including empty ones), no formulas.
    with ZipFile(path) as book, book.open("xl/worksheets/sheet1.xml") as xml:
        for _, row in ET.iterparse(xml, events=("end",)):
            if row.tag.endswith("}row"):
                yield ["".join(cell.itertext()).strip() for cell in row]
                row.clear()


def read_msp(path, date):
    result = {}
    rows = sheet(path)
    if date not in next(rows)[0] or next(rows)[5] != "ИНН":
        raise ValueError("Check MSP format and date")
    for row in rows:
        if len(row) != 22 or row[2] != "Юридическое лицо" or row[13]:
            continue
        if row[3] not in SMALL | {MEDIUM} or row[7] != "23 - Краснодарский край":
            raise ValueError("Unexpected category or region in MSP export")
        validate_inn(row[5])
        result[row[5]] = (row[3], row[10] or row[9] or row[8])
    if not SMALL <= {v[0] for v in result.values()} or not any(v[0] == MEDIUM for v in result.values()):
        raise ValueError("Use the complete regional MSP file, including small and micro firms")
    return result


def short_name(value):
    name = value.replace("ОБЩЕСТВО С ОГРАНИЧЕННОЙ ОТВЕТСТВЕННОСТЬЮ", "ООО")
    name = name.replace("&quot;", '"').replace("«", '"').replace("»", '"')
    name = re.sub(r'^([ЗОНП]?АО|ООО)(?=")', r'\1 ', name)
    name = re.sub(r'^([ЗОНП]?АО|ООО) " +', r'\1 "', name)
    return " ".join(re.sub(r' +"$', '"', name).split())


def read_active(path, date):
    result = {}
    rows = sheet(path)
    if next(rows)[1] != date:
        raise ValueError("Check active export date")
    for row in rows:
        if len(row) != 7 or row[0] != "Действующая организация":
            continue
        if row[4] != "КРАСНОДАРСКИЙ КРАЙ":
            raise ValueError("Wrong region in active file")
        inn = row[2]
        if inn in result:
            raise ValueError(f"Duplicate INN {inn}")
        result[inn] = (short_name(row[3]), row[1], row[6] or row[5])
    if not result:
        raise ValueError("Check active file format")
    return result


def metrics(path, field, year, scope):
    result = {}
    with ZipFile(path) as archive:
        for file in archive.namelist():
            if not file.lower().endswith(".xml"):
                continue
            root = ET.fromstring(archive.read(file))
            for doc in root.iterfind("Документ"):
                if doc.get("ДатаСост") != "31.12." + str(year):
                    raise ValueError(f"Check reporting year in {file}")
                inn = doc.find("СведНП").get("ИННЮЛ")
                if inn in scope:
                    key, attr = field
                    result[inn] = int(Decimal(doc.find(key).get(attr)))
    if not result:
        raise ValueError(f"Empty data for {path}")
    return result


def financials(path, year, scope):
    result = {}
    with ZipFile(path) as archive:
        file, = [n for n in archive.namelist() if n.endswith(".csv")]
        with io.TextIOWrapper(archive.open(file), encoding="utf-8-sig", newline="") as stream:
            rows = csv.reader(stream, delimiter=";")
            header = next(rows)
            key = header.index("inn")
            for row in rows:
                if row[key] not in scope:
                    continue
                rec = dict(zip(header, row))
                if rec["year"] != str(year):
                    raise ValueError("Check RFSD year")
                if rec["region"] != "krasnodar":
                    continue
                # Revenue (thousands of roubles) complements FNS total income.
                revenue = 0 if rec["imputed"] != "0" else int(Decimal(rec["line_2110"] or 0) * 1000)
                result[rec["inn"]] = (rec["oktmo"], revenue)
    return result


def location(value):
    for token, short in (("ГОРОД ", "г. "), ("СТАНИЦА ", "ст-ца "), ("ХУТОР ", "х. ")):
        if value.startswith(token):
            return short + value[len(token):].title()
    return value


def place_index(msp, stats):
    # No street or personal address is needed. Use a locality only for unambiguous codes.
    places = defaultdict(Counter)
    for inn, (_, city) in msp.items():
        code = stats.get(inn, ("", 0))[0]
        if city and len(code) == 11:
            places[code][location(city)] += 1
    result = {}
    for code, candidates in places.items():
        city, hits = candidates.most_common(1)[0]
        if hits >= .8 * sum(candidates.values()):
            result[code] = city
    return result


def compile_region(src, date, year):
    stamp = date.strftime("%d.%m.%Y")
    msp = read_msp(src / "allmsp.xlsx", stamp)
    active = read_active(src / "all_status.xlsx", stamp)
    print("MSP", Counter(k for k, _ in msp.values()), "Active", len(active), flush=True)
    scope = active.keys() - msp.keys()
    staff = metrics(src / "sshr2019.zip", ("СведССЧР", "КолРаб"), year, scope)
    income = metrics(src / "revexp.zip", ("СведДохРасх", "СумДоход"), year, scope)
    stats = financials(src / "fin.zip", year, active.keys() | msp.keys())
    places = place_index(msp, stats)
    companies, activities, counts = [], {}, Counter()
    for inn, (name, flagged, activity) in sorted(active.items()):
        category, city = msp.get(inn, ("", ""))
        if category in SMALL or flagged:
            continue
        area, revenue = stats.get(inn, ("", 0))
        data = {"inn": inn, "name": name}
        if category == MEDIUM:
            data["size"] = "medium"
        else:
            if not FORMS.match(name):
                continue
            if staff.get(inn, 0) > 100:
                data["size"] = "staff"
                data["basis"] = staff[inn]
            elif income.get(inn, 0) > 800_000_000:
                data["size"] = "income"
                data["basis"] = income[inn]
            elif revenue > 800_000_000:
                data["size"] = "revenue"
                data["basis"] = revenue
            else:
                continue
        validate_inn(inn)
        if city:
            data["city"] = location(city)
        elif area in places:
            data["city"] = places[area]
            data["approximate"] = True
        if inn in MEMBERS:
            data["memberId"] = MEMBERS[inn]
        code, title = activity.split(" - ", 1)
        if not title or not re.fullmatch(r"\d\d(?:\.\d{1,2}){0,2}", code) or activities.setdefault(code, title) != title:
            raise ValueError(f"Inconsistent activity at INN {inn}")
        data["code"] = code
        companies.append(data)
        counts[data["size"]] += 1
    print("Included", len(companies), counts, "Activities", len(activities))
    print("Overlap", [c["memberId"] for c in companies if "memberId" in c])
    if not all(counts[k] for k in ("staff", "income", "medium")):
        raise ValueError("Incomplete import")
    return {"asOf": date.isoformat(), "reportYear": year, "sources": SOURCES,
            "activities": dict(sorted(activities.items())), "companies": companies}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("folder", type=Path)
    parser.add_argument("--as-of", type=datetime.date.fromisoformat, required=True)
    parser.add_argument("--year", type=int, required=True)
    parser.add_argument("--out", type=Path, default=ROOT / "data/regional.json")
    args = parser.parse_args()
    data = compile_region(args.folder, args.as_of, args.year)
    # One line per organization so updates are easy to inspect in a diff.
    rows = data.pop("companies")
    content = json.dumps(data, ensure_ascii=False, indent=2)[:-2] + ',\n  "companies": [\n'
    content += ",\n".join("    " + json.dumps(row, ensure_ascii=False) for row in rows)
    args.out.write_bytes((content + "\n  ]\n}\n").encode())


if __name__ == "__main__":
    main()
