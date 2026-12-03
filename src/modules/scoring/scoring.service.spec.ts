import { jest } from '@jest/globals';
import { Test, TestingModule } from '@nestjs/testing';
import { getModelToken } from '@nestjs/mongoose';
import { Types } from 'mongoose';
import { BadRequestException, ForbiddenException, ValidationPipe } from '@nestjs/common';
import { ScoringService } from './scoring.service';
import { SyncBallsDto } from './dto/sync-balls.dto';
import {
  Match,
  MatchStatus,
  OfficialInviteStatus,
  OfficialRole,
  TossDecision,
} from '../../schemas/match.schema';
import { Inning } from '../../schemas/inning.schema';
import { Ball, DismissalType, ExtraType } from '../../schemas/ball.schema';
import { Tournament } from '../../schemas/tournament.schema';

describe('ScoringService', () => {
  let service: ScoringService;

  const mockMatchModel: any = jest.fn();
  const mockInningModel: any = jest.fn();
  const mockBallModel: any = jest.fn();
  const mockTournamentModel: any = jest.fn();

  const matchId = new Types.ObjectId('672000000000000000000050');
  const scorerId = new Types.ObjectId('672000000000000000000002');
  const teamAId = new Types.ObjectId('672000000000000000000010');
  const teamBId = new Types.ObjectId('672000000000000000000020');
  const batter1Id = new Types.ObjectId('672000000000000000000101');
  const batter2Id = new Types.ObjectId('672000000000000000000102');
  const bowler1Id = new Types.ObjectId('672000000000000000000201');

  let mockMatchDoc: any;
  let mockInningDoc: any;

  beforeEach(async () => {
    mockMatchDoc = {
      _id: matchId,
      status: MatchStatus.LIVE,
      createdBy: scorerId,
      currentInningsNumber: 1,
      oversPerInnings: 20,
      ballsPerOver: 6,
      lastSyncedSequence: 0,
      teamA: {
        teamId: teamAId,
        name: 'Royal Strikers',
        shortName: 'RS',
        playingXI: [
          { userId: batter1Id, fullName: 'Virat Kohli' },
          { userId: batter2Id, fullName: 'AB de Villiers' },
          { userId: new Types.ObjectId(), fullName: 'Player 3' },
          { userId: new Types.ObjectId(), fullName: 'Player 4' },
          { userId: new Types.ObjectId(), fullName: 'Player 5' },
          { userId: new Types.ObjectId(), fullName: 'Player 6' },
          { userId: new Types.ObjectId(), fullName: 'Player 7' },
          { userId: new Types.ObjectId(), fullName: 'Player 8' },
          { userId: new Types.ObjectId(), fullName: 'Player 9' },
          { userId: new Types.ObjectId(), fullName: 'Player 10' },
          { userId: new Types.ObjectId(), fullName: 'Player 11' },
        ],
        runs: 0,
        wickets: 0,
        oversText: '0.0',
      },
      teamB: {
        teamId: teamBId,
        name: 'Chennai Kings',
        shortName: 'CK',
        playingXI: [{ userId: bowler1Id, fullName: 'Jasprit Bumrah' }],
        runs: 0,
        wickets: 0,
        oversText: '0.0',
      },
      officials: {
        scorerIds: [scorerId],
        scorerId,
        activeScorerId: scorerId,
      },
      markModified: jest.fn(),
      save: jest.fn().mockResolvedValue(true),
    };

    mockInningDoc = {
      _id: new Types.ObjectId(),
      matchId,
      inningsNumber: 1,
      battingTeamId: teamAId,
      bowlingTeamId: teamBId,
      totalRuns: 0,
      totalWickets: 0,
      legalBallsBowled: 0,
      extras: { wides: 0, noBalls: 0, byes: 0, legByes: 0, penalty: 0 },
      currentState: {},
      battingCard: [],
      bowlingCard: [],
      fallOfWickets: [],
      isCompleted: false,
      markModified: jest.fn(),
      save: jest.fn().mockResolvedValue(true),
    };

    mockMatchModel.findById = jest.fn();
    mockInningModel.findOne = jest.fn();
    mockBallModel.find = jest.fn();
    mockBallModel.insertMany = jest.fn().mockResolvedValue(true);
    mockBallModel.updateMany = jest.fn().mockResolvedValue(true);
    mockTournamentModel.exists = jest.fn().mockResolvedValue(null);

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        ScoringService,
        { provide: getModelToken(Match.name), useValue: mockMatchModel },
        { provide: getModelToken(Inning.name), useValue: mockInningModel },
        { provide: getModelToken(Ball.name), useValue: mockBallModel },
        {
          provide: getModelToken(Tournament.name),
          useValue: mockTournamentModel,
        },
      ],
    }).compile();

    service = module.get<ScoringService>(ScoringService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  describe('formatOvers', () => {
    it('should format legal balls into cricket over notation', () => {
      expect(service.formatOvers(0)).toBe('0.0');
      expect(service.formatOvers(1)).toBe('0.1');
      expect(service.formatOvers(5)).toBe('0.5');
      expect(service.formatOvers(6)).toBe('1.0');
      expect(service.formatOvers(26)).toBe('4.2');
    });

    it('should format legal balls with custom ballsPerOver (e.g. 5 for THE_HUNDRED)', () => {
      expect(service.formatOvers(0, 5)).toBe('0.0');
      expect(service.formatOvers(4, 5)).toBe('0.4');
      expect(service.formatOvers(5, 5)).toBe('1.0');
      expect(service.formatOvers(12, 5)).toBe('2.2');
    });
  });

  describe('isAuthorizedScorer', () => {
    it('should authorize match creator, activeScorerId, or any scorer in scorerIds', () => {
      const coScorerId = new Types.ObjectId('672000000000000000000991');
      const testMatch: any = {
        createdBy: scorerId,
        officials: {
          scorerIds: [scorerId, coScorerId],
          activeScorerId: coScorerId,
        },
      };

      expect(
        service.isAuthorizedScorer(testMatch, scorerId.toString()),
      ).toBe(true);
      expect(
        service.isAuthorizedScorer(testMatch, coScorerId.toString()),
      ).toBe(true);
      expect(
        service.isAuthorizedScorer(
          testMatch,
          '672000000000000000000999',
        ),
      ).toBe(false);
    });

    it('should authorize match scorers with ACTIVE or legacy APPROVED status in scorers or officialInvites', () => {
      const activeScorerId = new Types.ObjectId('672000000000000000000992');
      const legacyApprovedScorerId = new Types.ObjectId(
        '672000000000000000000993',
      );
      const pendingScorerId = new Types.ObjectId('672000000000000000000994');

      const testMatch: any = {
        createdBy: scorerId,
        officials: { scorerIds: [] },
        scorers: [
          {
            userId: activeScorerId,
            role: OfficialRole.SCORER,
            status: OfficialInviteStatus.ACTIVE,
          },
          {
            userId: pendingScorerId,
            role: OfficialRole.SCORER,
            status: OfficialInviteStatus.PENDING,
          },
        ],
        officialInvites: [
          {
            userId: legacyApprovedScorerId,
            role: OfficialRole.SCORER,
            status: OfficialInviteStatus.APPROVED,
          },
        ],
      };

      expect(
        service.isAuthorizedScorer(testMatch, activeScorerId.toString()),
      ).toBe(true);
      expect(
        service.isAuthorizedScorer(
          testMatch,
          legacyApprovedScorerId.toString(),
        ),
      ).toBe(true);
      expect(
        service.isAuthorizedScorer(testMatch, pendingScorerId.toString()),
      ).toBe(false);
    });
  });

  describe('syncBalls', () => {
    it('should throw ForbiddenException if user is not authorized scorer', async () => {
      mockMatchModel.findById = jest.fn().mockResolvedValue(mockMatchDoc);

      await expect(
        service.syncBalls(
          matchId.toString(),
          '672000000000000000000999', // unauthorized user
          {
            inningsNumber: 1,
            events: [],
          },
        ),
      ).rejects.toThrow(ForbiddenException);
    });

    it('should deduplicate existing clientEventId and recompute state for new deliveries', async () => {
      mockMatchModel.findById = jest.fn().mockResolvedValue(mockMatchDoc);
      mockInningModel.findOne = jest.fn().mockResolvedValue(mockInningDoc);

      // Suppose clientEvent1 already exists, clientEvent2 is new
      mockBallModel.find = jest
        .fn()
        // 1. query for existing events
        .mockReturnValueOnce({
          lean: jest.fn().mockResolvedValue([{ clientEventId: 'evt-1' }]),
        })
        // 2. query inside recomputeInningsState for active deliveries
        .mockReturnValueOnce({
          sort: jest.fn().mockReturnValue({
            lean: jest.fn().mockResolvedValue([
              {
                sequenceNumber: 1,
                overNumber: 1,
                legalBallInOver: 1,
                strikerId: batter1Id,
                nonStrikerId: batter2Id,
                bowlerId: bowler1Id,
                runsOffBat: 4,
                extraType: ExtraType.NONE,
                extraRuns: 0,
                isLegalDelivery: true,
                isBoundaryFour: true,
                isBoundarySix: false,
                isUndone: false,
              },
            ]),
          }),
        });

      const result = await service.syncBalls(
        matchId.toString(),
        scorerId.toString(),
        {
          inningsNumber: 1,
          events: [
            {
              clientEventId: 'evt-1',
              sequenceNumber: 1,
              overNumber: 1,
              legalBallInOver: 1,
              bowlerId: bowler1Id.toString(),
              strikerId: batter1Id.toString(),
              nonStrikerId: batter2Id.toString(),
              runsOffBat: 4,
              isLegalDelivery: true,
              isBoundaryFour: true,
              recordedAt: '2026-11-20T10:00:00Z',
            },
            {
              clientEventId: 'evt-2',
              sequenceNumber: 2,
              overNumber: 1,
              legalBallInOver: 2,
              bowlerId: bowler1Id.toString(),
              strikerId: batter1Id.toString(),
              nonStrikerId: batter2Id.toString(),
              runsOffBat: 1,
              isLegalDelivery: true,
              recordedAt: '2026-11-20T10:01:00Z',
            },
          ],
        },
      );

      expect(result.duplicateCount).toBe(1);
      expect(result.syncedCount).toBe(1);
      expect(mockBallModel.insertMany).toHaveBeenCalledTimes(1);
      expect(mockInningDoc.totalRuns).toBe(4);
      expect(mockInningDoc.legalBallsBowled).toBe(1);
      expect(mockInningDoc.save).toHaveBeenCalled();
    });

    it('should reject new deliveries if innings is already completed', async () => {
      mockMatchModel.findById = jest.fn().mockResolvedValue(mockMatchDoc);
      const completedInning = {
        ...mockInningDoc,
        isCompleted: true,
        legalBallsBowled: 120,
      };
      mockInningModel.findOne = jest.fn().mockResolvedValue(completedInning);
      mockBallModel.find = jest.fn().mockReturnValue({
        lean: jest.fn().mockResolvedValue([]),
      });

      await expect(
        service.syncBalls(matchId.toString(), scorerId.toString(), {
          inningsNumber: 1,
          events: [
            {
              clientEventId: 'evt-over-limit',
              sequenceNumber: 121,
              overNumber: 21,
              legalBallInOver: 1,
              bowlerId: bowler1Id.toString(),
              strikerId: batter1Id.toString(),
              nonStrikerId: batter2Id.toString(),
              runsOffBat: 1,
              isLegalDelivery: true,
              recordedAt: '2026-11-20T11:00:00Z',
            },
          ],
        }),
      ).rejects.toThrow(BadRequestException);
    });
  });

  describe('recomputeInningsState', () => {
    it('should correctly calculate cricket rules (extras, balls faced, maidens, wickets)', async () => {
      mockMatchModel.findById = jest.fn().mockResolvedValue(mockMatchDoc);
      mockInningModel.findOne = jest.fn().mockResolvedValue(mockInningDoc);

      const activeBalls = [
        // Over 1 - Maiden by bowler1
        {
          sequenceNumber: 1,
          overNumber: 1,
          legalBallInOver: 1,
          strikerId: batter1Id,
          nonStrikerId: batter2Id,
          bowlerId: bowler1Id,
          runsOffBat: 0,
          extraType: ExtraType.NONE,
          extraRuns: 0,
          isLegalDelivery: true,
        },
        {
          sequenceNumber: 2,
          overNumber: 1,
          legalBallInOver: 2,
          strikerId: batter1Id,
          nonStrikerId: batter2Id,
          bowlerId: bowler1Id,
          runsOffBat: 0,
          extraType: ExtraType.NONE,
          extraRuns: 0,
          isLegalDelivery: true,
        },
        {
          sequenceNumber: 3,
          overNumber: 1,
          legalBallInOver: 3,
          strikerId: batter1Id,
          nonStrikerId: batter2Id,
          bowlerId: bowler1Id,
          runsOffBat: 0,
          extraType: ExtraType.NONE,
          extraRuns: 0,
          isLegalDelivery: true,
        },
        {
          sequenceNumber: 4,
          overNumber: 1,
          legalBallInOver: 4,
          strikerId: batter1Id,
          nonStrikerId: batter2Id,
          bowlerId: bowler1Id,
          runsOffBat: 0,
          extraType: ExtraType.NONE,
          extraRuns: 0,
          isLegalDelivery: true,
        },
        {
          sequenceNumber: 5,
          overNumber: 1,
          legalBallInOver: 5,
          strikerId: batter1Id,
          nonStrikerId: batter2Id,
          bowlerId: bowler1Id,
          runsOffBat: 0,
          extraType: ExtraType.NONE,
          extraRuns: 0,
          isLegalDelivery: true,
        },
        {
          sequenceNumber: 6,
          overNumber: 1,
          legalBallInOver: 6,
          strikerId: batter1Id,
          nonStrikerId: batter2Id,
          bowlerId: bowler1Id,
          runsOffBat: 0,
          extraType: ExtraType.NONE,
          extraRuns: 0,
          isLegalDelivery: true,
        },
        // Over 2: ball with WIDE (does not count ballsFaced)
        {
          sequenceNumber: 7,
          overNumber: 2,
          legalBallInOver: 1,
          strikerId: batter1Id,
          nonStrikerId: batter2Id,
          bowlerId: bowler1Id,
          runsOffBat: 0,
          extraType: ExtraType.WIDE,
          extraRuns: 1,
          isLegalDelivery: false,
        },
        // Over 2: Wicket delivery
        {
          sequenceNumber: 8,
          overNumber: 2,
          legalBallInOver: 1,
          strikerId: batter1Id,
          nonStrikerId: batter2Id,
          bowlerId: bowler1Id,
          runsOffBat: 0,
          extraType: ExtraType.NONE,
          extraRuns: 0,
          isLegalDelivery: true,
          wicket: {
            isWicket: true,
            dismissalType: DismissalType.BOWLED,
            dismissedPlayerId: batter1Id,
          },
        },
      ];

      mockBallModel.find = jest.fn().mockReturnValue({
        sort: jest.fn().mockReturnValue({
          lean: jest.fn().mockResolvedValue(activeBalls),
        }),
      });

      const result = await service.recomputeInningsState(matchId, 1);

      expect(result).not.toBeNull();
      expect(mockInningDoc.totalRuns).toBe(1); // 1 wide
      expect(mockInningDoc.totalWickets).toBe(1);
      expect(mockInningDoc.legalBallsBowled).toBe(7);
      expect(mockInningDoc.extras.wides).toBe(1);

      // Check batter1 stats: faced 6 + 1 = 7 balls (wide not counted)
      const b1 = mockInningDoc.battingCard.find(
        (b: any) => b.playerId.toString() === batter1Id.toString(),
      );
      expect(b1.ballsFaced).toBe(7);
      expect(b1.isOut).toBe(true);
      expect(b1.dismissalText).toContain('b Jasprit Bumrah');

      // Check bowler1 stats: 1 maiden in over 1, 1 wicket, 1 wide
      const bowl1 = mockInningDoc.bowlingCard.find(
        (b: any) => b.playerId.toString() === bowler1Id.toString(),
      );
      expect(bowl1.maidens).toBe(1);
      expect(bowl1.wickets).toBe(1);
      expect(bowl1.runsConceded).toBe(1);
    });
  });

  describe('undoBalls', () => {
    it('should mark deliveries as isUndone: true and recompute state', async () => {
      mockMatchModel.findById = jest.fn().mockResolvedValue(mockMatchDoc);
      mockInningModel.findOne = jest.fn().mockResolvedValue(mockInningDoc);

      mockBallModel.find = jest
        .fn()
        // find recent balls to undo
        .mockReturnValueOnce({
          sort: jest.fn().mockReturnValue({
            limit: jest.fn().mockReturnValue({
              lean: jest
                .fn()
                .mockResolvedValue([{ _id: new Types.ObjectId() }]),
            }),
          }),
        })
        // query for recomputeInningsState
        .mockReturnValueOnce({
          sort: jest.fn().mockReturnValue({
            lean: jest.fn().mockResolvedValue([]),
          }),
        });

      const result = await service.undoBalls(
        matchId.toString(),
        scorerId.toString(),
        {
          inningsNumber: 1,
          count: 1,
        },
      );

      expect(result.message).toContain('undone successfully');
      expect(mockBallModel.updateMany).toHaveBeenCalledWith(
        expect.any(Object),
        { $set: { isUndone: true } },
      );
    });
  });

  describe('getInningsBalls', () => {
    it('should return deliveries grouped by overNumber', async () => {
      const balls = [
        {
          overNumber: 1,
          bowlerId: bowler1Id,
          runsOffBat: 1,
          extraRuns: 0,
          isLegalDelivery: true,
        },
        {
          overNumber: 1,
          bowlerId: bowler1Id,
          runsOffBat: 4,
          extraRuns: 0,
          isLegalDelivery: true,
          isBoundaryFour: true,
        },
        {
          overNumber: 2,
          bowlerId: bowler1Id,
          runsOffBat: 0,
          extraRuns: 1,
          extraType: ExtraType.WIDE,
          isLegalDelivery: false,
        },
      ];

      mockBallModel.find = jest.fn().mockReturnValue({
        sort: jest.fn().mockReturnValue({
          lean: jest.fn().mockResolvedValue(balls),
        }),
      });

      const result = await service.getInningsBalls(matchId.toString(), 1);

      expect(result.length).toBe(2);
      expect(result[0].overNumber).toBe(1);
      expect(result[0].legalBalls).toBe(2);
      expect(result[0].runsInOver).toBe(5);
      expect(result[1].overNumber).toBe(2);
      expect(result[1].legalBalls).toBe(0);
      expect(result[1].runsInOver).toBe(1);
    });
  });

  describe('updateInningsState', () => {
    it('should update strike and bowler and seed cards for authorized scorer', async () => {
      mockMatchModel.findById = jest.fn().mockResolvedValue(mockMatchDoc);
      const testInning = {
        ...mockInningDoc,
        currentState: { currentOverNumber: 1 },
        battingCard: [],
        bowlingCard: [],
        markModified: jest.fn(),
        save: jest.fn().mockResolvedValue(true),
      };
      mockInningModel.findOne = jest.fn().mockResolvedValue(testInning);

      const result = await service.updateInningsState(
        matchId.toString(),
        1,
        scorerId.toString(),
        {
          strikerId: batter1Id.toString(),
          nonStrikerId: batter2Id.toString(),
          currentBowlerId: bowler1Id.toString(),
        },
      );

      expect(result.inning.currentState.strikerId.toString()).toBe(
        batter1Id.toString(),
      );
      expect(result.inning.currentState.nonStrikerId.toString()).toBe(
        batter2Id.toString(),
      );
      expect(result.inning.currentState.currentBowlerId.toString()).toBe(
        bowler1Id.toString(),
      );
      expect(result.inning.battingCard.length).toBe(2);
      expect(result.inning.bowlingCard.length).toBe(1);
      expect(testInning.save).toHaveBeenCalled();
    });

    it('should throw ForbiddenException if user is not authorized scorer', async () => {
      mockMatchModel.findById = jest.fn().mockResolvedValue(mockMatchDoc);
      const unauthorizedId = new Types.ObjectId('672000000000000000000999');

      await expect(
        service.updateInningsState(
          matchId.toString(),
          1,
          unauthorizedId.toString(),
          {
            strikerId: batter1Id.toString(),
          },
        ),
      ).rejects.toThrow(ForbiddenException);
    });
  });

  describe('recomputeInningsState with 0 balls', () => {
    it('should preserve openers in currentState and seed cards when activeBalls is empty', async () => {
      mockMatchModel.findById = jest.fn().mockResolvedValue(mockMatchDoc);
      const testInning = {
        ...mockInningDoc,
        currentState: {
          strikerId: batter1Id,
          nonStrikerId: batter2Id,
          currentBowlerId: bowler1Id,
          currentOverNumber: 1,
        },
        battingCard: [],
        bowlingCard: [],
        markModified: jest.fn(),
        save: jest.fn().mockResolvedValue(true),
      };
      mockInningModel.findOne = jest.fn().mockResolvedValue(testInning);
      mockBallModel.find = jest.fn().mockReturnValue({
        sort: jest.fn().mockReturnValue({
          lean: jest.fn().mockResolvedValue([]), // 0 active balls
        }),
      });

      const result = await service.recomputeInningsState(matchId, 1);

      expect(result).not.toBeNull();
      expect(result!.inning.currentState.strikerId).toBe(batter1Id);
      expect(result!.inning.currentState.nonStrikerId).toBe(batter2Id);
      expect(result!.inning.currentState.currentBowlerId).toBe(bowler1Id);
      expect(result!.inning.battingCard.length).toBe(2);
      expect(result!.inning.bowlingCard.length).toBe(1);
    });

    it('should mark Innings 1 isCompleted = true and status INNINGS_BREAK when legal balls reach quota', async () => {
      const matchDoc = {
        ...mockMatchDoc,
        oversPerInnings: 1,
        ballsPerOver: 6,
        status: MatchStatus.LIVE,
      };
      mockMatchModel.findById = jest.fn().mockResolvedValue(matchDoc);

      const testInning = {
        ...mockInningDoc,
        inningsNumber: 1,
        isCompleted: false,
        markModified: jest.fn(),
        save: jest.fn().mockResolvedValue(true),
      };
      mockInningModel.findOne = jest.fn().mockResolvedValue(testInning);

      const sixBalls = Array.from({ length: 6 }, (_, i) => ({
        sequenceNumber: i + 1,
        overNumber: 1,
        legalBallInOver: i + 1,
        strikerId: batter1Id,
        nonStrikerId: batter2Id,
        bowlerId: bowler1Id,
        runsOffBat: 1,
        extraType: ExtraType.NONE,
        extraRuns: 0,
        isLegalDelivery: true,
      }));

      mockBallModel.find = jest.fn().mockReturnValue({
        sort: jest.fn().mockReturnValue({
          lean: jest.fn().mockResolvedValue(sixBalls),
        }),
      });

      const result = await service.recomputeInningsState(matchId, 1);
      expect(result!.inning.isCompleted).toBe(true);
      expect(result!.match.status).toBe(MatchStatus.INNINGS_BREAK);
    });

    it('should mark Innings 2 isCompleted = true when target runs is reached', async () => {
      const matchDoc = {
        ...mockMatchDoc,
        oversPerInnings: 20,
        ballsPerOver: 6,
        currentInningsNumber: 2,
        status: MatchStatus.LIVE,
      };
      mockMatchModel.findById = jest.fn().mockResolvedValue(matchDoc);

      const testInning = {
        ...mockInningDoc,
        inningsNumber: 2,
        targetRuns: 10,
        isCompleted: false,
        markModified: jest.fn(),
        save: jest.fn().mockResolvedValue(true),
      };
      mockInningModel.findOne = jest.fn().mockResolvedValue(testInning);

      const balls = [
        {
          sequenceNumber: 1,
          overNumber: 1,
          legalBallInOver: 1,
          strikerId: batter1Id,
          nonStrikerId: batter2Id,
          bowlerId: bowler1Id,
          runsOffBat: 6,
          isBoundarySix: true,
          extraType: ExtraType.NONE,
          extraRuns: 0,
          isLegalDelivery: true,
        },
        {
          sequenceNumber: 2,
          overNumber: 1,
          legalBallInOver: 2,
          strikerId: batter1Id,
          nonStrikerId: batter2Id,
          bowlerId: bowler1Id,
          runsOffBat: 6,
          isBoundarySix: true,
          extraType: ExtraType.NONE,
          extraRuns: 0,
          isLegalDelivery: true,
        },
      ];

      mockBallModel.find = jest.fn().mockReturnValue({
        sort: jest.fn().mockReturnValue({
          lean: jest.fn().mockResolvedValue(balls),
        }),
      });

      const result = await service.recomputeInningsState(matchId, 2);
      expect(result!.inning.isCompleted).toBe(true);
      expect(result!.inning.totalRuns).toBe(12);
    });
  });

  describe('hasScoringAuthority (tournament approved scorer)', () => {
    it('should authorize an approved tournament scorer for a tournament match', async () => {
      const tournamentScorerId = new Types.ObjectId('672000000000000000000555');
      const tournamentMatch: any = {
        ...mockMatchDoc,
        tournamentId: new Types.ObjectId('672000000000000000000100'),
      };
      mockTournamentModel.exists = jest.fn().mockResolvedValue({
        _id: tournamentMatch.tournamentId,
      });

      const authorized = await service.hasScoringAuthority(
        tournamentMatch,
        tournamentScorerId.toString(),
      );

      expect(authorized).toBe(true);
      expect(mockTournamentModel.exists).toHaveBeenCalled();
    });
  });

  describe('syncBalls status transitions, idempotency, and DTO validation', () => {
    it('should validate clientDeliveryId, ballInOver, legalBallInOver=0, and nullable wicket under strict ValidationPipe', async () => {
      const pipe = new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
      });

      const payload = {
        inningsNumber: 1,
        events: [
          {
            clientDeliveryId: 'mob-deliv-1',
            overNumber: 1,
            ballInOver: 0,
            bowlerId: bowler1Id.toString(),
            strikerId: batter1Id.toString(),
            nonStrikerId: batter2Id.toString(),
            runsOffBat: 0,
            extraType: ExtraType.WIDE,
            extraRuns: 1,
            wicket: null,
          },
        ],
      };

      const parsed = await pipe.transform(payload, {
        type: 'body',
        metatype: SyncBallsDto,
      });
      expect(parsed.events[0].clientDeliveryId).toBe('mob-deliv-1');
      expect(parsed.events[0].ballInOver).toBe(0);
    });

    it('should auto-transition TOSS match with toss, Playing XI, and openers to LIVE', async () => {
      const tossMatch: any = {
        ...mockMatchDoc,
        status: MatchStatus.TOSS,
        toss: { wonByTeamId: teamAId, decision: TossDecision.BAT },
        teamB: {
          ...mockMatchDoc.teamB,
          playingXI: [
            { userId: bowler1Id, fullName: 'Jasprit Bumrah' },
            { userId: new Types.ObjectId(), fullName: 'Player B2' },
          ],
        },
      };
      mockMatchModel.findById = jest.fn().mockResolvedValue(tossMatch);

      const createdInning: any = {
        ...mockInningDoc,
        currentState: {
          strikerId: batter1Id,
          nonStrikerId: batter2Id,
          currentBowlerId: bowler1Id,
          currentOverNumber: 1,
        },
        markModified: jest.fn(),
        save: jest.fn().mockResolvedValue(true),
      };
      mockInningModel.mockImplementation((doc: any) => ({
        ...doc,
        markModified: jest.fn(),
        save: jest.fn().mockResolvedValue(true),
      }));
      mockInningModel.findOne = jest
        .fn()
        .mockResolvedValueOnce(null)
        .mockResolvedValueOnce(createdInning);
      mockBallModel.find = jest
        .fn()
        .mockReturnValueOnce({ lean: jest.fn().mockResolvedValue([]) })
        .mockReturnValueOnce({
          sort: jest.fn().mockReturnValue({
            lean: jest.fn().mockResolvedValue([
              {
                sequenceNumber: 1,
                overNumber: 1,
                legalBallInOver: 1,
                strikerId: batter1Id,
                nonStrikerId: batter2Id,
                bowlerId: bowler1Id,
                runsOffBat: 1,
                extraType: ExtraType.NONE,
                extraRuns: 0,
                isLegalDelivery: true,
              },
            ]),
          }),
        });

      const result = await service.syncBalls(
        matchId.toString(),
        scorerId.toString(),
        {
          inningsNumber: 1,
          events: [
            {
              clientDeliveryId: 'deliv-toss-1',
              sequenceNumber: 1,
              overNumber: 1,
              ballInOver: 1,
              bowlerId: bowler1Id.toString(),
              strikerId: batter1Id.toString(),
              nonStrikerId: batter2Id.toString(),
              runsOffBat: 1,
              isLegalDelivery: true,
            },
          ],
        },
      );

      expect(tossMatch.status).toBe(MatchStatus.LIVE);
      expect(result.syncedCount).toBe(1);
      expect(result.matchSummary.status).toBe(MatchStatus.LIVE);
    });

    it('should return clear 400 error if opening striker/non-striker/bowler missing when match is in TOSS', async () => {
      const tossMatch: any = {
        ...mockMatchDoc,
        status: MatchStatus.TOSS,
        toss: { wonByTeamId: teamAId, decision: TossDecision.BAT },
      };
      mockMatchModel.findById = jest.fn().mockResolvedValue(tossMatch);
      mockInningModel.findOne = jest.fn().mockResolvedValue({
        ...mockInningDoc,
        currentState: { currentOverNumber: 1 },
      });
      mockBallModel.find = jest.fn().mockReturnValueOnce({
        lean: jest.fn().mockResolvedValue([]),
      });

      await expect(
        service.syncBalls(matchId.toString(), scorerId.toString(), {
          inningsNumber: 1,
          events: [
            {
              clientEventId: 'evt-no-openers',
              sequenceNumber: 1,
              overNumber: 1,
              legalBallInOver: 1,
              bowlerId: '',
              strikerId: '',
              nonStrikerId: '',
              runsOffBat: 0,
              isLegalDelivery: true,
            } as any,
          ],
        }),
      ).rejects.toThrow(
        'Set opening striker, non-striker, and bowler before scoring',
      );
    });

    it('should return 200-compatible payload idempotently on duplicate legal slot or E11000 write error', async () => {
      mockMatchModel.findById = jest.fn().mockResolvedValue(mockMatchDoc);
      mockInningModel.findOne = jest.fn().mockResolvedValue(mockInningDoc);

      // Simulate MongoDB E11000 race condition during insertMany
      mockBallModel.find = jest
        .fn()
        .mockReturnValueOnce({ lean: jest.fn().mockResolvedValue([]) })
        .mockReturnValueOnce({
          sort: jest.fn().mockReturnValue({
            lean: jest.fn().mockResolvedValue([]),
          }),
        });
      mockBallModel.insertMany = jest.fn().mockRejectedValue({
        code: 11000,
        message: 'E11000 duplicate key error collection',
        writeErrors: [{ code: 11000 }],
      });

      const result = await service.syncBalls(
        matchId.toString(),
        scorerId.toString(),
        {
          inningsNumber: 1,
          events: [
            {
              clientDeliveryId: 'deliv-race-1',
              sequenceNumber: 1,
              overNumber: 1,
              ballInOver: 1,
              bowlerId: bowler1Id.toString(),
              strikerId: batter1Id.toString(),
              nonStrikerId: batter2Id.toString(),
              runsOffBat: 0,
              isLegalDelivery: true,
            },
          ],
        },
      );

      expect(result.syncedCount).toBe(0);
      expect(result.duplicateCount).toBe(1);
      expect(result.inning).toBeDefined();
      expect(result.matchSummary.status).toBe(MatchStatus.LIVE);
    });
  });
});
