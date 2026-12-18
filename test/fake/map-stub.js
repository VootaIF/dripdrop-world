// A stand-in for MapLibre GL in tests: no tiles, no WebGL. It records what the page gives it (sources, layers, moves)
// and draws the dots on a flat canvas so screenshots show something. The real map is checked in a real browser.
(function () {
  // sample galleries "in the tiles" around Canyon Road, as the map's own data would have them
  const GALS = [['Sample Gallery', 'art_gallery', 35.68354, -105.93388], ['Second Sample Gallery', 'art_gallery', 35.6829, -105.929], ['Third Sample Gallery', 'art_gallery', 35.6821, -105.9266],
    ['Sample Museum of Art', 'museum', 35.6812, -105.924], ['Fifth Sample Gallery', 'art_gallery', 35.6808, -105.9222], ['Sixth Sample Gallery', 'art_gallery', 35.6801, -105.9205]];
  const BASE = [{ id: 'background', type: 'background' }, { id: 'water', type: 'fill', 'source-layer': 'water' }, { id: 'highway_minor', type: 'line', 'source-layer': 'transportation' },
    { id: 'place_city', type: 'symbol', 'source-layer': 'place', layout: { 'text-font': ['Noto Sans Regular'] } }];
  class Map {
    constructor(o) {
      this.o = o; this.c = { lng: o.center[0], lat: o.center[1] }; this.z = o.zoom; this.pitch = 0; this.sources = {}; this.layers = {}; this.paint = {}; this.h = {}; this.moves = []; this.markers = new Set();
      this.el = typeof o.container === 'string' ? document.getElementById(o.container) : o.container;
      this.cv = document.createElement('canvas'); this.cv.className = 'maplibregl-canvas'; this.cv.style.cssText = 'width:100%;height:100%;display:block';
      this.el.appendChild(this.cv);
      this.el.addEventListener('click', (e) => { const t = window.__stubTap; if (t) this.fire('click', { lngLat: { lat: t.lat, lng: t.lng }, point: { x: e.clientX, y: e.clientY } }); });
      window.__map = this;
      setTimeout(() => { this.fire('style.load'); this.fire('load'); this.fire('idle'); this.draw(); }, 30);
    }
    on(t, f) { (this.h[t] = this.h[t] || []).push(f); return this; }
    fire(t, e) { for (const f of this.h[t] || []) f(e || {}); }
    getStyle() { return { sources: { openmaptiles: { type: 'vector' } }, layers: BASE }; }
    setProjection(p) { this.projection = p; } setSky(s) { this.sky = s; } resize() {}
    setPaintProperty(id, k, v) { (this.paint[id] = this.paint[id] || {})[k] = v; }
    getLayer(id) { return this.layers[id] || BASE.find((l) => l.id === id); }
    setLayoutProperty(id, k, v) { (this.layout = this.layout || {})[id + '.' + k] = v; }
    // the map's own place data around the view: the sample galleries plus a cafe and a bar, for the venue chips when posting
    querySourceFeatures(src, o) {
      if (!o || o.sourceLayer !== 'poi' || this.z < 12.3) return [];
      const extra = [['Sample Cafe', 'cafe', 35.6818, -105.9259], ['Sample Bar', 'bar', 35.6812, -105.9251], ['Sample Statue', 'art_gallery', 35.6814, -105.9257, 'artwork']];
      return [...GALS, ...extra].filter((g) => Math.abs(g[2] - this.c.lat) < 0.05 && Math.abs(g[3] - this.c.lng) < 0.05)
        .map(([name, cls, lat, lng, sub]) => ({ geometry: { type: 'Point', coordinates: [lng, lat] }, properties: { name, class: cls, subclass: sub || cls } }));
    }
    addLayer(l) { this.layers[l.id] = l; }
    addSource(id, s) { const self = this; this.sources[id] = { data: s.data, setData(d) { this.data = d; self.draw(); } }; }
    getSource(id) { return this.sources[id]; }
    getCenter() { return { lng: this.c.lng, lat: this.c.lat }; } getZoom() { return this.z; }
    flyTo(o) {
      this.moves.push(o);
      if (o.center) this.c = { lng: o.center[0], lat: o.center[1] };
      if (o.zoom != null) this.z = o.zoom;
      this.pitch = o.pitch || 0;
      this.fire('move');
      setTimeout(() => { this.fire('moveend'); this.fire('idle'); this.draw(); }, 20);
    }
    jumpTo(o) { this.flyTo(o); }
    // a box around a tap: whatever the test planted in window.__stubHits; the whole view: the sample galleries, once zoomed in
    queryRenderedFeatures(geom, opts) {
      if (Array.isArray(geom)) { const h = window.__stubHits || []; window.__stubHits = null; return h; }
      const layers = (geom && geom.layers) || (opts && opts.layers) || [];
      if (!layers.includes('dd-gal') || this.z < 12.3) return [];
      return GALS.filter((g) => Math.abs(g[2] - this.c.lat) < 0.05 && Math.abs(g[3] - this.c.lng) < 0.05)
        .map(([name, cls, lat, lng]) => ({ layer: { id: 'dd-gal' }, geometry: { type: 'Point', coordinates: [lng, lat] }, properties: { name, class: cls } }));
    }
    xy(lat, lng) { const k = 512 * 2 ** this.z / 360, w = this.cv.width, h = this.cv.height, d = devicePixelRatio || 1; return [w / 2 + (lng - this.c.lng) * k * d, h / 2 - (lat - this.c.lat) * k * d / Math.cos(this.c.lat * Math.PI / 180)]; }
    draw() {
      const cv = this.cv, d = devicePixelRatio || 1;
      if (!cv.clientWidth) return;
      cv.width = cv.clientWidth * d; cv.height = cv.clientHeight * d;
      const x = cv.getContext('2d');
      x.fillStyle = '#0b1a28'; x.fillRect(0, 0, cv.width, cv.height);
      const dots = (id, r, fill) => { for (const f of (((this.sources[id] || {}).data || {}).features || [])) { const [px, py] = this.xy(f.geometry.coordinates[1], f.geometry.coordinates[0]); x.beginPath(); x.arc(px, py, r(f) * d, 0, 7); x.fillStyle = fill(f); x.fill(); } };
      x.globalAlpha = 0.25; dots('dd-heat', (f) => 26 * f.properties.s, () => '#5fe3ff');
      x.globalAlpha = 1; dots('dd-items', (f) => f.properties.r * 0.8, (f) => (f.properties.sel ? '#fff' : f.properties.c));
      if (this.z >= 12.3) for (const [, cls, lat, lng] of GALS) { const [px, py] = this.xy(lat, lng); x.beginPath(); x.arc(px, py, 5 * d, 0, 7); x.fillStyle = cls === 'museum' ? '#9fd4ff' : '#fff'; x.fill(); x.strokeStyle = '#ffd166'; x.lineWidth = 2 * d; x.stroke(); }
    }
  }
  class Marker {
    constructor(o) { this.el = o && o.element; }
    setLngLat(ll) { this.ll = ll; return this; }
    addTo(m) { this.m = m; m.markers.add(this); return this; }
    remove() { if (this.m) this.m.markers.delete(this); }
  }
  window.maplibregl = { Map, Marker };
})();
