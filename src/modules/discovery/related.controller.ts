import { Controller, Get, Param, Query } from '@nestjs/common';
import { RelatedQuery, RelatedResponse } from '@shopstream/contracts';
import { createZodDto, ZodSerializerDto } from 'nestjs-zod';
import { RelatedService } from './related.service';

class RelatedQueryDto extends createZodDto(RelatedQuery) {}
class RelatedResponseDto extends createZodDto(RelatedResponse) {}

@Controller('products')
export class RelatedController {
  constructor(private readonly related: RelatedService) {}

  @Get(':id/related')
  @ZodSerializerDto(RelatedResponseDto)
  relatedItems(@Param('id') id: string, @Query() query: RelatedQueryDto): Promise<RelatedResponse> {
    return this.related.forProduct(id, query);
  }
}
