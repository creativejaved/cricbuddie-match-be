import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsEnum, IsOptional, IsString } from 'class-validator';
import { RegistrationStatus } from '../../../schemas/tournament-team.schema';

export class UpdateTeamRegistrationDto {
  @ApiPropertyOptional({
    enum: RegistrationStatus,
    description: 'Updated registration status (e.g. APPROVED or REJECTED)',
  })
  @IsOptional()
  @IsEnum(RegistrationStatus)
  status?: RegistrationStatus;

  @ApiPropertyOptional({
    example: 'Group B',
    description: 'Reassign team to a different group',
  })
  @IsOptional()
  @IsString()
  groupName?: string;
}
