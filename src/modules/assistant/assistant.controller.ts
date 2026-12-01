import { Controller, Get, HttpCode, Param, Post, Body } from '@nestjs/common';
import { ChatHistory, ChatRequest, ChatResponse } from '@shopstream/contracts';
import { Throttle } from '@nestjs/throttler';
import { createZodDto, ZodSerializerDto } from 'nestjs-zod';
import { z } from 'zod';
import { NotFoundError } from '../../common/errors/domain-error';
import { AssistantOrchestrator } from './assistant.orchestrator';

class ChatRequestDto extends createZodDto(ChatRequest) {}
class ChatResponseDto extends createZodDto(ChatResponse) {}
class ChatHistoryDto extends createZodDto(ChatHistory) {}

@Controller('assistant')
export class AssistantController {
  constructor(private readonly orchestrator: AssistantOrchestrator) {}

  @Post('chat')
  @HttpCode(200)
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @ZodSerializerDto(ChatResponseDto)
  chat(@Body() body: ChatRequestDto): Promise<ChatResponse> {
    return this.orchestrator.chat(body);
  }

  @Get('sessions/:id')
  @ZodSerializerDto(ChatHistoryDto)
  history(@Param('id') id: string): Promise<ChatHistory> {
    if (!z.string().uuid().safeParse(id).success) {
      throw new NotFoundError('SESSION_NOT_FOUND', 'That chat session does not exist.');
    }
    return this.orchestrator.history(id);
  }
}
