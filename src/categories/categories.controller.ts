import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiNoContentResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { CATEGORY_MESSAGES } from './categories.constants';
import { CategoriesService } from './categories.service';
import { CategoriesResponseDto, CategoryResponseDto } from './dto/categories-response.dto';
import { CreateCategoryDto } from './dto/create-category.dto';
import { DeleteCategoryQueryDto } from './dto/delete-category-query.dto';
import { ReorderCategoriesDto } from './dto/reorder-categories.dto';
import { UpdateCategoryDto } from './dto/update-category.dto';

const ParseIdPipe = new ParseUUIDPipe({
  exceptionFactory: () => new BadRequestException(CATEGORY_MESSAGES.id),
});

const ID_PARAM = { name: 'id', format: 'uuid', description: '카테고리 id' } as const;

@ApiTags('categories')
@ApiBearerAuth()
@ApiUnauthorizedResponse({ description: 'access 토큰 없음/만료/위조' })
@UseGuards(JwtAuthGuard)
@Controller('categories')
export class CategoriesController {
  constructor(private readonly categories: CategoriesService) {}

  @Get()
  @ApiOperation({
    summary: '내 수입/지출 카테고리',
    description:
      '유형마다 sortOrder 오름차순(같으면 만든 순서)입니다. 항목마다 쓰는 거래·반복·할부 수(usageCount)를 함께 줍니다. ' +
      'limits(유형마다 최소·최대 개수)와 colorPresets(쓸 수 있는 색상 키 10개)도 함께 줍니다.',
  })
  @ApiOkResponse({ type: CategoriesResponseDto })
  list(@CurrentUser('id') userId: string): Promise<CategoriesResponseDto> {
    return this.categories.list(userId);
  }

  @Post()
  @ApiOperation({
    summary: '카테고리 추가',
    description:
      '이름은 앞뒤 공백을 지우고 1 ~ 12자입니다. color를 빼면 그 유형에서 아직 쓰지 않은 프리셋을 골라 줍니다. ' +
      '그 유형의 맨 뒤(sortOrder = 최댓값 + 1)에 붙습니다.',
  })
  @ApiCreatedResponse({ type: CategoryResponseDto })
  @ApiBadRequestResponse({ description: '형식 오류, 그 유형이 이미 10개' })
  @ApiConflictResponse({ description: '같은 유형에 같은 이름이 있음' })
  create(
    @CurrentUser('id') userId: string,
    @Body() dto: CreateCategoryDto,
  ): Promise<CategoryResponseDto> {
    return this.categories.create(userId, dto);
  }

  // PATCH /categories/:id보다 먼저 선언해야 'reorder'가 :id로 잡히지 않습니다.
  @Patch('reorder')
  @ApiOperation({
    summary: '카테고리 순서 변경',
    description:
      'orderedIds에 그 유형의 내 카테고리 id를 빠짐없이 원하는 순서로 보냅니다. 앞에서부터 sortOrder 0, 1, ...이 되고, ' +
      'GET /api/categories와 같은 전체 목록을 돌려줍니다.',
  })
  @ApiOkResponse({ type: CategoriesResponseDto })
  @ApiBadRequestResponse({ description: '형식 오류, id 집합이 그 유형의 내 카테고리와 다름' })
  reorder(
    @CurrentUser('id') userId: string,
    @Body() dto: ReorderCategoriesDto,
  ): Promise<CategoriesResponseDto> {
    return this.categories.reorder(userId, dto);
  }

  @Patch(':id')
  @ApiOperation({
    summary: '카테고리 수정',
    description: '보낸 필드(name, color)만 바꿉니다. type은 바꿀 수 없습니다(보내면 400).',
  })
  @ApiParam(ID_PARAM)
  @ApiOkResponse({ type: CategoryResponseDto })
  @ApiBadRequestResponse({ description: 'id가 UUID가 아님, 형식 오류, type을 보냄' })
  @ApiNotFoundResponse({ description: '없거나 다른 사용자의 카테고리' })
  @ApiConflictResponse({ description: '같은 유형에 같은 이름이 있음' })
  update(
    @CurrentUser('id') userId: string,
    @Param('id', ParseIdPipe) id: string,
    @Body() dto: UpdateCategoryDto,
  ): Promise<CategoryResponseDto> {
    return this.categories.update(userId, id, dto);
  }

  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({
    summary: '카테고리 삭제',
    description:
      '그 유형의 마지막 카테고리는 지울 수 없습니다. 이 카테고리를 쓰는 거래·반복·할부가 있으면 ' +
      'replacementCategoryId(같은 유형의 다른 내 카테고리)가 필요하고, 한 트랜잭션 안에서 모두 그 카테고리로 옮긴 뒤 지웁니다.',
  })
  @ApiParam(ID_PARAM)
  @ApiNoContentResponse()
  @ApiBadRequestResponse({
    description:
      'id가 UUID가 아님, 마지막 카테고리, 쓰는 항목이 있는데 replacementCategoryId 없음, 대체 카테고리가 잘못됨',
  })
  @ApiNotFoundResponse({ description: '없거나 다른 사용자의 카테고리' })
  @ApiConflictResponse({
    description: '지우는 동안 이 카테고리를 쓰는 항목이 새로 생김 (다시 시도)',
  })
  remove(
    @CurrentUser('id') userId: string,
    @Param('id', ParseIdPipe) id: string,
    @Query() query: DeleteCategoryQueryDto,
  ): Promise<void> {
    return this.categories.remove(userId, id, query.replacementCategoryId);
  }
}
