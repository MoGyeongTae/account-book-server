import { ApiProperty } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsEmail, IsString, MaxLength, MinLength } from 'class-validator';
import { PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH } from '../auth.constants';
import { normalizeEmail } from './normalize-email';

export class SignupDto {
  @ApiProperty({
    example: 'user@example.com',
    description: '앞뒤 공백을 지우고 소문자로 저장합니다',
  })
  @Transform(normalizeEmail)
  @IsEmail({}, { message: '올바른 이메일 형식이 아닙니다.' })
  @MaxLength(254, { message: '이메일이 너무 깁니다.' })
  email!: string;

  @ApiProperty({
    example: 'password123',
    minLength: PASSWORD_MIN_LENGTH,
    maxLength: PASSWORD_MAX_LENGTH,
  })
  @IsString({ message: '비밀번호를 입력해 주세요.' })
  @MinLength(PASSWORD_MIN_LENGTH, {
    message: `비밀번호는 ${PASSWORD_MIN_LENGTH}자 이상이어야 합니다.`,
  })
  @MaxLength(PASSWORD_MAX_LENGTH, {
    message: `비밀번호는 ${PASSWORD_MAX_LENGTH}자 이하여야 합니다.`,
  })
  password!: string;
}
