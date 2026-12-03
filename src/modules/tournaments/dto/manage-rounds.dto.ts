import { ApiProperty } from '@nestjs/swagger';
import {
  ArrayMinSize,
  IsArray,
  IsEnum,
  IsNotEmpty,
  IsString,
} from 'class-validator';
import { TournamentRoundFormat } from '../../../schemas/tournament.schema';

export class AddRoundsDto {
  @ApiProperty({
    enum: TournamentRoundFormat,
    example: TournamentRoundFormat.ROUND_ROBIN,
    description: 'Competition format for the rounds being added',
  })
  @IsEnum(TournamentRoundFormat)
  @IsNotEmpty()
  format: TournamentRoundFormat;

  @ApiProperty({
    type: [String],
    example: ['League Stage', 'Semi Finals', 'Final'],
    description: 'Ordered list of round names to append (deduplicated)',
  })
  @IsArray()
  @ArrayMinSize(1)
  @IsString({ each: true })
  @IsNotEmpty({ each: true })
  rounds: string[];
}
