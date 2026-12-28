import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';

export type SelfieResult = 'pending' | 'approved' | 'rejected';
export interface SelfieStart {
  /** The provider's name for this check. The only thing we keep about it. */
  ref: string;
  /** Page where the person takes the selfie. */
  url: string | null;
}

/**
 * Compares a selfie with someone's photos and checks that a living adult is there. The provider we
 * choose (D9) implements this. The selfie goes from the phone to them and never through us.
 */
export abstract class SelfieVerifier {
  abstract readonly available: boolean;
  /** Photo links last long enough for the provider to fetch them once. */
  abstract start(photoUrls: string[]): Promise<SelfieStart>;
  abstract result(ref: string): Promise<SelfieResult>;
}

/** No provider yet: the app does not offer the check. */
@Injectable()
export class NoSelfieVerifier extends SelfieVerifier {
  readonly available = false;
  start(): Promise<SelfieStart> {
    return Promise.reject(new Error('There is no selfie provider'));
  }
  result(): Promise<SelfieResult> {
    return Promise.resolve('pending');
  }
}

/** Approves everyone, for trying out what comes after. */
@Injectable()
export class DevelopmentSelfieVerifier extends SelfieVerifier {
  readonly available = true;
  start(): Promise<SelfieStart> {
    return Promise.resolve({ ref: `development-${randomUUID()}`, url: null });
  }
  result(): Promise<SelfieResult> {
    return Promise.resolve('approved');
  }
}
