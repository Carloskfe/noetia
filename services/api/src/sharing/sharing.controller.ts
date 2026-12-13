import {
  Body,
  Controller,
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
import { Fragment } from '../fragments/fragment.entity';
import { Book } from '../books/book.entity';
import { SharingService } from './sharing.service';
import { EventsService } from '../events/events.service';

@Controller()
export class SharingController {
  constructor(
    private readonly sharingService: SharingService,
    private readonly events: EventsService,
    @InjectRepository(Fragment)
    private readonly fragmentRepo: Repository<Fragment>,
    @InjectRepository(Book)
    private readonly bookRepo: Repository<Book>,
  ) {}

  @Post('fragments/:id/share')
  @UseGuards(JwtAuthGuard)
  async share(
    @Param('id') id: string,
    @Body('platform') platform: string,
    @Body('format') format: string | undefined,
    @Body('font') font: string | undefined,
    @Body('bgType') bgType: string | undefined,
    @Body('bgColors') bgColors: string[] | undefined,
    @Body('textColor') textColor: string | undefined,
    @Body('text') textOverride: string | undefined,
    @Body('citation') citation: string | undefined,
    @Body('textBold') textBold: boolean | undefined,
    @Body('textItalic') textItalic: boolean | undefined,
    @Body('gradientDir') gradientDir: string | undefined,
    @Body('bgImage') bgImage: string | undefined,
    @Body('bgFlip') bgFlip: boolean | undefined,
    @Body('bgFit') bgFit: string | undefined,
    @Body('textAlign') textAlign: string | undefined,
    @Body('textScale') textScale: number | undefined,
    @Request() req: { user: { id: string; allowInsights?: boolean } },
  ) {
    const fragment = await this.fragmentRepo.findOneBy({ id });
    if (!fragment) throw new NotFoundException();

    const book = await this.bookRepo.findOneBy({ id: fragment.bookId });
    if (!book) throw new NotFoundException();

    const { pageUrl, imageUrl } = await this.sharingService.generateShareUrl(
      fragment,
      book,
      platform,
      {
        format, font, bgType, bgColors, textColor, textOverride, citation,
        textBold, textItalic, gradientDir, bgImage, bgFlip, bgFit, textAlign, textScale,
      },
      req.user.id,
    );

    // PRIV-03 (PO-PRIV-01/04): the share itself is the reader's explicit act and always happens; the author-facing share count
    // and the profile event are optional audience analytics and leave out a person who does not take part in Noetia Insights.
    if (req.user.allowInsights === true) {
      book.shareCount = (book.shareCount ?? 0) + 1;
      await this.bookRepo.save(book);

      this.events.emit('fragment_shared', req.user.id, fragment.bookId, {
        fragmentId: fragment.id,
        platform,
        format: format ?? null,
        themes: fragment.themes ?? [],
      }).catch(() => {});
    }

    // `url` is the public invite page (Copy link); `imageUrl` is the raw PNG
    // (Download + social publish).
    return { url: pageUrl, imageUrl };
  }

  /** Public — the /s/<id> invite page fetches this (no auth). */
  @Get('shares/:id')
  getShare(@Param('id') id: string) {
    return this.sharingService.getPublicShare(id);
  }
}
