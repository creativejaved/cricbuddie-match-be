import { ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsArray,
  IsBoolean,
  IsEnum,
  IsMongoId,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  MinLength,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';
import { TeamJoinPolicy } from '../../../schemas/team.schema';
import { GeoLocationDto } from '../../../common/dto/geo-location.dto';

export class UpdateTeamDto {
  @ApiPropertyOptional({ example: 'Royal Challengers Bangalore' })
  @IsOptional()
  @IsString()
  @MinLength(2)
  @MaxLength(50)
  name?: string;

  @ApiPropertyOptional({ example: 'RCBV' })
  @IsOptional()
  @IsString()
  @MinLength(2)
  @MaxLength(5)
  @Matches(/^[A-Za-z0-9]+$/, {
    message: 'shortName must contain only alphanumeric characters',
  })
  shortName?: string;

  @ApiPropertyOptional({ example: 'Bengaluru' })
  @IsOptional()
  @IsString()
  @MaxLength(50)
  city?: string;

  @ApiPropertyOptional({ example: 'city_blr_101', description: 'Canonical city ID' })
  @IsOptional()
  @IsString()
  cityId?: string;

  @ApiPropertyOptional({ example: 'Karnataka', description: 'State name' })
  @IsOptional()
  @IsString()
  state?: string;

  @ApiPropertyOptional({
    type: () => GeoLocationDto,
    description: 'GeoJSON coordinates [longitude, latitude]',
  })
  @IsOptional()
  @ValidateNested()
  @Type(() => GeoLocationDto)
  location?: GeoLocationDto;

  @ApiPropertyOptional({
    example: 'https://cdn.cricbuddie.com/logos/rcb-new.png',
    description: 'Team logo URL or null to clear',
  })
  @IsOptional()
  @ValidateIf((o, v) => v !== null)
  @IsString()
  logoUrl?: string | null;

  @ApiPropertyOptional({
    example: 'teams/672000000000000000000010/1700000000000-new-logo.png',
    description: 'S3 key for team logo or null to clear',
  })
  @IsOptional()
  @ValidateIf((o, v) => v !== null)
  @IsString()
  logoKey?: string | null;

  @ApiPropertyOptional({
    example: 'https://cdn.cricbuddie.com/banners/rcb-new.png',
    description: 'Team banner image URL or null to clear',
  })
  @IsOptional()
  @ValidateIf((o, v) => v !== null)
  @IsString()
  bannerUrl?: string | null;

  @ApiPropertyOptional({
    example: 'teams/672000000000000000000010/1700000000000-new-banner.png',
    description: 'S3 key for team banner image or null to clear',
  })
  @IsOptional()
  @ValidateIf((o, v) => v !== null)
  @IsString()
  bannerKey?: string | null;

  @ApiPropertyOptional({ enum: TeamJoinPolicy })
  @IsOptional()
  @IsEnum(TeamJoinPolicy)
  joinPolicy?: TeamJoinPolicy;

  @ApiPropertyOptional({ example: true })
  @IsOptional()
  @IsBoolean()
  isInviteActive?: boolean;

  @ApiPropertyOptional({
    description: 'User ID of the squad member to designate as Captain',
  })
  @IsOptional()
  @IsMongoId()
  captainUserId?: string;

  @ApiPropertyOptional({
    description: 'User ID of the squad member to designate as Vice-Captain',
  })
  @IsOptional()
  @IsMongoId()
  viceCaptainUserId?: string;

  @ApiPropertyOptional({
    description: 'Array of user IDs to grant Admin privileges to',
    type: [String],
  })
  @IsOptional()
  @IsArray()
  @IsMongoId({ each: true })
  addAdminUserIds?: string[];

  @ApiPropertyOptional({
    description: 'Array of user IDs to revoke Admin privileges from',
    type: [String],
  })
  @IsOptional()
  @IsArray()
  @IsMongoId({ each: true })
  removeAdminUserIds?: string[];
}
