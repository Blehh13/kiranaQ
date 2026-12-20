export interface LatLng { lat: number; lng: number }
export interface Pt { x: number; y: number }

const R = 6_371_000;
const rad = (d: number) => (d * Math.PI) / 180;

export function haversineM(a: LatLng, b: LatLng): number {
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Metres east/north of an origin. Accurate to well under a metre across a lane's 1 to 2 km. */
export function toLocal(origin: LatLng, p: LatLng): Pt {
  return { x: rad(p.lng - origin.lng) * Math.cos(rad(origin.lat)) * R, y: rad(p.lat - origin.lat) * R };
}
export function fromLocal(origin: LatLng, p: Pt): LatLng {
  return {
    lat: origin.lat + (p.y / R) * (180 / Math.PI),
    lng: origin.lng + (p.x / (R * Math.cos(rad(origin.lat)))) * (180 / Math.PI),
  };
}

/** Street-grid (Manhattan) distance: an estimate of road distance, not a routed one. */
export const gridDistanceM = (a: LatLng, b: LatLng) => {
  const p = toLocal(a, b);
  return Math.abs(p.x) + Math.abs(p.y);
};
