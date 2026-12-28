export interface Position {
  lat: number;
  lng: number;
}

/** Height of a grid row: 250 m, in degrees of latitude. */
const ROW_DEGREES = 0.00224832;
/** Cells become useless slivers near the poles, where nobody will use this. */
const MAX_LATITUDE = 80;
const EARTH_RADIUS_M = 6_371_008.8;

const radians = (degrees: number) => (degrees * Math.PI) / 180;
/** Six decimals is about 10 cm: enough to name a cell centre, and the same on every machine. */
const round = (degrees: number) => Math.round(degrees * 1e6) / 1e6;

/**
 * The centre of the ~250 m square that contains a position. Runs on the phone, so that the real
 * position never leaves it. See docs/architecture/discovery.md.
 */
export function snapToCell({ lat, lng }: Position): Position {
  if (!(Math.abs(lat) <= MAX_LATITUDE && Math.abs(lng) <= 180)) {
    throw new RangeError('Position is outside the grid');
  }
  const centreLat = (Math.floor(lat / ROW_DEGREES) + 0.5) * ROW_DEGREES;
  // Degrees of longitude shrink away from the equator, so each row has its own column width.
  const columnDegrees = ROW_DEGREES / Math.cos(radians(centreLat));
  const centreLng = (Math.floor(lng / columnDegrees) + 0.5) * columnDegrees;
  return { lat: round(centreLat), lng: round(centreLng) };
}

/** Whether a position is exactly a cell centre. Anything else may be somebody's real position. */
export function isCellCentre(position: Position): boolean {
  if (!(Math.abs(position.lat) <= MAX_LATITUDE && Math.abs(position.lng) <= 180)) return false;
  const cell = snapToCell(position);
  return cell.lat === position.lat && cell.lng === position.lng;
}

/** Great-circle distance in metres. */
export function distanceM(a: Position, b: Position): number {
  const h =
    Math.sin(radians(b.lat - a.lat) / 2) ** 2 +
    Math.cos(radians(a.lat)) * Math.cos(radians(b.lat)) * Math.sin(radians(b.lng - a.lng) / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(h)));
}
