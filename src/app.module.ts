import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { MongooseModule } from '@nestjs/mongoose';
import { PassportModule } from '@nestjs/passport';
import { BullModule } from '@nestjs/bullmq';
import { JwtStrategy } from './common/strategies/jwt.strategy';
import { parseRedisUrl } from './common/utils/redis.util';
import { IdentityClientModule } from './modules/identity-client/identity-client.module';
import { TeamsModule } from './modules/teams/teams.module';
import { MatchesModule } from './modules/matches/matches.module';
import { ScoringModule } from './modules/scoring/scoring.module';
import { TournamentsModule } from './modules/tournaments/tournaments.module';
import { MediaModule } from './modules/media/media.module';
import { NotificationsProducerModule } from './modules/notifications-producer/notifications-producer.module';
import { AppController } from './app.controller';
import { AppService } from './app.service';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
    }),
    MongooseModule.forRootAsync({
      imports: [ConfigModule],
      inject: [ConfigService],
      useFactory: (configService: ConfigService) => ({
        uri:
          configService.get<string>('MONGODB_URI') ||
          'mongodb://localhost:27017/cricbuddie_match',
      }),
    }),
    BullModule.forRootAsync({
      imports: [ConfigModule],
      inject: [ConfigService],
      useFactory: (configService: ConfigService) => {
        const redisUrl =
          configService.get<string>('REDIS_URL') || 'redis://localhost:6379';
        return {
          connection: {
            ...parseRedisUrl(redisUrl),
            maxRetriesPerRequest: null,
          },
        };
      },
    }),
    PassportModule.register({ defaultStrategy: 'jwt' }),
    NotificationsProducerModule,
    IdentityClientModule,
    MediaModule,
    TeamsModule,
    MatchesModule,
    ScoringModule,
    TournamentsModule,
  ],
  controllers: [AppController],
  providers: [AppService, JwtStrategy],
})
export class AppModule {}
