import { describe, expect, it } from 'vitest';
import { distanceM, isCellCentre, type Position, snapToCell } from './index.js';

/** Repeatable "random" positions: around Pune, and all over the grid. */
function* positions(count: number, box: [number, number, number, number]): Generator<Position> {
  let seed = 42;
  const next = () => (seed = (seed * 48_271) % 2_147_483_647) / 2_147_483_647;
  for (let i = 0; i < count; i++) {
    yield { lat: box[0] + next() * (box[1] - box[0]), lng: box[2] + next() * (box[3] - box[2]) };
  }
}
const PUNE = [18.4, 18.65, 73.7, 74] as [number, number, number, number];
const WORLD = [-80, 80, -179.9, 179.9] as [number, number, number, number];

describe('snapToCell', () => {
  it.each([
    ['Pune', PUNE],
    ['the world', WORLD],
  ])('stays within a 250 m cell and is stable, in %s', (_name, box) => {
    for (const position of positions(5_000, box)) {
      const cell = snapToCell(position);
      // Half the diagonal of a 250 m square is 177 m.
      expect(distanceM(position, cell)).toBeLessThan(178);
      expect(snapToCell(cell)).toEqual(cell);
      expect(isCellCentre(cell)).toBe(true);
    }
  });

  it('gives everyone in a cell the same answer', () => {
    const cell = snapToCell({ lat: 18.5362, lng: 73.894 });
    for (const [lat, lng] of [
      [0.001, 0.001],
      [-0.001, 0.0011],
      [0.0011, -0.0011],
    ] as const) {
      expect(snapToCell({ lat: cell.lat + lat, lng: cell.lng + lng })).toEqual(cell);
    }
  });

  it.each([
    [NaN, 73],
    [18, Infinity],
    [81, 0],
    [0, 181],
  ])('refuses %d, %d', (lat, lng) => {
    expect(() => snapToCell({ lat, lng })).toThrow(RangeError);
    expect(isCellCentre({ lat, lng })).toBe(false);
  });
});

it('tells real positions from cell centres', () => {
  for (const position of positions(1_000, PUNE)) expect(isCellCentre(position)).toBe(false);
});

it('measures distance', () => {
  // Pune railway station to Shivajinagar station, about 3 km.
  const distance = distanceM({ lat: 18.5289, lng: 73.8744 }, { lat: 18.5323, lng: 73.8496 });
  expect(distance).toBeGreaterThan(2_500);
  expect(distance).toBeLessThan(2_800);
});
