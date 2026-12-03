import { ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsDateString,
  IsEnum,
  IsNotEmpty,
  IsOptional,
  IsString,
  ValidateIf,
} from 'class-validator';
import { TournamentCategory } from '../../../schemas/tournament.schema';
import { BallType, PitchType } from '../../../schemas/match.schema';

/**
 * Flow-safe DTO for pre-start tournament edits (PATCH /tournaments/:id).
 * Structural/lifecycle fields (format, maxTeams, oversPerInnings, status, etc.)
 * are intentionally excluded so ValidationPipe rejects them when forbidNonWhitelisted is enabled.
 */
export class UpdateTournamentDto {
  @ApiPropertyOptional({
    example: 'Delhi Premier League 2026',
    description: 'Full tournament name',
  })
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  name?: string;

  @ApiPropertyOptional({
    description: 'URL to tournament banner image or null to clear',
  })
  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @IsString()
  bannerUrl?: string | null;

  @ApiPropertyOptional({
    description: 'S3 key for tournament banner image or null to clear',
  })
  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @IsString()
  bannerKey?: string | null;

  @ApiPropertyOptional({
    example: '2026-12-01T00:00:00.000Z',
    description: 'Tournament start date',
  })
  @IsOptional()
  @IsDateString()
  startDate?: string;

  @ApiPropertyOptional({
    example: '2026-12-15T00:00:00.000Z',
    description: 'Tournament end date',
  })
  @IsOptional()
  @IsDateString()
  endDate?: string;

  @ApiPropertyOptional({
    example: 'city_delhi_101',
    description: 'Canonical city ID or null to clear',
  })
  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @IsString()
  cityId?: string | null;

  @ApiPropertyOptional({ example: 'Delhi', description: 'Primary host city' })
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  city?: string;

  @ApiPropertyOptional({
    example: 'Delhi',
    description: 'Host state name or null to clear',
  })
  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @IsString()
  state?: string | null;

  @ApiPropertyOptional({
    example: 'ground_101',
    description: 'Canonical ground ID or null to clear',
  })
  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @IsString()
  groundId?: string | null;

  @ApiPropertyOptional({
    example: 'Feroz Shah Kotla Ground',
    description: 'Primary host cricket ground name',
  })
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  groundName?: string;

  @ApiPropertyOptional({
    enum: BallType,
    description: 'Ball type used in tournament matches',
  })
  @IsOptional()
  @IsEnum(BallType)
  ballType?: BallType;

  @ApiPropertyOptional({
    enum: PitchType,
    description: 'Pitch surface type for tournament matches',
  })
  @IsOptional()
  @IsEnum(PitchType)
  pitchSurface?: PitchType;

  @ApiPropertyOptional({
    enum: TournamentCategory,
    description: 'Tournament category / division',
  })
  @IsOptional()
  @IsEnum(TournamentCategory)
  category?: TournamentCategory;

  @ApiPropertyOptional({
    description: 'Tournament description or null to clear',
  })
  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @IsString()
  description?: string | null;
}
