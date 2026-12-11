import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import {
  InsightsOptOutError,
  PersonaComputerService,
  PersonaInput,
} from '../../../src/personas/persona-computer.service';
import { UserPersona } from '../../../src/personas/user-persona.entity';

const mockPersonaRepo = { create: jest.fn(), findOneBy: jest.fn() };

const mockManager = { query: jest.fn() };
const mockDs = { query: jest.fn(), transaction: jest.fn(async (fn: (m: typeof mockManager) => unknown) => fn(mockManager)) };

/** Build a complete PersonaInput with sensible defaults */
function input(overrides: Partial<PersonaInput> = {}): PersonaInput {
  return {
    totalFragments: 5,
    socialAmplification: 0,
    avgFragmentsPerBook: 2,
    clubDiscussions: 0,
    activeDays: 15,
    weekendDays: 4,
    avgMinutes: 25,
    ...overrides,
  };
}

describe('PersonaComputerService — static decision trees', () => {
  // ── computeArchetype ──────────────────────────────────────────────────────

  describe('computeArchetype', () => {
    it('returns social_sharer when amplification > 0.3', () => {
      expect(
        PersonaComputerService.computeArchetype(input({ socialAmplification: 0.5 })),
      ).toBe('social_sharer');
    });

    it('returns community when club discussions >= 5', () => {
      expect(
        PersonaComputerService.computeArchetype(input({ clubDiscussions: 6 })),
      ).toBe('community');
    });

    it('social_sharer takes precedence over community', () => {
      expect(
        PersonaComputerService.computeArchetype(
          input({ socialAmplification: 0.5, clubDiscussions: 10 }),
        ),
      ).toBe('social_sharer');
    });

    it('returns deep_reader when fragments >= 10 and avg per book >= 3', () => {
      expect(
        PersonaComputerService.computeArchetype(
          input({ totalFragments: 12, avgFragmentsPerBook: 4 }),
        ),
      ).toBe('deep_reader');
    });

    it('returns browser when fewer than 3 fragments', () => {
      expect(
        PersonaComputerService.computeArchetype(input({ totalFragments: 2 })),
      ).toBe('browser');
    });

    it('returns reader as default for moderate engagement', () => {
      expect(
        PersonaComputerService.computeArchetype(
          input({ totalFragments: 5, avgFragmentsPerBook: 2, socialAmplification: 0.1 }),
        ),
      ).toBe('reader');
    });

    it('browser threshold is strictly less than 3', () => {
      expect(
        PersonaComputerService.computeArchetype(input({ totalFragments: 3 })),
      ).not.toBe('browser');
    });
  });

  // ── computeCadence ────────────────────────────────────────────────────────

  describe('computeCadence', () => {
    it('returns irregular when activeDays is 0', () => {
      expect(PersonaComputerService.computeCadence(0, 0, 0)).toBe('irregular');
    });

    it('returns daily when activeDays >= 40', () => {
      expect(PersonaComputerService.computeCadence(42, 8, 30)).toBe('daily');
    });

    it('returns weekend when weekendDays / activeDays >= 0.6', () => {
      expect(PersonaComputerService.computeCadence(10, 7, 30)).toBe('weekend');
    });

    it('returns binge when <= 10 active days and avgMinutes >= 45', () => {
      expect(PersonaComputerService.computeCadence(8, 2, 60)).toBe('binge');
    });

    it('daily takes precedence over weekend ratio', () => {
      // 40 active days, all on weekends (impossible but tests priority)
      expect(PersonaComputerService.computeCadence(40, 40, 30)).toBe('daily');
    });

    it('returns irregular for scattered moderate usage', () => {
      expect(PersonaComputerService.computeCadence(12, 3, 25)).toBe('irregular');
    });
  });

  // ── computeCompletionRate ─────────────────────────────────────────────────

  describe('computeCompletionRate', () => {
    it('returns null when no progress rows', () => {
      expect(PersonaComputerService.computeCompletionRate([])).toBeNull();
    });

    it('returns 1 when all books read past 80%', () => {
      const rows = [
        { phrase_index: 90, total_phrases: 100 },
        { phrase_index: 85, total_phrases: 100 },
      ];
      expect(PersonaComputerService.computeCompletionRate(rows)).toBe(1);
    });

    it('returns 0 when no books past 80%', () => {
      const rows = [{ phrase_index: 50, total_phrases: 100 }];
      expect(PersonaComputerService.computeCompletionRate(rows)).toBe(0);
    });

    it('returns 0.5 when half the books are completed', () => {
      const rows = [
        { phrase_index: 85, total_phrases: 100 },
        { phrase_index: 30, total_phrases: 100 },
      ];
      expect(PersonaComputerService.computeCompletionRate(rows)).toBe(0.5);
    });

    it('handles books with 0 total phrases gracefully', () => {
      const rows = [{ phrase_index: 0, total_phrases: 0 }];
      expect(PersonaComputerService.computeCompletionRate(rows)).toBe(0);
    });

    it('counts 80% threshold as completed', () => {
      const rows = [{ phrase_index: 80, total_phrases: 100 }];
      expect(PersonaComputerService.computeCompletionRate(rows)).toBe(1);
    });
  });
});

// ── computeForUser integration ──────────────────────────────────────────────

describe('PersonaComputerService — computeForUser', () => {
  let service: PersonaComputerService;

  beforeEach(async () => {
    jest.resetAllMocks();
    mockDs.transaction.mockImplementation(async (fn: (m: typeof mockManager) => unknown) => fn(mockManager));
    // still taking part when the profile is written, and the write
    mockManager.query.mockResolvedValueOnce([{ '?column?': 1 }]).mockResolvedValueOnce(undefined);

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        PersonaComputerService,
        { provide: DataSource, useValue: mockDs },
        { provide: getRepositoryToken(UserPersona), useValue: mockPersonaRepo },
      ],
    }).compile();

    service = module.get(PersonaComputerService);

    mockPersonaRepo.create.mockImplementation((v) => v);
  });

  function setupDefaultQueryResponses() {
    mockDs.query
      // takes part in Noetia Insights
      .mockResolvedValueOnce([{ allowed: true }])
      // dominant themes
      .mockResolvedValueOnce([{ theme: 'amor', cnt: '5' }, { theme: 'muerte', cnt: '2' }])
      // social amplification
      .mockResolvedValueOnce([{ shares: '2', creates: '10' }])
      // preferred platforms
      .mockResolvedValueOnce([{ platform: 'instagram', cnt: '2' }])
      // reading stats
      .mockResolvedValueOnce([{ active_days: '20', weekend_days: '6', avg_minutes: '30' }])
      // progress rows
      .mockResolvedValueOnce([{ phrase_index: 90, total_phrases: 100 }])
      // top genres
      .mockResolvedValueOnce([{ category: 'classic', fragment_count: '5' }])
      // club discussions
      .mockResolvedValueOnce([{ cnt: '1' }])
      // fragment stats
      .mockResolvedValueOnce([{ total: '12', avg_per_book: '4' }]);
  }

  it('computes all fields from aggregated query results', async () => {
    setupDefaultQueryResponses();

    const persona = await service.computeForUser('user-1');

    expect(persona.dominantThemes).toEqual(['amor', 'muerte']);
    expect(persona.socialAmplification).toBeCloseTo(0.2);
    expect(persona.preferredPlatforms).toEqual(['instagram']);
    expect(persona.engagementArchetype).toBe('deep_reader');
    expect(persona.readingCadence).toBe('irregular');
    expect(persona.completionRate).toBe(1);
    expect(persona.topGenres).toEqual(['classic']);
    expect(persona.avgSessionMinutes).toBe(30);
  });

  it('sets socialAmplification to 0 when no fragment_created events', async () => {
    mockDs.query
      .mockResolvedValueOnce([{ allowed: true }])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([{ shares: '0', creates: '0' }])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([{ active_days: '5', weekend_days: '1', avg_minutes: '20' }])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([{ cnt: '0' }])
      .mockResolvedValueOnce([{ total: '1', avg_per_book: '1' }]);

    const persona = await service.computeForUser('user-2');
    expect(persona.socialAmplification).toBe(0);
  });

  it('sets avgSessionMinutes to null when user has no reading stats', async () => {
    mockDs.query
      .mockResolvedValueOnce([{ allowed: true }])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([{ shares: '0', creates: '0' }])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([{ active_days: '0', weekend_days: '0', avg_minutes: '0' }])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([{ cnt: '0' }])
      .mockResolvedValueOnce([{ total: '0', avg_per_book: '0' }]);

    const persona = await service.computeForUser('user-3');
    expect(persona.avgSessionMinutes).toBeNull();
  });

  it('executes the upsert SQL with the correct userId', async () => {
    setupDefaultQueryResponses();

    await service.computeForUser('user-99');

    // The upsert is the second query of the write transaction, after the check that the person still takes part
    const upsertCall = mockManager.query.mock.calls[1];
    expect(upsertCall[0]).toContain('INSERT INTO user_personas');
    expect(upsertCall[1][0]).toBe('user-99');
  });
});

describe('PersonaComputerService — Noetia Insights opt-out (PRIV-02)', () => {
  let service: PersonaComputerService;
  /** Synthetic people: whether each takes part. A missing id is nobody. */
  let people: Record<string, unknown>;
  let reads: string[];

  beforeEach(async () => {
    jest.resetAllMocks();
    people = { 'in-1': true, 'out-1': false, 'odd-1': 'yes' };
    reads = [];
    mockDs.query.mockImplementation(async (sql: string, params: unknown[] = []) => {
      if (sql.includes('"allowInsights" AS allowed')) return params[0] as string in people ? [{ allowed: people[params[0] as string] }] : [];
      if (sql.includes('SELECT DISTINCT t.user_id')) return Object.keys(people).map((user_id) => ({ user_id }));
      reads.push(sql.trim().split(/\s+/).slice(0, 4).join(' '));
      if (sql.includes('shares')) return [{ shares: '0', creates: '0' }];
      if (sql.includes('active_days')) return [{ active_days: '0', weekend_days: '0', avg_minutes: '0' }];
      if (sql.includes('club_discussions')) return [{ cnt: '0' }];
      if (sql.includes('avg_per_book')) return [{ total: '0', avg_per_book: '0' }];
      return [];
    });
    mockDs.transaction.mockImplementation(async (fn: (m: typeof mockManager) => unknown) => fn(mockManager));
    mockManager.query.mockImplementation(async (sql: string, params: unknown[]) =>
      sql.includes('FOR SHARE') ? (people[params[0] as string] === true ? [{ '?column?': 1 }] : []) : undefined);
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        PersonaComputerService,
        { provide: DataSource, useValue: mockDs },
        { provide: getRepositoryToken(UserPersona), useValue: mockPersonaRepo },
      ],
    }).compile();
    service = module.get(PersonaComputerService);
    mockPersonaRepo.create.mockImplementation((v) => v);
  });

  const writes = () => mockManager.query.mock.calls.filter(([sql]) => String(sql).includes('INSERT INTO user_personas'));

  it('stored opt-in: the profile is computed and written', async () => {
    await service.computeForUser('in-1');
    expect(writes()).toHaveLength(1);
    expect(reads.length).toBeGreaterThan(0);
  });

  it('stored opt-out: nothing of the person is read, and nothing written', async () => {
    await expect(service.computeForUser('out-1')).rejects.toBeInstanceOf(InsightsOptOutError);
    expect(reads).toEqual([]);
    expect(mockDs.transaction).not.toHaveBeenCalled();
  });

  it.each([['nobody with that id', 'gone-1'], ['a value that is not true', 'odd-1']])('%s counts as not taking part', async (_n, id) => {
    await expect(service.computeForUser(id)).rejects.toBeInstanceOf(InsightsOptOutError);
    expect(writes()).toEqual([]);
  });

  it('switched off while the profile was being computed: nothing is written', async () => {
    mockDs.query.mockImplementationOnce(async () => [{ allowed: true }]); // took part when it started
    people['in-1'] = false; // and no longer does at the write
    await expect(service.computeForUser('in-1')).rejects.toBeInstanceOf(InsightsOptOutError);
    expect(writes()).toEqual([]);
  });

  it('the write holds the person’s row, so that a switch-off being saved waits for it, and then deletes it', async () => {
    await service.computeForUser('in-1');
    const [lock] = mockManager.query.mock.calls[0];
    expect(lock).toMatch(/FROM users WHERE id = \$1 AND "allowInsights" = TRUE FOR SHARE/);
    expect(mockManager.query.mock.calls[1][0]).toContain('INSERT INTO user_personas');
  });

  it('the nightly run skips whoever does not take part, without counting it as a failure, and writes only for who does', async () => {
    const error = jest.spyOn((service as any).logger, 'error').mockImplementation(() => undefined);
    await service.computeAll();
    expect(writes().map(([, p]) => p[0])).toEqual(['in-1']);
    expect(error).not.toHaveBeenCalled();
  });

  it('takesPart: yes only for a stored true', async () => {
    expect(await service.takesPart('in-1')).toBe(true);
    expect(await service.takesPart('out-1')).toBe(false);
    expect(await service.takesPart('gone-1')).toBe(false);
    expect(await service.takesPart('odd-1')).toBe(false);
  });
});
