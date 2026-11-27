import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsIn, IsInt, IsNotEmpty, IsOptional, IsString, Max, Min } from 'class-validator';

export const ALLOWED_FOLDERS = ['teams', 'tournaments'] as const;
export type AllowedFolder = (typeof ALLOWED_FOLDERS)[number];

export const ALLOWED_MIME_TYPES = [
  'image/jpeg',
  'image/png',
  'image/webp',
] as const;
export type AllowedMimeType = (typeof ALLOWED_MIME_TYPES)[number];

export class GeneratePresignedUrlDto {
  @ApiProperty({
    enum: ALLOWED_FOLDERS,
    example: 'teams',
    description: 'Target upload folder (teams or tournaments)',
  })
  @IsString()
  @IsNotEmpty()
  @IsIn(ALLOWED_FOLDERS, {
    message: `folder must be one of: ${ALLOWED_FOLDERS.join(', ')}`,
  })
  folder: AllowedFolder;

  @ApiPropertyOptional({
    example: '672000000000000000000010',
    description:
      'Existing Team or Tournament ID. If omitted, user ID is used in key generation.',
  })
  @IsOptional()
  @IsString()
  entityId?: string;

  @ApiProperty({
    enum: ALLOWED_MIME_TYPES,
    example: 'image/png',
    description: 'File MIME type',
  })
  @IsString()
  @IsNotEmpty()
  @IsIn(ALLOWED_MIME_TYPES, {
    message: `fileType must be one of: ${ALLOWED_MIME_TYPES.join(', ')}`,
  })
  fileType: AllowedMimeType;

  @ApiProperty({
    example: 1048576,
    description: 'File size in bytes (max 5 MB / 5,242,880 bytes)',
  })
  @Type(() => Number)
  @IsInt()
  @Min(1, { message: 'fileSize must be at least 1 byte' })
  @Max(5 * 1024 * 1024, {
    message: 'fileSize cannot exceed 5 MB (5,242,880 bytes)',
  })
  fileSize: number;
}
