import { Body, Controller, HttpCode, Post } from '@nestjs/common';
import { CompareResponse, SemanticSearchRequest, SemanticSearchResponse } from '@shopstream/contracts';
import { createZodDto, ZodSerializerDto } from 'nestjs-zod';
import { SearchService } from './search.service';

class SemanticSearchRequestDto extends createZodDto(SemanticSearchRequest) {}
class SemanticSearchResponseDto extends createZodDto(SemanticSearchResponse) {}
class CompareResponseDto extends createZodDto(CompareResponse) {}

@Controller('search')
export class SearchController {
  constructor(private readonly search: SearchService) {}

  @Post('semantic')
  @HttpCode(200)
  @ZodSerializerDto(SemanticSearchResponseDto)
  semantic(@Body() body: SemanticSearchRequestDto): Promise<SemanticSearchResponse> {
    return this.search.search(body);
  }

  @Post('compare')
  @HttpCode(200)
  @ZodSerializerDto(CompareResponseDto)
  compare(@Body() body: SemanticSearchRequestDto): Promise<CompareResponse> {
    return this.search.compare(body);
  }
}
