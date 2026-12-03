import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsBoolean,
  IsEnum,
  IsMongoId,
  IsNotEmpty,
  IsOptional,
  IsString,
  ValidateIf,
} from 'class-validator';
import { OfficialRole } from '../../../schemas/match.schema';

export enum PersonnelResponseAction {
  APPROVED = 'APPROVED',
  DECLINED = 'DECLINED',
}

export enum TournamentExpertRoleType {
  SCORER = 'SCORER',
  OFFICIAL = 'OFFICIAL',
}

export class InviteScorerDto {
  @ApiProperty({
    example: '672000000000000000000055',
    description: 'Target user MongoDB ObjectId',
  })
  @IsMongoId()
  @IsNotEmpty()
  userId: string;

  @ApiPropertyOptional({
    example: '672000000000000000000099',
    description: 'Optional expert profile ID from identity lookup',
  })
  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @IsString()
  expertId?: string | null;

  @ApiPropertyOptional({
    example: 'Amit Kumar',
    description: 'Full name (falls back to Identity profile snapshot if omitted)',
  })
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  fullName?: string;

  @ApiPropertyOptional({
    example: 'amit_scorer',
    description: 'Username or null',
  })
  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @IsString()
  username?: string | null;

  @ApiPropertyOptional({
    example: '+919876543210',
    description: 'Phone number or null',
  })
  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @IsString()
  phone?: string | null;

  @ApiPropertyOptional({
    description: 'Avatar URL or null',
  })
  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @IsString()
  avatarUrl?: string | null;

  @ApiPropertyOptional({
    example: true,
    description:
      'Whether expert profile permits direct assignment without approval (defaults to Identity lookup or true)',
  })
  @IsOptional()
  @ValidateIf((_, v) => v !== null && v !== undefined)
  @IsBoolean()
  allowDirectAssignment?: boolean;
}

export class InviteOfficialDto extends InviteScorerDto {
  @ApiProperty({
    enum: OfficialRole,
    example: OfficialRole.UMPIRE,
    description: 'Official role within the tournament',
  })
  @IsEnum(OfficialRole)
  @IsNotEmpty()
  role: OfficialRole;
}

export class RespondInviteDto {
  @ApiProperty({
    enum: PersonnelResponseAction,
    example: PersonnelResponseAction.APPROVED,
    description: 'Accept (APPROVED) or decline (DECLINED) the invite',
  })
  @IsEnum(PersonnelResponseAction)
  @IsNotEmpty()
  action: PersonnelResponseAction;
}

export class RespondTournamentExpertInviteDto extends RespondInviteDto {
  @ApiProperty({
    enum: TournamentExpertRoleType,
    example: TournamentExpertRoleType.SCORER,
    description: 'Whether responding to a SCORER or OFFICIAL invite',
  })
  @IsEnum(TournamentExpertRoleType)
  @IsNotEmpty()
  roleType: TournamentExpertRoleType;
}
