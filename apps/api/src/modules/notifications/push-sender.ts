import { Injectable, Logger } from '@nestjs/common';

export interface Push {
  token: string;
  platform: 'ios' | 'android';
  /** Shown on the lock screen, so never a name or what somebody wrote. */
  text: string;
  /** For opening the right screen. Ids only. */
  data: Record<string, string>;
}

/** Delivers to a phone. Firebase implements this once the project exists (D5). */
export abstract class PushSender {
  /** False when the token is no longer in use, so that it can be forgotten. */
  abstract send(push: Push): Promise<boolean>;
}

/** Writes to the log what a phone would show. */
@Injectable()
export class DevelopmentPushSender extends PushSender {
  private readonly logger = new Logger('DevelopmentPushSender');

  send(push: Push): Promise<boolean> {
    this.logger.log(`Push for ${push.platform}: ${push.text}`);
    return Promise.resolve(true);
  }
}

/** Push is not set up. People see everything when they open the app. */
@Injectable()
export class NoPushSender extends PushSender {
  send(): Promise<boolean> {
    return Promise.resolve(true);
  }
}
