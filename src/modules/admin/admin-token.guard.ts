import { CanActivate, ExecutionContext, Injectable, UnauthorizedException } from '@nestjs/common';
import { env } from '../../config/env';

@Injectable()
export class AdminTokenGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const request = context
      .switchToHttp()
      .getRequest<{ headers: Record<string, string | string[] | undefined> }>();
    const header = request.headers['x-admin-token'];
    const token = Array.isArray(header) ? header[0] : header;
    if (token !== env.ADMIN_TOKEN) throw new UnauthorizedException();
    return true;
  }
}
