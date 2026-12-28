import {
  type CallHandler,
  type ExecutionContext,
  Injectable,
  type NestInterceptor,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { FieldProblem } from '@nearby/contracts';
import type { Request } from 'express';
import { map, type Observable } from 'rxjs';
import { AppError } from './app-error.js';
import { CONTRACT, type Contract } from './contract.js';

/** Applies @ApiContract. An endpoint without one fails, so nothing goes out unvalidated. */
@Injectable()
export class ContractInterceptor implements NestInterceptor {
  constructor(private readonly reflector: Reflector) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const contract = this.reflector.get<Contract | undefined>(CONTRACT, context.getHandler());
    if (!contract) throw new Error(`${context.getHandler().name} has no @ApiContract`);

    const request = context.switchToHttp().getRequest<Request>();
    const problems: FieldProblem[] = [];
    for (const part of ['params', 'query', 'body'] as const) {
      const result = contract[part]?.safeParse(request[part]);
      if (result && !result.success) {
        for (const issue of result.error.issues) {
          problems.push({ path: [part, ...issue.path].join('.'), message: issue.message });
        }
      }
      // An undeclared part becomes undefined, so a handler cannot read it by accident.
      // Express defines query as a getter, hence defineProperty.
      Object.defineProperty(request, part, { value: result?.data, configurable: true });
    }
    if (problems.length > 0) {
      throw new AppError('VALIDATION_FAILED', 'Some fields are missing or invalid', {
        fields: problems,
      });
    }

    const { response } = contract;
    return next.handle().pipe(map((value) => (response ? response.parse(value) : undefined)));
  }
}
