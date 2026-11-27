import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsArray, IsEnum, IsOptional } from 'class-validator';
import { PlayingRole, SquadRole } from '../../../schemas/team-member.schema';

export class UpdateMemberRoleDto {
  @ApiPropertyOptional({
    enum: SquadRole,
    description:
      'Squad leadership role to assign to member (ADMIN, CAPTAIN, VICE_CAPTAIN, PLAYER)',
    example: SquadRole.CAPTAIN,
  })
  @IsOptional()
  @IsEnum(SquadRole)
  squadRole?: SquadRole;

  @ApiPropertyOptional({
    enum: PlayingRole,
    isArray: true,
    description:
      'Cricket playing role tags for this team (WICKET_KEEPER, BATTER, BOWLER, ALL_ROUNDER)',
    example: [PlayingRole.WICKET_KEEPER, PlayingRole.BATTER],
  })
  @IsOptional()
  @IsArray()
  @IsEnum(PlayingRole, { each: true })
  playingRoles?: PlayingRole[];
}
