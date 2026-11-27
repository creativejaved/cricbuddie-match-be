import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsEnum, IsNotEmpty, IsOptional, IsString } from 'class-validator';
import { SponsorTier } from '../../../schemas/tournament.schema';

export class AddSponsorDto {
  @ApiProperty({ example: 'Red Bull', description: 'Sponsor organization name' })
  @IsString()
  @IsNotEmpty()
  name: string;

  @ApiProperty({
    enum: SponsorTier,
    example: SponsorTier.TITLE,
    description: 'Sponsorship tier',
  })
  @IsEnum(SponsorTier)
  @IsNotEmpty()
  tier: SponsorTier;

  @ApiPropertyOptional({
    example: 'Gives You Wings',
    description: 'Sponsor marketing tagline',
  })
  @IsOptional()
  @IsString()
  tagline?: string;

  @ApiPropertyOptional({
    example: 'https://redbull.com',
    description: 'Sponsor website URL',
  })
  @IsOptional()
  @IsString()
  websiteUrl?: string;

  @ApiPropertyOptional({
    example: 'https://images.cricbuddie.com/sponsors/redbull.png',
    description: 'Sponsor logo URL',
  })
  @IsOptional()
  @IsString()
  logoUrl?: string;
}
