import { jest } from '@jest/globals';
import { Test, TestingModule } from '@nestjs/testing';
import { HttpService } from '@nestjs/axios';
import { of, throwError } from 'rxjs';
import { AxiosResponse, AxiosError, InternalAxiosRequestConfig } from 'axios';
import {
  NotFoundException,
  InternalServerErrorException,
} from '@nestjs/common';
import { IdentityClientService } from './identity-client.service';
import { PlayerSnapshotDto } from './interfaces/player-snapshot.interface';

describe('IdentityClientService', () => {
  let service: IdentityClientService;
  let httpService: HttpService;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        IdentityClientService,
        {
          provide: HttpService,
          useValue: {
            get: jest.fn(),
            post: jest.fn(),
          },
        },
      ],
    }).compile();

    service = module.get<IdentityClientService>(IdentityClientService);
    httpService = module.get<HttpService>(HttpService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  describe('getUserSnapshot', () => {
    it('should fetch and return player snapshot', async () => {
      const mockSnapshot: PlayerSnapshotDto = {
        userId: '672000000000000000000001',
        fullName: 'Virat Kohli',
        username: 'vkohli',
        playerRole: 'TOP_ORDER_BATTER',
        jerseyNumber: 18,
        avatarUrl: 'https://example.com/vk.jpg',
        allowDirectTeamAdd: true,
      };

      const axiosResponse: AxiosResponse = {
        data: mockSnapshot,
        status: 200,
        statusText: 'OK',
        headers: {},
        config: {} as InternalAxiosRequestConfig,
      };

      const getSpy = jest
        .spyOn(httpService, 'get')
        .mockReturnValue(of(axiosResponse));

      const result = await service.getUserSnapshot('672000000000000000000001');
      expect(result).toEqual(mockSnapshot);
      expect(getSpy).toHaveBeenCalledWith(
        '/internal/users/672000000000000000000001/snapshot',
      );
    });

    it('should throw NotFoundException if user not found (404)', async () => {
      const axiosError = new AxiosError('Not Found');
      axiosError.response = {
        status: 404,
        data: { message: 'User not found' },
        statusText: 'Not Found',
        headers: {},
        config: {} as InternalAxiosRequestConfig,
      };

      jest
        .spyOn(httpService, 'get')
        .mockReturnValue(throwError(() => axiosError));

      await expect(service.getUserSnapshot('nonexistent')).rejects.toThrow(
        NotFoundException,
      );
    });

    it('should throw InternalServerErrorException on network or 500 error', async () => {
      const axiosError = new AxiosError('Internal Error');
      axiosError.response = {
        status: 500,
        data: { message: 'Error' },
        statusText: 'Error',
        headers: {},
        config: {} as InternalAxiosRequestConfig,
      };

      jest
        .spyOn(httpService, 'get')
        .mockReturnValue(throwError(() => axiosError));

      await expect(service.getUserSnapshot('user123')).rejects.toThrow(
        InternalServerErrorException,
      );
    });
  });

  describe('getBatchSnapshots', () => {
    it('should return empty record if userIds array is empty', async () => {
      const postSpy = jest.spyOn(httpService, 'post');
      const result = await service.getBatchSnapshots([]);
      expect(result).toEqual({});
      expect(postSpy).not.toHaveBeenCalled();
    });

    it('should fetch batch snapshots successfully', async () => {
      const mockSnapshots = {
        user1: {
          userId: 'user1',
          fullName: 'Player One',
          username: 'p1',
          playerRole: null,
          jerseyNumber: null,
          avatarUrl: null,
          allowDirectTeamAdd: false,
        },
      };

      const axiosResponse: AxiosResponse = {
        data: { snapshots: mockSnapshots },
        status: 200,
        statusText: 'OK',
        headers: {},
        config: {} as InternalAxiosRequestConfig,
      };

      const postSpy = jest
        .spyOn(httpService, 'post')
        .mockReturnValue(of(axiosResponse));

      const result = await service.getBatchSnapshots(['user1']);
      expect(result).toEqual(mockSnapshots);
      expect(postSpy).toHaveBeenCalledWith('/internal/users/snapshots', {
        userIds: ['user1'],
      });
    });
  });

  describe('resolveExpertDirectAssignment', () => {
    it('returns false from /experts/:expertId even when fallbackFlag is true', async () => {
      const getSpy = jest.spyOn(httpService, 'get').mockReturnValue(
        of({
          data: { allowDirectAssignment: false },
          status: 200,
          statusText: 'OK',
          headers: {},
          config: {} as any,
        }),
      );

      const result = await service.resolveExpertDirectAssignment(
        'user-1',
        'SCORER',
        'exp-1',
        true,
      );

      expect(result).toBe(false);
      expect(getSpy).toHaveBeenCalledWith('/experts/exp-1');
    });

    it('falls back to /experts?userId=&role= when expertId is omitted', async () => {
      const getSpy = jest.spyOn(httpService, 'get').mockReturnValue(
        of({
          data: [{ userId: 'user-2', role: 'UMPIRE', allowDirectAssignment: false }],
          status: 200,
          statusText: 'OK',
          headers: {},
          config: {} as any,
        }),
      );

      const result = await service.resolveExpertDirectAssignment(
        'user-2',
        'UMPIRE',
        null,
        true,
      );

      expect(result).toBe(false);
      expect(getSpy).toHaveBeenCalledWith('/experts', {
        params: { userId: 'user-2', role: 'UMPIRE' },
      });
    });

    it('queries /users/lookup when /experts endpoints do not yield a boolean and uses fallbackFlag otherwise', async () => {
      const getSpy = jest
        .spyOn(httpService, 'get')
        .mockImplementation((url: string) => {
          if (url === '/experts') {
            return of({
              data: [],
              status: 200,
              statusText: 'OK',
              headers: {},
              config: {} as any,
            });
          }
          return of({
            data: [
              {
                userId: 'user-3',
                experts: [{ role: 'SCORER', allowDirectAssignment: false }],
              },
            ],
            status: 200,
            statusText: 'OK',
            headers: {},
            config: {} as any,
          });
        });

      const fromLookup = await service.resolveExpertDirectAssignment(
        'user-3',
        'SCORER',
        undefined,
        true,
      );
      expect(fromLookup).toBe(false);
      expect(getSpy).toHaveBeenCalledWith('/users/lookup', {
        params: { q: 'user-3' },
      });

      getSpy.mockReturnValue(
        of({
          data: [],
          status: 200,
          statusText: 'OK',
          headers: {},
          config: {} as any,
        }),
      );
      expect(
        await service.resolveExpertDirectAssignment(
          'user-4',
          'SCORER',
          undefined,
          false,
        ),
      ).toBe(false);
      expect(
        await service.resolveExpertDirectAssignment('user-5', 'SCORER'),
      ).toBe(true);
    });
  });
});
