import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsEnum, IsNotEmpty, IsOptional } from 'class-validator';
import { OfficialRole } from '../../../schemas/match.schema';
import {
  InviteOfficialDto,
  PersonnelResponseAction,
} from '../../tournaments/dto/manage-personnel.dto';

export class InviteMatchOfficialDto extends InviteOfficialDto {}

export class RespondMatchOfficialInviteDto {
  @ApiProperty({
    enum: PersonnelResponseAction,
    example: PersonnelResponseAction.APPROVED,
    description: 'Accept (APPROVED) or decline (DECLINED) the official invite',
  })
  @IsEnum(PersonnelResponseAction)
  @IsNotEmpty()
  action: PersonnelResponseAction;

  @ApiPropertyOptional({
    enum: OfficialRole,
    description: 'Optional role disambiguation if invited to multiple roles',
  })
  @IsOptional()
  @IsEnum(OfficialRole)
  role?: OfficialRole;
}
