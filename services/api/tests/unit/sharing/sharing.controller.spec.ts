import { Test, TestingModule } from '@nestjs/testing';
import { NotFoundException } from '@nestjs/common';
import { getRepositoryToken } from '@nestjs/typeorm';
import { SharingController } from '../../../src/sharing/sharing.controller';
import { SharingService } from '../../../src/sharing/sharing.service';
import { EventsService } from '../../../src/events/events.service';
import { Fragment } from '../../../src/fragments/fragment.entity';
import { Book } from '../../../src/books/book.entity';
import { JwtAuthGuard } from '../../../src/auth/jwt-auth.guard';

const mockSharingService = {
  generateShareUrl: jest.fn(),
  getPublicShare: jest.fn(),
};

const shareResult = (pageUrl: string, imageUrl = 'https://cdn.example.com/img.png') => ({ pageUrl, imageUrl });

const mockEventsService = {
  emit: jest.fn().mockResolvedValue(undefined),
};

const mockFragmentRepo = {
  findOneBy: jest.fn(),
};

const mockBookRepo = {
  findOneBy: jest.fn(),
  save: jest.fn(),
};

const mockUser = { id: 'user-1', allowInsights: true };
const optedOutUser = { id: 'user-2', allowInsights: false };
const mockFragment = { id: 'frag-1', bookId: 'book-1', text: 'A great quote', themes: ['amor'] } as Fragment;
const mockBook = { id: 'book-1', title: 'My Book', author: 'An Author', shareCount: 0 } as Book;

describe('SharingController', () => {
  let controller: SharingController;

  beforeEach(async () => {
    jest.clearAllMocks();
    mockEventsService.emit.mockResolvedValue(undefined);

    const module: TestingModule = await Test.createTestingModule({
      controllers: [SharingController],
      providers: [
        { provide: SharingService, useValue: mockSharingService },
        { provide: EventsService, useValue: mockEventsService },
        { provide: getRepositoryToken(Fragment), useValue: mockFragmentRepo },
        { provide: getRepositoryToken(Book), useValue: mockBookRepo },
      ],
    })
      .overrideGuard(JwtAuthGuard)
      .useValue({ canActivate: () => true })
      .compile();

    controller = module.get<SharingController>(SharingController);
    jest.clearAllMocks();
  });

  describe('POST /fragments/:id/share', () => {
    it('returns the invite page URL as `url` plus the raw imageUrl', async () => {
      mockFragmentRepo.findOneBy.mockResolvedValue(mockFragment);
      mockBookRepo.findOneBy.mockResolvedValue({ ...mockBook });
      mockSharingService.generateShareUrl.mockResolvedValue(
        shareResult('https://noetia.app/s/abc1234567', 'https://cdn.example.com/image.png'),
      );
      mockBookRepo.save.mockResolvedValue(undefined);

      const result = await controller.share('frag-1', 'linkedin', undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, { user: mockUser });

      expect(result).toEqual({ url: 'https://noetia.app/s/abc1234567', imageUrl: 'https://cdn.example.com/image.png' });
    });

    it('increments shareCount on the book after generating the URL', async () => {
      const book = { ...mockBook, shareCount: 4 };
      mockFragmentRepo.findOneBy.mockResolvedValue(mockFragment);
      mockBookRepo.findOneBy.mockResolvedValue(book);
      mockSharingService.generateShareUrl.mockResolvedValue(shareResult('https://noetia.app/s/slugimg', 'https://cdn.example.com/img.png'));
      mockBookRepo.save.mockResolvedValue(undefined);

      await controller.share('frag-1', 'instagram', undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, { user: mockUser });

      expect(mockBookRepo.save).toHaveBeenCalledWith(expect.objectContaining({ shareCount: 5 }));
    });

    it('treats null shareCount as 0 before incrementing', async () => {
      const book = { ...mockBook, shareCount: null as any };
      mockFragmentRepo.findOneBy.mockResolvedValue(mockFragment);
      mockBookRepo.findOneBy.mockResolvedValue(book);
      mockSharingService.generateShareUrl.mockResolvedValue(shareResult('https://noetia.app/s/slugimg', 'https://cdn.example.com/img.png'));
      mockBookRepo.save.mockResolvedValue(undefined);

      await controller.share('frag-1', 'whatsapp', undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, { user: mockUser });

      expect(mockBookRepo.save).toHaveBeenCalledWith(expect.objectContaining({ shareCount: 1 }));
    });

    it('throws NotFoundException when fragment does not exist', async () => {
      mockFragmentRepo.findOneBy.mockResolvedValue(null);

      await expect(
        controller.share('bad-id', 'linkedin', undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, { user: mockUser }),
      ).rejects.toThrow(NotFoundException);
      expect(mockSharingService.generateShareUrl).not.toHaveBeenCalled();
    });

    it('throws NotFoundException when book for fragment does not exist', async () => {
      mockFragmentRepo.findOneBy.mockResolvedValue(mockFragment);
      mockBookRepo.findOneBy.mockResolvedValue(null);

      await expect(
        controller.share('frag-1', 'linkedin', undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, { user: mockUser }),
      ).rejects.toThrow(NotFoundException);
      expect(mockSharingService.generateShareUrl).not.toHaveBeenCalled();
    });

    it('passes styling options to the sharing service', async () => {
      mockFragmentRepo.findOneBy.mockResolvedValue(mockFragment);
      mockBookRepo.findOneBy.mockResolvedValue({ ...mockBook });
      mockSharingService.generateShareUrl.mockResolvedValue(shareResult('https://noetia.app/s/slugstyled', 'https://cdn.example.com/styled.png'));
      mockBookRepo.save.mockResolvedValue(undefined);

      await controller.share('frag-1', 'linkedin', 'square', 'serif', 'gradient', ['#fff', '#000'], '#333', undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, { user: mockUser });

      expect(mockSharingService.generateShareUrl).toHaveBeenCalledWith(
        mockFragment,
        expect.objectContaining({ id: 'book-1' }),
        'linkedin',
        expect.objectContaining({ format: 'square', font: 'serif', bgType: 'gradient', bgColors: ['#fff', '#000'], textColor: '#333' }),
        'user-1',
      );
    });

    it('forwards bgImage, bgFlip, bgFit and textScale to the sharing service', async () => {
      mockFragmentRepo.findOneBy.mockResolvedValue(mockFragment);
      mockBookRepo.findOneBy.mockResolvedValue({ ...mockBook });
      mockSharingService.generateShareUrl.mockResolvedValue(shareResult('https://noetia.app/s/slugflipped', 'https://cdn.example.com/flipped.png'));
      mockBookRepo.save.mockResolvedValue(undefined);

      await controller.share(
        'frag-1', 'instagram', 'post', 'playfair', 'image', ['#000'], undefined,
        undefined, undefined, undefined, undefined, undefined,
        'data:image/png;base64,AAAA', true, 'contain', undefined, 1.3, { user: mockUser },
      );

      expect(mockSharingService.generateShareUrl).toHaveBeenCalledWith(
        mockFragment,
        expect.objectContaining({ id: 'book-1' }),
        'instagram',
        expect.objectContaining({
          bgImage: 'data:image/png;base64,AAAA', bgFlip: true, bgFit: 'contain', textScale: 1.3,
        }),
        'user-1',
      );
    });
  });

  describe('POST /fragments/:id/share for a person who does not take part in Noetia Insights (PRIV-03)', () => {
    const share = (user: { id: string; allowInsights?: unknown }) =>
      controller.share('frag-1', 'linkedin', undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, { user: user as { id: string; allowInsights?: boolean } });

    beforeEach(() => {
      mockFragmentRepo.findOneBy.mockResolvedValue(mockFragment);
      mockBookRepo.findOneBy.mockResolvedValue({ ...mockBook, shareCount: 4 });
      mockSharingService.generateShareUrl.mockResolvedValue(shareResult('https://noetia.app/s/optout1234', 'https://cdn.example.com/o.png'));
      mockBookRepo.save.mockResolvedValue(undefined);
    });

    it('still shares: the invite page and the image are returned', async () => {
      const result = await share(optedOutUser);
      expect(mockSharingService.generateShareUrl).toHaveBeenCalledWith(mockFragment, expect.objectContaining({ id: 'book-1' }), 'linkedin', expect.any(Object), 'user-2');
      expect(result).toEqual({ url: 'https://noetia.app/s/optout1234', imageUrl: 'https://cdn.example.com/o.png' });
    });

    it('does not add to the author-facing share count', async () => {
      await share(optedOutUser);
      expect(mockBookRepo.save).not.toHaveBeenCalled();
    });

    it('records no fragment_shared event', async () => {
      await share(optedOutUser);
      expect(mockEventsService.emit).not.toHaveBeenCalled();
    });

    it.each([undefined, null, 'true', 1])('treats a non-boolean answer (%p) as not taking part', async (value) => {
      await share({ id: 'user-3', allowInsights: value });
      expect(mockBookRepo.save).not.toHaveBeenCalled();
      expect(mockEventsService.emit).not.toHaveBeenCalled();
    });

    it('a person who takes part is counted and recorded', async () => {
      await share(mockUser);
      expect(mockBookRepo.save).toHaveBeenCalledWith(expect.objectContaining({ shareCount: 5 }));
      expect(mockEventsService.emit).toHaveBeenCalledWith('fragment_shared', 'user-1', 'book-1', expect.objectContaining({ fragmentId: 'frag-1' }));
    });
  });

  describe('GET /shares/:id', () => {
    it('delegates to the sharing service', async () => {
      const payload = { id: 'abc', quote: 'q', imageUrl: 'http://img', book: { id: 'book-1' } };
      mockSharingService.getPublicShare.mockResolvedValue(payload);

      const result = await controller.getShare('abc');

      expect(mockSharingService.getPublicShare).toHaveBeenCalledWith('abc');
      expect(result).toBe(payload);
    });
  });
});
