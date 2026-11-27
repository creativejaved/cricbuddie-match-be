import { ApiPropertyOptional, PartialType } from '@nestjs/swagger';
import { IsEnum, IsMongoId, IsOptional } from 'class-validator';
import { CreateTournamentDto } from './create-tournament.dto';
import { TournamentStatus } from '../../../schemas/tournament.schema';

export class UpdateTournamentDto extends PartialType(CreateTournamentDto) {
  @ApiPropertyOptional({
    enum: TournamentStatus,
    description: 'Current tournament status',
  })
  @IsOptional()
  @IsEnum(TournamentStatus)
  status?: TournamentStatus;

  @ApiPropertyOptional({
    example: '672000000000000000000010',
    description: 'Winner Team ID upon tournament completion',
  })
  @IsOptional()
  @IsMongoId()
  winnerTeamId?: string;

  @ApiPropertyOptional({
    example: '672000000000000000000020',
    description: 'Runner Up Team ID upon tournament completion',
  })
  @IsOptional()
  @IsMongoId()
  runnerUpTeamId?: string;
}
