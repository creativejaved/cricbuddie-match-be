import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsArray,
  IsBoolean,
  IsDateString,
  IsEmail,
  IsEnum,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';
import {
  TournamentCategory,
  TournamentFormat,
} from '../../../schemas/tournament.schema';
import { BallType, MatchType, PitchType } from '../../../schemas/match.schema';
import { GeoLocationDto } from '../../../common/dto/geo-location.dto';

export class PointsConfigDto {
  @ApiPropertyOptional({ default: 2, description: 'Points awarded for a win' })
  @IsOptional()
  @IsInt()
  win?: number = 2;

  @ApiPropertyOptional({ default: 0, description: 'Points awarded for a loss' })
  @IsOptional()
  @IsInt()
  loss?: number = 0;

  @ApiPropertyOptional({ default: 1, description: 'Points awarded for a tie' })
  @IsOptional()
  @IsInt()
  tie?: number = 1;

  @ApiPropertyOptional({ default: 1, description: 'Points awarded for no result / abandonment' })
  @IsOptional()
  @IsInt()
  noResult?: number = 1;
}

export class CreateTournamentDto {
  @ApiProperty({
    example: 'Delhi Premier League 2026',
    description: 'Full tournament name',
  })
  @IsString()
  @IsNotEmpty()
  name: string;

  @ApiPropertyOptional({
    example: 'DPL',
    description: 'Short uppercase code (max 8 characters, auto-derived if omitted)',
  })
  @IsOptional()
  @IsString()
  @MaxLength(8)
  shortName?: string;

  @ApiPropertyOptional({ description: 'URL to tournament logo image or null to clear' })
  @IsOptional()
  @ValidateIf((o, v) => v !== null)
  @IsString()
  logoUrl?: string | null;

  @ApiPropertyOptional({ description: 'S3 key for tournament logo or null to clear' })
  @IsOptional()
  @ValidateIf((o, v) => v !== null)
  @IsString()
  logoKey?: string | null;

  @ApiPropertyOptional({ description: 'URL to tournament banner image or null to clear' })
  @IsOptional()
  @ValidateIf((o, v) => v !== null)
  @IsString()
  bannerUrl?: string | null;

  @ApiPropertyOptional({ description: 'S3 key for tournament banner image or null to clear' })
  @IsOptional()
  @ValidateIf((o, v) => v !== null)
  @IsString()
  bannerKey?: string | null;

  @ApiProperty({ example: 'Delhi', description: 'Primary host city' })
  @IsString()
  @IsNotEmpty()
  city: string;

  @ApiPropertyOptional({ example: 'city_delhi_101', description: 'Canonical city ID' })
  @IsOptional()
  @IsString()
  cityId?: string;

  @ApiPropertyOptional({ example: 'Delhi', description: 'Host state name' })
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
    example: 'Feroz Shah Kotla Ground',
    description: 'Primary host cricket ground',
  })
  @ValidateIf((o) => !o.groundName)
  @IsString()
  @IsNotEmpty()
  ground?: string;

  @ApiPropertyOptional({
    example: 'ground_101',
    description: 'Canonical ground ID',
  })
  @IsOptional()
  @IsString()
  groundId?: string;

  @ApiPropertyOptional({
    example: 'Feroz Shah Kotla Ground',
    description: 'Display name of primary host cricket ground',
  })
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  groundName?: string;

  @ApiProperty({ example: 'Arun Sharma', description: 'Organizer contact name' })
  @IsString()
  @IsNotEmpty()
  organizerName: string;

  @ApiProperty({ example: '+919876543210', description: 'Organizer phone number' })
  @IsString()
  @IsNotEmpty()
  organizerPhone: string;

  @ApiProperty({
    example: 'organizer@delhipremier.com',
    description: 'Organizer email address',
  })
  @IsEmail()
  @IsNotEmpty()
  organizerEmail: string;

  @ApiPropertyOptional({
    enum: TournamentCategory,
    default: TournamentCategory.OPEN,
    description: 'Tournament category / division',
  })
  @IsOptional()
  @IsEnum(TournamentCategory)
  category?: TournamentCategory;

  @ApiPropertyOptional({
    enum: TournamentFormat,
    default: TournamentFormat.LEAGUE,
    description: 'Tournament format structure',
  })
  @IsOptional()
  @IsEnum(TournamentFormat)
  format?: TournamentFormat;

  @ApiPropertyOptional({
    enum: MatchType,
    default: MatchType.LIMITED_OVERS,
    description: 'Rules/rules variation for tournament matches',
  })
  @IsOptional()
  @IsEnum(MatchType)
  matchType?: MatchType;

  @ApiPropertyOptional({
    default: 20,
    minimum: 1,
    description: 'Overs per innings for tournament matches',
  })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Type(() => Number)
  oversPerInnings?: number = 20;

  @ApiPropertyOptional({
    enum: BallType,
    default: BallType.LEATHER,
    description: 'Ball type used in tournament matches',
  })
  @IsOptional()
  @IsEnum(BallType)
  ballType?: BallType;

  @ApiPropertyOptional({
    enum: PitchType,
    default: PitchType.TURF,
    description: 'Pitch surface type for tournament matches',
  })
  @IsOptional()
  @IsEnum(PitchType)
  pitchType?: PitchType;

  @ApiPropertyOptional({
    enum: PitchType,
    default: PitchType.TURF,
    description: 'Alias for pitch surface type for tournament matches',
  })
  @IsOptional()
  @IsEnum(PitchType)
  pitchSurface?: PitchType;

  @ApiPropertyOptional({
    description: 'Tournament description and overview',
  })
  @IsOptional()
  @IsString()
  description?: string;

  @ApiProperty({
    example: '2026-12-01T00:00:00.000Z',
    description: 'Tournament start date',
  })
  @IsDateString()
  @IsNotEmpty()
  startDate: string;

  @ApiProperty({
    example: '2026-12-15T00:00:00.000Z',
    description: 'Tournament end date',
  })
  @IsDateString()
  @IsNotEmpty()
  endDate: string;

  @ApiPropertyOptional({
    example: 8,
    minimum: 2,
    maximum: 32,
    description:
      'Maximum approved teams allowed in the tournament (max 32; omit or null for unlimited)',
  })
  @IsOptional()
  @ValidateIf((_, v) => v !== null && v !== undefined)
  @IsInt()
  @Min(2)
  @Max(32)
  @Type(() => Number)
  maxTeams?: number | null;

  @ApiPropertyOptional({
    default: false,
    description: 'Recruitment flag: actively looking for more participating teams',
  })
  @IsOptional()
  @IsBoolean()
  needsMoreTeams?: boolean;

  @ApiPropertyOptional({
    default: false,
    description: 'Recruitment flag: actively looking for umpires/scorers/officials',
  })
  @IsOptional()
  @IsBoolean()
  needsOfficials?: boolean;

  @ApiPropertyOptional({
    type: [String],
    example: ['UMPIRE', 'SCORER'],
    description: 'List of specific official roles needed',
  })
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  officialsNeeded?: string[];

  @ApiPropertyOptional({
    example: 5000,
    default: 0,
    description: 'Entry fee per team',
  })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Type(() => Number)
  entryFee?: number;

  @ApiPropertyOptional({ example: '₹1,00,000 Cash Prize + Trophy', description: 'Prize pool details' })
  @IsOptional()
  @IsString()
  prizePool?: string;

  @ApiPropertyOptional({ description: 'Recruitment details, terms, rules notes' })
  @IsOptional()
  @IsString()
  recruitmentNotes?: string;

  @ApiPropertyOptional({
    type: [String],
    example: ['Group A', 'Group B'],
    default: ['Group A'],
    description: 'Tournament groups / pools',
  })
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  groups?: string[];

  @ApiPropertyOptional({ type: PointsConfigDto })
  @IsOptional()
  @ValidateNested()
  @Type(() => PointsConfigDto)
  pointsConfig?: PointsConfigDto;
}
