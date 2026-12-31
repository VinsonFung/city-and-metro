# City & Metro

[简体中文](./README.md) · [繁體中文](./README.zh-TW.md) · **English**

**Draw your own metro through real cities.**

City & Metro is a single-player metro planning and city management game for your browser. Start with one station, connect homes, business districts, campuses, and airports, cross rivers, and build a network of your own. Cities develop over time, and residents reconsider how they travel as your network grows.

**[Play online](https://city-and-metro.pages.dev)** · [Source repository](https://github.com/VinsonFung/city-and-metro) · [License](./LICENSE.txt)

The current web edition is **v3.8**.

Explore passenger origins, destinations, trip purposes and connections at each station. Residents choose routes based on where jobs are available and when they travel. New stations gain riders gradually after opening.

Press J to open City Development. Choose a plan for the city or several districts, explore resident needs and local stories, and review government contracts. Track up to three goals. Existing saves keep signed contracts and turn unfinished ordinary tasks into suggestions you can dismiss.

Use the 2D / 3D button on the left or press T to switch smoothly between views. The game remembers your choice on this device. The standard map uses the menu’s day and night palette with mint parks, pale blue campuses and peach shopping streets. 3D requires WebGL 2. Right-drag or drag the compass on mobile to rotate and tilt. You can also rotate with two fingers. The train shows progress as the game loads core files and map previews for the current theme. Browsing cities uses previews. Starting or loading a game requests the full map. When the connection permits, the idle menu can prefetch the city from the latest save.

Under Construction at an interchange, you can pair two nearby parallel lines of the same rail system on the same level. Two island platforms halve the transfer time between those lines and raise station transfer capacity by 20%. Existing saves keep their platform layouts. Look for local festivals in all 24 real-city scenarios, new ferry models, and new sounds for trains and track construction.

v3.3 adds the three-star Qingdao scenario. In 2000, commuters rely on ferries and roads around Jiaozhou Bay. Adjust service as the bridge and tunnel open, the airport moves to Jiaodong and summer visitors head to the beaches. You can offset platforms at an interchange by up to 300 m, adding to walking time. Speed limits now apply to individual curves. New regional trains can reach 140 or 160 km/h on long, straight sections.

v3.2 adds two-star Chengdu, starting in 2000 on a 49 × 57 km map. The Hi-Tech Zone, Financial City and Tianfu New Area develop in stages. Four local train models serve intercity rail, Shuangliu Airport and the Tianfu Airport gateway, with venue tasks for the Food and Drinks Fair, the Universiade and the World Games. This release also expands Guangzhou–Foshan, Beijing and Shanghai and backs up older saves before migrating them.

Press and hold, then drag to set a platform's direction and length while building stations or drawing lines. The map shows island, side and Spanish-solution platforms. Network diagrams distinguish rail systems by line style. New transfer passages can be up to 800 metres long.

v3.1 adds Chongqing (2000) and Tianjin (1990), and makes Guangzhou a two-star Guangzhou–Foshan twin-city scenario. In Chongqing, build metro and straddle-beam monorail while bridges, tunnels, cableways and ferries change over time along the Yangtze and Jialing rivers. Guangzhou and Foshan share a 82.5 × 79.5 km map and a single budget, with 1.5 km traffic zones. Trains run across the city boundary on a single fare. Each city grows separately, with its own requirements for early development and coverage tasks. Older Guangzhou, Foshan, paired-city and continuous-map saves are backed up before migration.

Nearby stations and parallel lines share ridership. Build or widen transfer passages and configure concourses and platforms independently. Fast-forward skips redundant ridership calculations while posting daily accounts and monthly grants. Construction forecasts and operating reports use the same station and transfer passage costs.

v3.0 adds Nanjing (2000) and Miami (1980), with five local train models, historical tasks and airport terminals. It adds a task inbox, Simple and Professional information modes, and ridership comparisons for existing lines. Beijing and Shanghai have expanded maps, Nanjing uses 1 km traffic zones, and developed areas and secondary roads grow together.

v2.9 adds Sydney (2000) with three local train models and 13 historical tasks. Suburban rail and ferries follow their historical opening and closure dates. Build across Sydney Harbour, serve the Olympics, and reach development areas early. Kingsford Smith Airport is on the map, and Western Sydney International Airport opens its western gateway in December 2026.

v2.8 added Singapore and New York and expanded ten existing maps. Loading a save from before an expansion creates a backup and migrates your progress. The world map, city transitions, city achievements, and three selectable line styles remain exclusive to the standalone edition.

v2.7.2 improves rail and airport access, models transfers based on platform layout, and explains why some stations have no passengers.

Version 2.7.1 is a maintenance release with improvements to fleet allocation, contract service checks, station revenue layers, network replay, and map loading.

The Background Transit layer shows railways, ferries and passenger cableways. The Metro Core lets you take over sections of Hong Kong's East Rail and Tokyo's Yamanote Line as they become available, and view line, station and commercial accounts. Use the drawing toolbar to place non-stop waypoints on a touchscreen.

## Maintenance and community editions

The original author, **VinsonFung**, will continue maintaining and updating this repository. **Please do not submit Pull Requests (PRs) to this repository.**

You are welcome to create a community edition under the non-commercial license and deploy it to your own website. Clearly identify it as a community modification and prominently display the following attribution and links:

- Original author: [VinsonFung](https://github.com/VinsonFung)
- Original game website: [City & Metro](https://city-and-metro.pages.dev)
- Original repository: [VinsonFung/city-and-metro](https://github.com/VinsonFung/city-and-metro)

**Commercial use of both the original game and community editions is strictly prohibited.** This includes paid access, sales, advertising, commercial sponsorship, and other monetization. Free distribution, modification, or renaming does not create an exception. Retain the license, copyright notices, and third-party attribution, explain your changes, and do not present a community edition as an official release.

Community-edition links will be collected and integrated into the original game website in the future, so players can discover and try different versions. Thank you for your understanding and cooperation.

## What you can do

- **Choose a city and era.** Twenty-four real-city scenarios and the separate Qingwan tutorial have distinct geography, development stages, and local goals. Free Build also lets you choose a starting year and unlock construction across the map.
- **Design your network.** Build underground, surface, and elevated lines, curves, loops, branches, and multilevel interchanges. Adjust platform directions, split or merge lines, and preview or undo drafts before construction.
- **Run a city's metro.** Choose unlimited funds or balance construction, operations, fares, grants, and debt in financial challenges. Use ridership, congestion, walking coverage, and construction impact reports to plan your next move.
- **Grow with the city.** New districts, airports, campuses, and attractions open over time. Historical events affect travel and the economy; complete facility-access tasks and review stage summaries and the city chronicle. Airports outside the map show direction, distance, and demand beyond the boundary; connect a line to their boundary entrance to serve them.
- **Watch the city move.** Switch between the 3D city and underground views, follow trains into stations, and watch street traffic, landmarks, and night scenes. Ambient sound changes with the area on screen.

- **Let metro shape the city.** Residents gradually develop a metro habit after stations open, while new homes and jobs cluster around the network. Compare congestion over time and inspect the metro-led development layer.
- **Develop and decorate stations.** Add advertising and convenience stores, shopping streets, or integrated station developments for non-fare revenue. Choose station styles, theme colours, public art, and signs.
- **Hear from passengers.** The Metro Circle shows posts, replies, and satisfaction based on your current simulation. Follow residents across months and choose from 50 planning challenges across 24 real-city scenarios.

- **Manage trains and services.** Buy, assign and sell 112 train models unlocked by city and era. Schedule morning peak, daytime, evening peak and night service, with separate directions on loops. Set line speeds by rail system (up to 160 km/h for Tianjin regional rapid transit) and add express or short services.
- **Run the network in Metro Core.** Open the lower-right app for network, line, station, fleet and fare management, trends, maps and section load factors. Batch-change station sizes, commercial development and decoration. Trends follow line mergers and splits. Locate or automatically address persistent overload.
- **Take on contracts and commercial risk.** Financial challenges unlock tenders for new-line PPP, rail-plus-property and capacity projects. Payments depend on construction and service checks. Station commerce now pays maintenance costs and follows the economic cycle; low-traffic sites can lose money.
- **Meet compound objectives.** Tasks combine network, coverage, operations, financial or development conditions. Completing the core objective by expiry earns a partial reward. Late-opening facilities extend deadlines; closed facility subgoals are waived. Fare requirements explain what to restore. Existing tasks retain their progress.
- **Use twelve layers and four tools.** Inspect commute times, metro mode share and commercial development; measure distance and toggle line labels or task markers. Multi-select or box-select demolition and undo the batch at once.
- **Read city mechanics and reviews.** Explore historical rules, timelines and planning hints. Receive a city review when its historical era ends, export a poster, and build XL stations in later eras.
- **Connect Shenzhen and Hong Kong.** Build operating lines to border gates, manage surcharges and passengers, save before switching to the latest same-mode progress, and view the other city’s network.
- **Replay network growth.** Watch confirmed construction and demolition by month in the network diagram. Pause, scrub the timeline, pan or zoom. Transfer passages appear in the month they were built or reconnected. Older saves replay from the records they contain.

Simplified Chinese, Traditional Chinese, and English are available under **Settings → Display → Language**. Phone layouts use a more compact default size, adjustable in Settings. Touch supports dragging and pinch-to-zoom.

During map loading, the city map fills the background as the logo is drawn stroke by stroke and stations light up. A metro-style progress bar tracks city, transport, and journey preparation. The animation follows the system's reduced-motion preference.

## Screenshots

All four screenshots were recaptured from local **v2.7.0** on 2026-11-08. They retain the original subjects and order and use isolated test progress without accessing player saves.

### Choose your city

This v2.7 screenshot shows the twelve maps available at the time, along with Hong Kong’s overview and historical timeline. Hong Kong extends north to the Shenzhen border gates and includes the islands and airport.

![v2.7 map selection: twelve maps, Hong Kong details, and historical timeline](./img/screenshot-map-selection.png)

### Tokyo: begin with the Ginza Line

Start in 1950 with the Ginza Line's 18 stations between Asakusa and Shibuya. Study the neighborhoods and existing network in the daytime 2D view.

![v2.7 Tokyo: 1950 daytime 2D map and the starting Ginza Line](./img/screenshot-tokyo-day.png)

### Guangzhou: night on the Pearl River

Buildings, water, landmarks, and metro lines in 2.5D. This is the main menu's 2012 Guangzhou demonstration scene, with the interface hidden.

![v2.7 Guangzhou: 2.5D Pearl River nightscape and demonstration network](./img/screenshot-guangzhou-night.png)

### From the network to the city economy

Economic statistics show GDP, growth, local finances, and transport efficiency. This separate Guangzhou Free Build demonstration began in 2000, built a five-station line, and advanced two years through normal settlement to 2002. Earlier chart data comes from the simulation leading up to the starting year. All figures are game simulation results.

![v2.7 economic statistics: Guangzhou after two years with a five-station demonstration line](./img/screenshot-economy-statistics.png)

## Cities and starting conditions

| Map | Default year | Planning features |
| --- | --- | --- |
| Qingwan | 2000 | Fictional city, 12 steps in five chapters and eight practical workshops, unlimited funds |
| Guangzhou–Foshan | 1990 | A 82.5 × 79.5 km two-city scenario linking the Pearl River, Chancheng, Guicheng and the towns of Shunde |
| Hangzhou | 2000 | West Lake, the Qiantang River, new districts, and Xiaoshan Airport |
| Hong Kong | 1970 | Mountains, harbor, new towns, reclamation, and Chek Lap Kok Airport |
| Taipei | 1990 | 62 × 43 km, Three rivers, Taoyuan Airport and Zhongli commuters |
| Beijing | 1990 | 69 × 99 km, 29 existing stations, from Huairou to south of Daxing Airport |
| Tokyo | 1950 | Take over 18 Ginza Line stations; connect subcenters and Haneda Airport |
| Shanghai | 1990 | 96 × 75 km, Zhujiajiao, Fengjing, Lingang and the Jinshan and Fengxian coasts |
| Wuhan | 2000 | Three towns, two rivers, East Lake, Optics Valley, and Tianhe Airport |
| Paris | 1900 | 61 × 44 km, Cergy, the Saclay plateau and two major airports |
| London | 1860 | Historic districts, docklands, world wars and pre-decimal fares |
| Shenzhen | 2000 | Reclamation, westward growth, Bao’an Airport, Universiade and border gates |
| Singapore | 1980 | New towns, reclamation and cross-border commuting |
| New York | 1900 | 57 × 69 km, Ferries, the fiscal crisis and suburban rail takeovers |
| Sydney | 2000 | 61 × 45 km, Harbour crossings, suburban rail, ferries and Western Sydney Airport |
| Nanjing | 2000 | Ming city walls, Yangtze River crossings and the Youth Olympics |
| Miami | 1980 | Biscayne Bay, cruise demand and hurricane repairs |
| Tianjin | 1990 | Take over the original metro, link central Tianjin to Binhai, and build regional rapid transit from 2000 |
| Chongqing | 2000 | Build a metro and straddle-beam monorail across the mountain districts, with cableway, ferry and dated bridge and tunnel connections |
| Chengdu | 2000 | 49 × 57 km spanning the city centre, Hi-Tech Zone, Financial City and Tianfu New Area, with intercity rail and major events |
| Qingdao | 2000 | Jiaozhou Bay, West Coast development, summer tourism and airport relocation |
| Xiamen | 2000 | Cross-bay commutes, Gulangyu ferries, phased reclamation and the airport move to Xiang’an |
| Macao–Zhuhai | 1990 | Through services, border transfers, Cotai reclamation and Hengqin development |
| Seoul | 1970 | Han River crossings, Gangnam, Olympic venues and airport connections |
| Suzhou | 2000 | Underground lines in the old town, the Industrial Park, gardens and canal towns |

All twenty-four real-city scenarios support financial challenges and Free Build, with currency, fares, and financial parameters appropriate to each city and era. You design the metro network as the city develops.

Hong Kong, London, Paris, Singapore, and Sydney gain light rail or trams in their applicable eras. Tianjin unlocks regional rapid transit in 2000. Chongqing offers elevated and underground straddle-beam monorail from the start. Different systems can share interchange stations and use their own trains and tracks.

## Running and saving

Open the [game website](https://city-and-metro.pages.dev) to play. You can also download this repository and open `index.html` in desktop Chrome, Edge, or Firefox, without installing dependencies or building the project.

Progress and settings are stored in your current browser; no account is needed. Autosaves, manual saves, save renaming, and JSON import/export are supported. Export a backup before changing computers, browsers, or website addresses. Unconfirmed construction drafts are not saved.

Supported older saves keep an original backup before upgrading. Networks, fares, funds, debt and settled accounts carry forward. Missing dates and current-month ledger fields can be recovered when supported by matching local records. If the traffic cache is unavailable, the game recalculates ridership. If loading fails, you can export the original save or select an existing backup from the save list.

## Common controls

Change bindings under **Settings → Controls**; in-game hints update with them.

| Action | Default controls |
| --- | --- |
| Pan / zoom | Left-drag, WASD / arrow keys; mouse wheel, `+` / `−` |
| Tools | `V` Select · `B` Build Station · `L` Draw Line · `E` Edit · `X` / `Delete` Demolish · `O` Measure |
| Draw a line | Click points; `Shift` + click adds a bend; right-click / `Enter` finishes |
| Batch demolition | In the demolition tool, `Ctrl` + click to select, `Shift` + drag to box-select; `Enter` / `Delete` executes |
| Draft | `Ctrl+Z` Undo · `Ctrl+Y` Redo · `Ctrl+Enter` Confirm Build |
| Time | `Space` Pause / Resume; `1` / `2` / `3` / `4` select speed; `.` advances one month |
| Views | `Q` / `E` Rotate · `PageUp` / `PageDown` Tilt · `U` Underground · `K` Network Map · `F` Full Map |
| Layers / immersion | `C` / `Shift+C` switches analysis layers · `H` hides / shows the interface |
| Shortcuts | `/` Search · `J` City Development · `G` Statistics · `Ctrl+S` Save · `F10` Settings |
| Help / menu | `F1` Help; `Esc` pauses and opens the menu, or cancels / goes back in dialogs |

## Copyright and license

**Copyright © 2026 VinsonFung. All rights reserved. Commercial use is strictly prohibited.**

Non-commercial study, research, play, modification, and sharing are subject to [LICENSE.txt](./LICENSE.txt). Third-party code, data, and assets retain their own licenses. OpenStreetMap geographic data is provided under ODbL 1.0; see the [third-party notices](./THIRD_PARTY_NOTICES.txt).
