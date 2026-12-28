import { Controller, Get } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { type Me, meSchema } from '@nearby/contracts';
import { ApiContract } from '../../common/http/contract.js';
import { type Auth, CurrentAuth } from '../auth/auth.guard.js';

@ApiTags('me')
@Controller('me')
export class MeController {
  @Get()
  @ApiContract({ summary: 'My account', access: 'signed-in', response: meSchema })
  get(@CurrentAuth() auth: Auth): Me {
    return { id: auth.userId, status: auth.status };
  }
}
