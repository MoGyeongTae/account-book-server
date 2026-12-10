import { Controller, Get, UseGuards } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { TransactionCategory } from '@prisma/client';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { CATEGORY_LABELS, EXPENSE_CATEGORIES, INCOME_CATEGORIES } from './categories.constants';
import { CategoriesResponseDto, CategoryDto } from './dto/categories-response.dto';

function toDtos(codes: readonly TransactionCategory[]): CategoryDto[] {
  return codes.map((code) => ({ code, label: CATEGORY_LABELS[code] }));
}

const CATEGORIES_RESPONSE: CategoriesResponseDto = {
  income: toDtos(INCOME_CATEGORIES),
  expense: toDtos(EXPENSE_CATEGORIES),
};

@ApiTags('categories')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('categories')
export class CategoriesController {
  @Get()
  @ApiOperation({ summary: '수입/지출 카테고리 코드와 한국어 라벨' })
  @ApiOkResponse({ type: CategoriesResponseDto })
  @ApiUnauthorizedResponse({ description: 'access 토큰 없음/만료/위조' })
  list(): CategoriesResponseDto {
    return CATEGORIES_RESPONSE;
  }
}
