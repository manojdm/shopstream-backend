import { type CallHandler, type ExecutionContext, Injectable, type NestInterceptor } from '@nestjs/common';
import { ClsServiceManager } from 'nestjs-cls';
import type { Observable } from 'rxjs';

@Injectable()
export class RequestIdInterceptor implements NestInterceptor {
  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const cls = ClsServiceManager.getClsService();
    if (cls.isActive()) {
      const id = cls.getId();
      if (id.length > 0) {
        const response = context
          .switchToHttp()
          .getResponse<{ setHeader: (name: string, value: string) => void }>();
        response.setHeader('x-request-id', id);
      }
    }
    return next.handle();
  }
}
