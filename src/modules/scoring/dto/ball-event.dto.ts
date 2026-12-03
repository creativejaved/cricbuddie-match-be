import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsBoolean,
  IsDateString,
  IsEnum,
  IsInt,
  IsMongoId,
  IsNotEmpty,
  IsOptional,
  IsString,
  Max,
  Min,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';
import { DismissalType, ExtraType } from '../../../schemas/ball.schema';

export class BallWicketDto {
  @ApiProperty({ default: false })
  @IsBoolean()
  isWicket: boolean;

  @ApiPropertyOptional({ enum: DismissalType })
  @IsOptional()
  @ValidateIf((_, v) => v !== null && v !== undefined)
  @IsEnum(DismissalType)
  dismissalType?: DismissalType | null;

  @ApiPropertyOptional({ description: 'Dismissed player User ID' })
  @IsOptional()
  @ValidateIf((_, v) => v !== null && v !== undefined)
  @IsMongoId()
  dismissedPlayerId?: string | null;

  @ApiPropertyOptional({
    description: 'Fielder User ID (if caught, run out, stumped)',
  })
  @IsOptional()
  @ValidateIf((_, v) => v !== null && v !== undefined)
  @IsMongoId()
  fielderId?: string | null;
}

export class BallEventDto {
  @ApiPropertyOptional({
    example: 'd9b2d63d-a233-4123-8472-1329abc12345',
    description: 'Client-generated UUIDv4 for idempotent sync',
  })
  @ValidateIf((o) => !o.clientDeliveryId)
  @IsString()
  @IsNotEmpty()
  clientEventId?: string;

  @ApiPropertyOptional({
    example: 'd9b2d63d-a233-4123-8472-1329abc12345',
    description: 'Alias for clientEventId used by mobile delivery queue',
  })
  @ValidateIf((o) => !o.clientEventId)
  @IsString()
  @IsNotEmpty()
  clientDeliveryId?: string;

  @ApiPropertyOptional({
    example: 1,
    minimum: 1,
    description: 'Monotonic sequence number within the innings',
  })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Type(() => Number)
  sequenceNumber?: number;

  @ApiProperty({ example: 1, minimum: 1, description: '1-indexed over number' })
  @IsInt()
  @Min(1)
  @Type(() => Number)
  overNumber: number;

  @ApiPropertyOptional({
    example: 1,
    minimum: 0,
    maximum: 20,
    description: 'Legal delivery counter within current over (0..ballsPerOver)',
  })
  @ValidateIf(
    (o) =>
      o.ballInOver === undefined ||
      o.ballInOver === null ||
      (o.legalBallInOver !== undefined && o.legalBallInOver !== null),
  )
  @IsInt()
  @Min(0)
  @Max(20)
  @Type(() => Number)
  legalBallInOver?: number;

  @ApiPropertyOptional({
    example: 1,
    minimum: 0,
    maximum: 20,
    description: 'Alias for legalBallInOver',
  })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(20)
  @Type(() => Number)
  ballInOver?: number;

  @ApiProperty({ description: 'Bowler User ID' })
  @IsMongoId()
  @IsNotEmpty()
  bowlerId: string;

  @ApiProperty({ description: 'Striker User ID' })
  @IsMongoId()
  @IsNotEmpty()
  strikerId: string;

  @ApiProperty({ description: 'Non-striker User ID' })
  @IsMongoId()
  @IsNotEmpty()
  nonStrikerId: string;

  @ApiPropertyOptional({
    default: 0,
    minimum: 0,
    maximum: 7,
    description: 'Runs scored off the bat',
  })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(7)
  @Type(() => Number)
  runsOffBat?: number = 0;

  @ApiPropertyOptional({ enum: ExtraType, default: ExtraType.NONE })
  @IsOptional()
  @ValidateIf((_, v) => v !== null && v !== undefined)
  @IsEnum(ExtraType)
  extraType?: ExtraType | null = ExtraType.NONE;

  @ApiPropertyOptional({ default: 0, minimum: 0 })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Type(() => Number)
  extraRuns?: number = 0;

  @ApiPropertyOptional({
    description: 'False for WIDE, NO_BALL, PENALTY; true otherwise',
  })
  @IsOptional()
  @IsBoolean()
  isLegalDelivery?: boolean;

  @ApiPropertyOptional({ default: false })
  @IsOptional()
  @IsBoolean()
  isBoundaryFour?: boolean;

  @ApiPropertyOptional({ default: false })
  @IsOptional()
  @IsBoolean()
  isBoundarySix?: boolean;

  @ApiPropertyOptional({ type: BallWicketDto })
  @IsOptional()
  @ValidateIf((_, v) => v !== null && v !== undefined)
  @ValidateNested()
  @Type(() => BallWicketDto)
  wicket?: BallWicketDto | null;

  @ApiPropertyOptional({
    example: '2026-11-20T10:15:30.000Z',
    description: 'Device timestamp when delivery was recorded',
  })
  @IsOptional()
  @ValidateIf((_, v) => v !== null && v !== undefined)
  @IsDateString()
  recordedAt?: string | null;
}
