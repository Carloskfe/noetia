/**
 * PRIV-01, section 6: what do the stored preferences really do? The real migrations, the real users service, the real
 * profile job and the real controller, on an empty throw-away database with made-up people. See run-enforcement.sh.
 */
import 'reflect-metadata';
import { AppDataSource } from '../../../../services/api/src/data-source';
import { PersonaComputerService } from '../../../../services/api/src/personas/persona-computer.service';
import { PersonasController } from '../../../../services/api/src/personas/personas.controller';
import { UserPersona } from '../../../../services/api/src/personas/user-persona.entity';
import { User } from '../../../../services/api/src/users/user.entity';
import { UsersController } from '../../../../services/api/src/users/users.controller';
import { UsersService } from '../../../../services/api/src/users/users.service';

const say = (what: string, got: unknown) => console.log(`${what}: ${typeof got === 'string' ? got : JSON.stringify(got)}`);
const attempt = async (run: () => Promise<unknown>) => { try { return { ok: true, result: await run() }; } catch (e: any) { return { ok: false, error: e.message }; } };

(async () => {
  const ds = await AppDataSource.initialize();
  say('migrations applied to the empty database', (await ds.runMigrations()).length);
  const users = ds.getRepository(User);
  const [yes, no] = await users.save(['yes', 'no'].map((n) => users.create({ email: `${n}@example.invalid`, name: `Invented ${n}`, passwordHash: 'x' } as any))) as unknown as User[];
  const service = new UsersService(users, ds, {} as any);
  const controller = new UsersController(service);

  // 1. stored?
  const answer: any = await controller.updateMe({ user: { id: no.id } } as any, { allowInsights: false } as any);
  say('1. PATCH answers with the stored value', { allowInsights: answer.allowInsights, id: answer.id === no.id });
  say('1. read again', { no: (await service.findById(no.id))!.allowInsights, yes: (await service.findById(yes.id))!.allowInsights });

  // 2. columns the job uses
  const columns = async (t: string) => (await ds.query(`SELECT column_name FROM information_schema.columns WHERE table_name = $1`, [t])).map((c: any) => c.column_name);
  say('2. users column for the preference', (await columns('users')).filter((c: string) => /insights/i.test(c)));
  for (const t of ['fragments', 'reading_stats', 'events', 'reading_progress']) say(`2. ${t}: column for the person`, (await columns(t)).filter((c: string) => /user/i.test(c)));

  // 3. the nightly job, as it is
  for (const u of [yes, no]) await ds.query(`INSERT INTO events ("event_type","user_id","payload") VALUES ('fragment_created', $1, '{}')`, [u.id]).catch((e: any) => say('3. event', e.message));
  const personas = ds.getRepository(UserPersona);
  const computer = new PersonaComputerService(ds, personas);
  say('3. nightly job', await attempt(() => computer.computeAll()));

  say('3. its filter for the preference, alone', await attempt(() => ds.query('SELECT u.id FROM users u WHERE u.allow_insights = TRUE')));

  // 4. one person, on request of an administrator, although they opted out
  const admin = new PersonasController(computer, personas);
  const one = await attempt(() => admin.recomputeOne(no.id, { user: { isAdmin: true } }));
  say('4. recompute for the person who opted out', one.ok ? 'done, without looking at the preference' : one);

  // 5. a profile that exists when somebody opts out
  await ds.query(`INSERT INTO user_personas (user_id, dominant_themes, computed_at) VALUES ($1, '["invented"]', NOW()) ON CONFLICT DO NOTHING`, [yes.id]).catch((e: any) => say('5. insert', e.message));
  const count = async () => Number((await ds.query(`SELECT count(*) FROM user_personas WHERE user_id = $1`, [yes.id]))[0].count);
  const before = await count();
  await controller.updateMe({ user: { id: yes.id } } as any, { allowInsights: false } as any);
  say('5. stored profiles of a person, before and after opting out', [before, await count()]);
  const read = await attempt(() => admin.getPersona(yes.id, { user: { isAdmin: true } }));
  say('5. an administrator asks for it', read.ok ? 'gets it' : read);
  await ds.destroy();
})().catch((e) => { console.error('STOPPED', e.message); process.exit(1); });
