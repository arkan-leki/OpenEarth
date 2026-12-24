import type * as maplibregl from 'maplibre-gl';

/**
 * One place in the layer stack whose picture can be exchanged without a flash: the next picture
 * loads invisibly and takes over once all of its visible tiles are in, and `ready` agrees.
 */
export class LayerSlot {
  private count = 0;
  private shown: { id: string; key: string } | null = null;
  private next: { id: string; key: string; cancel: () => void } | null = null;

  constructor(private map: maplibregl.Map, private name: string, private before: string) {}

  show(key: string | null, source?: maplibregl.RasterSourceSpecification, opacity: unknown = 1, onShown?: () => void, paint: Record<string, unknown> = {}, ready = () => true): void {
    if (key === null || !source) {
      this.drop(this.next);
      this.drop(this.shown);
      this.next = this.shown = null;
      return;
    }
    if (this.next?.key === key) return;
    this.drop(this.next);
    this.next = null;
    if (this.shown?.key === key) {
      onShown?.();
      return;
    }
    const { map } = this;
    const id = `${this.name}-${this.count++}`;
    map.addSource(id, source);
    map.addLayer(
      { id, type: 'raster', source: id, paint: { ...paint, 'raster-opacity': 0, 'raster-fade-duration': 0, 'raster-opacity-transition': { duration: 0 } } } as maplibregl.RasterLayerSpecification,
      this.before
    );
    let drawn = 0;
    const check = () => {
      // Tiles are asked for while drawing, so "loaded" means nothing before the first draw.
      if (++drawn < 2) map.triggerRepaint();
      else if (map.getSource(id) && map.isSourceLoaded(id) && ready()) finish();
    };
    const finish = () => {
      cancel();
      if (this.next?.id !== id) return;
      map.setPaintProperty(id, 'raster-opacity', opacity as never);
      this.drop(this.shown);
      this.shown = { id, key };
      this.next = null;
      onShown?.();
    };
    const timer = window.setTimeout(finish, 25_000); // a satellite that does not answer must not block the rest
    const cancel = () => {
      window.clearTimeout(timer);
      map.off('render', check);
      map.off('sourcedata', check);
    };
    this.next = { id, key, cancel };
    map.on('render', check);
    map.on('sourcedata', check);
    map.triggerRepaint();
    // Nothing on screen yet: let the first picture appear tile by tile.
    if (!this.shown) map.setPaintProperty(id, 'raster-opacity', opacity as never);
  }

  private drop(entry: { id: string; cancel?: () => void } | null): void {
    if (!entry) return;
    entry.cancel?.();
    if (this.map.getLayer(entry.id)) this.map.removeLayer(entry.id);
    if (this.map.getSource(entry.id)) this.map.removeSource(entry.id);
  }
}
