import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Post,
  Req,
  Res,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiConflictResponse,
  ApiCookieAuth,
  ApiCreatedResponse,
  ApiNoContentResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import type { CookieOptions, Request, Response } from 'express';
import { EnvironmentVariables, NodeEnv } from '../config/env.validation';
import { REFRESH_COOKIE_NAME, REFRESH_COOKIE_PATH } from './auth.constants';
import { AuthService, IssuedTokens } from './auth.service';
import type { AuthUser } from './auth.types';
import { CurrentUser } from './decorators/current-user.decorator';
import { AuthResponseDto } from './dto/auth-response.dto';
import { LoginDto } from './dto/login.dto';
import { MeResponseDto } from './dto/me-response.dto';
import { SignupDto } from './dto/signup.dto';
import { JwtAuthGuard } from './guards/jwt-auth.guard';

@ApiTags('auth')
@Controller('auth')
export class AuthController {
  private readonly cookieBase: CookieOptions;

  constructor(
    private readonly auth: AuthService,
    config: ConfigService<EnvironmentVariables, true>,
  ) {
    this.cookieBase = {
      httpOnly: true,
      secure: config.get('NODE_ENV', { infer: true }) === NodeEnv.Production,
      sameSite: 'lax',
      path: REFRESH_COOKIE_PATH,
    };
  }

  @Post('signup')
  @ApiOperation({ summary: '회원가입. 가입과 동시에 로그인되고 refresh 쿠키를 심습니다' })
  @ApiCreatedResponse({ type: AuthResponseDto })
  @ApiBadRequestResponse({ description: '이메일 형식 오류, 비밀번호 8자 미만 등' })
  @ApiConflictResponse({ description: '이미 가입된 이메일' })
  async signup(
    @Body() dto: SignupDto,
    @Res({ passthrough: true }) res: Response,
  ): Promise<AuthResponseDto> {
    return this.respond(res, await this.auth.signup(dto));
  }

  @Post('login')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: '로그인. access 토큰은 본문, refresh 토큰은 httpOnly 쿠키' })
  @ApiOkResponse({ type: AuthResponseDto })
  @ApiUnauthorizedResponse({ description: '이메일 또는 비밀번호가 올바르지 않음' })
  async login(
    @Body() dto: LoginDto,
    @Res({ passthrough: true }) res: Response,
  ): Promise<AuthResponseDto> {
    return this.respond(res, await this.auth.login(dto));
  }

  @Post('refresh')
  @HttpCode(HttpStatus.OK)
  @ApiCookieAuth()
  @ApiOperation({
    summary: 'refresh 쿠키로 새 access 토큰 발급 (rotation)',
    description:
      '호출할 때마다 refresh 토큰을 새로 바꿉니다. 이미 쓴(폐기된) 토큰이 다시 오면 그 사용자의 refresh 토큰을 모두 폐기합니다.',
  })
  @ApiOkResponse({ type: AuthResponseDto })
  @ApiUnauthorizedResponse({ description: '쿠키 없음, 만료, 폐기, 재사용 감지. 쿠키를 지웁니다' })
  async refresh(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<AuthResponseDto> {
    try {
      return this.respond(res, await this.auth.refresh(this.readRefreshCookie(req)));
    } catch (error) {
      // 토큰이 무효(401)일 때만 쿠키를 지웁니다. DB 장애 같은 일시적 오류(500)에는 정상 쿠키를 남겨 재시도할 수 있게 합니다.
      if (error instanceof UnauthorizedException) {
        res.clearCookie(REFRESH_COOKIE_NAME, this.cookieBase);
      }
      throw error;
    }
  }

  @Post('logout')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiCookieAuth()
  @ApiOperation({ summary: '로그아웃. refresh 토큰을 폐기하고 쿠키를 지웁니다' })
  @ApiNoContentResponse()
  async logout(@Req() req: Request, @Res({ passthrough: true }) res: Response): Promise<void> {
    await this.auth.logout(this.readRefreshCookie(req));
    res.clearCookie(REFRESH_COOKIE_NAME, this.cookieBase);
  }

  @Get('me')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: '내 정보' })
  @ApiOkResponse({ type: MeResponseDto })
  @ApiUnauthorizedResponse({ description: 'access 토큰 없음/만료/위조' })
  me(@CurrentUser() user: AuthUser): Promise<MeResponseDto> {
    return this.auth.getMe(user);
  }

  private respond(res: Response, issued: IssuedTokens): AuthResponseDto {
    res.cookie(REFRESH_COOKIE_NAME, issued.refreshToken, {
      ...this.cookieBase,
      expires: issued.refreshExpiresAt,
    });
    return issued.body;
  }

  private readRefreshCookie(req: Request): string | undefined {
    const value: unknown = req.cookies?.[REFRESH_COOKIE_NAME];
    return typeof value === 'string' && value.length > 0 ? value : undefined;
  }
}
