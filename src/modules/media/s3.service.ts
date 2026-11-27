import {
  DeleteObjectCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { randomUUID } from 'node:crypto';
import {
  ALLOWED_FOLDERS,
  ALLOWED_MIME_TYPES,
  AllowedFolder,
  AllowedMimeType,
} from './dto/generate-presigned-url.dto';

const MIME_TO_EXT: Record<AllowedMimeType, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
};

const MAX_FILE_SIZE = 5 * 1024 * 1024; // 5 MB

export interface GeneratePresignedUrlOptions {
  folder: AllowedFolder;
  entityId?: string;
  userId: string;
  fileType: string;
  fileSize: number;
}

export interface PresignedUrlResponse {
  uploadUrl: string;
  s3Key: string;
  publicUrl: string;
}

@Injectable()
export class S3Service {
  private readonly logger = new Logger(S3Service.name);
  private readonly s3Client: S3Client;
  private readonly bucket: string;
  private readonly publicBaseUrl: string;

  constructor(private readonly configService: ConfigService) {
    const region =
      this.configService.get<string>('AWS_REGION') || 'ap-south-1';
    const accessKeyId =
      this.configService.get<string>('AWS_ACCESS_KEY_ID') || '';
    const secretAccessKey =
      this.configService.get<string>('AWS_SECRET_ACCESS_KEY') || '';

    this.bucket =
      this.configService.get<string>('AWS_S3_BUCKET') ||
      'cricbuddie-media-dev';

    this.publicBaseUrl =
      this.configService.get<string>('AWS_S3_PUBLIC_URL') ||
      `https://${this.bucket}.s3.${region}.amazonaws.com`;

    this.s3Client = new S3Client({
      region,
      requestChecksumCalculation: 'WHEN_REQUIRED',
      responseChecksumValidation: 'WHEN_REQUIRED',
      credentials:
        accessKeyId && secretAccessKey
          ? { accessKeyId, secretAccessKey }
          : undefined,
    });
  }

  protected async signUrl(
    command: PutObjectCommand,
    expiresIn = 300,
  ): Promise<string> {
    return getSignedUrl(this.s3Client, command, { expiresIn });
  }

  async generatePresignedUploadUrl(
    options: GeneratePresignedUrlOptions,
  ): Promise<PresignedUrlResponse> {
    const { folder, entityId, userId, fileType, fileSize } = options;

    if (!ALLOWED_FOLDERS.includes(folder)) {
      throw new BadRequestException(
        `Invalid folder. Allowed folders: ${ALLOWED_FOLDERS.join(', ')}`,
      );
    }

    if (!ALLOWED_MIME_TYPES.includes(fileType as AllowedMimeType)) {
      throw new BadRequestException(
        `Invalid file type. Allowed types: ${ALLOWED_MIME_TYPES.join(', ')}`,
      );
    }

    if (fileSize <= 0 || fileSize > MAX_FILE_SIZE) {
      throw new BadRequestException(
        'File size must be greater than 0 and up to 5 MB',
      );
    }

    const ext = MIME_TO_EXT[fileType as AllowedMimeType];
    const targetId =
      entityId && entityId.trim().length > 0 ? entityId.trim() : userId;
    const s3Key = `${folder}/${targetId}/${Date.now()}-${randomUUID()}.${ext}`;

    const command = new PutObjectCommand({
      Bucket: this.bucket,
      Key: s3Key,
      ContentType: fileType,
    });

    const uploadUrl = await this.signUrl(command, 300);

    const publicUrl = `${this.publicBaseUrl.replace(/\/$/, '')}/${s3Key}`;

    return {
      uploadUrl,
      s3Key,
      publicUrl,
    };
  }

  async deleteObject(s3Key: string): Promise<void> {
    if (!s3Key || typeof s3Key !== 'string') {
      return;
    }

    try {
      const command = new DeleteObjectCommand({
        Bucket: this.bucket,
        Key: s3Key,
      });
      await this.s3Client.send(command);
      this.logger.log(`Successfully deleted S3 object: ${s3Key}`);
    } catch (error: any) {
      this.logger.error(
        `Failed to delete S3 object: ${s3Key}`,
        error?.stack || error,
      );
    }
  }
}
