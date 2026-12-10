import { Global, Module } from '@nestjs/common';
import { PrismaService } from './prisma.service';

/** 어느 모듈에서든 PrismaService를 주입받을 수 있도록 전역으로 등록합니다. */
@Global()
@Module({
  providers: [PrismaService],
  exports: [PrismaService],
})
export class PrismaModule {}
