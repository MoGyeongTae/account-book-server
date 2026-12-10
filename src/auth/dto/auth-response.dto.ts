import { ApiProperty } from '@nestjs/swagger';

export class AuthUserDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ example: 'user@example.com' })
  email!: string;
}

/** signup, login, refresh 공통 응답. refresh 토큰은 본문이 아니라 httpOnly 쿠키로 갑니다. */
export class AuthResponseDto {
  @ApiProperty({ description: 'access JWT. `Authorization: Bearer <token>`으로 보냅니다' })
  accessToken!: string;

  @ApiProperty({ type: AuthUserDto })
  user!: AuthUserDto;
}
