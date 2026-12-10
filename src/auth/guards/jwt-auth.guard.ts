import { Injectable } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';

/**
 * access JWT(`Authorization: Bearer`)가 필요한 라우트에 붙입니다. 실패하면 401입니다.
 * 사용 예는 AuthController.me를 보세요: `UseGuards(JwtAuthGuard)` + `CurrentUser()`.
 */
@Injectable()
export class JwtAuthGuard extends AuthGuard('jwt') {}
