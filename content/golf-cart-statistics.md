---
{
  "title": "US Golf Cart & Street-Legal Cart Statistics (2026)",
  "seo_title": "US Golf Cart & Street-Legal Cart Statistics (2026) | Golf Cart Maps",
  "description": "Primary-source US golf cart and street-legal cart statistics: federal LSV rules, state road speed caps, injury data, and Golf Cart Maps road-legality findings.",
  "dataset_description": "State street-legal cart and golf cart road rules, mapped road-legality shares, recorded speed limits, and cited public golf cart injury, golf participation, and cart community statistics.",
  "published": "2026-12-28",
  "updated": "2026-12-28",
  "temporal_coverage": "1990/2026"
}
---
# US Golf Cart & Street-Legal Cart Statistics (2026)

**Last updated: December 2026**

Golf carts and street-legal carts are now everyday transportation in beach towns, retirement communities, and master-planned neighborhoods. This page collects primary-source statistics on the rules that govern them, the injuries they cause, and how golf cart towns are built, plus findings from Golf Cart Maps' own road-legality data. Every outside number links to its primary source. Free to cite with a link (see [How to cite this page](#how-to-cite)).

A note on terms: a **plain golf cart** is built for the golf course. A **street-legal cart**, legally a low-speed vehicle (LSV), is built to the federal low-speed vehicle safety standard and is titled and registered like other motor vehicles. The two follow different rules on the same road.

## Key findings (quick-cite summary) {#key-findings}

- **79.5%** of the state street-legal cart (LSV) rules in Golf Cart Maps' rule set use the same road limit: roads posted **35 mph or less**. ([Golf Cart Maps state rule set](#proprietary-findings), December 2026)
- **61.4%** of those state profiles let plain golf carts on public roads only where a city, county, or town allows it by ordinance, resolution, or designation. Only **11.4%** give plain golf carts a statewide right to use some public roads without local approval. ([Golf Cart Maps state rule set](#proprietary-findings), December 2026)
- Where plain golf carts may use roads posted 35 mph or less, only **16.1%** of mapped road miles are closed to them. Where plain golf carts are limited to roads a local government has designated, **91.7%** of mapped road miles are closed to them. ([Golf Cart Maps road data](#proprietary-findings), December 2026)
- Across all roads Golf Cart Maps maps, street-legal carts can use **79.2%** of mapped road miles. ([Golf Cart Maps road data](#proprietary-findings), December 2026)
- On local streets with a recorded speed limit in Golf Cart Maps' data, **95.4%** of miles are posted 35 mph or less. On major roads (motorway, trunk, and primary classes), only **12.6%** are. ([Golf Cart Maps road data](#speed-limits), December 2026)
- Federal rules define a low-speed vehicle as a 4-wheeled vehicle that can reach more than 20 mph but not more than 25 mph, with a gross vehicle weight rating under 3,000 pounds. ([49 CFR 571.3](https://www.ecfr.gov/current/title-49/subtitle-B/chapter-V/part-571/subpart-A/section-571.3), current eCFR)
- An estimated **156,040** people were treated in US emergency departments for golf cart-related injuries from 2007 through 2017. ([Horvath et al., Journal of Safety Research, 2020](https://pubmed.ncbi.nlm.nih.gov/33334466/))
- In Florida, **4,105** golf cart crashes from 2011 to 2021 involved **2,718** injuries and **72** deaths, and ejection raised the likelihood of injury nearly 17-fold. ([Moore et al., Traffic Injury Prevention, 2026](https://pubmed.ncbi.nlm.nih.gov/41805591/))

## Proprietary Golf Cart Maps road-legality findings {#proprietary-findings}

These findings come from Golf Cart Maps' own data: the state rule set the map uses to color roads (`public/data/rules.json`, where each state and vehicle rule carries its statute citation) and the live map's road tiles, classified with the same rule engine the app uses (`public/roadrule.js`). Computed December 28, 2026, from repository commit `031be02`.

### How states regulate street-legal carts {#state-lsv-rules}

| Street-legal cart (LSV) road rule | Share of state profiles in the Golf Cart Maps rule set |
|---|---|
| Roads posted 35 mph or less | 79.5% |
| Roads posted 25 mph or less (Connecticut, Montana, New Jersey, Pennsylvania) | 9.1% |
| Streets posted 30 mph or less by default (Illinois) | 2.3% |
| State highways posted 45 mph or less, or county roads (Tennessee) | 2.3% |
| No posted-speed cap, interstates excluded (Wyoming) | 2.3% |
| No statewide road rule for street-legal carts on file (Arkansas, Mississippi) | 4.5% |

- Golf Cart Maps records an allowance to cross a faster road at an intersection for street-legal carts in **95.5%** of its state profiles.
- Examples of the 35 mph rule in statute: [Florida Statutes 316.2122](http://www.leg.state.fl.us/statutes/index.cfm?App_mode=Display_Statute&URL=0300-0399/0316/Sections/0316.2122.html), [South Carolina Code 56-2-100](https://www.scstatehouse.gov/code/t56c002.php), [California Vehicle Code 21260](https://california.public.law/codes/ca_veh_code_section_21260), and [North Carolina G.S. 20-121.1](https://www.ncleg.gov/EnactedLegislation/Statutes/HTML/BySection/Chapter_20/GS_20-121.1.html).
- Examples of lower caps: [New Jersey MVC](https://www.nj.gov/mvc/vehicletopics/lowspeed.htm) (25 mph, 35 mph only where permitted), [Connecticut General Statutes 14-289m](https://www.cga.ct.gov/current/pub/chap_248.htm) (25 mph), [Pennsylvania 75 Pa.C.S. 3593](https://www.palegis.us/statutes/consolidated/view-statute?txtType=HTM&ttl=75&div=0&chapter=35&section=93&subsctn=0) (25 mph on state highways unless PennDOT permits up to 35 mph), [Montana Code 61-8-378](https://mca.legmt.gov/bills/mca/title_0610/chapter_0080/part_0030/section_0780/0610-0080-0030-0780.html) (25 mph), and [Illinois 625 ILCS 5/11-1426.2](https://www.ilga.gov/legislation/ilcs/fulltext.asp?DocName=062500050K11-1426.2) (30 mph).
- Higher or no cap: [Texas Transportation Code 551.303](https://texas.public.law/statutes/tex._transp._code_section_551.303) lets neighborhood electric vehicles use roads posted 45 mph or less but not drive faster than 35 mph (Golf Cart Maps plans Texas routes on roads posted 35 mph or less). [Kansas Statutes 8-15,101](https://www.ksrevisor.org/statutes/chapters/ch08/008_015_0101.html) uses 40 mph (Golf Cart Maps plans Kansas routes on 35 mph or less). [Tennessee Code 55-8-185](https://law.justia.com/codes/tennessee/title-55/chapter-8/part-1/section-55-8-185/) allows state highways posted 45 mph or less and county roads. [Wyoming Statutes 31-5-124](https://wyoleg.gov/statutes/compress/title31.pdf) lets multipurpose vehicles, including golf carts used off the course, use public streets except interstates.

### How states regulate plain golf carts {#state-golf-cart-rules}

| Plain golf cart framework | Share of state profiles in the Golf Cart Maps rule set |
|---|---|
| Local approval required: allowed on public roads only where a city, county, or town permits, designates, or signs them | 61.4% |
| No general state authorization for plain golf carts on public roads | 22.7% |
| Statewide permission: state law itself lets plain golf carts use some public roads without local approval | 11.4% |
| Limited to islands with no state-maintained roads (Maine) | 2.3% |
| No single statewide posted-speed cap for golf carts in statute (Arizona) | 2.3% |

- The local-approval group includes states whose statute lets a locality opt in, such as Florida, where a golf cart "may be operated only upon a county road that has been designated by a county" or a street designated by a municipality ([Florida Statutes 316.212](http://www.leg.state.fl.us/statutes/index.cfm?App_mode=Display_Statute&URL=0300-0399/0316/Sections/0316.212.html)), and North Carolina, where a city may regulate golf carts by ordinance on streets posted 35 mph or less ([G.S. 160A-300.6](https://www.ncleg.gov/EnactedLegislation/Statutes/HTML/BySection/Chapter_160A/GS_160A-300.6.html)).
- The statewide-permission group is California (generally speed zones of 25 mph or less), South Carolina (permitted carts on secondary highways posted 35 mph or less, within 4 miles of the registered address), Texas (limited cases, such as daytime trips to or from a golf course within 5 miles), Montana (with a low-speed restricted driver's license, on roads posted 25 mph or less), and Wyoming.
- Driver credentials differ by state. In Florida, a golf cart driver under 18 needs a learner's permit or driver's license, and a driver 18 or older needs a government-issued photo ID ([Florida Statutes 316.212](http://www.leg.state.fl.us/statutes/index.cfm?App_mode=Display_Statute&URL=0300-0399/0316/Sections/0316.212.html)). In North Carolina, no one under 16 may drive a golf cart on a public street ([G.S. 160A-300.6](https://www.ncleg.gov/EnactedLegislation/Statutes/HTML/BySection/Chapter_160A/GS_160A-300.6.html)). In South Carolina, passengers under 12 must wear a fastened safety belt ([South Carolina Code Title 56, Chapter 2](https://www.scstatehouse.gov/code/t56c002.php)).

### What the mapped roads show {#mapped-roads}

Shares below are mile-weighted across the roads Golf Cart Maps maps. "Mapped road miles" includes every mapped way in each area, such as service roads and private streets, not only public through-roads.

| Road rule applied to plain golf carts | Share of mapped road miles closed to plain golf carts | Share open to street-legal carts |
|---|---|---|
| Plain golf carts may use roads posted 35 mph or less | 16.1% | 84.1% |
| Plain golf carts limited to roads posted 25 mph or less | 25.6% | 80.8% |
| Plain golf carts limited to locally designated roads | 91.7% | 86.1% |

- Across all mapped roads, street-legal carts can use **79.2%** of mapped road miles, and **20.8%** are closed to both plain golf carts and street-legal carts.
- In areas where the map applies a plain golf cart rule, **27.3%** of mapped road miles are open to a street-legal cart but closed to a plain golf cart. The vehicle matters as much as the road.
- In areas where plain golf carts are limited to locally designated roads, **77.8%** of mapped road miles are open to street-legal carts but closed to plain golf carts.

Market examples from the same data (also published in the [golf cart laws by state guide](/guides/golf-cart-laws-by-state-2026/)):

| Market | Share of mapped road miles closed to plain golf carts | Share open to street-legal carts |
|---|---|---|
| St. Augustine, FL | 99.2% | 83.6% |
| 30A / South Walton, FL | 95.3% | 76.3% |
| Naples / Marco Island, FL | 93.1% | 84.3% |
| Peachtree City, GA | 33.6% | 85.8% |
| Gulf Shores / Orange Beach, AL | 30.9% | 69.1% |
| San Diego coast, CA | 26.5% | 80.0% |
| The Villages, FL | 17.8% | 89.9% |
| Sun City / Sun City West, AZ | 14.4% | 85.6% |
| Myrtle Beach / Grand Strand, SC | 13.5% | 86.8% |
| Port Aransas, TX | 12.0% | 88.0% |
| Hilton Head / Bluffton, SC | 11.9% | 88.1% |

### Speed limits on mapped roads {#speed-limits}

Based on mapped road miles with a recorded speed limit (from OpenStreetMap tags, posted-sign imagery, or official sources), excluding cart paths and service roads:

| Road class | Posted 25 mph or less | Posted 35 mph or less | Posted over 35 mph |
|---|---|---|---|
| Local streets (residential and similar) | 75.5% | 95.4% | 4.6% |
| Secondary and tertiary roads | 14.3% | 50.2% | 49.8% |
| Major roads (motorway, trunk, primary) | 1.7% | 12.6% | 87.4% |
| All recorded-limit roads | 33.3% | 56.2% | 43.8% |

This is why the 35 mph line in most street-legal cart laws matters: nearly all local streets fall under it, while most major roads do not.

## Federal and state street-legal rules {#federal-rules}

- A low-speed vehicle is "a motor vehicle, (1) That is 4-wheeled, (2) Whose speed attainable in 1.6 km (1 mile) is more than 32 kilometers per hour (20 miles per hour) and not more than 40 kilometers per hour (25 miles per hour) on a paved level surface, and (3) Whose GVWR is less than 1,361 kilograms (3,000 pounds)." ([49 CFR 571.3, Definitions](https://www.ecfr.gov/current/title-49/subtitle-B/chapter-V/part-571/subpart-A/section-571.3), current eCFR)
- Federal Motor Vehicle Safety Standard No. 500 requires every low-speed vehicle to have headlamps, front and rear turn signal lamps, taillamps, stop lamps, red reflex reflectors, a driver's side exterior mirror plus a passenger side or interior mirror, a parking brake, a windshield, a VIN, and a seat belt at each designated seating position, plus rear visibility compliance and an alert sound. ([49 CFR 571.500](https://www.ecfr.gov/current/title-49/subtitle-B/chapter-V/part-571/subpart-B/section-571.500), current eCFR)
- Florida defines a golf cart as "a motor vehicle that is designed and manufactured for operation on a golf course for sporting or recreational purposes and that is not capable of exceeding speeds of 20 miles per hour," and says golf carts may be operated on roadways designated for golf carts with a posted speed limit of 30 mph or less. ([Florida Department of Highway Safety and Motor Vehicles](https://flhsmv.gov/safety-center/consumer-education/low-speed-vehicles/), accessed December 2026)
- Florida requires street-legal carts to be registered, titled, and insured, and allows them only on streets posted 35 mph or less. ([Florida Department of Highway Safety and Motor Vehicles](https://flhsmv.gov/safety-center/consumer-education/low-speed-vehicles/), accessed December 2026)
- South Carolina requires a golf cart permit decal, proof of insurance, and a valid driver's license number, and charges $5 for the permit. ([South Carolina DMV](https://dmv.sc.gov/vehicle-owners/types-of-vehicles/golf-cart), accessed December 2026)
- Texas allows a golf cart on a highway posted 35 mph or less only in daytime, not more than 5 miles from where it is usually parked, and for transportation to or from a golf course, plus master-planned communities and beaches open to vehicles. ([Texas Transportation Code 551.403](https://texas.public.law/statutes/tex._transp._code_section_551.403))

## Safety and injury data {#safety}

- From 2007 through 2017, an estimated **156,040** patients (95% CI 102,402 to 209,679) were treated in US emergency departments for golf cart-related injuries. The injury rate among seniors rose **67.6%**, from 4.81 to 8.06 per 100,000 seniors, and children's traumatic brain injury rate (1.62 per 100,000) was more than three times the adult rate (0.52 per 100,000). ([Horvath, McAdams, Roberts, Zhu and McKenzie, Journal of Safety Research, 2020](https://pubmed.ncbi.nlm.nih.gov/33334466/), NEISS data)
- From 1990 to 2006, an estimated **147,696** golf cart-related injuries were treated in US emergency departments. Children under 16 were **31.2%** of cases, **7.8%** of patients were hospitalized, and falling from a golf cart was the most common cause (**38.3%**). Injuries rose **132.3%** over the 17 years. ([Watson, Mehan, Smith and McKenzie, American Journal of Preventive Medicine, 2008](https://pubmed.ncbi.nlm.nih.gov/18541177/), NEISS data)
- Of those 1990 to 2006 injuries with a reported location, **70.3%** occurred at sports facilities, **15.2%** on streets or public property, and **14.5%** around a home or farm. ([Watson et al., American Journal of Preventive Medicine, 2008](https://pubmed.ncbi.nlm.nih.gov/18541177/))
- An estimated **48,255** golf cart-related injuries occurred in the US from 2002 to 2005, a rate of **4.14 per 100,000** population, with the highest rates among 10 to 19 year olds and people aged 80 and older. ([McGwin, Zoghby, Griffin and Rue, Journal of Trauma, 2008](https://pubmed.ncbi.nlm.nih.gov/18545124/), NEISS data)
- A Florida statewide analysis identified **4,105** golf cart crashes from 2011 to 2021, with **2,718** injuries and **72** fatalities. Crash frequency rose significantly after 2016, seniors and children were disproportionately represented among the injured, and ejection increased the likelihood of injury nearly 17-fold. ([Moore et al., Traffic Injury Prevention, 2026](https://pubmed.ncbi.nlm.nih.gov/41805591/), FLHSMV crash data)
- In The Villages, Florida, **875** golf cart crashes were recorded from July 2011 to July 2019. **48%** resulted in hospitalization, severe trauma, or death, and ejection occurred in **27%** of crashes. ([Castaldo et al., Traffic Injury Prevention, 2020](https://pubmed.ncbi.nlm.nih.gov/32812819/))

## Golf participation and course supply {#golf-participation}

Golf carts began on the course, and golf participation is the closest regularly published national measure of the installed base of places carts are used.

- A record **30.8 million** Americans played golf on a course in 2026, passing the previous record of 30.6 million set in 2003. Total golfers, on-course and off-course, reached a record **49.5 million**. ([National Golf Foundation, November 19, 2026](https://www.ngf.org/short-game/golfs-2026-leaderboard-more-than-a-dozen-all-time-records/))
- Rounds of golf played at US courses reached another all-time high in 2025, the sixth consecutive year above **500 million** rounds. ([National Golf Foundation, February 4, 2026](https://www.ngf.org/short-game/record-rounds-again-in-2025-with-2k-fewer-courses/))
- The number of US golf facilities and courses has held steady for five years at around **14,000** facilities and **16,000** courses. ([National Golf Foundation, February 20, 2026](https://www.ngf.org/short-game/americas-course-supply-quantity-quality-stability/))

## Cart communities and tourism {#communities}

- Peachtree City, Georgia, describes its hallmark as a "100+ mile network of shared-use paths for pedestrians, cyclists, and Motorized carts." ([City of Peachtree City](https://peachtree-city.org/216/Paths-Motorized-Carts), accessed December 2026)
- The Town of Hilton Head Island provides over **60 miles** of public pathways and nature trails, with more than **50 miles** of pathways and shared roadways inside private developments. ([Hilton Head Island visitor site](https://www.hiltonheadisland.com/hilton-head-island-pathways/), accessed December 2026)
- In The Villages, Florida, multi-modal paths are designed for speeds of 20 mph or under, and golf cars and low-speed vehicles are permitted on them at or under that design speed. ([The Villages District Government, Multi-Modal Transportation Paths memo, 2026](https://www.districtgov.org/wp-content/uploads/2026/02/Multi-Modal-Path-Memo.pdf))

Golf Cart Maps has nationwide coverage. To see which roads allow golf carts and street-legal carts where you drive, [open the live map](/map) or [browse golf cart maps](/golf-cart-maps).

## Methodology {#methodology}

**Golf Cart Maps data.** State findings are computed from the state rule profiles in the Golf Cart Maps app, each of which cites the statute or agency source behind it. Each profile was classified by its street-legal cart road limit and by how it treats plain golf carts (statewide permission, local approval required, or no general authorization). Shares are percentages of the state profiles in that rule set. Road findings are computed from the live map's road tiles, which start from OpenStreetMap and add sheriff, DOT, city, and posted-sign overrides. Every road segment is deduplicated across tiles, its length is measured along its geometry, and it is classified for plain golf carts and for street-legal carts by the same rule engine the app uses. Percentages are shares of mapped road miles. Speed-limit findings use only segments with a recorded speed limit and exclude cart paths and service roads.

**Caveats.** Mapped road miles include service roads and private streets. Where a town's designated cart roads are not yet in the data, the share closed to plain golf carts is higher than it would be with a complete designation list. Rules that depend on distance from home, time of day, or driver age are not reflected in mileage. Some speed limits are estimated where no limit is recorded. This page is for planning and research, not legal advice. Posted signs and local law always win.

**Outside sources.** Outside statistics are taken only from primary sources: the eCFR, state statutes and state agency pages, peer-reviewed studies indexed in PubMed, the National Golf Foundation, and official city or district sources. Each was opened and checked against the number shown in December 2026. Secondary roundups and market-research summaries were not used.

**Monthly refresh.** Golf Cart Maps recomputes the proprietary findings each month from the current map data and rule set, rechecks linked sources, and updates the "Last updated" badge. Statute changes (for example South Carolina's 2025 and 2026 golf cart law changes) are reflected in the next monthly refresh after they take effect.

## How to cite this page {#how-to-cite}

Suggested citation: Golf Cart Maps, "US Golf Cart & Street-Legal Cart Statistics (2026)," golfcartmap.com/golf-cart-statistics, updated December 2026.

Suggested credit line: Source: [Golf Cart Maps golf cart statistics](/golf-cart-statistics)

Journalists and researchers can link to a specific section with its anchor, for example `https://golfcartmap.com/golf-cart-statistics#safety`. For questions or data requests, contact [max@golfcartmap.com](mailto:max@golfcartmap.com).
