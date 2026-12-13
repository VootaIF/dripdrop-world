// Test stand-in for globe.gl: same chainable API, records what the app gives each layer, draws a plain disc.
(function () {
  function Globe(el) {
    const st = { pov: { lat: 0, lng: 0, altitude: 2.5 }, layers: {}, calls: {} };
    const canvas = document.createElement('canvas');
    canvas.width = innerWidth; canvas.height = innerHeight;
    canvas.style.cssText = 'position:absolute;inset:0;width:100%;height:100%';
    el.appendChild(canvas);
    const ctx = canvas.getContext('2d');
    function paint() {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      const r = Math.min(canvas.width, canvas.height) * 0.38, cx = canvas.width / 2, cy = canvas.height / 2;
      const grd = ctx.createRadialGradient(cx - r / 3, cy - r / 3, r / 5, cx, cy, r);
      grd.addColorStop(0, '#2a7fb8'); grd.addColorStop(1, '#0a2a4a');
      ctx.fillStyle = grd; ctx.beginPath(); ctx.arc(cx, cy, r, 0, 7); ctx.fill();
      for (const p of st.layers.pointsData || []) {
        const x = cx + (p.lng / 180) * r, y = cy - (p.lat / 90) * r;
        ctx.fillStyle = typeof st.calls.pointColor === 'function' ? st.calls.pointColor(p) : '#fff';
        ctx.fillRect(x - 1.5, y - 1.5, 3, 3);
      }
    }
    const api = new Proxy({}, {
      get(_, k) {
        if (k === '__st') return st;
        if (k === 'controls') return () => (st.controls = st.controls || { autoRotate: false, autoRotateSpeed: 0, enableDamping: false });
        if (k === 'renderer') return () => ({ setPixelRatio() {} });
        if (k === 'camera') return () => ({ position: { constructor: function V3(x, y, z) { this.x = x; this.y = y; this.z = z; this.set = (a, b, c) => { this.x = a; this.y = b; this.z = c; }; } } });
        if (k === 'globeMaterial') return () => ({ userData: {} });
        if (k === 'getCoords') return (lat, lng) => ({ x: Math.cos(lat) * Math.cos(lng) * 100, y: Math.sin(lat) * 100, z: Math.cos(lat) * Math.sin(lng) * 100 });
        if (k === 'toGlobeCoords') return () => window.__stubTap || { lat: 35.69, lng: -105.94 };
        if (k === 'pointOfView') return (pov) => { if (!pov) return st.pov; st.pov = { ...st.pov, ...pov }; if (st.onZoom) st.onZoom(st.pov); return api; };
        if (k === 'onGlobeReady') return (fn) => { setTimeout(fn, 10); return api; };
        if (k === 'onZoom') return (fn) => { st.onZoom = fn; return api; };
        return (v, ...rest) => {
          st.calls[k] = v;
          if (/Data$/.test(k)) { st.layers[k] = v; if (k === 'pointsData') paint(); }
          return api;
        };
      },
    });
    paint();
    return api;
  }
  window.Globe = Globe;
})();
