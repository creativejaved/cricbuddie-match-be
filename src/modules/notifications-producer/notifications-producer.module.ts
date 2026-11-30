import { BullModule } from '@nestjs/bullmq';
import { Global, Module } from '@nestjs/common';
import { NOTIFICATIONS_QUEUE } from './notifications-producer.constants';
import { NotificationProducerService } from './notifications-producer.service';

@Global()
@Module({
  imports: [
    BullModule.registerQueue({
      name: NOTIFICATIONS_QUEUE,
    }),
  ],
  providers: [NotificationProducerService],
  exports: [NotificationProducerService, BullModule],
})
export class NotificationsProducerModule {}
