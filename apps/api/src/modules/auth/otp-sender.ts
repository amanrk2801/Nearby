import { Injectable, Logger } from '@nestjs/common';

/** Delivers a sign-in code. The SMS provider implements this once it is chosen. */
export abstract class OtpSender {
  abstract send(phone: string, code: string): Promise<void>;
}

/** Prints the code in the API log. The environment check keeps it out of production. */
@Injectable()
export class DevelopmentOtpSender extends OtpSender {
  private readonly logger = new Logger('DevelopmentOtpSender');

  send(phone: string, code: string): Promise<void> {
    this.logger.warn(`Sign-in code for number ending ${phone.slice(-4)}: ${code}`);
    return Promise.resolve();
  }
}
