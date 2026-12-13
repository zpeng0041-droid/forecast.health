/* Equal Earth display projection (WGS 84 / Equal Earth Greenwich, EPSG:8857).
 * GeoJSON remains longitude/latitude (EPSG:4326); only rendering coordinates
 * are transformed. No administrative IDs or analytical geometries are changed.
 * Proj4js provides the ellipsoidal forward and inverse transforms.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./vendor/proj4.js'));
  else root.AtlasProjection = factory(root.proj4);
})(typeof globalThis !== 'undefined' ? globalThis : this, function (proj4) {
  'use strict';
  const definition = '+proj=eqearth +lon_0=0 +datum=WGS84 +units=m +no_defs +type=crs';
  proj4.defs('EPSG:8857', definition);
  const transform = proj4('EPSG:4326', 'EPSG:8857');
  const halfWidth = transform.forward([180, 0])[0];
  const halfHeight = transform.forward([0, 90])[1];
  const worldWidth = 2 * halfWidth;
  function forward(coordinate) { return transform.forward(coordinate); }
  function inverse(coordinate) {
    // Leaflet may ask for positions outside the curved globe while dragging.
    // Tile origins can lie outside the curved outline. Keep inverse Y strictly
    // inside the poles: proj4 may return NaN at the exact floating-point pole.
    const result = transform.inverse([coordinate[0], Math.max(-halfHeight + .001, Math.min(halfHeight - .001, coordinate[1]))]);
    return [Math.max(-180, Math.min(180, result[0])), Math.max(-90, Math.min(90, result[1]))];
  }
  function createCRS(L) {
    return L.extend({}, L.CRS.Earth, {
      code: 'EPSG:8857',
      projection: {
        project(latlng) { const point = forward([latlng.lng, latlng.lat]); return L.point(point[0], point[1]); },
        unproject(point) { const coordinate = inverse([point.x, point.y]); return L.latLng(coordinate[1], coordinate[0]); },
        bounds: L.bounds([-halfWidth, -halfHeight], [halfWidth, halfHeight])
      },
      // Same scale factor on X and Y is essential: stretching the map to fill
      // a rectangle would undermine the projection's relative-area geometry.
      transformation: new L.Transformation(1 / worldWidth, .5, -1 / worldWidth, .5),
      infinite: false,
      wrapLng: undefined,
      wrapLat: undefined
    });
  }
  function projectedBounds(geojson) {
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    function coordinates(value) {
      if (typeof value[0] === 'number') {
        const [x, y] = forward(value);
        minX = Math.min(minX, x); maxX = Math.max(maxX, x);
        minY = Math.min(minY, y); maxY = Math.max(maxY, y);
      } else value.forEach(coordinates);
    }
    function geometry(value) {
      if (!value) return;
      if (value.type === 'FeatureCollection') value.features.forEach(geometry);
      else if (value.type === 'Feature') geometry(value.geometry);
      else if (value.type === 'GeometryCollection') value.geometries.forEach(geometry);
      else coordinates(value.coordinates);
    }
    geometry(geojson);
    if (![minX, minY, maxX, maxY].every(Number.isFinite)) throw new Error('Invalid projected bounds');
    return { minX, minY, maxX, maxY };
  }
  function fitBounds(map, bounds, { padding = [45, 45], maxZoom = 8 } = {}) {
    // Leaflet's usual geographic fitBounds only projects two opposite corners.
    // Equal Earth has curved meridians: fit the full projected extent instead.
    const size = map.getSize();
    const spanX = Math.max(bounds.maxX - bounds.minX, 1) * 256 / worldWidth;
    const spanY = Math.max(bounds.maxY - bounds.minY, 1) * 256 / worldWidth;
    const scale = Math.min(Math.max(size.x - 2 * padding[0], 1) / spanX,
      Math.max(size.y - 2 * padding[1], 1) / spanY);
    const step = map.options.zoomSnap || .25;
    const zoom = Math.max(map.getMinZoom(), Math.min(maxZoom, Math.floor(Math.log2(scale) / step) * step));
    const center = inverse([(bounds.minX + bounds.maxX) / 2, (bounds.minY + bounds.maxY) / 2]);
    map.setView([center[1], center[0]], zoom, { animate: false });
  }
  function fitWorld(map) {
    fitBounds(map, { minX: -halfWidth, minY: forward([0,-60])[1], maxX: halfWidth, maxY: forward([0,84])[1] },
      { padding: [28, 50], maxZoom: 5 });
  }
  function fitFeature(map, feature, options) { fitBounds(map, projectedBounds(feature), options); }
  function addReferenceLayers(L, map) {
    map.createPane('earth-background'); map.getPane('earth-background').style.zIndex = 190;
    map.getPane('earth-background').style.pointerEvents = 'none';
    const outline = [];
    for (let lat = -60; lat <= 84; lat += 1) outline.push([-180, lat]);
    for (let lon = -179; lon <= 180; lon += 1) outline.push([lon, 84]);
    for (let lat = 83; lat >= -60; lat -= 1) outline.push([180, lat]);
    for (let lon = 179; lon >= -180; lon -= 1) outline.push([lon, -60]);
    const grid = [];
    for (let lon = -120; lon <= 120; lon += 60) {
      const line = []; for (let lat = -60; lat <= 84; lat += 2) line.push([lon, lat]); grid.push(line);
    }
    for (let lat = -60; lat <= 60; lat += 30) {
      const line = []; for (let lon = -180; lon <= 180; lon += 2) line.push([lon, lat]); grid.push(line);
    }
    L.geoJSON({ type: 'Polygon', coordinates: [outline] }, {
      pane: 'earth-background', interactive: false, smoothFactor: 0,
      style: { color: '#cad9db', weight: .8, fillColor: '#e9f0f2', fillOpacity: 1 }
    }).addTo(map);
    L.geoJSON({ type: 'MultiLineString', coordinates: grid }, {
      pane: 'earth-background', interactive: false, smoothFactor: 0,
      style: { color: '#cbdcde', weight: .6, opacity: .65 }
    }).addTo(map);
  }
  return { code: 'EPSG:8857', definition, forward, inverse, createCRS, projectedBounds, fitWorld, fitFeature, addReferenceLayers };
});
