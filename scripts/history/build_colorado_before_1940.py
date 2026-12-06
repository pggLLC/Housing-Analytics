#!/usr/bin/env python3
"""Colorado before 1940: hand-entered, sourced timeline + tribal homes today.
Each line quotes its source; test/colorado-before-1940.test.mjs checks figures against quotes.
Run: python3 scripts/history/build_colorado_before_1940.py"""
import json, pathlib
SU = "https://www.southernute-nsn.gov/history/"
tl = [
 dict(id="mesa-verde", year="About 600 to 1300", sort=600, where="Montezuma County",
  text="Ancestral Pueblo people lived at Mesa Verde from about A.D. 600 to 1300. The park, set apart on June 29, 1906, holds nearly 5,000 archeological sites, including 600 cliff dwellings.",
  figures=["600","1300","1906","5,000","600 cliff dwellings"],
  source="National Park Service, Mesa Verde National Park: Management", url="https://www.nps.gov/meve/learn/management/index.htm",
  quote="By an Act of Congress, signed by President Theodore Roosevelt on June 29, 1906 ... inhabited by Ancestral Pueblo people from approximately A.D. 600 to A.D. 1300 ... preserves and protects nearly 5,000 archeological sites, which includes 600 cliff dwellings"),
 dict(id="san-luis", year="1851", sort=1851, where="San Luis Valley (Costilla County)",
  text="Hispano settlers spreading north from Spanish-held lands received Mexican land grants such as the Sangre de Cristo grant, where their descendants still live. San Luis, established in 1851, is the oldest town in Colorado.",
  figures=["1851"],
  source="National Park Service, Sangre de Cristo National Heritage Area", url="https://www.nps.gov/articles/sangre.htm",
  quote="settlers began spreading northward from Spanish-occupied territories regardless. Some eventually received Mexican land grants in the mid-19th century such as the Sangre de Cristo Land Grant and Guadalupe Land Grant ... Descendants of these settlers still live in the San Luis Valley today. ... many early Hispano cultural traditions and practices still endure ... San Luis, the oldest town in Colorado (established 1851)"),
 dict(id="sand-creek", year="1861 and 1864", sort=1861, where="Kiowa County (eastern plains)",
  text="An 1861 treaty sharply cut the land left to the Cheyenne and Arapaho. On November 29, 1864, soldiers attacked a village at Sand Creek; roughly 150 Cheyenne and Arapaho people died.",
  figures=["1861","November 29, 1864","150"],
  source="National Park Service, Sand Creek Massacre", url="https://www.nps.gov/articles/sandcreek.htm",
  quote="On November 29, 1864, roughly 700 federal troops attacked a village of 500 Cheyenne and Arapaho on Sand Creek in Colorado. ... a new treaty in 1861 dramatically reduced the amount of land available to the Cheyenne and Arapaho ... In all, roughly 150 Cheyenne and Arapaho died in the massacre."),
 dict(id="ute-1868", year="1868", sort=1868, where="Western Colorado",
  text="A treaty of March 2, 1868 set the limits of a reservation for the Ute Nation. In the Southern Ute Tribe's words, it covered the western half of Colorado: 56 million acres.",
  figures=["56 million acres"],
  source="Southern Ute Indian Tribe, Early History", url=SU,
  quote="that covered the western half of Colorado consisting of 56 million acres",
  spelled={"2": "second day of March", "1868": "eighteen hundred and sixty-eight"},
  source2="Brunot Agreement and its 1874 ratifying act (Fort Lewis College copy), reciting the 1868 treaty", url2="https://ocs.fortlewis.edu/forestPlan/roundtable/brunotAgreement.pdf",
  quote2="a treaty was made with the confederated bands of the Ute Nation on the second day of March, eighteen hundred and sixty-eight ... the second article of which defines by certain lines the limits of a reservation to be owned and occupied by the Ute Indians"),
 dict(id="brunot-1873", year="1873", sort=1873, where="Southwest Colorado",
  text="The Brunot Agreement, signed at the Los Pinos agency on September 13, 1873, gave up a large part of the Ute reservation. The Southern Ute Tribe says Utes remember it as the agreement when their land was fraudulently taken away. Congress ratified it in 1874.",
  figures=["1874"],
  source="Southern Ute Indian Tribe, Early History", url=SU, source2="Brunot Agreement and its 1874 ratifying act (Fort Lewis College copy)",
  spelled={"13": "thirteenth day of September", "1873": "eighteen hundred and seventy-three"},
  url2="https://ocs.fortlewis.edu/forestPlan/roundtable/brunotAgreement.pdf",
  quote="as the agreement when their land was fraudulently taken away",
  quote2="Brunot Agreement With Ute Nation - 1874 ... at the Los Pinos agency for the Ute Indians, on the thirteenth day of September, eighteen hundred and seventy-three ... The confederated band of the Ute Nation hereby relinquish to the United States all right"),
 dict(id="ute-1880", year="1880 and 1881", sort=1880, where="Western Colorado",
  text="An act of Congress of June 15, 1880 ratified the sale of the Ute reservation in Colorado. The White River Utes agreed to move to the Uintah Reservation in Utah. On August 28, 1881, 1,458 White River Ute men, women and children, escorted by cavalry, set out for a new reservation in Utah 350 miles away. The Uncompahgre band was moved to the adjoining Ouray Reservation in Utah.",
  figures=["1881","1,458","350 miles"],
  source="Act of June 15, 1880 (21 Stat. 199), via govinfo", source2="Denver Public Library, Ute Removal and the Hunt Treaty (Western History blog, Nov 9, 2021)",
  url="https://www.govinfo.gov/link/statute/21/199", url2="https://denverlibrary.org/blog/cultural-inclusivity-equity-research/dodie/ute-removal-and-hunt-treaty-agreement-buffalo-makes",
  quote="Approved, June 15, 1880. CHAP. 223.—An act to accept and ratify the agreement submitted by the confederated bands of Ute Indians in Colorado, for the sale of their reservation in said State ... The White River Utes agree to remove to and settle upon agricultural lands on the Uintah Reservation in Utah.",
  quote2="August 28, 1881: 1,458 Ute men, women and children of the White River Ute bands, escorted by cavalry, set out for a new reservation in Utah 350 miles away (the present day Uintah and Ouray Reservation).",
  url3="https://historytogo.utah.gov/ute-indians/", source3="David Rich Lewis, Ute Indians, Utah History Encyclopedia (1994)", quote3="moved the peaceful Taviwac (Uncompahgre) Utes to the adjoining two-million-acre Ouray Reservation"),
 dict(id="hunter-1895", year="1895", sort=1895, where="La Plata and Montezuma counties",
  text="The 1895 Hunter Act opened the Ute strip in southwest Colorado to homesteading and sale to non-Indians. The Weenuchiu band, now the Ute Mountain Utes, settled at Towaoc.",
  figures=["1895"],
  source="Southern Ute Indian Tribe, Early History", url=SU,
  quote="In 1895 the Hunter Act was passed opening up the Ute strip to homesteading and sale to non-Indians. ... The Weenuchiu moved westward and settled on a dry arid piece of land now known as Towaoc."),
 dict(id="company-towns", year="1890s to 1920s", sort=1890, where="Southern Colorado coal fields",
  text="Coal and steel work drew Italians, Croatians, Slovenians, Mexicans, Greeks, Japanese, Hispanic-Americans, African-Americans and many others. At Colorado Fuel and Iron, immigrant families lived in company houses and shopped at the company store.",
  figures=[],
  source="Steelworks Center of the West, Colorado Fuel and Iron: company history", url="https://scalar.usc.edu/works/the-colorado-fuel-and-iron-company/company-history",
  quote="Italians, Croatians, Slovenians, Mexicans, Germans, Greeks, Japanese, Hispanic-Americans, African-Americans and many more came to the coal camps and company towns of CF&I. ... Immigrant families lived in company houses, shopped at the Colorado Supply Company store"),
 dict(id="ludlow-1914", year="1914", sort=1914, where="Las Animas County",
  text="When the miners' union struck Colorado Fuel and Iron, miners and their families were evicted from company housing and set up a tent colony at Ludlow. On April 20, 1914, the attack on the colony killed 21 people, including 11 children.",
  figures=["21","11 children"],
  source="National Park Service, War in the Coalfields: the Ludlow Massacre", url="https://home.nps.gov/articles/000/war-in-the-coalfields-the-ludlow-massacre-and-its-impact-on-the-eight-hour-workday.htm",
  quote="in the Spring of 1914. On the morning of April 20 ... Demands that were all rejected by the Colorado Fuel and Iron Company, leading to a general strike by the UMWA. As a result of the strike, coal miners and their families were evicted from their company housing and forced to establish a tent colony in Ludlow, Colorado. ... On the morning of April 20, National Guardsmen aligned with the Colorado Fuel & Iron Company attacked the Ludlow Tent Colony to try and break the UMWA strike, killing 21 people (including 11 children)"),
 dict(id="beet-colonias", year="1920s", sort=1924, where="Weld County",
  text="Great Western, the sugar beet company, offered its beet workers a chance to own small homes so they would stay close. Greeley's Spanish Colony held about 45 families, who built small adobe homes.",
  figures=["45"],
  source="Greeley History Museum, Spanish Colony", url="https://greeleyhistory.org/pages/spanish_colony.html",
  quote="They came to work for the sugar beet factory. ... Later Great Western decided to offer the workers a chance to own a small home. They thought the workers would be more likely to stay close if they had permanent housing. ... The Spanish Colony had about 45 families living there. ... They built small adobe homes."),
 dict(id="amache", year="1942 to 1945", sort=1942, where="Prowers County",
  text="More than 10,000 Japanese Americans, forcibly removed from the West Coast, were held at Amache near Granada from 1942 to 1945. At its peak it held 7,310 people, two-thirds of them U.S. citizens. Amache was established as a National Historic Site on February 15, 2024.",
  figures=["10,000","1942","1945","7,310","February 15, 2024"],
  source="National Park Service, Amache established as America's newest national park (Feb 15, 2024)", url="https://www.nps.gov/amch/learn/news/amache-established-as-america-s-newest-national-park.htm",
  quote="News Release Date: February 15, 2024 Secretary of the Interior Deb Haaland today formally established Amache National Historic Site ... to detain Japanese Americans forcibly removed from the West Coast ... More than 10,000 people were incarcerated at Amache from 1942-1945, which housed 7,310 incarcerees at its peak, two-thirds of whom were United States citizens."),
]
out = {
 "meta": {
  "title": "Colorado before 1940: whose land, whose homes",
  "read": "2026-12-06",
  "builder": "scripts/history/build_colorado_before_1940.py (hand-entered from the sources quoted beside each line)",
  "why": "The Census began counting homes in 1940. This timeline covers the people who lived on and built Colorado before then: the Ute, Cheyenne and Arapaho peoples, Hispano settlers, and the miners and farm workers who built the towns.",
  "rule": "Every line carries a linked source and the source's own words; each figure in a line appears in its quote. Tribal history is told in the tribes' own words where they give them."
 },
 "timeline": [dict(id=e["id"], year=e["year"], sort_year=e["sort"], where=e["where"], text=e["text"], figures=e["figures"], spelled=e.get("spelled", {}),
   sources=[{"name": e["source"], "url": e["url"], "quote": e["quote"], "opened": "2026-12-06"}] +
           ([{"name": e["source2"], "url": e["url2"], "quote": e["quote2"], "opened": "2026-12-06"}] if e.get("url2") else []) +
           ([{"name": e["source3"], "url": e["url3"], "quote": e["quote3"], "opened": "2026-12-06"}] if e.get("url3") else []))
   for e in sorted(tl, key=lambda e: e["sort"])],
 "tribal_today": {
  "intro": "Colorado has two federally recognized tribes, the Southern Ute Indian Tribe (Ignacio) and the Ute Mountain Ute Tribe (Towaoc).",
  "grants": {
   "name": "HUD Indian Housing Block Grant (formula), yearly allocation",
   "rows": [
    {"tribe": "Southern Ute Indian Tribe", "city": "Ignacio", "fy2025": 2062611, "fy2026": 2043268},
    {"tribe": "Ute Mountain Ute Tribe", "city": "Towaoc", "fy2025": 2253134, "fy2026": 2113866}
   ],
   "sources": [
    {"name": "HUD, FY 2026 Indian Housing Block Grant formula allocations", "url": "https://www.hud.gov/sites/default/files/PIH/documents/FY26-IHBG-Formula-Allocations-Congressional-Notification.pdf",
     "quote": "CO Southern Ute Indian Tribe Ignacio $2,043,268 | CO Ute Mountain Ute Tribe Towaoc $2,113,866", "opened": "2026-12-06"},
    {"name": "HUD, FY 2025 Indian Housing Block Grant formula allocations", "url": "https://www.hud.gov/sites/default/files/PIH/documents/FY-2025IHBG-Formula-Allocation-Press-Release-Awards-List.pdf",
     "quote": "CO Southern Ute Indian Tribe Ignacio $2,062,611 | CO Ute Mountain Ute Tribe Towaoc $2,253,134", "opened": "2026-12-06"}
   ]
  },
  "homes": [
   {"deal": "ute-mountain-homes-i-towaoc", "text": "Ute Mountain Homes I, Towaoc: 15 rental homes for families earning up to 40% of area median income, developed by the Ute Mountain Ute Tribe. 2026 Round One federal 9% tax credit award. CHFA calls it the first tax credit development in Colorado built on Tribal land and led by a Tribe.", "tenure": "renter"},
   {"deal": "puwagaan-kaan-cortez", "text": "Tawi Kaan ('our home' in Ute), Cortez: 42 supportive apartments for families leaving homelessness, all at 30% of area median income, with a Ute preference. 2022 federal 9% award; opened October 15, 2024.", "tenure": "renter"}
  ],
  "census_not_shown": {
   "text": "Census survey figures for the two reservations are too uncertain, or cover a whole checkerboarded area rather than tribal households, to describe tribal housing fairly, so they are not shown.",
   "detail": [
    "Ute Mountain Reservation (ACS 2020-2024): about 1,513 people in 535 occupied homes; the margin of error on crowded homes (39, plus or minus 50) is larger than the count.",
    "Southern Ute Reservation (ACS 2020-2024): about 13,364 people live within its boundaries, which are checkerboarded with non-Indian land; about 1,462 (11%) identify as American Indian alone. Reservation-wide figures cover everyone inside the boundary, so they cannot be read as figures for tribal households."
   ],
   "sources": [
    {"name": "Census Bureau ACS 2020-2024 5-year (tables B01003, B25003, B25014, C02003), via Census Reporter: Ute Mountain Reservation", "url": "https://censusreporter.org/profiles/25000US4470", "opened": "2026-12-06"},
    {"name": "Census Bureau ACS 2020-2024 5-year (tables B01003, B25003, B25014, C02003), via Census Reporter: Southern Ute Reservation", "url": "https://censusreporter.org/profiles/25000US3925", "opened": "2026-12-06"}
   ]
  }
 }
}
OUT = pathlib.Path(__file__).resolve().parents[2] / "data/history/colorado-before-1940.json"
OUT.write_text(json.dumps(out, indent=1, ensure_ascii=False) + "\n")
