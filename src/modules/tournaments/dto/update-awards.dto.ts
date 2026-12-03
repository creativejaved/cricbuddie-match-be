import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsArray,
  IsNotEmpty,
  IsOptional,
  IsString,
  ValidateIf,
  ValidateNested,
} from 'class-validator';

export class TournamentAwardDto {
  @ApiProperty({
    example: 'Player of the Tournament',
    description: 'Award title',
  })
  @IsString()
  @IsNotEmpty()
  title: string;

  @ApiPropertyOptional({
    example: '672000000000000000000055',
    description: 'Award winner user/player ID or null',
  })
  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @IsString()
  playerId?: string | null;

  @ApiPropertyOptional({
    example: 'Virat Kohli',
    description: 'Award winner display name or null',
  })
  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @IsString()
  playerName?: string | null;

  @ApiPropertyOptional({
    example: 'Delhi Capitals XI',
    description: 'Award winner team name or null',
  })
  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @IsString()
  teamName?: string | null;
}

export class UpdateTournamentAwardsDto {
  @ApiProperty({
    type: [TournamentAwardDto],
    description: 'List of tournament awards',
  })
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => TournamentAwardDto)
  awards: TournamentAwardDto[];
}
