import {
  Injectable,
  InternalServerErrorException,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { HttpService } from '@nestjs/axios';
import { firstValueFrom } from 'rxjs';
import { isAxiosError } from 'axios';
import {
  BatchSnapshotsResponse,
  PlayerSnapshotDto,
} from './interfaces/player-snapshot.interface';

@Injectable()
export class IdentityClientService {
  private readonly logger = new Logger(IdentityClientService.name);

  constructor(private readonly httpService: HttpService) {}

  /**
   * Fetch a single user's player snapshot and direct team add preference
   */
  async getUserSnapshot(userId: string): Promise<PlayerSnapshotDto> {
    try {
      const response = await firstValueFrom(
        this.httpService.get<PlayerSnapshotDto>(
          `/internal/users/${userId}/snapshot`,
        ),
      );
      return response.data;
    } catch (error: unknown) {
      if (isAxiosError(error)) {
        if (error.response?.status === 404) {
          throw new NotFoundException(
            `User ${userId} not found in identity service`,
          );
        }
        this.logger.error(
          `Failed to fetch user snapshot for ${userId}: ${error.response?.data?.message || error.message}`,
        );
      } else {
        this.logger.error(
          `Unexpected error fetching user snapshot for ${userId}`,
          error,
        );
      }
      throw new InternalServerErrorException(
        'Unable to communicate with CricBuddie Identity service',
      );
    }
  }

  /**
   * Fetch batch player snapshots for multiple user IDs in O(1)
   */
  async getBatchSnapshots(
    userIds: string[],
  ): Promise<Record<string, PlayerSnapshotDto>> {
    if (!userIds || userIds.length === 0) {
      return {};
    }

    try {
      const response = await firstValueFrom(
        this.httpService.post<BatchSnapshotsResponse>(
          '/internal/users/snapshots',
          {
            userIds,
          },
        ),
      );
      return response.data.snapshots;
    } catch (error: unknown) {
      if (isAxiosError(error)) {
        this.logger.error(
          `Failed to fetch batch snapshots: ${error.response?.data?.message || error.message}`,
        );
      } else {
        this.logger.error(
          'Unexpected error fetching batch user snapshots',
          error,
        );
      }
      throw new InternalServerErrorException(
        'Unable to communicate with CricBuddie Identity service',
      );
    }
  }

  /**
   * Extract a boolean allowDirectAssignment flag from varied identity-be response shapes
   */
  private extractDirectAssignmentFlag(
    payload: any,
    userId?: string,
    role?: string,
  ): boolean | undefined {
    if (!payload) return undefined;

    if (typeof payload.allowDirectAssignment === 'boolean') {
      return payload.allowDirectAssignment;
    }

    const nested = payload.expert || payload.data;
    if (
      nested &&
      !Array.isArray(nested) &&
      typeof nested.allowDirectAssignment === 'boolean'
    ) {
      return nested.allowDirectAssignment;
    }

    const list: any[] | null = Array.isArray(payload)
      ? payload
      : Array.isArray(payload.experts)
        ? payload.experts
        : Array.isArray(payload.users)
          ? payload.users
          : Array.isArray(payload.items)
            ? payload.items
            : Array.isArray(payload.data)
              ? payload.data
              : null;

    if (list && list.length > 0) {
      const normalizedRole = role?.toUpperCase();
      const matched =
        list.find((item) => {
          const itemUserId = (
            item?.userId?._id ||
            item?.userId ||
            item?.user?._id ||
            item?.user ||
            item?._id ||
            item?.id
          )?.toString();
          const itemRole = (item?.role || item?.expertRole || '')
            .toString()
            .toUpperCase();
          const userMatches = !userId || !itemUserId || itemUserId === userId;
          const roleMatches =
            !normalizedRole || !itemRole || itemRole === normalizedRole;
          return userMatches && roleMatches;
        }) || list[0];

      if (typeof matched?.allowDirectAssignment === 'boolean') {
        return matched.allowDirectAssignment;
      }

      const nestedExperts =
        matched?.experts || matched?.expertProfiles || matched?.expert;
      if (nestedExperts) {
        const nestedFlag = this.extractDirectAssignmentFlag(
          nestedExperts,
          userId,
          role,
        );
        if (typeof nestedFlag === 'boolean') {
          return nestedFlag;
        }
      }
    }

    return undefined;
  }

  /**
   * Resolve authoritative allowDirectAssignment for an expert from identity-be.
   * Priority:
   * 1. GET /experts/:expertId (when expertId is provided)
   * 2. GET /experts?userId=...&role=...
   * 3. GET /users/lookup?q=... (or fallbackFlag if boolean)
   * 4. Defaults to true only if neither identity-be nor fallbackFlag specifies a boolean
   */
  async resolveExpertDirectAssignment(
    userId: string,
    role: string,
    expertId?: string | null,
    fallbackFlag?: boolean,
  ): Promise<boolean> {
    const trimmedExpertId = expertId?.trim();
    if (trimmedExpertId) {
      try {
        const res = await firstValueFrom(
          this.httpService.get<any>(`/experts/${trimmedExpertId}`),
        );
        const flag = this.extractDirectAssignmentFlag(res.data, userId, role);
        if (typeof flag === 'boolean') {
          return flag;
        }
      } catch (error: unknown) {
        this.logger.debug(
          `Expert lookup /experts/${trimmedExpertId} did not yield flag: ${isAxiosError(error) ? error.message : String(error)}`,
        );
      }
    }

    try {
      const res = await firstValueFrom(
        this.httpService.get<any>('/experts', {
          params: { userId, role },
        }),
      );
      const flag = this.extractDirectAssignmentFlag(res.data, userId, role);
      if (typeof flag === 'boolean') {
        return flag;
      }
    } catch (error: unknown) {
      this.logger.debug(
        `Expert query /experts?userId=${userId}&role=${role} did not yield flag: ${isAxiosError(error) ? error.message : String(error)}`,
      );
    }

    try {
      const res = await firstValueFrom(
        this.httpService.get<any>('/users/lookup', {
          params: { q: userId },
        }),
      );
      const flag = this.extractDirectAssignmentFlag(res.data, userId, role);
      if (typeof flag === 'boolean') {
        return flag;
      }
    } catch (error: unknown) {
      this.logger.debug(
        `User lookup /users/lookup?q=${userId} did not yield flag: ${isAxiosError(error) ? error.message : String(error)}`,
      );
    }

    if (typeof fallbackFlag === 'boolean') {
      return fallbackFlag;
    }

    return true;
  }
}
