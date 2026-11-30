import { jest } from '@jest/globals';
import { getQueueToken } from '@nestjs/bullmq';
import { Test, TestingModule } from '@nestjs/testing';
import {
  NOTIFICATIONS_QUEUE,
  NotificationType,
  RESOLVE_NOTIFICATION_JOB,
} from './notifications-producer.constants';
import { NotificationProducerService } from './notifications-producer.service';

describe('NotificationProducerService', () => {
  let service: NotificationProducerService;

  const mockQueue = {
    add: jest.fn<any>().mockResolvedValue({}),
    addBulk: jest.fn<any>().mockResolvedValue([]),
  };

  beforeEach(async () => {
    mockQueue.add.mockClear();
    mockQueue.addBulk.mockClear();

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        NotificationProducerService,
        {
          provide: getQueueToken(NOTIFICATIONS_QUEUE),
          useValue: mockQueue,
        },
      ],
    }).compile();

    service = module.get<NotificationProducerService>(
      NotificationProducerService,
    );
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  describe('emit', () => {
    it('should enqueue notification job when userId is valid and distinct from actorId', async () => {
      await service.emit(
        {
          userId: 'user123',
          type: NotificationType.TEAM_INVITE,
          title: 'Added to Team',
          body: 'You were added to Team Red',
          data: { teamId: 'team1' },
        },
        'admin456',
      );

      expect(mockQueue.add).toHaveBeenCalledTimes(1);
      expect(mockQueue.add).toHaveBeenCalledWith(
        'send-notification',
        {
          userId: 'user123',
          type: NotificationType.TEAM_INVITE,
          title: 'Added to Team',
          body: 'You were added to Team Red',
          data: { teamId: 'team1' },
        },
        {
          removeOnComplete: true,
          removeOnFail: 1000,
        },
      );
    });

    it('should skip enqueuing when target userId is the acting user (actorId)', async () => {
      await service.emit(
        {
          userId: 'user123',
          type: NotificationType.TEAM_JOINED,
          title: 'New Member',
          body: 'You joined',
        },
        'user123',
      );

      expect(mockQueue.add).not.toHaveBeenCalled();
    });

    it('should skip enqueuing if userId is missing or empty', async () => {
      await service.emit({
        userId: '',
        type: NotificationType.REQUEST_APPROVED,
        title: 'Approved',
        body: 'Approved',
      });

      expect(mockQueue.add).not.toHaveBeenCalled();
    });

    it('should catch error and not throw when queue.add rejects', async () => {
      mockQueue.add.mockRejectedValueOnce(new Error('Redis connection failed'));

      await expect(
        service.emit({
          userId: 'user123',
          type: NotificationType.REQUEST_APPROVED,
          title: 'Approved',
          body: 'Approved',
        }),
      ).resolves.toBeUndefined();

      expect(mockQueue.add).toHaveBeenCalledTimes(1);
    });
  });

  describe('emitMany', () => {
    it('should deduplicate userIds, filter out actorId, and call addBulk', async () => {
      await service.emitMany(
        ['user1', 'user2', 'user1', 'actorId', '  '],
        {
          type: NotificationType.MATCH_START,
          title: 'Match Live',
          body: 'Team A vs Team B has started!',
          data: { matchId: 'm1' },
        },
        'actorId',
      );

      expect(mockQueue.addBulk).toHaveBeenCalledTimes(1);
      expect(mockQueue.addBulk).toHaveBeenCalledWith([
        {
          name: 'send-notification',
          data: {
            type: NotificationType.MATCH_START,
            title: 'Match Live',
            body: 'Team A vs Team B has started!',
            data: { matchId: 'm1' },
            userId: 'user1',
          },
          opts: {
            removeOnComplete: true,
            removeOnFail: 1000,
          },
        },
        {
          name: 'send-notification',
          data: {
            type: NotificationType.MATCH_START,
            title: 'Match Live',
            body: 'Team A vs Team B has started!',
            data: { matchId: 'm1' },
            userId: 'user2',
          },
          opts: {
            removeOnComplete: true,
            removeOnFail: 1000,
          },
        },
      ]);
    });

    it('should return early if recipient list is empty or only contains actorId', async () => {
      await service.emitMany(
        ['actorId', ''],
        {
          type: NotificationType.ADDED_TO_MATCH,
          title: 'Scheduled',
          body: 'Scheduled',
        },
        'actorId',
      );

      expect(mockQueue.addBulk).not.toHaveBeenCalled();
    });

    it('should catch error and not throw when queue.addBulk rejects', async () => {
      mockQueue.addBulk.mockRejectedValueOnce(new Error('Redis timeout'));

      await expect(
        service.emitMany(
          ['user1'],
          {
            type: NotificationType.ADDED_TO_TOURNAMENT,
            title: 'Added',
            body: 'Added',
          },
          'adminId',
        ),
      ).resolves.toBeUndefined();

      expect(mockQueue.addBulk).toHaveBeenCalledTimes(1);
    });
  });

  describe('resolveNotification', () => {
    it('should enqueue RESOLVE_NOTIFICATION job with proper payload and options', async () => {
      await service.resolveNotification({
        type: 'JOIN_REQUEST',
        matchData: { teamId: 'team123', requesterId: 'user456' },
        actionStatus: 'APPROVED',
      });

      expect(mockQueue.add).toHaveBeenCalledTimes(1);
      expect(mockQueue.add).toHaveBeenCalledWith(
        RESOLVE_NOTIFICATION_JOB,
        {
          type: 'JOIN_REQUEST',
          matchData: { teamId: 'team123', requesterId: 'user456' },
          actionStatus: 'APPROVED',
          resolveNotification: true,
          action: RESOLVE_NOTIFICATION_JOB,
        },
        {
          removeOnComplete: true,
          removeOnFail: 1000,
        },
      );
    });

    it('should skip enqueuing when mandatory fields are missing', async () => {
      await service.resolveNotification({
        type: '',
        matchData: { teamId: 'team123' },
        actionStatus: 'APPROVED',
      });
      expect(mockQueue.add).not.toHaveBeenCalled();

      await service.resolveNotification({
        type: 'JOIN_REQUEST',
        matchData: null as any,
        actionStatus: 'APPROVED',
      });
      expect(mockQueue.add).not.toHaveBeenCalled();

      await service.resolveNotification({
        type: 'JOIN_REQUEST',
        matchData: { teamId: 'team123' },
        actionStatus: '' as any,
      });
      expect(mockQueue.add).not.toHaveBeenCalled();
    });

    it('should catch error and not throw when queue.add rejects', async () => {
      mockQueue.add.mockRejectedValueOnce(new Error('Redis failure'));

      await expect(
        service.resolveNotification({
          type: 'JOIN_REQUEST',
          matchData: { teamId: 'team123', requesterId: 'user456' },
          actionStatus: 'DECLINED',
        }),
      ).resolves.toBeUndefined();

      expect(mockQueue.add).toHaveBeenCalledTimes(1);
    });
  });
});
