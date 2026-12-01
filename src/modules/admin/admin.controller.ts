import { Body, Controller, HttpCode, Post, UseGuards } from '@nestjs/common';
import {
  AdminReindexRequest,
  type ComplementGenerateResult,
  type ReindexResult,
} from '@shopstream/contracts';
import { createZodDto } from 'nestjs-zod';
import { AdminService } from './admin.service';
import { AdminTokenGuard } from './admin-token.guard';

class AdminReindexDto extends createZodDto(AdminReindexRequest) {}

@Controller('admin')
@UseGuards(AdminTokenGuard)
export class AdminController {
  constructor(private readonly admin: AdminService) {}

  @Post('reindex')
  @HttpCode(200)
  reindex(@Body() body: AdminReindexDto): Promise<ReindexResult> {
    return this.admin.reindex(body.full === true);
  }

  @Post('complements/generate')
  @HttpCode(202)
  generateComplements(): Promise<ComplementGenerateResult> {
    return this.admin.generateComplements();
  }
}
