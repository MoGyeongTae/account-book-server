import { Controller, Get, ServiceUnavailableException } from '@nestjs/common';
import {
  ApiOkResponse,
  ApiOperation,
  ApiServiceUnavailableResponse,
  ApiTags,
} from '@nestjs/swagger';
import { HealthResponseDto } from './dto/health-response.dto';
import { HealthService } from './health.service';

@ApiTags('health')
@Controller('health')
export class HealthController {
  constructor(private readonly healthService: HealthService) {}

  @Get()
  @ApiOperation({ summary: '앱 상태와 DB 연결 확인' })
  @ApiOkResponse({ type: HealthResponseDto, description: '앱과 DB 모두 정상' })
  @ApiServiceUnavailableResponse({ type: HealthResponseDto, description: 'DB 연결 실패' })
  async check(): Promise<HealthResponseDto> {
    const result = await this.healthService.check();

    // 로드 밸런서나 모니터링이 상태 코드만 보고도 판단할 수 있게 503으로 응답합니다.
    if (result.status !== 'ok') {
      throw new ServiceUnavailableException(result);
    }

    return result;
  }
}
