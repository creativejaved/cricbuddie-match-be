import { ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsBoolean,
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  Max,
  Min,
} from 'class-validator';
import { Transform, Type } from 'class-transformer';
import {
  TournamentCategory,
  TournamentStatus,
} from '../../../schemas/tournament.schema';

export class QueryTournamentsDto {
  @ApiPropertyOptional({
    enum: TournamentStatus,
    description: 'Filter by tournament lifecycle status',
  })
  @IsOptional()
  @IsEnum(TournamentStatus)
  status?: TournamentStatus;

  @ApiPropertyOptional({ description: 'Filter by tournament host city' })
  @IsOptional()
  @IsString()
  city?: string;

  @ApiPropertyOptional({ description: 'Filter by canonical City ID' })
  @IsOptional()
  @IsString()
  cityId?: string;

  @ApiPropertyOptional({
    enum: TournamentCategory,
    description: 'Filter by tournament category',
  })
  @IsOptional()
  @IsEnum(TournamentCategory)
  category?: TournamentCategory;

  @ApiPropertyOptional({ description: 'Search tournaments by name or city keyword' })
  @IsOptional()
  @IsString()
  search?: string;

  @ApiPropertyOptional({
    description:
      'Filter tournaments where caller is organizer or administrator',
    default: false,
  })
  @IsOptional()
  @Transform(({ value }) => value === 'true' || value === true)
  @IsBoolean()
  myTournaments?: boolean;

  @ApiPropertyOptional({ default: 1, minimum: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number = 1;

  @ApiPropertyOptional({ default: 20, minimum: 1, maximum: 100 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number = 20;
}
