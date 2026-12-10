import { createParamDecorator, ExecutionContext } from '@nestjs/common';
import { Request } from 'express';
import { AuthUser } from '../auth.types';

/**
 * JwtAuthGuard가 검증한 사용자 { id, email }를 꺼냅니다.
 * `@CurrentUser('id')`처럼 필드 이름을 주면 그 값만 꺼냅니다.
 */
export const CurrentUser = createParamDecorator(
  (field: keyof AuthUser | undefined, ctx: ExecutionContext) => {
    const user = ctx.switchToHttp().getRequest<Request & { user?: AuthUser }>().user;
    return field ? user?.[field] : user;
  },
);
