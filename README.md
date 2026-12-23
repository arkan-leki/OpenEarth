# OpenEarth

A live weather map of the world that runs in the browser, on phones too.
Site: https://arkan-leki.github.io/OpenEarth/

- **Live maps:** satellite pictures and radar
- **Forecast maps:** rain and clouds, wind, temperature, humidity, pressure
- **Languages:** English, Kurdish (Sorani), Arabic
- **Overlays:** borders, city values, fires, tropical systems and more. The Kurdistan border
  is approximate and off by default.

## Run it

```bash
npm install
npm run dev      # http://localhost:3000
npm run build    # production build in dist/
npm run lint     # type check
```

A push to `main` publishes the site with GitHub Pages.

## Data

EUMETSAT, NASA GIBS, NOAA, JMA, Environment and Climate Change Canada, ECMWF, RainViewer,
Open-Meteo, GDACS. Map: Esri, Maxar, Natural Earth. Place names: Wikidata.
Districts of Iraq and Syria: OCHA (CC BY 3.0 IGO).

## The older 3D view

The three.js view of Kurdistan with volumetric clouds is on the `3d-view` branch. Run it
there and open `http://localhost:3000/?view=legacy`. It needs a strong graphics card.
