import {
  ConflictException,
  Controller,
  ForbiddenException,
  Get,
  NotFoundException,
  Param,
  Post,
  Request,
  UseGuards,
} from '@nestjs/common';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { UserPersona } from './user-persona.entity';
import { InsightsOptOutError, PersonaComputerService } from './persona-computer.service';

@Controller('admin/personas')
@UseGuards(JwtAuthGuard)
export class PersonasController {
  constructor(
    private readonly computer: PersonaComputerService,
    @InjectRepository(UserPersona)
    private readonly personaRepo: Repository<UserPersona>,
  ) {}

  /** Trigger a full recompute for all active users. Admin only. */
  @Post('recompute')
  async recomputeAll(@Request() req: { user: { isAdmin: boolean } }) {
    if (!req.user.isAdmin) throw new ForbiddenException();
    void this.computer.computeAll().catch(() => {});
    return { message: 'Persona recompute started' };
  }

  /** Trigger recompute for a single user. Admin only. */
  @Post(':userId/recompute')
  async recomputeOne(
    @Param('userId') userId: string,
    @Request() req: { user: { isAdmin: boolean } },
  ) {
    if (!req.user.isAdmin) throw new ForbiddenException();
    // An administrator cannot override an opt-out (PRIV-02): there is no such authorisation.
    try {
      return await this.computer.computeForUser(userId);
    } catch (err: unknown) {
      if (err instanceof InsightsOptOutError) throw new ConflictException('This person does not take part in Noetia Insights');
      throw err;
    }
  }

  /** Fetch the current persona for a user. Admin only. */
  @Get(':userId')
  async getPersona(
    @Param('userId') userId: string,
    @Request() req: { user: { isAdmin: boolean } },
  ) {
    if (!req.user.isAdmin) throw new ForbiddenException();
    // The profile of a person who switched Insights off is deleted (privacy policy §5); one left from before is not shown either.
    const persona = (await this.computer.takesPart(userId)) ? await this.personaRepo.findOneBy({ userId }) : null;
    if (!persona) throw new NotFoundException(`No persona computed yet for user ${userId}`);
    return persona;
  }
}
