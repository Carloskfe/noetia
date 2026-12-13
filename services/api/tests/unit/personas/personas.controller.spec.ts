/** PRIV-02: the administrator endpoints of the reader profile respect "Contribute to Noetia Insights". Synthetic ids only. */
import { ConflictException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { PersonasController } from '../../../src/personas/personas.controller';
import { InsightsOptOutError } from '../../../src/personas/persona-computer.service';

const admin = { user: { isAdmin: true } };
const member = { user: { isAdmin: false } };

function make(takesPart: boolean, stored: object | null = { userId: 'u-1' }) {
  const computer = {
    computeAll: jest.fn().mockResolvedValue(undefined),
    computeForUser: jest.fn(async () => { if (!takesPart) throw new InsightsOptOutError(); return { userId: 'u-1' }; }),
    takesPart: jest.fn().mockResolvedValue(takesPart),
  };
  const repo = { findOneBy: jest.fn().mockResolvedValue(stored) };
  return { controller: new PersonasController(computer as any, repo as any), computer, repo };
}

describe('PersonasController', () => {
  it('only an administrator may start or read anything', async () => {
    const { controller, computer, repo } = make(true);
    await expect(controller.recomputeAll(member)).rejects.toBeInstanceOf(ForbiddenException);
    await expect(controller.recomputeOne('u-1', member)).rejects.toBeInstanceOf(ForbiddenException);
    await expect(controller.getPersona('u-1', member)).rejects.toBeInstanceOf(ForbiddenException);
    expect(computer.computeAll).not.toHaveBeenCalled();
    expect(computer.computeForUser).not.toHaveBeenCalled();
    expect(repo.findOneBy).not.toHaveBeenCalled();
  });

  it('starts the full run, which applies the opt-out to each person', async () => {
    const { controller, computer } = make(true);
    expect(await controller.recomputeAll(admin)).toEqual({ message: 'Persona recompute started' });
    expect(computer.computeAll).toHaveBeenCalled();
  });

  it('recomputes one person who takes part', async () => {
    const { controller } = make(true);
    expect(await controller.recomputeOne('u-1', admin)).toEqual({ userId: 'u-1' });
  });

  it('an administrator cannot compute the profile of a person who opted out', async () => {
    const { controller } = make(false);
    await expect(controller.recomputeOne('u-1', admin)).rejects.toBeInstanceOf(ConflictException);
  });

  it('any other failure is passed on unchanged', async () => {
    const { controller, computer } = make(true);
    computer.computeForUser.mockRejectedValueOnce(new Error('db'));
    await expect(controller.recomputeOne('u-1', admin)).rejects.toThrow('db');
  });

  it('shows the stored profile of a person who takes part', async () => {
    const { controller } = make(true);
    expect(await controller.getPersona('u-1', admin)).toEqual({ userId: 'u-1' });
  });

  it('a profile left from before an opt-out is not shown', async () => {
    const { controller, repo } = make(false);
    await expect(controller.getPersona('u-1', admin)).rejects.toBeInstanceOf(NotFoundException);
    expect(repo.findOneBy).not.toHaveBeenCalled();
  });

  it('no profile computed yet: not found', async () => {
    const { controller } = make(true, null);
    await expect(controller.getPersona('u-1', admin)).rejects.toBeInstanceOf(NotFoundException);
  });
});
