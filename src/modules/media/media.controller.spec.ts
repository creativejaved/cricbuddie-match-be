import { jest } from '@jest/globals';
import { Test, TestingModule } from '@nestjs/testing';
import { MediaController } from './media.controller';
import { S3Service } from './s3.service';
import { GeneratePresignedUrlDto } from './dto/generate-presigned-url.dto';

describe('MediaController', () => {
  let controller: MediaController;

  const mockS3Service = {
    generatePresignedUploadUrl: jest.fn<any>(),
    deleteObject: jest.fn<any>(),
  };

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      controllers: [MediaController],
      providers: [
        {
          provide: S3Service,
          useValue: mockS3Service,
        },
      ],
    }).compile();

    controller = module.get<MediaController>(MediaController);
    jest.clearAllMocks();
  });

  it('should be defined', () => {
    expect(controller).toBeDefined();
  });

  it('should delegate getPresignedUploadUrl to S3Service', async () => {
    const mockResponse = {
      uploadUrl: 'https://mock-upload.url',
      s3Key: 'teams/team1/test.png',
      publicUrl: 'https://media.cricbuddie.in/teams/team1/test.png',
    };
    mockS3Service.generatePresignedUploadUrl.mockResolvedValue(mockResponse);

    const dto: GeneratePresignedUrlDto = {
      folder: 'teams',
      entityId: 'team1',
      fileType: 'image/png',
      fileSize: 1024,
    };

    const result = await controller.getPresignedUploadUrl('user-123', dto);

    expect(mockS3Service.generatePresignedUploadUrl).toHaveBeenCalledWith({
      folder: 'teams',
      entityId: 'team1',
      userId: 'user-123',
      fileType: 'image/png',
      fileSize: 1024,
    });
    expect(result).toEqual(mockResponse);
  });
});
