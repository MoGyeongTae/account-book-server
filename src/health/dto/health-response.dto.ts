import { ApiProperty } from '@nestjs/swagger';

export type HealthStatus = 'ok' | 'error';
export type DatabaseStatus = 'up' | 'down';

export class HealthResponseDto {
  @ApiProperty({ enum: ['ok', 'error'], example: 'ok', description: '앱 전체 상태' })
  status!: HealthStatus;

  @ApiProperty({ enum: ['up', 'down'], example: 'up', description: 'DB 연결 상태 (SELECT 1)' })
  database!: DatabaseStatus;

  @ApiProperty({ example: 12.34, description: '프로세스 가동 시간(초)' })
  uptime!: number;

  @ApiProperty({ example: '2026-01-01T00:00:00.000Z' })
  timestamp!: string;
}
