# Zamin Earth

A live weather map of the whole world, in the browser. Satellite pictures, radar, rain,
wind and temperature on one map, in 16 languages. No account, no API key and no server of
its own.

**[Open the map](https://arkan-leki.github.io/ZaminEarth/)**

![Live satellite picture of North America with a large storm over the Atlantic](docs/screenshots/satellite.jpg)

## Screenshots

The globe with rain, lying snow (cyan), fires (red), pressure lines, wind and satellite orbits all switched on:

![Globe over North America with rain, snow, fires, pressure lines and satellite orbits](docs/screenshots/globe.jpg)

The space station (ISS) over the coast of Argentina, with its live camera looking down at the clouds. The menus are in Kurdish:

![The space station on the live satellite map off southern Argentina, with NASA's live video from the station](docs/screenshots/iss.jpg)

| Tropical storms | Visibility and fog |
| --- | --- |
| ![Tropical storm Zita near Tahiti with its path, forecast and strength](docs/screenshots/storm.jpg) | ![Visibility at airports around the Caucasus, with forecast fog in purple](docs/screenshots/visibility.jpg) |

| Radar | Rain & Clouds |
| --- | --- |
| ![Radar rain over Europe at night](docs/screenshots/radar.jpg) | ![Rain and clouds over Europe and North Africa](docs/screenshots/rain.jpg) |
| **Wind** | **Temperature** |
| ![Wind speed and moving streaks over the North Atlantic](docs/screenshots/wind.jpg) | ![Temperature over Europe, Africa and Asia](docs/screenshots/temperature.jpg) |

Menus and place names in 16 languages, here Japanese:

![Live satellite map of Asia with Japanese menus and city names](docs/screenshots/languages.jpg)

## The maps

| Map | What it shows | Source |
| --- | --- | --- |
| Satellite, Live | Five weather satellites joined, every 10 minutes | EUMETSAT, NOAA, JMA through NASA GIBS |
| Satellite, HD | One sharp photo of each place per day | NASA GIBS |
| Radar | Measured rain and snow, every 10 minutes for the last two hours, with cloud types, fog and dust | RainViewer, EUMETSAT; NASA IMERG for older hours |
| Rain & Clouds | Ten-day forecast without radar; past hours corrected with satellites | ECMWF IFS, EUMETSAT, NASA |
| Wind, Temperature, Humidity, Pressure | Ten-day forecast from a 15 km world model | Environment and Climate Change Canada (GDPS) |

Wind has speed and gusts. Temperature has actual and feels like. Humidity has relative
humidity, dew point and wet bulb.

## Features

- **Time control:** step through past and coming hours, or play them as a film.
- **Tap the map** from zoom 4 in to hear what it is like there: rain, snow, fog, dust, cloud or
  clear, and who says so. Tap a city for its forecast,
  air quality and days with possible dust.
- **Search** for a place or a tropical storm, in English, Arabic or the chosen language.
- **Day and night:** the night side darkens, with city lights on the satellite, radar and rain maps.
- **Air and Moon:** the globe has the thin blue glow of the atmosphere, brighter on the day side, and
  the Moon in its real direction and phase. It is drawn smaller and much nearer than it is, to fit on the screen.
- **Snow or cloud:** both are white from above. The snow overlay colours lying snow cyan on the
  satellite maps. It needs daylight; at night it shows the snow of the last daylight.
- **Tropical storms:** path, strength, wind field and forecast of every hurricane, typhoon and cyclone,
  also when stepping back a week. Tap one for its details.
- **Visibility and fog:** for drivers and boats. Airports show how far one can see there, measured in about the
  last hour, from green (good) to red (under 1 km) and purple (under 200 m). Purple areas are forecast fog, also at
  sea and for coming hours. A tap tells it for one place.
- **Airports:** about 6,900 of them. Tap one for its weather report and forecast. A grey one has sent no recent report.
- **Saved places and alerts:** star a city to see what is coming there. Alerts for rain, thunderstorms,
  strong wind, heavy snow and passing cyclones come while the page is open; there is no server to wake a
  closed one. Places stay in the browser.
- **Satellite orbits:** the nine satellites these maps are made from, live above the place where each
  one is, and the space station (ISS) with NASA's live video. Tap one for its job, height and speed.
  Orbit records from CelesTrak; the video plays from YouTube, only when asked for.
- **Measure** a distance or an area.
- **Settings:** language, time zone, clock, units, animation speed, flat map or globe.
- **Links:** the address holds the place and map, for example
  `#view=36.2,44,6z/map=radar` (latitude, longitude, zoom).

### Overlays and keys

| Key | Overlay | Key | Overlay |
| --- | --- | --- | --- |
| R | Rain | E | City values |
| T | Cloud types, fog, dust | B | Border lines |
| W | Wind animation | N | Night boundary |
| I | Pressure lines | G | Coordinate grid |
| F | Active fires | C | Crosshair |
| S | Tropical systems | O | Satellite orbits |
| L | Labels | A | Airports |
| H | Snow on the ground | Space | Play or pause |
| V | Visibility and fog | | |

Some overlays exist only on some maps.

### Languages

English is the default. Settings also has Arabic, German, Spanish, French, Hindi, Italian, Japanese,
Korean, Dutch, Portuguese, Russian, Turkish, Chinese, Persian and Kurdish (Sorani). Arabic, Persian and
Kurdish have right-to-left panels. In Hindi the names on the map stay English, because the map engine cannot join Hindi letters.

Each language is one file in [`src/lang`](src/lang), downloaded when it is chosen. The translations have not
been checked by native speakers; corrections are welcome.

## Run it yourself

You need Node.js 20.19 or newer.

```bash
git clone https://github.com/arkan-leki/ZaminEarth.git
cd ZaminEarth
npm install
npm run dev      # http://localhost:3000
```

| Command | What it does |
| --- | --- |
| `npm run dev` | Development server |
| `npm run build` | Production build in `dist/` |
| `npm run preview` | Serve the production build |
| `npm run lint` | Type check |

The build is plain static files, so any web host works. A push to `main` publishes this
site through GitHub Pages.

## How it works

Built with React 19, TypeScript, Vite, Tailwind CSS and MapLibre GL.

The browser downloads weather data straight from the public services. Only the area on
screen is loaded, and more detail comes in when you zoom. For the forecasts it downloads
the numbers, not pictures, so the colours and city values are made here. Satellite and
radar pictures are sorted into rain, cloud, fog and dust in background workers.

| Path | Contents |
| --- | --- |
| `src/GlobeView.tsx` | The page: chosen map, time, settings |
| `src/components/WeatherMap.tsx` | The map and its layers |
| `src/components/MapUi.tsx` | Menus and panels |
| `src/services/liveTile.ts` | Joins the five satellites |
| `src/services/rainTiles.ts`, `radarClassify.ts` | Radar rain, cloud types |
| `src/services/ecmwf.ts`, `joinedRain.ts` | Rain & Clouds |
| `src/services/forecast.ts` | Wind, temperature, humidity, pressure |
| `src/services/orbits.ts` | Satellite positions and paths |
| `src/services/storms.ts` | Tropical storms: tracks, strength, forecasts (GDACS) |
| `src/services/alerts.ts`, `public/sw.js` | Saved places, their warnings and notifications |
| `src/services/sight.ts`, `airports.ts` | How far one can see; airports and their reports |
| `src/services/conditions.ts` | What it is like at a tapped place |
| `src/services/airQuality.ts` | Air quality and possible dust |
| `src/services/snow.ts` | Snow lying on the ground, told apart from cloud |
| `src/services/space.ts` | The glow of the air around the globe, and the Moon |
| `src/components/StationVideo.tsx` | Live video from the space station; the stream addresses are at the top |
| `src/services/places.ts`, `i18n.ts` | Cities, search, languages |
| `src/lang/` | The texts and city names of each language |
| `public/data/` | Coastlines, borders, place names |

## Limits

- Ground radar does not reach everywhere. In Iraq and Iran, for example, satellites and the
  forecast model fill in, which is less exact.
- Live pictures of the Americas can be one to two hours old.
- Asia and the Indian Ocean have infrared clouds over a still map, not photographs.
- "Dust possible" and air quality in the city card are rough model estimates. Around Erbil and Kirkuk
  it marked about two of three heavy dust days, but most marked days had no reported dust.
- Satellites see little of the fog and dust near the ground. An airport within 30 km decides, for
  the last hour or so; elsewhere the map says "Fog possible" and still misses about a third.
- The purple fog areas are a forecast. In a test on one evening they missed more than half of the airports with
  fog, so no purple does not mean no fog.
- The dashed border of the Kurdistan Region of Iraq is approximate. It follows Article 143 of the
  [Iraqi constitution](https://www.constituteproject.org/constitution/Iraq_2005), which keeps the area the regional
  government administered on 19 March 2003. No official map of that line exists.
- When one of the public services is down, the maps that use it stop updating.
- Do not use it for decisions about safety. Follow your national weather service.

## The older 3D view

An earlier three.js view of the mountains with volumetric clouds is on the
[`3d-view`](https://github.com/arkan-leki/ZaminEarth/tree/3d-view) branch. Run that branch and
open `http://localhost:3000/?view=legacy`. It needs a strong graphics card.

## Data credits

- **Weather:** EUMETSAT, NASA GIBS, NOAA, JMA, Environment and Climate Change Canada,
  ECMWF (CC BY 4.0), Copernicus Atmosphere Monitoring Service (CAMS), [RainViewer](https://www.rainviewer.com/), Open-Meteo, airport
  reports from the [Iowa Environmental Mesonet](https://mesonet.agron.iastate.edu/), GDACS
- **Airports:** [OurAirports](https://ourairports.com/data/) (public domain)
- **Map:** Esri, Maxar, Natural Earth; borders and coasts close up © [OpenStreetMap](https://www.openstreetmap.org/copyright)
  contributors, © [OpenMapTiles](https://www.openmaptiles.org/), served by [OpenFreeMap](https://openfreemap.org/)
- **Place names:** Natural Earth, Wikidata (CC0)
- **Kurdistan Region of Iraq:** © OpenStreetMap contributors, with districts from OCHA (CC BY 3.0 IGO)

## License

The code is under the [MIT License](LICENSE). The weather data, pictures and map data are
not: they belong to the providers above and keep their own terms. Check those terms before
you use them commercially.
