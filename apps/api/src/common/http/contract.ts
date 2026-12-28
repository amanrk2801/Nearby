import { applyDecorators, HttpCode, SetMetadata } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiBody,
  ApiDefaultResponse,
  ApiOperation,
  ApiParam,
  ApiQuery,
  ApiResponse,
} from '@nestjs/swagger';
import { errorResponseSchema } from '@nearby/contracts';
import { z } from 'zod';

export interface Contract {
  summary: string;
  /**
   * Who may call it. There is no default, so the choice is always explicit.
   * - public: anyone
   * - signed-in: any account that is not banned or deleted, including one still onboarding
   * - active: a complete account in good standing
   * - staff: a moderator or admin, signed in through the company's identity provider
   */
  access: 'public' | 'signed-in' | 'active' | 'staff';
  /** Success status, 200 unless given. */
  status?: number;
  params?: z.ZodObject;
  query?: z.ZodObject;
  body?: z.ZodType;
  /** Shape of the success body, or null when there is none. Unlisted fields are removed. */
  response: z.ZodType | null;
  /** Other statuses that return the same body as success, with their meaning. */
  alsoReturns?: Record<number, string>;
}

export const CONTRACT = Symbol('CONTRACT');

type ApiSchema = NonNullable<Extract<Parameters<typeof ApiBody>[0], { schema: unknown }>['schema']>;

function toOpenApi(schema: z.ZodType, io: 'input' | 'output'): ApiSchema {
  return z.toJSONSchema(schema, { target: 'openapi-3.0', io }) as ApiSchema;
}

function properties(schema: z.ZodObject | undefined) {
  return Object.entries(schema?.shape ?? {}).map(([name, field]) => ({
    name,
    required: !z.safeParse(field as z.ZodType, undefined).success,
    schema: toOpenApi(field as z.ZodType, 'input'),
  }));
}

/**
 * Declares an endpoint once. ContractInterceptor validates the request and filters the response
 * with these schemas, and the API documentation is generated from the same ones.
 */
export function ApiContract(contract: Contract): MethodDecorator {
  const status = contract.status ?? 200;
  const content = contract.response ? { schema: toOpenApi(contract.response, 'output') } : {};
  return applyDecorators(
    SetMetadata(CONTRACT, contract),
    HttpCode(status),
    ApiOperation({ summary: contract.summary }),
    ApiResponse({ status, description: 'Success', ...content }),
    ...Object.entries(contract.alsoReturns ?? {}).map(([code, description]) =>
      ApiResponse({ status: Number(code), description, ...content }),
    ),
    ApiDefaultResponse({ description: 'Error', schema: toOpenApi(errorResponseSchema, 'output') }),
    ...(contract.access === 'public' ? [] : [ApiBearerAuth()]),
    ...properties(contract.params).map((p) => ApiParam(p)),
    ...properties(contract.query).map((p) => ApiQuery(p)),
    ...(contract.body ? [ApiBody({ schema: toOpenApi(contract.body, 'input') })] : []),
  );
}
