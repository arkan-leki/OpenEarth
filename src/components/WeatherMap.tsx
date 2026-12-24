import React, { useCallback, useEffect, useRef, useState } from 'react';
import * as maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
// MapLibre cannot find its worker by itself once bundled. Ship the file as it is: minifying it a second
// time breaks it, and borders and names vanish from the built site only.
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import { forecastTiles, loadField, loadWorld, measuredRain, modelRain, registerFields } from '../services/fields';
import { FIELDS, Field, FieldId, boxFor, boxServes, colourOf, fogTiles } from '../services/forecast';
import { isobars } from '../services/isobars';
import { LayerSlot } from '../services/layerSlot';
import { LonLat, areaKm2, collection, coordinateGrid, feature, greatCircle, nightBoundary, pathKm } from '../services/mapFeatures';
import { MapId, OverlayId, Settings, View, isForecast, unitOf, valueText } from '../services/maps';
import { Airport, Report, airportList, reportsOf } from '../services/airports';
import { Answer, Condition, conditionAt } from '../services/conditions';
import { FAR, SIGHT, sightStep, sightText } from '../services/sight';
import { KINDS, darkness } from '../services/radarClassify';
import { RADAR_BOUNDS, RADAR_MAX_ZOOM, RadarLayer, isSharp, prepareCover, prepareLive, radarTileUrl, registerRadarTiles } from '../services/radarTiles';
import { rainReady, rainSourceAt, RainSource } from '../services/rainTiles';
import { City, Place, cityName, dataUrl, loadCities } from '../services/places';
import { Lang, direction, isRtl, mapLang, t as tr, weekdayText } from '../services/i18n';
import { STORM_COLOURS, Storm, StormPoint, stormShapes } from '../services/storms';
import type { Orbiter } from '../services/orbits';
import { scaleAt, startSpace } from '../services/space';
import { startWind } from '../services/windParticles';

maplibregl.setWorkerUrl(workerUrl);

export interface MapApi {
  zoom: (by: number) => void;
  flyTo: (lon: number, lat: number, zoom: number) => void;
  undoMeasure: () => void;
  /** Goes to where the space station is and opens its details. */
  findStation: () => void;
}
export type Measuring = 'distance' | 'area' | null;

interface Props {
  start: View;
  map: MapId;
  /** Moment to show, in ms; null while it is still being looked up. */
  time: number | null;
  /** The newest moment is on show, not one the visitor picked. */
  latest: boolean;
  /** Day of the HD photo, YYYY-MM-DD. */
  day: string;
  overlays: ReadonlySet<OverlayId>;
  settings: Settings;
  measuring: Measuring;
  /** The shape is finished: keep showing it, take no more points. */
  measureDone: boolean;
  /** Moments the animation needs next, to download early. */
  upcoming: number[];
  onApi: (api: MapApi) => void;
  onView: (view: View, metresPerPixel: number) => void;
  /** The picture of this moment is now on screen. */
  onShown: (time: number) => void;
  onLoading: (loading: boolean) => void;
  onProblem: (text: string | null) => void;
  onPlace: (place: Place) => void;
  stormList: Storm[];
  onStorm: (id: string) => void;
  onAirport: (airport: Airport) => void;
  /** Someone wants to see the live video from the space station. */
  onVideo: () => void;
  onMeasure: (text: string, points: number) => void;
  onMeasureDone: () => void;
}

const ESRI = 'https://server.arcgisonline.com/ArcGIS/rest/services';
const GIBS = 'https://gibs.earthdata.nasa.gov';
const raster = (tiles: string, tileSize: number, maxzoom: number, more: Partial<maplibregl.RasterSourceSpecification> = {}) =>
  ({ type: 'raster', tiles: [tiles], tileSize, maxzoom, ...more }) as maplibregl.RasterSourceSpecification;

const LIVE_MAX_ZOOM = 5;
const radarSource = (layer: RadarLayer, time: number, meteosatOnly: boolean) =>
  meteosatOnly
    ? raster(radarTileUrl(layer, new Date(time)), 512, RADAR_MAX_ZOOM, { bounds: RADAR_BOUNDS })
    : raster(radarTileUrl(layer, new Date(time)), 1024, LIVE_MAX_ZOOM);

/** Weather pictures end at about 1 km detail: let the sharp ground through when closer. */
const FADE_CLOSE = ['interpolate', ['linear'], ['zoom'], 9, 1, 12, 0.4];

const POP = ['get', 'pop'];
const CITY_FILTER = [
  'step', ['zoom'], ['>=', POP, 9e6], 2, ['>=', POP, 5e6], 3, ['>=', POP, 2e6], 4, ['>=', POP, 7e5], 5, ['>=', POP, 2.5e5],
  6, ['>=', POP, 8e4], 7, ['>=', POP, 2.5e4], 8, true
];
const TEXT = { 'text-color': '#ffffff', 'text-halo-color': 'rgba(10,14,20,0.85)', 'text-halo-width': 1.4 };

function drawDot(): ImageData {
  const c = document.createElement('canvas');
  c.width = c.height = 16;
  const ctx = c.getContext('2d') as CanvasRenderingContext2D;
  ctx.beginPath();
  ctx.arc(8, 8, 4.4, 0, 7);
  ctx.fillStyle = '#fff';
  ctx.strokeStyle = 'rgba(10,14,20,.8)';
  ctx.lineWidth = 2.4;
  ctx.stroke();
  ctx.fill();
  return ctx.getImageData(0, 0, 16, 16);
}

/** A body with a solar panel on each side. */
function drawSatellite(): ImageData {
  const c = document.createElement('canvas');
  c.width = c.height = 52;
  const ctx = c.getContext('2d') as CanvasRenderingContext2D;
  ctx.translate(26, 26);
  ctx.rotate(-Math.PI / 4);
  const parts: Array<[string, number, number, number, number]> = [['#fff', -11, -1.5, 22, 3], ['#6fd3ff', -23, -6, 13, 12], ['#6fd3ff', 10, -6, 13, 12], ['#fff', -6, -8, 12, 16]];
  ctx.strokeStyle = 'rgba(10,14,20,.9)';
  ctx.lineWidth = 5;
  for (const [, x, y, w, h] of parts) ctx.strokeRect(x, y, w, h);
  for (const [colour, x, y, w, h] of parts) {
    ctx.fillStyle = colour;
    ctx.fillRect(x, y, w, h);
  }
  return ctx.getImageData(0, 0, 52, 52);
}

/** A small plane on a disc in the colour of how far one can see there. */
function drawAirport(colour: string): ImageData {
  const c = document.createElement('canvas');
  c.width = c.height = 40;
  const ctx = c.getContext('2d', { willReadFrequently: true }) as CanvasRenderingContext2D;
  ctx.translate(20, 20);
  ctx.beginPath();
  ctx.arc(0, 0, 17, 0, Math.PI * 2);
  ctx.fillStyle = colour;
  ctx.fill();
  ctx.lineWidth = 2.5;
  ctx.strokeStyle = '#0a141e';
  ctx.stroke();
  ctx.rotate(Math.PI / 4);
  ctx.fillStyle = '#0a141e';
  ctx.fill(new Path2D('M0-13C1.6-13 2-11 2-9V-4L12 3V6L2 3V8L5 10.500V12.500L0 11L-5 12.500V10.500L-2 8V3L-12 6V3L-2-4V-9C-2-11-1.600-13 0-13Z'));
  return ctx.getImageData(0, 0, 40, 40);
}

/** The usual sign of a tropical storm, turning the way it does on its half of the Earth. */
function drawStorm(colour: string, south: boolean): ImageData {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const ctx = c.getContext('2d') as CanvasRenderingContext2D;
  ctx.translate(32, 32);
  if (south) ctx.scale(-1, 1);
  ctx.lineCap = 'round';
  for (const [stroke, width] of [['rgba(10,14,20,.9)', 11], [colour, 6]] as const) {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = width;
    ctx.beginPath();
    ctx.arc(0, 0, 11, 0, 2 * Math.PI);
    for (const side of [1, -1]) {
      ctx.moveTo(side * 11, 0);
      ctx.bezierCurveTo(side * 15, side * -12, side * 8, side * -24, side * -9, side * -25);
    }
    ctx.stroke();
  }
  return ctx.getImageData(0, 0, 64, 64);
}

/** A small rounded tag with a value on its own colour, and an arrow for wind. */
function drawPill(text: string, [r, g, b]: [number, number, number], arrow: number | null): ImageData {
  const c = document.createElement('canvas');
  const ctx = c.getContext('2d', { willReadFrequently: true }) as CanvasRenderingContext2D;
  const font = '700 24px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.font = font;
  const w = Math.ceil(ctx.measureText(text).width) + 22 + (arrow === null ? 0 : 28);
  c.width = w + 4;
  c.height = 38;
  // Lighter than the map under it, so that it stands out.
  ctx.fillStyle = `rgb(${[r, g, b].map((v) => Math.round(v + (255 - v) * 0.6)).join(',')})`;
  ctx.shadowColor = 'rgba(0,0,0,.45)';
  ctx.shadowBlur = 3;
  ctx.beginPath();
  ctx.roundRect(2, 3, w, 32, 16);
  ctx.fill();
  ctx.shadowBlur = 0;
  ctx.fillStyle = '#10151d';
  ctx.font = font;
  ctx.textBaseline = 'middle';
  ctx.fillText(text, 13, 20);
  if (arrow !== null) {
    ctx.translate(w - 18, 19);
    ctx.rotate(arrow);
    ctx.lineWidth = 3;
    ctx.strokeStyle = '#10151d';
    ctx.beginPath();
    ctx.moveTo(-9, 0);
    ctx.lineTo(8, 0);
    ctx.moveTo(2, -6);
    ctx.lineTo(8, 0);
    ctx.lineTo(2, 6);
    ctx.stroke();
  }
  return ctx.getImageData(0, 0, c.width, c.height);
}

/** From this zoom on, as the address shows it, a tap tells what it is like there. */
const TELL_FROM = 4;
const CONDITION: Record<Condition, string> = { snow: 'Snow', rain: 'Rain', dust: 'Dust', fog: 'Fog', cloud: 'Cloud', clear: 'Clear', white: 'Snow on the ground' };

/** One plain word, and under it the details and who says so. */
function conditionLabel(answer: Answer | null, { lang, utc, hour12 }: Settings): HTMLElement[] {
  if (!answer) return [labelLine(tr('No information here'), '')];
  const rtl = isRtl(lang);
  const { is, rate, seen, unsure, from, airport, at, sight } = answer;
  const kind = seen && KINDS.find((k) => k.id === seen.kind)?.label;
  const details = [
    rate !== undefined && `\u2066${rate.toFixed(1)} mm/h\u2069`,
    kind && tr(kind),
    seen?.metres && `${tr('top about')} \u2066${(seen.metres / 1000).toFixed(1)} km\u2069`,
    airport && from === 'airport' ? `${tr('airport')} \u2066${airport.id}, ${Math.round(airport.km)} km\u2069` : tr(from),
    at && `\u2066${new Date(at).toLocaleTimeString('en', { hour: '2-digit', minute: '2-digit', hour12, timeZone: utc ? 'UTC' : undefined })}\u2069`
  ].filter(Boolean);
  return [
    labelLine(tr(unsure ? (is === 'dust' ? 'Dust possible' : 'Fog possible') : CONDITION[is]), 'font-size:15px'),
    labelLine(details.join(rtl ? '، ' : ', '), 'font-weight:500;font-size:12px;opacity:.72'),
    ...(sight ? [
      labelLine(`${tr('You can see')} \u2066${sightText(sight.metres).replace(/^(?=\d)/, sight.measured ? '' : sight.metres <= 1_000 ? '< ' : '~ ')}\u2069`, `margin-top:4px;font-size:13px;color:${sightStep(sight.metres - (sight.measured ? 0 : 1)).colour}`),
      labelLine(sight.measured && airport ? `${tr('measured at')} \u2066${airport.id}, ${Math.round(airport.km)} km\u2069` : tr('rough estimate'), 'font-weight:500;font-size:11px;opacity:.72')
    ] : [])
  ];
}

const labelLine = (text: string, style: string) => {
  const el = document.createElement('div');
  el.textContent = text;
  el.style.cssText = style;
  return el;
};
const MINUTE = 60_000;

/** Keeps the satellites moving, with the details of the picked one beside it, until the returned function is called. */
function showOrbits(map: maplibregl.Map, o: typeof import('../services/orbits'), sats: Orbiter[], fixed: number | null, picked: number | null, onVideo: () => void): () => void {
  const label = document.createElement('div');
  label.dir = direction();
  const lines = document.createElement('div');
  label.append(lines);
  if (picked === o.STATION) {
    const watch = document.createElement('button');
    watch.textContent = tr('Watch live');
    watch.style.cssText = 'margin:6px 0 2px;height:28px;padding:0 12px;border-radius:14px;background:#fff;color:#10151d;font-weight:700;cursor:pointer';
    watch.onclick = onVideo;
    label.append(watch);
  }
  const mark = (sat: Orbiter) => (sat.id === o.STATION ? { station: true } : {});
  const popup = new maplibregl.Popup({ closeButton: false, closeOnClick: false, maxWidth: '240px', className: 'oe-popup', offset: 14 }).setDOMContent(label);
  const chosen = sats.find((s) => s.id === picked);
  let drawnAt = 0;
  const tick = () => {
    if (document.hidden) return;
    const time = fixed ?? Date.now();
    const seen = sats.flatMap((sat) => {
      const now = o.whereIs(sat, time);
      return now ? [{ sat, now }] : [];
    });
    setData(map, 'satellites', collection(seen.map(({ sat, now }) => feature('Point', now.at, { id: sat.id, name: sat.name, anchor: sat.side === 'right' ? 'left' : sat.side === 'left' ? 'right' : 'top', ...mark(sat) }))));
    const own = seen.find((s) => s.sat === chosen);
    if (own) {
      const { sat, now } = own;
      const style = 'font-weight:500;font-size:12px;opacity:.72';
      lines.replaceChildren(
        labelLine(sat.name, 'font-size:15px'),
        labelLine(tr(sat.job), 'font-weight:500;font-size:12px'),
        labelLine(`${tr('Height')} \u2066${Math.round(now.height).toLocaleString('en')} km\u2069`, style),
        labelLine(`${tr('Speed')} \u2066${Math.round(now.speed * 3600).toLocaleString('en')} km/h\u2069`, style),
        labelLine(sat.still ? tr('Stays near one place; the line is its last 24 hours') : `${tr('One round takes')} \u2066${Math.round(sat.period)} min\u2069`, style)
      );
      popup.setLngLat(now.at);
      if (!popup.isOpen()) popup.addTo(map);
    }
    // Lines barely change within seconds; the ring goes along with a satellite that moves.
    if (Date.now() - drawnAt < (own && !own.sat.still ? 3_000 : 20_000)) return;
    drawnAt = Date.now();
    setData(map, 'orbits', collection([
      ...sats.flatMap((s) => s.still ? [feature('LineString', o.pathOf(s, time - s.period * MINUTE, time, 10 * MINUTE), { kind: 'ahead' })] : [
        feature('LineString', o.pathOf(s, time - 25 * MINUTE, time), { kind: 'past', ...mark(s) }),
        feature('LineString', o.pathOf(s, time, time + s.period * MINUTE), { kind: 'ahead', ...mark(s) })
      ]),
      ...(own ? [feature('LineString', o.ringAround(own.now.at, own.sat.reach), { kind: 'ring' })] : [])
    ]));
  };
  tick();
  const timer = fixed === null ? window.setInterval(tick, 1000) : 0;
  return () => {
    window.clearInterval(timer);
    popup.remove();
  };
}

const setData = (map: maplibregl.Map, id: string, data: unknown) =>
  (map.getSource(id) as maplibregl.GeoJSONSource | undefined)?.setData(data as never);

/** Map zoom from which borders and coasts come in full detail. */
const NEAR = 6;
const BORDERS = ['borders', 'borders-near', 'borders-disputed'];
const COASTS = ['coast', 'coast-near'];

/** Sources and vector layers that are always there; effects only fill them or switch them on. */
function addVectorLayers(map: maplibregl.Map): void {
  const empty = collection([]);
  const geojson = (id: string, data: unknown = empty) => map.addSource(id, { type: 'geojson', data } as never);
  const layer = (spec: unknown) => map.addLayer(spec as maplibregl.LayerSpecification);
  const text = (more: Record<string, unknown>) => ({ 'text-font': ['Noto Sans Regular'], 'text-size': 13, ...more });
  // Invisible marks in the stack, so pictures can be put in below the right things.
  for (const id of ['above-ground', 'veil', 'above-night', 'above-weather', 'above-shade', 'above-rain', 'above-fires']) {
    layer({ id, type: 'background', layout: { visibility: 'none' } });
  }
  geojson('coast', dataUrl('coastline_50m.geojson'));
  geojson('borders', dataUrl('ne_50m_admin_0_boundary_lines_land.geojson'));
  for (const [id, width] of [['borders', 0.8], ['coast', 0.9]] as const) {
    layer({
      id, type: 'line', source: id, layout: { 'line-join': 'round' },
      paint: { 'line-color': '#fff', 'line-width': ['interpolate', ['linear'], ['zoom'], 2, width, 7, width * 1.7], 'line-opacity': 0.65 }
    });
  }
  // Close up those world lines are too coarse: OpenStreetMap's own, a few small tiles at a time.
  map.addSource('osm', { type: 'vector', url: 'https://tiles.openfreemap.org/planet', minzoom: NEAR, maxzoom: 10 });
  const near = (id: string, part: string, filter: unknown, width: number, dash?: number[]) => layer({
    id, type: 'line', source: 'osm', 'source-layer': part, minzoom: NEAR, filter, layout: { 'line-join': 'round' },
    paint: { 'line-color': '#fff', 'line-width': width, 'line-opacity': 0.65, ...(dash && { 'line-dasharray': dash }) }
  });
  const country = (disputed: number) => ['all', ['==', ['get', 'admin_level'], 2], ['!=', ['get', 'maritime'], 1], ['==', ['coalesce', ['get', 'disputed'], 0], disputed]];
  near('borders-near', 'boundary', country(0), 1.4);
  near('borders-disputed', 'boundary', country(1), 1.4, [3, 2]);
  near('coast-near', 'water', ['==', ['get', 'class'], 'ocean'], 1.5);
  // The coarse lines stay until the first tile is here, so there are lines even if none comes.
  const swap = (e: maplibregl.MapSourceDataEvent) => {
    if (e.sourceId !== 'osm' || !e.tile) return;
    map.off('sourcedata', swap);
    for (const id of ['borders', 'coast']) map.setLayerZoomRange(id, 0, NEAR);
  };
  map.on('sourcedata', swap);
  // A wide dark line under a bright one, so that it shows on every map.
  geojson('kurdistan', dataUrl('kurdistan_region.geojson'));
  const outline = ['==', ['get', 'kind'], 'line'];
  layer({ id: 'kurdistan-under', type: 'line', source: 'kurdistan', filter: outline, layout: { 'line-join': 'round' }, paint: { 'line-color': '#14202b', 'line-width': 4.4, 'line-opacity': 0.45 } });
  layer({ id: 'kurdistan', type: 'line', source: 'kurdistan', filter: outline, layout: { 'line-join': 'round' }, paint: { 'line-color': '#ffc928', 'line-width': 2 } });
  geojson('grid');
  layer({ id: 'grid', type: 'line', source: 'grid', paint: { 'line-color': '#fff', 'line-width': 0.6, 'line-opacity': 0.4 } });
  layer({ id: 'grid-names', type: 'symbol', source: 'grid', layout: text({ 'symbol-placement': 'line', 'text-field': ['get', 'name'], 'text-size': 10, 'symbol-spacing': 420 }), paint: TEXT });
  geojson('night');
  layer({ id: 'night', type: 'line', source: 'night', paint: { 'line-color': '#ffd27a', 'line-width': 1.6, 'line-opacity': 0.9 } });
  geojson('isobars');
  layer({ id: 'isobars', type: 'line', source: 'isobars', layout: { 'line-join': 'round' }, paint: { 'line-color': '#fff', 'line-width': 1, 'line-opacity': 0.8 } });
  layer({ id: 'isobar-names', type: 'symbol', source: 'isobars', layout: text({ 'symbol-placement': 'line', 'text-field': ['get', 'hpa'], 'text-size': 10, 'symbol-spacing': 340 }), paint: TEXT });
  geojson('countries', dataUrl('country_labels.geojson'));
  layer({
    id: 'countries', type: 'symbol', source: 'countries', maxzoom: 7,
    filter: ['<=', ['get', 'z'], ['+', ['zoom'], 1.3]],
    layout: text({ 'text-field': ['upcase', ['get', 'name']], 'text-size': 11, 'text-letter-spacing': 0.12, 'text-max-width': 7, 'text-padding': 6 }),
    paint: { ...TEXT, 'text-color': 'rgba(255,255,255,0.82)' }
  });
  layer({
    id: 'kurdistan-name', type: 'symbol', source: 'kurdistan', minzoom: 3, maxzoom: 7, filter: ['==', ['get', 'kind'], 'name'],
    layout: text({ 'text-field': ['get', 'name'], 'text-font': ['Noto Sans Bold'], 'text-size': 15, 'text-allow-overlap': true }),
    paint: { ...TEXT, 'text-color': '#ffd75e' }
  });
  map.addImage('dot', drawDot(), { pixelRatio: 2 });
  geojson('cities');
  layer({
    id: 'cities', type: 'symbol', source: 'cities', filter: CITY_FILTER,
    layout: text({
      'icon-image': 'dot', 'text-field': ['get', 'name'], 'symbol-sort-key': ['-', 0, POP], 'text-padding': 4,
      'text-variable-anchor': ['bottom', 'top', 'left', 'right'], 'text-radial-offset': 0.45, 'text-justify': 'auto'
    }),
    paint: TEXT
  });
  geojson('values');
  layer({
    id: 'values', type: 'symbol', source: 'values',
    layout: text({
      'icon-image': ['get', 'pill'], 'icon-allow-overlap': true, 'icon-anchor': 'top', 'text-field': ['get', 'name'],
      'text-anchor': 'bottom', 'text-offset': [0, 0.1], 'text-allow-overlap': true
    }),
    paint: TEXT
  });
  geojson('centres');
  layer({
    id: 'centres', type: 'symbol', source: 'centres',
    layout: text({ 'text-field': ['format', ['get', 'kind'], { 'font-scale': 1.7 }, '\n', {}, ['get', 'hpa'], {}], 'text-font': ['Noto Sans Bold'], 'text-size': 11, 'text-allow-overlap': true }),
    paint: { ...TEXT, 'text-halo-color': ['match', ['get', 'kind'], 'H', '#a02430', '#24549c'] }
  });
  for (const [id, colour] of [['none', '#c9d3dd'], ...SIGHT.map((s) => [s.id, s.colour])]) map.addImage(`airport-${id}`, drawAirport(colour), { pixelRatio: 2 });
  geojson('airports');
  layer({
    id: 'airports', type: 'symbol', source: 'airports',
    layout: text({
      'icon-image': ['concat', 'airport-', ['get', 'step']], 'text-field': ['get', 'label'], 'text-font': ['Noto Sans Bold'], 'text-size': 11,
      'text-anchor': 'left', 'text-offset': [1.1, 0], 'text-justify': 'left', 'symbol-sort-key': ['get', 'order'], 'icon-padding': 1, 'text-padding': 1
    }),
    paint: TEXT
  });
  geojson('storm-lines');
  const kind = (...of: string[]) => ['in', ['get', 'kind'], ['literal', of]];
  layer({ id: 'storm-cone', type: 'fill', source: 'storm-lines', filter: kind('cone'), paint: { 'fill-color': '#fff', 'fill-opacity': 0.16 } });
  layer({ id: 'storm-cone-edge', type: 'line', source: 'storm-lines', filter: kind('cone'), paint: { 'line-color': '#fff', 'line-width': 1, 'line-opacity': 0.6 } });
  const FIELD = ['match', ['get', 'wind'], 63, '#ffe066', 93, '#ff9a3c', '#ff4f5e'];
  layer({ id: 'storm-fields', type: 'fill', source: 'storm-lines', filter: kind('field'), paint: { 'fill-color': FIELD, 'fill-opacity': 0.16 } });
  layer({ id: 'storm-field-edges', type: 'line', source: 'storm-lines', filter: kind('field'), paint: { 'line-color': FIELD, 'line-width': 1.3, 'line-opacity': 0.9 } });
  layer({ id: 'storm-under', type: 'line', source: 'storm-lines', filter: kind('past', 'ahead'), paint: { 'line-color': '#0a141e', 'line-width': 5, 'line-opacity': 0.45 } });
  layer({ id: 'storm-past', type: 'line', source: 'storm-lines', filter: kind('past'), layout: { 'line-cap': 'round' }, paint: { 'line-color': ['get', 'colour'], 'line-width': 2.5 } });
  layer({ id: 'storm-ahead', type: 'line', source: 'storm-lines', filter: kind('ahead'), paint: { 'line-color': ['get', 'colour'], 'line-width': 2.5, 'line-dasharray': [2, 1.5] } });
  layer({ id: 'storm-points', type: 'circle', source: 'storm-lines', filter: kind('point'), minzoom: 2.5, paint: { 'circle-radius': 4, 'circle-color': ['get', 'colour'], 'circle-stroke-color': '#0a141e', 'circle-stroke-width': 1.2 } });
  layer({ id: 'storm-times', type: 'symbol', source: 'storm-lines', filter: kind('point'), minzoom: 3.5, layout: text({ 'text-field': ['get', 'label'], 'text-size': 11, 'text-anchor': 'right', 'text-offset': [-0.8, 0] }), paint: TEXT });
  STORM_COLOURS.forEach((colour, step) => {
    for (const side of ['n', 's'] as const) map.addImage(`storm-${step}-${side}`, drawStorm(colour, side === 's'), { pixelRatio: 2 });
  });
  geojson('storms');
  layer({
    id: 'storms', type: 'symbol', source: 'storms',
    layout: text({
      'icon-image': ['get', 'icon'], 'icon-allow-overlap': true, 'icon-ignore-placement': true, 'text-field': ['get', 'name'], 'text-font': ['Noto Sans Bold'],
      'text-anchor': 'left', 'text-offset': [1.5, 0], 'text-allow-overlap': true
    }),
    paint: TEXT
  });
  geojson('orbits');
  // A dark edge, so that the lines show on every map.
  layer({ id: 'orbits-under', type: 'line', source: 'orbits', filter: ['==', ['get', 'kind'], 'ahead'], layout: { 'line-join': 'round' }, paint: { 'line-color': '#0a141e', 'line-width': 4.2, 'line-opacity': 0.5 } });
  const path = (kind: string, paint: Record<string, unknown>) =>
    layer({ id: `orbits-${kind}`, type: 'line', source: 'orbits', filter: ['==', ['get', 'kind'], kind], layout: { 'line-join': 'round' }, paint: { 'line-color': ['case', ['has', 'station'], '#ffc928', '#6fd3ff'], 'line-width': 2, ...paint } });
  path('past', { 'line-opacity': 0.3 });
  path('ahead', { 'line-opacity': 0.85 });
  path('ring', { 'line-color': '#fff', 'line-dasharray': [3, 2] });
  map.addImage('satellite', drawSatellite(), { pixelRatio: 2 });
  geojson('satellites');
  layer({
    id: 'satellites', type: 'symbol', source: 'satellites',
    layout: text({
      'icon-image': 'satellite', 'icon-size': ['case', ['has', 'station'], 1.5, 1], 'symbol-sort-key': ['case', ['has', 'station'], 1, 0], 'icon-allow-overlap': true, 'text-field': ['get', 'name'], 'text-font': ['Noto Sans Bold'], 'text-size': 12,
      // Two satellites share the place at 0°: their names go to different sides.
      'text-anchor': ['get', 'anchor'], 'text-offset': ['match', ['get', 'anchor'], 'left', ['literal', [1.2, 0]], 'right', ['literal', [-1.2, 0]], ['literal', [0, 0.9]]], 'text-allow-overlap': true
    }),
    paint: { ...TEXT, 'text-color': ['case', ['has', 'station'], '#ffd75e', '#bfeaff'] }
  });
  geojson('measure');
  layer({ id: 'measure-area', type: 'fill', source: 'measure', filter: ['==', ['geometry-type'], 'Polygon'], paint: { 'fill-color': '#2f8bff', 'fill-opacity': 0.25 } });
  layer({ id: 'measure-line', type: 'line', source: 'measure', filter: ['==', ['geometry-type'], 'LineString'], paint: { 'line-color': '#fff', 'line-width': 2.4 } });
  layer({ id: 'measure-points', type: 'circle', source: 'measure', filter: ['==', ['geometry-type'], 'Point'], paint: { 'circle-radius': 5, 'circle-color': '#2f8bff', 'circle-stroke-color': '#fff', 'circle-stroke-width': 2 } });
}

const nameIn = (lang: Lang) => (lang === 'en' ? ['get', 'name'] : ['coalesce', ['get', lang], ['get', 'name']]) as maplibregl.ExpressionSpecification;

/** Live tiles on screen, for downloading the next frames of the loop early. */
function visibleTiles(map: maplibregl.Map) {
  const z = Math.min(LIVE_MAX_ZOOM, Math.max(0, Math.round(map.getZoom() - 1)));
  const n = 2 ** z;
  const b = map.getBounds();
  const col = (lon: number) => Math.floor(((lon + 180) / 360) * n);
  const row = (lat: number) => {
    const s = Math.sin((Math.max(-85, Math.min(85, lat)) * Math.PI) / 180);
    return Math.min(n - 1, Math.max(0, Math.floor((0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * n)));
  };
  const tiles = new Map<string, { z: number; x: number; y: number }>();
  for (let x = col(b.getWest()); x <= Math.min(col(b.getEast()), col(b.getWest()) + n - 1); x++) {
    for (let y = row(b.getNorth()); y <= row(b.getSouth()); y++) tiles.set(`${x}/${y}`, { z, x: ((x % n) + n) % n, y });
  }
  return [...tiles.values()];
}

/**
 * The numbers of one forecast quantity for the view: refetched when time or view outgrow them.
 * With `cover` also the whole Earth in coarse numbers, to fill what lies beyond the view's own.
 */
function useField(map: maplibregl.Map | null, id: FieldId | null, time: number | null, moved: number, onProblem: Props['onProblem'], cover = false): Field | null {
  const [field, setField] = useState<Field | null>(null);
  const latest = useRef<Field | null>(null);
  latest.current = field;
  useEffect(() => {
    if (!map || !id || time === null) return;
    const now = latest.current;
    if (now?.id === id && now.time === time && boxServes(now.box, map)) return;
    let current = true;
    const box = now && now.id === id && boxServes(now.box, map) ? now.box : boxFor(map);
    let detailed = false;
    // Rain has its world numbers long before the satellites have corrected them: show those first.
    if (cover && id === 'precipitation' && now?.id !== id) {
      loadWorld(id, time)
        .then((f) => current && !detailed && setField(f))
        .catch(() => {});
    }
    loadField(id, time, box)
      .then((f) => {
        if (!current) return;
        detailed = true;
        setField(f);
        onProblem(null);
        if (cover) loadWorld(id, time).catch(() => {});
      })
      .catch((err) => {
        console.warn('[forecast]', err);
        if (!current) return;
        setField(null); // never leave another hour's numbers on the map
        onProblem('No forecast numbers for this hour');
      });
    return () => {
      current = false;
    };
  }, [map, id, time, moved, onProblem, cover]);
  return field && field.id === id ? field : null;
}

export const WeatherMap: React.FC<Props> = (props) => {
  const { start, map: mode, time, latest, day, overlays, settings, measuring, upcoming, stormList } = props;
  const box = useRef<HTMLDivElement>(null);
  const windCanvas = useRef<HTMLCanvasElement>(null);
  const spaceCanvas = useRef<HTMLCanvasElement>(null);
  const call = useRef(props);
  call.current = props;
  const [map, setMap] = useState<maplibregl.Map | null>(null);
  const [moved, setMoved] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [cities, setCities] = useState<City[]>([]);
  const slots = useRef<Record<'ground' | 'night' | 'shade' | 'cover' | 'beyond' | 'weather' | 'rain' | 'modelRain' | 'snow' | 'fog' | 'fires', LayerSlot> | null>(null);
  const points = useRef<LonLat[]>([]);
  /** The satellite whose details are open. */
  const [picked, setPicked] = useState<number | null>(null);
  // The moment on the map when the visitor went to one, otherwise this very moment.
  const orbitTime = latest || mode === 'hd' ? null : time;
  const orbitMoment = useRef(orbitTime);
  orbitMoment.current = orbitTime;
  const redraw = useRef(() => {});
  /** Radar mode: what is still loading, and the moment of the clouds behind the rain. */
  const busy = useRef({ rain: false, clouds: false });
  const cloudsOf = useRef(0);
  const problem = useCallback((text: string | null) => call.current.onProblem(text), []);

  // ---- The map: once -------------------------------------------------------------------------
  useEffect(() => {
    if (!box.current) return;
    let m: maplibregl.Map;
    try {
      m = new maplibregl.Map({
        container: box.current,
        style: {
          version: 8,
          projection: { type: settings.globe ? 'globe' : 'mercator' },
          glyphs: 'https://demotiles.maplibre.org/font/{fontstack}/{range}.pbf',
          sources: {},
          layers: [{ id: 'bg', type: 'background', paint: { 'background-color': '#0b1a2c' } }]
        },
        center: [start.lon, start.lat],
        zoom: start.zoom - 1,
        minZoom: 1,
        maxZoom: 16,
        dragRotate: false,
        pitchWithRotate: false,
        attributionControl: false,
        fadeDuration: 0,
        // Cheaper on weak GPUs: no smoothing pass, no more than 1.5 pixels per point, a small cache.
        canvasContextAttributes: { antialias: false },
        pixelRatio: Math.min(window.devicePixelRatio || 1, 1.5),
        maxTileCacheSize: 60
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      return;
    }
    // Until the style is read the map counts as flat, which does not allow views near a pole: go there again.
    m.once('style.load', () => m.jumpTo({ center: [start.lon, start.lat], zoom: start.zoom - 1 }));
    m.touchZoomRotate.disableRotation();
    m.keyboard.disableRotation();
    registerRadarTiles();
    registerFields();

    const report = () => {
      const c = m.getCenter().wrap();
      const metres = (40_075_016.7 * scaleAt(c.lat)) / (512 * 2 ** m.getZoom());
      call.current.onView({ lat: c.lat, lon: c.lng, zoom: m.getZoom() + 1 }, metres);
    };
    m.on('move', report);
    m.on('moveend', () => setMoved((n) => n + 1));
    m.on('error', (e) => console.warn('[map]', e?.error?.message ?? e));
    m.on('load', () => {
      addVectorLayers(m);
      slots.current = {
        ground: new LayerSlot(m, 'ground', 'above-ground'),
        night: new LayerSlot(m, 'nightlight', 'above-night'),
        cover: new LayerSlot(m, 'cover', 'above-night'),
        beyond: new LayerSlot(m, 'beyond', 'above-weather'),
        weather: new LayerSlot(m, 'weather', 'above-weather'),
        shade: new LayerSlot(m, 'nightshade', 'above-shade'),
        snow: new LayerSlot(m, 'snow', 'above-shade'),
        modelRain: new LayerSlot(m, 'model-rain', 'above-rain'),
        rain: new LayerSlot(m, 'rain', 'above-rain'),
        fog: new LayerSlot(m, 'fog', 'above-fires'),
        fires: new LayerSlot(m, 'fires', 'above-fires')
      };
      report();
      setMap(m);
      call.current.onApi({
        zoom: (by) => m.zoomTo(m.getZoom() + by, { duration: 250 }),
        flyTo: (lon, lat, zoom) => m.flyTo({ center: [lon, lat], zoom: zoom - 1, speed: 1.8, essential: true }),
        undoMeasure: () => {
          points.current.pop();
          redraw.current();
        },
        findStation: () => {
          import('../services/orbits')
            .then(async (o) => {
              const station = (await o.loadOrbiters()).find((s) => s.id === o.STATION);
              const now = station && o.whereIs(station, orbitMoment.current ?? Date.now());
              if (!now) throw new Error('no record of the space station');
              setPicked(o.STATION);
              m.flyTo({ center: now.at, zoom: Math.min(3, Math.max(2, m.getZoom())), speed: 1.8, essential: true });
            })
            .catch((err) => {
              console.warn('[orbits]', err);
              call.current.onProblem('The satellite positions are not available');
            });
        }
      });
    });
    loadCities().then(setCities).catch((err) => console.warn('[map] city names unavailable:', err));
    return () => {
      setMap(null);
      slots.current = null;
      m.remove();
    };
    // The start view is read once; afterwards the map itself owns it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (map) setData(map, 'cities', collection(cities.map((c) => feature('Point', [c.lon, c.lat], { name: cityName(c, mapLang(settings.lang)), pop: c.pop }))));
  }, [map, cities, settings.lang]);

  useEffect(() => {
    if (!map) return;
    const own = nameIn(mapLang(settings.lang));
    map.setLayoutProperty('kurdistan-name', 'text-field', own);
    map.setLayoutProperty('countries', 'text-field', settings.lang === 'tr' ? own : ['upcase', own]); // Turkish has two capital I's
    // Arabic letters are joined: no spaces between them.
    map.setLayoutProperty('countries', 'text-letter-spacing', isRtl(settings.lang) ? 0 : 0.12);
    map.setLayoutProperty('countries', 'text-size', isRtl(settings.lang) ? 13 : 11);
  }, [map, settings.lang]);

  useEffect(() => {
    map?.setProjection({ type: settings.globe ? 'globe' : 'mercator' });
  }, [map, settings.globe]);
  useEffect(() => {
    if (!map || !settings.globe || !spaceCanvas.current) return;
    return startSpace(map, spaceCanvas.current, orbitTime);
  }, [map, settings.globe, orbitTime]);

  // ---- Ground --------------------------------------------------------------------------------
  const forecast = isForecast(mode) ? mode : null;
  useEffect(() => {
    if (!map || !slots.current) return;
    const relief = forecast && forecast !== 'precipitation';
    slots.current.ground.show(
      mode === 'hd' ? 'none' : relief ? 'relief' : 'photo',
      raster(relief ? `${ESRI}/Elevation/World_Hillshade/MapServer/tile/{z}/{y}/{x}` : `${ESRI}/World_Imagery/MapServer/tile/{z}/{y}/{x}`, 256, relief ? 13 : 17),
      1
    );
  }, [map, mode, forecast]);

  // ---- Weather pictures ----------------------------------------------------------------------
  const field = useField(map, forecast, time, moved, problem, upcoming.length === 0);
  // The night side moves slowly: every half hour is enough.
  // While the times of a newly chosen map are not known yet, the ground stays as it was.
  const lastTime = useRef(Date.now());
  if (time !== null) lastTime.current = time;
  const night = mode === 'hd' ? null : Math.floor(lastTime.current / 1_800_000) * 1_800_000;
  const coloured = Boolean(forecast && forecast !== 'precipitation');
  useEffect(() => {
    const s = slots.current;
    if (!s) return;
    // Under clouds and rain the ground itself turns to night; over a coloured map lies a shade.
    const show = (slot: LayerSlot, layer: RadarLayer, on: boolean, opacity: number) =>
      slot.show(on ? `${night}-${opacity}` : null, night === null ? undefined : raster(radarTileUrl(layer, new Date(night)), 256, 8), opacity);
    show(s.night, 'night', night !== null && !coloured, forecast ? 0.8 : 1);
    show(s.shade, 'night-shade', night !== null && coloured, 1);
  }, [map, night, forecast, coloured]);
  useEffect(() => {
    if (!map) return;
    // Dark outlines on the bright forecast maps, white ones over photographs and where it is night.
    const c = map.getCenter().wrap();
    const dark = coloured && (night === null || darkness(c.lng, c.lat, night) < 0.5);
    for (const id of [...COASTS, ...BORDERS]) {
      map.setPaintProperty(id, 'line-color', dark ? '#101820' : '#ffffff');
      map.setPaintProperty(id, 'line-opacity', dark ? (COASTS.includes(id) ? 0.75 : 0.4) : 0.65);
    }
  }, [map, night, coloured, moved]);

  const rainOn = overlays.has('rain') && (mode === 'radar' || mode === 'live');
  const cloudTypes = mode === 'radar' && overlays.has('types');
  // Under the rain the satellite picture changes every half hour, so that the loop plays quickly.
  const cloudTime = mode === 'radar' && time !== null ? Math.floor(Math.min(time, Date.now() - 25 * 60_000) / 1_800_000) * 1_800_000 : null;
  // The first picture of a satellite map starts as one small cover of the whole Earth. Once a moment
  // is on screen the next one replaces it whole, and only then gets a cover, for moving around.
  const coverTime = mode === 'live' ? time : mode === 'radar' && !cloudTypes ? cloudTime : null;
  const covered = useRef<string | null>(null);
  useEffect(() => {
    if (coverTime === null) {
      covered.current = null;
      return;
    }
    if (covered.current === mode) return;
    covered.current = mode;
    prepareCover(coverTime);
  }, [mode, coverTime]);
  const playing = useRef(false);
  /** The map whose picture is on screen: a picture of another map gives way to the cover at once. */
  const onScreen = useRef<MapId | null>(null);
  playing.current = upcoming.length > 0;
  useEffect(() => {
    const s = slots.current;
    if (!map || !s) return;
    const show = (key: string, source: maplibregl.RasterSourceSpecification, opacity: unknown, moment: number) => {
      call.current.onLoading(true);
      s.weather.show(key, source, opacity, () => {
        call.current.onLoading(false);
        call.current.onShown(moment);
        onScreen.current = mode;
        if (mode === 'live' && !playing.current) prepareCover(moment);
      }, {}, () => mode !== 'live' || isSharp(moment) || (onScreen.current !== null && onScreen.current !== mode));
    };
    if (mode !== 'hd') s.cover.show(null);
    if (mode === 'hd') {
      const url = `${GIBS}/wmts/epsg3857/best/VIIRS_NOAA21_CorrectedReflectance_TrueColor/default/${day}/GoogleMapsCompatible_Level9/{z}/{y}/{x}.jpg`;
      s.cover.show(`hd-${day}`, raster(url, 256, 2));
      show(`hd-${day}`, raster(url, 256, 9), 1, 0);
    } else if (mode === 'live' && time !== null) {
      show(`live-${time}`, radarSource('live', time, false), FADE_CLOSE, time);
    } else if (mode === 'radar' && time !== null && cloudTime !== null) {
      const [key, source] = cloudTypes ? [`types-${cloudTime}`, radarSource('weather-night', cloudTime, true)] : [`grey-${cloudTime}`, radarSource('live', cloudTime, false)];
      // Night fog is drawn blue, which would pass for light rain: take most of the colour out.
      const paint = cloudTypes ? {} : { 'raster-saturation': -0.75 };
      // After a jump, clouds of another part of the day would mislead: show none until the right ones are in.
      if (Math.abs(cloudTime - cloudsOf.current) > 5_400_000) s.weather.show(null);
      cloudsOf.current = cloudTime;
      busy.current.clouds = true;
      call.current.onLoading(true);
      s.weather.show(key, source, FADE_CLOSE, () => {
        busy.current.clouds = false;
        onScreen.current = mode;
        if (!busy.current.rain) call.current.onLoading(false);
        if (!rainOn) call.current.onShown(time); // with rain on, the rain says when this moment is on screen
        if (!cloudTypes && !playing.current) prepareCover(cloudTime);
      }, paint, () => cloudTypes || isSharp(cloudTime) || (onScreen.current !== null && onScreen.current !== mode));
    } else if (forecast) {
      if (field) show(field.key, raster(forecastTiles(field), 512, 5), forecast === 'precipitation' ? 1 : 0.84, field.time);
      else call.current.onLoading(true);
    }
    s.beyond.show(cloudTypes && cloudTime !== null ? String(cloudTime) : null, cloudTime === null ? undefined : radarSource('live-beyond', cloudTime, false), FADE_CLOSE);
  }, [map, mode, time, day, field, forecast, cloudTypes, cloudTime, rainOn]);

  const [rain, setRain] = useState<RainSource | null>(null);
  useEffect(() => {
    if (!rainOn || time === null) {
      setRain(null);
      return;
    }
    let current = true;
    rainReady()
      .then(() => {
        const next = rainSourceAt(time);
        if (current) setRain((old) => (old?.kind === next?.kind && old?.time === next?.time ? old : next));
      })
      .catch((err) => console.warn('[rain]', err));
    return () => {
      current = false;
    };
  }, [rainOn, time]);
  useEffect(() => {
    const slot = slots.current?.rain;
    if (!map || !slot) return;
    busy.current.rain = false;
    if (!rain) {
      slot.show(null);
      return;
    }
    if (mode === 'radar') {
      busy.current.rain = true;
      call.current.onLoading(true);
    }
    slot.show(`${rain.kind}-${rain.time}`, measuredRain(rain), 1, () => {
      if (call.current.map !== 'radar') return;
      busy.current.rain = false;
      if (!busy.current.clouds) call.current.onLoading(false);
      call.current.onShown(rain.time);
    });
  }, [map, mode, rain]);
  // The hour before, not the nearest: only hours that have begun are corrected by satellite.
  const rainHour = rain && Math.floor(rain.time / 3_600_000) * 3_600_000;
  const rainModel = useField(map, rain?.kind === 'radar' ? 'precipitation' : null, rainHour, moved, quiet);
  useEffect(() => {
    slots.current?.modelRain.show(rainModel ? rainModel.key : null, rainModel ? modelRain(rainModel) : undefined);
  }, [map, rainModel]);

  // Precipitation sits on a darkened photo, so that light rain is visible.
  useEffect(() => {
    if (!map) return;
    map.setPaintProperty('bg', 'background-color', forecast && forecast !== 'precipitation' ? '#e8eaec' : '#0b1a2c');
    map.setLayoutProperty('veil', 'visibility', forecast === 'precipitation' ? 'visible' : 'none');
    map.setPaintProperty('veil', 'background-color', '#16181c');
    map.setPaintProperty('veil', 'background-opacity', 0.45);
    // Clouds step back a little behind the rain.
    map.setLayoutProperty('above-weather', 'visibility', mode === 'radar' ? 'visible' : 'none');
    map.setPaintProperty('above-weather', 'background-color', '#0a0f18');
    map.setPaintProperty('above-weather', 'background-opacity', 0.32);
  }, [map, mode, forecast]);

  useEffect(() => {
    if (!map || upcoming.length === 0) return;
    if (mode === 'live') for (const t of upcoming) prepareLive(t, visibleTiles(map));
    else if (forecast && field) for (const t of upcoming) loadField(forecast, t, field.box).catch(() => {});
  }, [map, mode, forecast, field, upcoming]);

  // ---- Overlays ------------------------------------------------------------------------------
  const fires = overlays.has('fires');
  const firesDay = mode === 'hd' ? day : new Date((time ?? Date.now()) - 86_400_000).toISOString().slice(0, 10);
  useEffect(() => {
    const url =
      `${GIBS}/wms/epsg3857/best/wms.cgi?SERVICE=WMS&VERSION=1.3.0&REQUEST=GetMap&CRS=EPSG:3857&STYLES=&FORMAT=image/png&TRANSPARENT=true` +
      `&LAYERS=VIIRS_NOAA20_Thermal_Anomalies_375m_All&WIDTH=512&HEIGHT=512&TIME=${firesDay}&BBOX={bbox-epsg-3857}`;
    slots.current?.fires.show(fires ? firesDay : null, raster(url, 512, 9));
  }, [map, fires, firesDay]);

  // ---- How far one can see: fog areas of the forecast, and what airports measure ---------------
  const sight = overlays.has('sight') && mode !== 'hd';
  const fogHour = sight ? hourOf(time) : null;
  useEffect(() => {
    slots.current?.fog.show(fogHour === null ? null : String(fogHour), fogHour === null ? undefined : raster(fogTiles(fogHour), 256, 5), 0.42);
  }, [map, fogHour]);

  const airports = overlays.has('airports');
  // Reports tell of now. Beside a map of another hour the airports stay grey.
  const reporting = sight && time !== null && Math.abs(Date.now() - time) < 80 * MINUTE;
  useEffect(() => {
    if (!map) return;
    if (!airports && !reporting) {
      setData(map, 'airports', collection([]));
      return;
    }
    let current = true;
    const zoom = map.getZoom();
    const b = map.getBounds();
    const span = b.getEast() - b.getWest();
    const inView = ({ lon, lat }: Airport) => lat > b.getSouth() && lat < b.getNorth() && (((lon - b.getWest()) % 360) + 360) % 360 < span;
    const reports = new Map<string, Report>();
    airportList().then((all) => {
      if (!current) return;
      const here = all.filter(inView);
      const draw = () => current && setData(map, 'airports', collection(here.flatMap((a) => {
        const metres = reports.get(a.id)?.sight ?? null;
        const small = a.rank > (zoom < 4 ? 0 : zoom < 6 ? 1 : 2);
        // Bad sight shows from far away, also at a small airport.
        if (metres === null ? !airports || small : small && metres >= 4_000) return [];
        const label = [airports && a.code, metres !== null && metres < FAR && sightText(metres)].filter(Boolean).join('\n');
        return [feature('Point', [a.lon, a.lat], { id: a.id, step: metres === null ? 'none' : sightStep(metres).id, label, order: metres !== null && metres < 9_000 ? metres / 9_000 - 1 : a.rank })];
      })));
      draw();
      if (!reporting || zoom < 3) return;
      // Nearest to the middle first; a few countries at a time are enough, and kind to the service.
      const c = map.getCenter();
      const far = (a: Airport) => Math.hypot((((a.lon - c.lng + 540) % 360) - 180) * Math.cos((a.lat * Math.PI) / 180), a.lat - c.lat);
      const wanted = [...new Set(here.filter((a) => a.network).sort((p, q) => far(p) - far(q)).map((a) => a.network))].slice(0, 10);
      for (const network of wanted) {
        reportsOf(network).then((found) => {
          for (const [id, report] of found) reports.set(id, report);
          draw();
        }).catch((err) => console.warn('[airports]', network, err));
      }
    }).catch((err) => console.warn('[airports]', err));
    return () => {
      current = false;
    };
  }, [map, airports, reporting, moved]);

  const snowOn = overlays.has('snow') && (mode === 'live' || mode === 'hd');
  // Snow changes slowly: while a loop plays, every three hours will do.
  const snowStep = upcoming.length > 0 ? 180 * MINUTE : 10 * MINUTE;
  const snowTime = mode === 'hd' ? Date.parse(day) : time && Math.floor(time / snowStep) * snowStep;
  useEffect(() => {
    const layer = mode === 'hd' ? 'snow-day' : 'snow';
    slots.current?.snow.show(snowOn && snowTime ? `${layer}-${snowTime}` : null, snowTime ? raster(radarTileUrl(layer, new Date(snowTime)), 512, 7) : undefined, FADE_CLOSE);
  }, [map, mode, snowOn, snowTime]);

  const windOn = overlays.has('wind');
  const wind = useField(map, windOn ? 'wind-speed' : null, mode === 'hd' ? null : hourOf(time), moved, problem);
  useEffect(() => {
    if (!map || !wind || !windCanvas.current) return;
    return startWind(map, windCanvas.current, wind);
  }, [map, wind]);

  const pressure = useField(map, overlays.has('isobars') ? 'pressure' : null, mode === 'hd' ? null : hourOf(time), moved, problem);
  useEffect(() => {
    if (!map) return;
    const found = pressure && isobars(pressure);
    setData(map, 'isobars', collection(found?.lines ?? []));
    setData(map, 'centres', collection(found?.centres ?? []));
  }, [map, pressure]);

  const labels = overlays.has('labels');
  const valuesOn = overlays.has('values');
  const wantTemperature = valuesOn && !forecast && mode !== 'hd';
  const temperature = useField(map, wantTemperature ? 'temperature' : null, hourOf(time), moved, problem);
  const shownField = valuesOn ? (forecast ? field : temperature) : null;
  const showValues = Boolean(shownField) && labels;
  useEffect(() => {
    if (!map) return;
    const visible = (on: boolean) => (on ? 'visible' : 'none');
    for (const id of ['cities', 'countries']) map.setLayoutProperty(id, 'visibility', visible(labels && !(id === 'cities' && showValues)));
    map.setLayoutProperty('values', 'visibility', visible(showValues));
    for (const id of [...COASTS, ...BORDERS]) map.setLayoutProperty(id, 'visibility', visible(overlays.has('borders')));
    for (const id of ['kurdistan', 'kurdistan-under']) map.setLayoutProperty(id, 'visibility', visible(overlays.has('kurdistan')));
    map.setLayoutProperty('kurdistan-name', 'visibility', visible(overlays.has('kurdistan') && labels));
    setData(map, 'grid', overlays.has('grid') ? coordinateGrid() : collection([]));
  }, [map, labels, showValues, overlays]);

  useEffect(() => {
    if (!map || !showValues || !shownField) return;
    const def = FIELDS[shownField.id];
    const { clientWidth: w, clientHeight: h } = map.getContainer();
    const taken: Array<{ x: number; y: number }> = [];
    const out: unknown[] = [];
    // Largest cities first; one is left out when it would touch a tag already placed.
    for (const city of cities) {
      if (taken.length >= 70) break;
      const at = map.project([city.lon, city.lat]);
      const x = map.getBounds().getWest() > city.lon ? map.project([city.lon + 360, city.lat]).x : at.x;
      if (x < 0 || at.y < 0 || x > w || at.y > h || taken.some((t) => Math.abs(t.x - x) < 84 && Math.abs(t.y - at.y) < 44)) continue;
      const value = shownField.value(city.lon, city.lat);
      if (value === null) continue;
      taken.push({ x, y: at.y });
      if (def.quantity === 'rain' && value < 0.1) {
        out.push(feature('Point', [city.lon, city.lat], { name: cityName(city, mapLang(settings.lang)), pill: 'dot' }));
        continue;
      }
      const uv = shownField.id === 'wind-speed' ? shownField.raw(city.lon, city.lat) : null;
      // Eight directions are enough at this size, and keep the number of drawings small.
      const arrow = uv ? (Math.round(Math.atan2(-uv[1], uv[0]) / (Math.PI / 4)) * Math.PI) / 4 : null;
      const text = valueText(def.quantity, value, settings);
      const pill = `pill-${shownField.id}-${text}-${arrow?.toFixed(1) ?? ''}`;
      if (!map.hasImage(pill)) map.addImage(pill, drawPill(text, colourOf(shownField.id, value), arrow), { pixelRatio: 2 });
      out.push(feature('Point', [city.lon, city.lat], { name: cityName(city, mapLang(settings.lang)), pill }));
    }
    setData(map, 'values', collection(out));
  }, [map, showValues, shownField, cities, moved, settings]);

  const boundary = overlays.has('night') ? (mode === 'hd' ? null : time) : null;
  useEffect(() => {
    if (map) setData(map, 'night', boundary === null ? collection([]) : nightBoundary(boundary));
  }, [map, boundary]);

  const storms = overlays.has('storms');
  const stormTime = mode === 'hd' ? Date.parse(`${day}T12:00:00Z`) : (time ?? Date.now());
  useEffect(() => {
    if (!map) return;
    const zone = settings.utc ? 'UTC' : undefined;
    const label = (p: StormPoint) => {
      const at = new Date(p.time);
      return `${weekdayText(at, zone, mapLang(settings.lang))} ${at.toLocaleTimeString('en-GB', { hour: settings.hour12 ? 'numeric' : '2-digit', minute: settings.hour12 ? undefined : '2-digit', hour12: settings.hour12, timeZone: zone })}`;
    };
    const { lines, marks } = stormShapes(storms ? stormList : [], stormTime, label);
    setData(map, 'storm-lines', lines);
    setData(map, 'storms', marks);
  }, [map, storms, stormList, stormTime, settings.utc, settings.hour12, settings.lang]);

  const orbitsOn = overlays.has('orbits');
  useEffect(() => {
    if (!map || !orbitsOn) return;
    let stop = () => {};
    let current = true;
    // The orbit mathematics is only downloaded when someone wants to see it.
    import('../services/orbits')
      .then(async (o) => {
        const sats = await o.loadOrbiters();
        if (current) stop = showOrbits(map, o, sats, orbitTime, picked, () => call.current.onVideo());
      })
      .catch((err) => {
        console.warn('[orbits]', err);
        if (current) problem('The satellite positions are not available');
      });
    return () => {
      current = false;
      stop();
    };
  }, [map, orbitsOn, orbitTime, picked, settings.lang, problem]);
  useEffect(() => {
    if (!map || orbitsOn) return;
    setPicked(null);
    for (const id of ['orbits', 'satellites']) setData(map, id, collection([]));
  }, [map, orbitsOn]);

  // ---- Clicks: a place, a storm, a value, a kind of cloud --------------------------------------
  const clickState = useRef({ mode, time, field, rainModel, settings });
  clickState.current = { mode, time, field, rainModel, settings };
  useEffect(() => {
    if (!map || measuring) return;
    const label = document.createElement('div');
    const popup = new maplibregl.Popup({ closeButton: false, closeOnClick: false, maxWidth: '240px', className: 'oe-popup' }).setDOMContent(label);
    let clicks = 0;
    const onClick = async (e: maplibregl.MapMouseEvent) => {
      const asked = ++clicks;
      const { mode: m, time: t, field: f, settings: s } = clickState.current;
      const [hit] = map.queryRenderedFeatures(e.point, { layers: ['satellites', 'storms', 'storm-points', 'airports', 'values', 'cities'] });
      const { lng, lat } = e.lngLat.wrap();
      popup.remove();
      if (hit?.source === 'satellites') {
        // Where two lie on top of each other, the next tap takes the other one.
        const here = [...new Set(map.queryRenderedFeatures(e.point, { layers: ['satellites'] }).map((f) => Number(f.properties.id)))];
        setPicked((old) => here[(here.indexOf(old ?? -1) + 1) % here.length]);
        return;
      }
      setPicked(null);
      if (hit?.source === 'airports') {
        const found = (await airportList()).find((a) => a.id === hit.properties.id);
        if (found) call.current.onAirport(found);
        return;
      }
      if (hit?.source === 'storms' || hit?.source === 'storm-lines') {
        call.current.onStorm(String(hit.properties.id));
        return;
      }
      let at: LonLat = [lng, lat];
      if (hit) {
        at = (hit.geometry as unknown as { coordinates: LonLat }).coordinates;
        call.current.onPlace({ name: String(hit.properties.name), lon: at[0], lat: at[1] });
        // Its forecast opens in a card; what it is like right there is also said on the map.
      }
      const drawn = f?.id === 'precipitation' ? f : null;
      if (f && !drawn) {
        const v = hit ? null : f.value(lng, lat);
        if (v === null) return;
        const { quantity } = FIELDS[f.id];
        label.textContent = `${valueText(quantity, v, s)}${quantity === 'temperature' || quantity === 'percent' ? '' : ` ${unitOf(quantity, s)}`}`;
        popup.setLngLat(e.lngLat).addTo(map);
      } else if (m !== 'hd' && (m === 'radar' || map.getZoom() + 1 >= TELL_FROM)) {
        label.dir = direction();
        label.textContent = tr('Checking…');
        popup.setLngLat(hit ? at : e.lngLat).addTo(map);
        const answer = await conditionAt(at[0], at[1], t ?? Date.now(), drawn, clickState.current.rainModel).catch(() => null);
        if (asked !== clicks) return; // a later click has moved the label
        label.replaceChildren(...conditionLabel(answer, s));
      }
    };
    const pointer = (e: maplibregl.MapMouseEvent) => {
      const over = map.queryRenderedFeatures(e.point, { layers: ['satellites', 'storms', 'storm-points', 'airports', 'values', 'cities'] }).length > 0;
      map.getCanvas().style.cursor = over ? 'pointer' : '';
    };
    map.on('click', onClick);
    map.on('mousemove', pointer);
    return () => {
      map.off('click', onClick);
      map.off('mousemove', pointer);
      popup.remove();
    };
  }, [map, mode, measuring]);

  // ---- Measuring -----------------------------------------------------------------------------
  useEffect(() => {
    if (!map || !measuring) return;
    points.current = [];
    const canvas = map.getCanvas();
    canvas.style.cursor = 'crosshair';
    map.doubleClickZoom.disable();
    const draw = () => {
      const p = points.current;
      const closed = measuring === 'area' && p.length > 2;
      const line = greatCircle(closed ? [...p, p[0]] : p);
      setData(map, 'measure', collection([
        ...(closed ? [feature('Polygon', [line])] : []),
        ...(line.length > 1 ? [feature('LineString', line)] : []),
        ...p.map((at) => feature('Point', at))
      ]));
      const amount = measuring === 'area' ? (closed ? areaKm2(p) : 0) : pathKm(p);
      const digits = amount < 100 ? 1 : 0;
      const value = amount.toLocaleString(undefined, { maximumFractionDigits: digits });
      call.current.onMeasure(amount > 0 ? `${value} ${measuring === 'area' ? 'km²' : 'km'}` : '', p.length);
    };
    const add = (e: maplibregl.MapMouseEvent) => {
      if (call.current.measureDone) return;
      points.current.push([e.lngLat.lng, e.lngLat.lat]);
      draw();
    };
    const finish = (e: maplibregl.MapMouseEvent) => {
      e.preventDefault();
      if (call.current.measureDone) return;
      points.current.pop(); // the second click of the double-click added the same point again
      draw();
      call.current.onMeasureDone();
    };
    map.on('click', add);
    map.on('dblclick', finish);
    redraw.current = draw;
    draw();
    return () => {
      map.off('click', add);
      map.off('dblclick', finish);
      redraw.current = () => {};
      map.doubleClickZoom.enable();
      canvas.style.cursor = '';
    };
  }, [map, measuring]);
  const clearMeasure = !measuring;
  useEffect(() => {
    if (map && clearMeasure) setData(map, 'measure', collection([]));
  }, [map, clearMeasure]);

  return (
    <div className="absolute inset-0">
      <div ref={box} className="w-full h-full" />
      <canvas ref={spaceCanvas} className="absolute inset-0 w-full h-full pointer-events-none" />
      <canvas ref={windCanvas} className="absolute inset-0 w-full h-full pointer-events-none" />
      {overlays.has('crosshair') && (
        <div className="absolute inset-0 pointer-events-none">
          <div className="absolute left-1/2 top-1/2 w-8 h-px -translate-x-1/2 bg-white shadow" />
          <div className="absolute left-1/2 top-1/2 h-8 w-px -translate-y-1/2 bg-white shadow" />
        </div>
      )}
      {error && (
        <div className="absolute inset-0 z-10 flex items-center justify-center bg-[#0b1a2c] p-6 text-center">
          <div>
            <div className="font-semibold text-[15px] mb-2">{tr('The map could not start')}</div>
            <div className="text-[13px] text-white/70">{error}</div>
          </div>
        </div>
      )}
    </div>
  );
};

/** Forecast numbers exist on the hour. */
const quiet = () => {};
const hourOf = (time: number | null) => (time === null ? null : Math.round(time / 3_600_000) * 3_600_000);
