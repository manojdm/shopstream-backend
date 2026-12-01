import {
  type ArgumentsHost,
  Catch,
  type ExceptionFilter,
  HttpException,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import type { ErrorCode } from '@shopstream/contracts';
import type { Response } from 'express';
import { ClsServiceManager } from 'nestjs-cls';
import { ThrottlerException } from '@nestjs/throttler';
import { ZodValidationException } from 'nestjs-zod';
import { z } from 'zod';
import { DomainError } from '../errors/domain-error';

const TITLES: Record<ErrorCode, string> = {
  VALIDATION_FAILED: 'Validation failed',
  PRODUCT_NOT_FOUND: 'Product not found',
  ORDER_NOT_FOUND: 'Order not found',
  SESSION_NOT_FOUND: 'Session not found',
  INSUFFICIENT_STOCK: 'Insufficient stock',
  PRODUCT_UNAVAILABLE: 'Product unavailable',
  PRICE_CHANGED: 'Price changed',
  ORDER_NOT_CANCELLABLE: 'Order not cancellable',
  IDEMPOTENCY_KEY_REUSED: 'Idempotency key reused',
  RATE_LIMITED: 'Too many requests',
  SEARCH_UNAVAILABLE: 'Search unavailable',
  ASSISTANT_UNAVAILABLE: 'Assistant unavailable',
  UNAUTHORIZED: 'Unauthorized',
  NOT_FOUND: 'Not found',
  INTERNAL_ERROR: 'Internal error',
};

interface ProblemBody {
  type: string;
  title: string;
  status: number;
  code: ErrorCode;
  detail: string;
  traceId?: string;
  errors?: { path: string; message: string }[];
  [key: string]: unknown;
}

@Catch()
export class ProblemDetailsFilter implements ExceptionFilter {
  private readonly logger = new Logger(ProblemDetailsFilter.name);

  catch(exception: unknown, host: ArgumentsHost): void {
    const response = host.switchToHttp().getResponse<Response>();
    const traceId = currentTraceId();
    const problem = this.toProblem(exception, traceId);

    if (problem.status >= 500 && !(exception instanceof DomainError)) {
      this.logger.error(
        { err: exception instanceof Error ? exception.stack : exception, traceId },
        problem.detail,
      );
    }

    response.status(problem.status).type('application/problem+json').json(problem);
  }

  private toProblem(exception: unknown, traceId: string | undefined): ProblemBody {
    if (exception instanceof DomainError) {
      return problem(exception.code, exception.status, exception.detail, traceId, exception.extra);
    }

    if (exception instanceof ZodValidationException) {
      return problem('VALIDATION_FAILED', 422, 'The request is invalid.', traceId, {
        errors: zodFieldErrors(exception.getZodError()),
      });
    }

    if (exception instanceof ThrottlerException) {
      return problem('RATE_LIMITED', 429, 'Too many requests. Wait a moment and try again.', traceId);
    }

    if (exception instanceof NotFoundException) {
      return problem('NOT_FOUND', 404, 'The requested resource does not exist.', traceId);
    }

    if (exception instanceof HttpException) {
      const status = exception.getStatus();
      const code = codeForHttpStatus(status);
      const detail = status >= 500 ? 'Something went wrong. Please try again.' : httpDetail(exception);
      return problem(code, status, detail, traceId);
    }

    return problem('INTERNAL_ERROR', 500, 'Something went wrong. Please try again.', traceId);
  }
}

function problem(
  code: ErrorCode,
  status: number,
  detail: string,
  traceId: string | undefined,
  extra: Record<string, unknown> = {},
): ProblemBody {
  return {
    type: `https://shopstream.dev/problems/${code.toLowerCase().replaceAll('_', '-')}`,
    title: TITLES[code],
    status,
    code,
    detail,
    ...(traceId ? { traceId } : {}),
    ...extra,
  };
}

function zodFieldErrors(error: unknown): { path: string; message: string }[] {
  if (!(error instanceof z.ZodError)) return [];
  return error.issues.map((issue) => ({
    path: issue.path.map((part) => String(part)).join('.'),
    message: issue.message,
  }));
}

function httpDetail(exception: HttpException): string {
  const body = exception.getResponse();
  if (typeof body === 'string' && body.length > 0) return body;
  if (typeof body === 'object' && body !== null && 'message' in body) {
    const message = body.message;
    if (typeof message === 'string' && message.length > 0) return message;
    if (Array.isArray(message) && typeof message[0] === 'string') return message[0];
  }
  return exception.message;
}

function codeForHttpStatus(status: number): ErrorCode {
  if (status === 401 || status === 403) return 'UNAUTHORIZED';
  if (status === 404) return 'NOT_FOUND';
  if (status === 422) return 'VALIDATION_FAILED';
  if (status === 429) return 'RATE_LIMITED';
  return 'INTERNAL_ERROR';
}

function currentTraceId(): string | undefined {
  const cls = ClsServiceManager.getClsService();
  if (!cls.isActive()) return undefined;
  const id = cls.getId();
  return id.length > 0 ? id : undefined;
}
