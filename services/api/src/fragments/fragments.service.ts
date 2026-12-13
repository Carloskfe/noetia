import {
  ForbiddenException,
  Injectable,
  UnprocessableEntityException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Fragment } from './fragment.entity';
import { CreateFragmentDto } from './dto/create-fragment.dto';
import { UpdateFragmentDto } from './dto/update-fragment.dto';
import { FragmentTaggerService } from './fragment-tagger.service';
import { EventsService } from '../events/events.service';

@Injectable()
export class FragmentsService {
  constructor(
    @InjectRepository(Fragment)
    private readonly repo: Repository<Fragment>,
    private readonly tagger: FragmentTaggerService,
    private readonly events: EventsService,
  ) {}

  /**
   * `insights`: the person takes part in Noetia Insights (users."allowInsights", read with the request). Theme tags and the
   * `fragment_created` event serve only the optional reader profile (PRIV-03, PO-PRIV-01/02: they are not shown to the reader),
   * so for a person who does not take part neither is produced. The fragment itself is the reader's own and is always saved.
   */
  async create(userId: string, dto: CreateFragmentDto, insights: boolean): Promise<Fragment> {
    const takesPart = insights === true;
    const themes = takesPart ? this.tagger.tag(dto.text) : [];
    const fragment = this.repo.create({
      userId,
      bookId: dto.bookId,
      text: dto.text,
      themes: themes.length > 0 ? themes : null,
    });
    const saved = await this.repo.save(fragment);
    if (!takesPart) return saved;
    this.events.emit('fragment_created', userId, dto.bookId, {
      fragmentId: saved.id,
      themes,
      textLength: dto.text.length,
    }).catch(() => {});
    return saved;
  }

  findByUserAndBook(userId: string, bookId: string): Promise<Fragment[]> {
    return this.repo.find({
      where: { userId, bookId },
      order: { createdAt: 'ASC' },
    });
  }

  findOne(id: string): Promise<Fragment | null> {
    return this.repo.findOneBy({ id });
  }

  async update(id: string, userId: string, dto: UpdateFragmentDto): Promise<Fragment> {
    const fragment = await this.repo.findOneBy({ id });
    if (!fragment || fragment.userId !== userId) throw new ForbiddenException();
    Object.assign(fragment, dto);
    return this.repo.save(fragment);
  }

  async remove(id: string, userId: string): Promise<void> {
    const fragment = await this.repo.findOneBy({ id });
    if (!fragment || fragment.userId !== userId) throw new ForbiddenException();
    await this.repo.remove(fragment);
  }

  async combine(userId: string, fragmentIds: string[]): Promise<Fragment> {
    if (!fragmentIds || fragmentIds.length < 2) {
      throw new UnprocessableEntityException('At least two fragment IDs are required');
    }

    const fragments = await Promise.all(fragmentIds.map((id) => this.repo.findOneBy({ id })));

    for (const f of fragments) {
      if (!f || f.userId !== userId) throw new ForbiddenException();
    }

    const validFragments = fragments as Fragment[];
    const bookIds = new Set(validFragments.map((f) => f.bookId));
    if (bookIds.size > 1) {
      throw new UnprocessableEntityException('All fragments must belong to the same book');
    }

    const combined = this.repo.create({
      userId,
      bookId: validFragments[0].bookId,
      text: validFragments.map((f) => f.text).join(' … '),
    });

    const saved = await this.repo.save(combined);
    await this.repo.remove(validFragments);
    return saved;
  }
}
