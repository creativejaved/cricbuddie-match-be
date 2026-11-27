import { Body, Controller, Post, UseGuards } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { S3Service } from './s3.service';
import { GeneratePresignedUrlDto } from './dto/generate-presigned-url.dto';

@ApiTags('Media')
@ApiBearerAuth('JWT')
@Controller('media')
export class MediaController {
  constructor(private readonly s3Service: S3Service) {}

  /**
   * POST /media/presigned-url
   * Access: Authenticated (JWT Required)
   *
   * Generates a temporary AWS S3 presigned URL for direct client-side binary uploads
   * (e.g. team and tournament logos/banners) with strict folder, size, and MIME type validation.
   */
  @UseGuards(JwtAuthGuard)
  @Post('presigned-url')
  @ApiOperation({
    summary: 'Generate an AWS S3 presigned URL for image upload',
    description:
      'Returns a 5-minute presigned PUT URL and the target S3 key for direct client binary image uploads.',
  })
  @ApiResponse({
    status: 201,
    description: 'Presigned upload URL successfully generated',
    schema: {
      type: 'object',
      properties: {
        uploadUrl: {
          type: 'string',
          example:
            'https://bucket.s3.ap-south-1.amazonaws.com/teams/672000000000000000000010/1700000000000-uuid.png?...',
        },
        s3Key: {
          type: 'string',
          example: 'teams/672000000000000000000010/1700000000000-uuid.png',
        },
        publicUrl: {
          type: 'string',
          example:
            'https://bucket.s3.ap-south-1.amazonaws.com/teams/672000000000000000000010/1700000000000-uuid.png',
        },
      },
    },
  })
  @ApiResponse({ status: 400, description: 'Validation failed or invalid file type/size' })
  @ApiResponse({ status: 401, description: 'Unauthorized' })
  async getPresignedUploadUrl(
    @CurrentUser('userId') userId: string,
    @Body() dto: GeneratePresignedUrlDto,
  ) {
    return this.s3Service.generatePresignedUploadUrl({
      folder: dto.folder,
      entityId: dto.entityId,
      userId,
      fileType: dto.fileType,
      fileSize: dto.fileSize,
    });
  }
}
