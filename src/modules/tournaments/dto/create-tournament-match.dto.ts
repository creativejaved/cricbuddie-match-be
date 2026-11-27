import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsDateString,
  IsEnum,
  IsMongoId,
  IsNotEmpty,
  IsOptional,
  IsString,
} from 'class-validator';
import { TournamentStage } from '../../../schemas/match.schema';

export class CreateTournamentMatchDto {
  @ApiProperty({
    example: '672000000000000000000010',
    description: 'Team A MongoDB ObjectId',
  })
  @IsMongoId()
  @IsNotEmpty()
  teamAId: string;

  @ApiProperty({
    example: '672000000000000000000011',
    description: 'Team B MongoDB ObjectId',
  })
  @IsMongoId()
  @IsNotEmpty()
  teamBId: string;

  @ApiProperty({
    example: '2026-12-05T10:00:00.000Z',
    description: 'Scheduled match kickoff time',
  })
  @IsDateString()
  @IsNotEmpty()
  scheduledAt: string;

  @ApiPropertyOptional({
    enum: TournamentStage,
    example: TournamentStage.GROUP,
    description: 'Tournament stage (e.g. GROUP, QUARTER_FINAL, SEMI_FINAL, FINAL)',
  })
  @IsOptional()
  @IsEnum(TournamentStage)
  stage?: TournamentStage;

  @ApiPropertyOptional({
    example: 'Group A',
    description: 'Group name if stage is GROUP',
  })
  @IsOptional()
  @IsString()
  groupName?: string;

  @ApiPropertyOptional({
    example: 'Feroz Shah Kotla Ground',
    description: 'Override match venue ground if different from tournament primary ground',
  })
  @IsOptional()
  @IsString()
  ground?: string;
}
