import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsArray,
  IsMongoId,
  IsNotEmpty,
  IsOptional,
  IsString,
} from 'class-validator';

export class CreateGroupDto {
  @ApiProperty({
    example: '672000000000000000000301',
    description: 'ID of the tournament round this group belongs to',
  })
  @IsMongoId()
  @IsNotEmpty()
  roundId: string;

  @ApiProperty({
    example: 'Group A',
    description: 'Group / pool display name',
  })
  @IsString()
  @IsNotEmpty()
  name: string;

  @ApiProperty({
    type: [String],
    example: ['672000000000000000000010', '672000000000000000000020'],
    description: 'MongoDB ObjectIds of approved tournament teams in this group',
  })
  @IsArray()
  @IsMongoId({ each: true })
  teamIds: string[];
}

export class UpdateGroupDto {
  @ApiPropertyOptional({
    example: 'Group B',
    description: 'Updated group display name',
  })
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  name?: string;

  @ApiPropertyOptional({
    type: [String],
    example: ['672000000000000000000010', '672000000000000000000020'],
    description: 'Updated list of approved tournament team IDs in this group',
  })
  @IsOptional()
  @IsArray()
  @IsMongoId({ each: true })
  teamIds?: string[];
}
