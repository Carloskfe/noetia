import { Test, TestingModule } from '@nestjs/testing';
import { FragmentsController } from '../../../src/fragments/fragments.controller';
import { FragmentsService } from '../../../src/fragments/fragments.service';
import { JwtAuthGuard } from '../../../src/auth/jwt-auth.guard';

const mockService = {
  create: jest.fn(),
  update: jest.fn(),
  remove: jest.fn(),
  combine: jest.fn(),
  findByUserAndBook: jest.fn(),
};

describe('FragmentsController', () => {
  let controller: FragmentsController;

  beforeEach(async () => {
    jest.clearAllMocks();
    const module: TestingModule = await Test.createTestingModule({
      controllers: [FragmentsController],
      providers: [{ provide: FragmentsService, useValue: mockService }],
    })
      .overrideGuard(JwtAuthGuard)
      .useValue({ canActivate: () => true })
      .compile();
    controller = module.get(FragmentsController);
  });

  describe('create (PRIV-03)', () => {
    const dto = { bookId: 'book-1', text: 'a passage' };

    it('passes the stored Noetia Insights choice of the signed-in person', async () => {
      mockService.create.mockResolvedValue({ id: 'f-1' });
      await expect(controller.create({ user: { id: 'u-1', allowInsights: true } }, dto)).resolves.toEqual({ id: 'f-1' });
      expect(mockService.create).toHaveBeenCalledWith('u-1', dto, true);
    });

    it('passes false for a person who switched it off', async () => {
      await controller.create({ user: { id: 'u-2', allowInsights: false } }, dto);
      expect(mockService.create).toHaveBeenCalledWith('u-2', dto, false);
    });

    it.each([undefined, null, 'true'])('passes false when the stored answer is not a boolean (%p)', async (value) => {
      await controller.create({ user: { id: 'u-3', allowInsights: value } }, dto);
      expect(mockService.create).toHaveBeenCalledWith('u-3', dto, false);
    });

    it('surfaces a failure to save', async () => {
      mockService.create.mockRejectedValue(new Error('DB down'));
      await expect(controller.create({ user: { id: 'u-1', allowInsights: true } }, dto)).rejects.toThrow('DB down');
    });
  });
});
