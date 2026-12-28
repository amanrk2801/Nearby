import { customType } from 'drizzle-orm/pg-core';

export const bytea = customType<{ data: Buffer }>({ dataType: () => 'bytea' });

export interface CellCenter {
  lat: number;
  lng: number;
}

/**
 * geography(Point,4326). PostgreSQL returns EWKB hex: byte order (1 byte), type (4), SRID (4),
 * then x and y as doubles.
 */
export const geographyPoint = customType<{ data: CellCenter; driverData: string }>({
  dataType: () => 'geography(Point,4326)',
  toDriver: ({ lat, lng }) => `SRID=4326;POINT(${lng} ${lat})`,
  fromDriver: (value) => {
    const wkb = Buffer.from(value, 'hex');
    if (wkb.length !== 25 || wkb[0] !== 1) throw new Error('Unexpected geography encoding');
    return { lng: wkb.readDoubleLE(9), lat: wkb.readDoubleLE(17) };
  },
});
