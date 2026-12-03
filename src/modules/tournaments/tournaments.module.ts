import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { Tournament, TournamentSchema } from '../../schemas/tournament.schema';
import {
  TournamentTeam,
  TournamentTeamSchema,
} from '../../schemas/tournament-team.schema';
import { Match, MatchSchema } from '../../schemas/match.schema';
import { Inning, InningSchema } from '../../schemas/inning.schema';
import { Team, TeamSchema } from '../../schemas/team.schema';
import { TeamMember, TeamMemberSchema } from '../../schemas/team-member.schema';
import { IdentityClientModule } from '../identity-client/identity-client.module';
import { MediaModule } from '../media/media.module';
import { TournamentsController } from './tournaments.controller';
import { TournamentsService } from './tournaments.service';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: Tournament.name, schema: TournamentSchema },
      { name: TournamentTeam.name, schema: TournamentTeamSchema },
      { name: Match.name, schema: MatchSchema },
      { name: Inning.name, schema: InningSchema },
      { name: Team.name, schema: TeamSchema },
      { name: TeamMember.name, schema: TeamMemberSchema },
    ]),
    IdentityClientModule,
    MediaModule,
  ],
  controllers: [TournamentsController],
  providers: [TournamentsService],
  exports: [TournamentsService],
})
export class TournamentsModule {}
