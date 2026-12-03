import { ApiProperty } from '@nestjs/swagger';
import { IsEnum, IsNotEmpty } from 'class-validator';
import { PersonnelResponseAction } from '../../tournaments/dto/manage-personnel.dto';

export enum InvitationAction {
  ACCEPT = 'ACCEPT',
  REJECT = 'REJECT',
}

export class RespondInvitationDto {
  @ApiProperty({
    enum: InvitationAction,
    example: InvitationAction.ACCEPT,
    description: 'Accept or reject the team invitation',
  })
  @IsEnum(InvitationAction)
  @IsNotEmpty()
  action: InvitationAction;
}

export class RespondTeamInviteDto {
  @ApiProperty({
    enum: PersonnelResponseAction,
    example: PersonnelResponseAction.APPROVED,
    description: 'Approve (APPROVED) or decline (DECLINED) the team invite',
  })
  @IsEnum(PersonnelResponseAction)
  @IsNotEmpty()
  action: PersonnelResponseAction;
}
