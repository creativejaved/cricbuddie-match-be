import { jest } from '@jest/globals';
import { BadRequestException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test, TestingModule } from '@nestjs/testing';
import { S3Service } from './s3.service';

describe('S3Service', () => {
  let service: S3Service;

  const mockConfigService = {
    get: jest.fn((key: string) => {
      switch (key) {
        case 'AWS_REGION':
          return 'ap-south-1';
        case 'AWS_ACCESS_KEY_ID':
          return 'mock-access-key';
        case 'AWS_SECRET_ACCESS_KEY':
          return 'mock-secret-key';
        case 'AWS_S3_BUCKET':
          return 'cricbuddie-media-test';
        case 'AWS_S3_PUBLIC_URL':
          return 'https://media.cricbuddie.in';
        default:
          return undefined;
      }
    }),
  };

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        S3Service,
        {
          provide: ConfigService,
          useValue: mockConfigService,
        },
      ],
    }).compile();

    service = module.get<S3Service>(S3Service);
    jest.clearAllMocks();
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  describe('generatePresignedUploadUrl', () => {
    it('should throw BadRequestException if folder is not allowed', async () => {
      await expect(
        service.generatePresignedUploadUrl({
          folder: 'unauthorized_folder' as any,
          userId: 'user123',
          fileType: 'image/png',
          fileSize: 1024,
        }),
      ).rejects.toThrow(BadRequestException);
    });

    it('should throw BadRequestException if fileType is not allowed', async () => {
      await expect(
        service.generatePresignedUploadUrl({
          folder: 'teams',
          userId: 'user123',
          fileType: 'application/pdf',
          fileSize: 1024,
        }),
      ).rejects.toThrow(BadRequestException);
    });

    it('should throw BadRequestException if fileSize is 0 or negative', async () => {
      await expect(
        service.generatePresignedUploadUrl({
          folder: 'teams',
          userId: 'user123',
          fileType: 'image/png',
          fileSize: 0,
        }),
      ).rejects.toThrow(BadRequestException);
    });

    it('should throw BadRequestException if fileSize exceeds 5 MB', async () => {
      await expect(
        service.generatePresignedUploadUrl({
          folder: 'tournaments',
          userId: 'user123',
          fileType: 'image/png',
          fileSize: 5 * 1024 * 1024 + 1,
        }),
      ).rejects.toThrow(BadRequestException);
    });

    it('should generate valid presigned URL and S3 key using entityId when provided', async () => {
      jest
        .spyOn(service as any, 'signUrl')
        .mockResolvedValue('https://mock-s3-upload-url.com');

      const result = await service.generatePresignedUploadUrl({
        folder: 'teams',
        entityId: 'team123',
        userId: 'user456',
        fileType: 'image/png',
        fileSize: 2048,
      });

      expect(result.uploadUrl).toBe('https://mock-s3-upload-url.com');
      expect(result.s3Key).toMatch(/^teams\/team123\/\d+-[0-9a-f-]+\.png$/);
      expect(result.publicUrl).toBe(`https://media.cricbuddie.in/${result.s3Key}`);
    });

    it('should fallback to userId in S3 key when entityId is omitted', async () => {
      jest
        .spyOn(service as any, 'signUrl')
        .mockResolvedValue('https://mock-s3-upload-url.com');

      const result = await service.generatePresignedUploadUrl({
        folder: 'tournaments',
        userId: 'user789',
        fileType: 'image/jpeg',
        fileSize: 4096,
      });

      expect(result.uploadUrl).toBe('https://mock-s3-upload-url.com');
      expect(result.s3Key).toMatch(/^tournaments\/user789\/\d+-[0-9a-f-]+\.jpg$/);
      expect(result.publicUrl).toBe(`https://media.cricbuddie.in/${result.s3Key}`);
    });
  });

  describe('deleteObject', () => {
    it('should not call client send if s3Key is falsy or not a string', async () => {
      const sendSpy = jest.fn();
      (service as any).s3Client.send = sendSpy;

      await service.deleteObject('');
      await service.deleteObject(null as any);

      expect(sendSpy).not.toHaveBeenCalled();
    });

    it('should delete object without throwing on success', async () => {
      const sendSpy = jest.fn<any>().mockResolvedValue({});
      (service as any).s3Client.send = sendSpy;

      await expect(service.deleteObject('teams/team1/logo.png')).resolves.toBeUndefined();
      expect(sendSpy).toHaveBeenCalledTimes(1);
    });

    it('should catch and log error without throwing when delete fails', async () => {
      const sendSpy = jest.fn<any>().mockRejectedValue(new Error('S3 network error'));
      (service as any).s3Client.send = sendSpy;

      await expect(service.deleteObject('teams/team1/logo.png')).resolves.toBeUndefined();
      expect(sendSpy).toHaveBeenCalledTimes(1);
    });
  });
});
