// Road distance via OSRM on OpenStreetMap data (routing.openstreetmap.de, free, CORS enabled).
// "car" also fits scooters/motorbikes on Bali roads; durations are without traffic.
const SERVERS = {
  car: 'https://routing.openstreetmap.de/routed-car',
  foot: 'https://routing.openstreetmap.de/routed-foot',
};

/**
 * Shortest road route between a and b ({ lat, lng }): asks for alternatives and keeps the shortest by distance.
 * Returns { km, min, coords: [[lat, lng], …], ferry, offRoad: { from, to } (m to the nearest road) } or null.
 */
export async function roadRoute(a, b, mode = 'car', signal) {
  const u = `${SERVERS[mode]}/route/v1/driving/${a.lng},${a.lat};${b.lng},${b.lat}`
    + '?overview=full&geometries=geojson&alternatives=3&steps=true';
  const res = await fetch(u, { signal });
  if (!res.ok && res.status !== 400) throw new Error(`routing server ${res.status}`);
  const d = await res.json();
  if (d.code !== 'Ok' || !d.routes?.length) return null;
  const r = d.routes.reduce((x, y) => (y.distance < x.distance ? y : x));
  return {
    km: r.distance / 1000,
    min: r.duration / 60,
    coords: r.geometry.coordinates.map(([lng, lat]) => [lat, lng]),
    ferry: r.legs.some((l) => l.steps.some((s) => s.mode === 'ferry')),
    offRoad: { from: d.waypoints?.[0]?.distance || 0, to: d.waypoints?.[1]?.distance || 0 },
  };
}

export const fmtRoad = (km) => (km < 1 ? `${Math.round(km * 1000)} m` : `${km < 100 ? km.toFixed(1) : Math.round(km)} km`);

export function fmtDuration(min) {
  if (min < 1) return '< 1 min';
  if (min < 60) return `${Math.round(min)} min`;
  const h = Math.floor(min / 60);
  const m = Math.round(min - h * 60);
  return m ? `${h} h ${m} min` : `${h} h`;
}
