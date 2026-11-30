import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsEnum,
  IsNotEmpty,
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

export class CreateTeamDto {
  @ApiProperty({ example: 'Royal Challengers', description: 'Full team name' })
  @IsString()
  @IsNotEmpty()
  @MinLength(2)
  @MaxLength(50)
  name: string;

  @ApiProperty({
    example: 'RCB',
    description: 'Short abbreviation, 2 to 5 characters',
  })
  @IsString()
  @IsNotEmpty()
  @MinLength(2)
  @MaxLength(5)
  @Matches(/^[A-Za-z0-9]+$/, {
    message: 'shortName must contain only alphanumeric characters',
  })
  shortName: string;

  @ApiPropertyOptional({ example: 'Bengaluru', description: 'Team home city' })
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
    example: 'https://cdn.cricbuddie.com/logos/rcb.png',
    description: 'Team logo URL',
  })
  @IsOptional()
  @ValidateIf((o, v) => v !== null)
  @IsString()
  logoUrl?: string | null;

  @ApiPropertyOptional({
    example: 'teams/672000000000000000000010/1700000000000-uuid.png',
    description: 'S3 key for team logo',
  })
  @IsOptional()
  @ValidateIf((o, v) => v !== null)
  @IsString()
  logoKey?: string | null;

  @ApiPropertyOptional({
    example: 'https://cdn.cricbuddie.com/banners/rcb.png',
    description: 'Team banner image URL',
  })
  @IsOptional()
  @ValidateIf((o, v) => v !== null)
  @IsString()
  bannerUrl?: string | null;

  @ApiPropertyOptional({
    example: 'teams/672000000000000000000010/1700000000000-banner.png',
    description: 'S3 key for team banner image',
  })
  @IsOptional()
  @ValidateIf((o, v) => v !== null)
  @IsString()
  bannerKey?: string | null;

  @ApiPropertyOptional({
    enum: TeamJoinPolicy,
    default: TeamJoinPolicy.APPROVAL,
    description: 'Team join policy: OPEN, APPROVAL, or INVITE_ONLY',
  })
  @IsOptional()
  @IsEnum(TeamJoinPolicy)
  joinPolicy?: TeamJoinPolicy;
}
