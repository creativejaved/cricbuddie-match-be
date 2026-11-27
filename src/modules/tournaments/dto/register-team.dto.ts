import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsMongoId, IsNotEmpty, IsOptional, IsString } from 'class-validator';

export class RegisterTeamDto {
  @ApiProperty({
    example: '672000000000000000000010',
    description: 'MongoDB ObjectId of the Team to register',
  })
  @IsMongoId()
  @IsNotEmpty()
  teamId: string;

  @ApiPropertyOptional({
    example: 'Group A',
    default: 'Group A',
    description: 'Group assignment within the tournament',
  })
  @IsOptional()
  @IsString()
  groupName?: string;
}
