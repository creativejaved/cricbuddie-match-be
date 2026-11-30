import { InjectQueue } from '@nestjs/bullmq';
import { Injectable, Logger } from '@nestjs/common';
import { Queue } from 'bullmq';
import {
  NOTIFICATIONS_QUEUE,
  NotificationJobPayload,
  RESOLVE_NOTIFICATION_JOB,
  ResolveNotificationJobPayload,
} from './notifications-producer.constants';

@Injectable()
export class NotificationProducerService {
  private readonly logger = new Logger(NotificationProducerService.name);

  constructor(
    @InjectQueue(NOTIFICATIONS_QUEUE)
    private readonly queue: Queue<
      NotificationJobPayload | ResolveNotificationJobPayload
    >,
  ) {}

  /**
   * Enqueues a notification job for a single recipient.
   * If actorId is provided and matches payload.userId, the notification is skipped.
   * Never throws - errors are caught and logged to prevent breaking core domain flows.
   */
  async emit(
    payload: NotificationJobPayload,
    actorId?: string,
  ): Promise<void> {
    if (!payload.userId || (actorId && payload.userId === actorId)) {
      return;
    }

    try {
      await this.queue.add('send-notification', payload, {
        removeOnComplete: true,
        removeOnFail: 1000,
      });
      this.logger.debug(
        `Dispatched ${payload.type} notification to user ${payload.userId}`,
      );
    } catch (error: any) {
      this.logger.error(
        `Failed to enqueue notification for user ${payload.userId}: ${error?.message}`,
        error?.stack,
      );
    }
  }

  /**
   * Enqueues notification jobs for multiple recipients in bulk.
   * Deduplicates recipient user IDs and filters out actorId.
   * Never throws - errors are caught and logged.
   */
  async emitMany(
    userIds: string[],
    payload: Omit<NotificationJobPayload, 'userId'>,
    actorId?: string,
  ): Promise<void> {
    if (!userIds || userIds.length === 0) {
      return;
    }

    // Deduplicate and filter out invalid IDs and the acting user
    const recipientSet = new Set<string>();
    for (const id of userIds) {
      if (id && typeof id === 'string') {
        const trimmed = id.trim();
        if (trimmed && (!actorId || trimmed !== actorId)) {
          recipientSet.add(trimmed);
        }
      }
    }

    const uniqueRecipients = Array.from(recipientSet);
    if (uniqueRecipients.length === 0) {
      return;
    }

    try {
      const jobs = uniqueRecipients.map((uid) => ({
        name: 'send-notification',
        data: {
          ...payload,
          userId: uid,
        },
        opts: {
          removeOnComplete: true,
          removeOnFail: 1000,
        },
      }));

      await this.queue.addBulk(jobs);
      this.logger.debug(
        `Bulk dispatched ${payload.type} notification to ${uniqueRecipients.length} recipients`,
      );
    } catch (error: any) {
      this.logger.error(
        `Failed to bulk enqueue ${payload.type} notifications: ${error?.message}`,
        error?.stack,
      );
    }
  }

  /**
   * Enqueues a job to resolve an interactive notification (e.g. JOIN_REQUEST) in cricbuddie-comms-be.
   * Never throws - errors are caught and logged.
   */
  async resolveNotification(payload: {
    type: string;
    matchData: Record<string, any>;
    actionStatus: 'APPROVED' | 'DECLINED';
  }): Promise<void> {
    if (!payload.type || !payload.matchData || !payload.actionStatus) {
      return;
    }

    try {
      await this.queue.add(
        RESOLVE_NOTIFICATION_JOB,
        {
          ...payload,
          resolveNotification: true,
          action: RESOLVE_NOTIFICATION_JOB,
        },
        {
          removeOnComplete: true,
          removeOnFail: 1000,
        },
      );
      this.logger.debug(
        `Dispatched ${RESOLVE_NOTIFICATION_JOB} for type ${payload.type} with status ${payload.actionStatus}`,
      );
    } catch (error: any) {
      this.logger.error(
        `Failed to enqueue ${RESOLVE_NOTIFICATION_JOB} for type ${payload.type}: ${error?.message}`,
        error?.stack,
      );
    }
  }
}
