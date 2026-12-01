import { Controller, Get, Param, Query } from '@nestjs/common';
import { createZodDto, ZodSerializerDto } from 'nestjs-zod';
import { Product, ProductListQuery, ProductPage, SuggestQuery, SuggestResponse } from '@shopstream/contracts';
import { ProductsService } from './products.service';

class ProductListQueryDto extends createZodDto(ProductListQuery) {}
class ProductPageDto extends createZodDto(ProductPage) {}
class ProductDto extends createZodDto(Product) {}
class SuggestQueryDto extends createZodDto(SuggestQuery) {}
class SuggestResponseDto extends createZodDto(SuggestResponse) {}

@Controller('products')
export class ProductsController {
  constructor(private readonly products: ProductsService) {}

  @Get()
  @ZodSerializerDto(ProductPageDto)
  list(@Query() query: ProductListQueryDto): Promise<ProductPage> {
    return this.products.list(query);
  }

  @Get('suggest')
  @ZodSerializerDto(SuggestResponseDto)
  suggest(@Query() query: SuggestQueryDto): Promise<SuggestResponse> {
    return this.products.suggest(query.q);
  }

  @Get(':id')
  @ZodSerializerDto(ProductDto)
  get(@Param('id') id: string): Promise<Product> {
    return this.products.get(id);
  }
}
