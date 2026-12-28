import { Injectable } from '@nestjs/common';
import { distanceM, isCellCentre, type Position } from '@nearby/geo';
import { AppError } from '../../common/http/app-error.js';
import { type RiskKind, RiskService } from './risk.service.js';
import { ScanDetector } from './scan-detector.js';

/** 160 km/h: faster than any road or train journey here, slower than teleporting. */
const MAX_METRES_PER_SECOND = 45;
/** Two centres are up to this much further apart than the people really moved. */
const CELL_SLACK_M = 360;
/** A day of moving around a city on foot and by vehicle, with room to spare. */
const CELLS_PER_DAY = 40;

export interface LastCell {
  cell: Position;
  at: Date;
}

/** Decides whether a reported cell is believable. Remembers no positions of its own. */
@Injectable()
export class LocationService {
  constructor(
    private readonly risk: RiskService,
    private readonly scans: ScanDetector,
  ) {}

  async check(userId: string, cell: Position, mocked: boolean, last: LastCell | null) {
    if (!isCellCentre(cell)) {
      // A precise position here means the app is broken or not ours. The value is not logged.
      throw new AppError('INVALID_CELL', 'Send the centre of a grid cell');
    }
    if (mocked) {
      await this.refuse(userId, 'mock_location', 'Turn off the app that sets your location');
    }
    if (last) {
      const seconds = (Date.now() - last.at.getTime()) / 1000;
      const metres = distanceM(last.cell, cell) - CELL_SLACK_M;
      if (metres > seconds * MAX_METRES_PER_SECOND) {
        await this.refuse(userId, 'implausible_travel', 'We could not confirm where you are');
      }
    }
    // Limits how many different cells an account can appear in, which makes scanning a city slow.
    const { cells, isNew, forget } = await this.scans.count(userId, cell);
    if (cells > CELLS_PER_DAY) {
      await forget();
      await this.refuse(userId, 'too_many_cells', 'You have been in too many places today');
    }
    if (last && (last.cell.lat !== cell.lat || last.cell.lng !== cell.lng)) {
      await this.scans.moved(userId, cells, isNew);
    }
  }

  private async refuse(userId: string, kind: RiskKind, message: string): Promise<never> {
    await this.risk.record(userId, kind);
    throw new AppError('LOCATION_REJECTED', message);
  }
}
