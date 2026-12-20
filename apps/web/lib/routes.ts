import type { Trip } from "./types";
export const tripRoute = (t: Trip, i: number) => ({ id: t.id, second: i % 2 === 1, points: t.stops.map((s) => ({ lat: s.lat, lng: s.lng })) });
