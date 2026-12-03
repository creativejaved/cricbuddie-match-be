import { jest } from '@jest/globals';
import { Test, TestingModule } from '@nestjs/testing';
import { getModelToken } from '@nestjs/mongoose';
import { Types, model, models } from 'mongoose';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  UnauthorizedException,
} from '@nestjs/common';
import { MatchesController } from './matches.controller';
import { MatchesService } from './matches.service';
import {
  Match,
  MatchSchema,
  MatchStatus,
  MatchType,
  OfficialInviteStatus,
  OfficialRole,
  PitchType,
  TossDecision,
} from '../../schemas/match.schema';
import { Inning } from '../../schemas/inning.schema';
import { Ball } from '../../schemas/ball.schema';
import { Team } from '../../schemas/team.schema';
import { MembershipStatus, TeamMember } from '../../schemas/team-member.schema';
import { PersonnelResponseAction } from '../tournaments/dto/manage-personnel.dto';
import { IdentityClientService } from '../identity-client/identity-client.service';
import { TournamentsService } from '../tournaments/tournaments.service';
import { NotificationProducerService } from '../notifications-producer/notifications-producer.service';
import { NotificationType } from '../notifications-producer/notifications-producer.constants';

describe('MatchesService', () => {
  let service: MatchesService;

  const mockNotificationProducerService = {
    emit: jest.fn<any>().mockResolvedValue(undefined),
    emitMany: jest.fn<any>().mockResolvedValue(undefined),
    resolveNotification: jest.fn<any>().mockResolvedValue(undefined),
  };

  const mockTournamentsService = {
    isApprovedTournamentScorer: jest.fn<any>().mockResolvedValue(false),
    recalculateStandingsForTournament: jest.fn<any>().mockResolvedValue(undefined),
  };

  const mockIdentityClientService = {
    getUserSnapshot: jest.fn<any>(),
    resolveExpertDirectAssignment: jest.fn<any>(),
  };

  const mockMatchModel: any = jest.fn();
  const mockInningModel: any = jest.fn();
  const mockBallModel: any = jest.fn();
  const mockTeamModel: any = jest.fn();
  const mockTeamMemberModel: any = jest.fn();

  const creatorId = new Types.ObjectId('672000000000000000000001');
  const scorerId = new Types.ObjectId('672000000000000000000002');
  const teamAId = new Types.ObjectId('672000000000000000000010');
  const teamBId = new Types.ObjectId('672000000000000000000020');
  const matchId = new Types.ObjectId('672000000000000000000050');
  const player1Id = new Types.ObjectId('672000000000000000000101');
  const player2Id = new Types.ObjectId('672000000000000000000102');

  const mockTeamA = {
    _id: teamAId,
    name: 'Royal Strikers',
    shortName: 'RS',
    logoUrl: null,
    ownerId: creatorId,
    adminIds: [creatorId],
    isActive: true,
  };

  const mockTeamB = {
    _id: teamBId,
    name: 'Chennai Kings',
    shortName: 'CK',
    logoUrl: null,
    ownerId: scorerId,
    adminIds: [scorerId],
    isActive: true,
  };

  let mockMatchDoc: any;

  beforeEach(async () => {
    mockMatchDoc = {
      _id: matchId,
      matchType: MatchType.LIMITED_OVERS,
      matchFormat: MatchType.LIMITED_OVERS,
      ballsPerOver: 6,
      pitchType: PitchType.TURF,
      oversPerInnings: 20,
      status: MatchStatus.SCHEDULED,
      createdBy: creatorId,
      currentInningsNumber: 1,
      teamA: {
        teamId: teamAId,
        name: 'Royal Strikers',
        shortName: 'RS',
        playingXI: [
          { userId: player1Id, fullName: 'Virat Kohli' },
          { userId: player2Id, fullName: 'AB de Villiers' },
        ],
        runs: 0,
        wickets: 0,
        oversText: '0.0',
      },
      teamB: {
        teamId: teamBId,
        name: 'Chennai Kings',
        shortName: 'CK',
        playingXI: [
          {
            userId: new Types.ObjectId('672000000000000000000201'),
            fullName: 'MS Dhoni',
          },
          {
            userId: new Types.ObjectId('672000000000000000000202'),
            fullName: 'Suresh Raina',
          },
        ],
        runs: 0,
        wickets: 0,
        oversText: '0.0',
      },
      venue: {
        ground: 'Chinnaswamy Stadium',
        groundName: 'Chinnaswamy Stadium',
        city: 'Bengaluru',
      },
      officials: {
        scorerIds: [scorerId],
        scorerId,
        activeScorerId: scorerId,
        umpireIds: [],
        matchRefereeId: null,
        liveStreamerIds: [],
        streamerId: null,
        commentatorIds: [],
      },
      toss: {},
      result: {},
      markModified: jest.fn(),
      save: jest.fn().mockResolvedValue(true),
      toObject: () => ({ _id: matchId }),
    };

    mockMatchModel.findOne = jest.fn();
    mockMatchModel.findById = jest.fn();
    mockMatchModel.findByIdAndUpdate = jest
      .fn()
      .mockImplementation(async (_id: any, updateOps: any) => {
        const setPath = (obj: any, path: string, val: any) => {
          const parts = path.split('.');
          let curr = obj;
          for (let i = 0; i < parts.length - 1; i++) {
            if (!curr[parts[i]]) curr[parts[i]] = {};
            curr = curr[parts[i]];
          }
          curr[parts[parts.length - 1]] = val;
        };
        const getPath = (obj: any, path: string) => {
          const parts = path.split('.');
          let curr = obj;
          for (const p of parts) {
            if (!curr) return undefined;
            curr = curr[p];
          }
          return curr;
        };

        if (updateOps?.$set) {
          for (const [k, v] of Object.entries(updateOps.$set)) {
            setPath(mockMatchDoc, k, v);
          }
        }
        if (updateOps?.$push) {
          for (const [k, v] of Object.entries(updateOps.$push)) {
            const existing = getPath(mockMatchDoc, k);
            const arr = Array.isArray(existing) ? existing : [];
            arr.push(v);
            setPath(mockMatchDoc, k, arr);
          }
        }
        if (updateOps?.$addToSet) {
          for (const [k, v] of Object.entries(updateOps.$addToSet)) {
            const existing = getPath(mockMatchDoc, k);
            const arr = Array.isArray(existing) ? existing : [];
            if (!arr.some((item: any) => item?.toString() === v?.toString())) {
              arr.push(v);
            }
            setPath(mockMatchDoc, k, arr);
          }
        }
        if (updateOps?.$pull) {
          for (const [k, cond] of Object.entries(updateOps.$pull as Record<string, any>)) {
            const existing = getPath(mockMatchDoc, k);
            if (Array.isArray(existing)) {
              const filtered = existing.filter((item: any) => {
                if (cond?.userId?.$in) {
                  const matchesUser = cond.userId.$in.some(
                    (id: any) => id?.toString() === item.userId?.toString(),
                  );
                  const matchesRole = !cond.role || item.role === cond.role;
                  const matchesStatus = !cond.status || item.status === cond.status;
                  return !(matchesUser && matchesRole && matchesStatus);
                }
                return true;
              });
              setPath(mockMatchDoc, k, filtered);
            }
          }
        }
        return mockMatchDoc;
      });
    mockMatchModel.find = jest.fn();
    mockMatchModel.countDocuments = jest.fn().mockResolvedValue(0);

    mockInningModel.findOne = jest.fn();
    mockInningModel.find = jest.fn();
    mockInningModel.updateMany = jest.fn().mockResolvedValue(true);

    mockBallModel.find = jest.fn();

    mockTeamModel.findOne = jest.fn();
    mockTeamModel.findById = jest.fn().mockReturnValue({
      lean: jest.fn().mockResolvedValue(mockTeamA),
    });
    mockTeamModel.findByIdAndUpdate = jest.fn().mockResolvedValue(true);

    mockTeamMemberModel.find = jest.fn().mockReturnValue({
      select: jest.fn().mockReturnValue({
        lean: jest.fn().mockResolvedValue([]),
      }),
    });
    mockNotificationProducerService.emit.mockClear();
    mockNotificationProducerService.emitMany.mockClear();
    mockNotificationProducerService.resolveNotification.mockClear();
    mockTournamentsService.isApprovedTournamentScorer.mockReset();
    mockTournamentsService.isApprovedTournamentScorer.mockResolvedValue(false);
    mockIdentityClientService.getUserSnapshot.mockReset();
    mockIdentityClientService.resolveExpertDirectAssignment
      .mockReset()
      .mockImplementation(
        async (_u: string, _r: string, _e?: string, fallback?: boolean) =>
          fallback ?? true,
      );

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        MatchesService,
        { provide: getModelToken(Match.name), useValue: mockMatchModel },
        { provide: getModelToken(Inning.name), useValue: mockInningModel },
        { provide: getModelToken(Ball.name), useValue: mockBallModel },
        { provide: getModelToken(Team.name), useValue: mockTeamModel },
        {
          provide: getModelToken(TeamMember.name),
          useValue: mockTeamMemberModel,
        },
        {
          provide: NotificationProducerService,
          useValue: mockNotificationProducerService,
        },
        {
          provide: TournamentsService,
          useValue: mockTournamentsService,
        },
        {
          provide: IdentityClientService,
          useValue: mockIdentityClientService,
        },
      ],
    }).compile();

    service = module.get<MatchesService>(MatchesService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  describe('createMatch', () => {
    it('should reject identical team IDs with BadRequestException', async () => {
      await expect(
        service.createMatch(creatorId.toString(), {
          teamAId: teamAId.toString(),
          teamBId: teamAId.toString(),
          matchType: MatchType.LIMITED_OVERS,
          oversPerInnings: 20,
          venue: { ground: 'Chinnaswamy', city: 'Bengaluru' },
          scheduledAt: '2026-11-20T10:00:00Z',
        }),
      ).rejects.toThrow(BadRequestException);
    });

    it('should create match when teams are distinct and valid', async () => {
      mockTeamModel.findOne = jest
        .fn()
        .mockResolvedValueOnce(mockTeamA)
        .mockResolvedValueOnce(mockTeamB);

      const saveMock = jest.fn().mockResolvedValue(true);
      mockMatchModel.mockImplementation((dto) => ({
        ...dto,
        _id: matchId,
        save: saveMock,
      }));

      const result = await service.createMatch(creatorId.toString(), {
        teamAId: teamAId.toString(),
        teamBId: teamBId.toString(),
        matchType: MatchType.LIMITED_OVERS,
        oversPerInnings: 20,
        venue: { ground: 'Chinnaswamy', city: 'Bengaluru' },
        scheduledAt: '2026-11-20T10:00:00Z',
      });

      expect(result._id).toBe(matchId);
      expect(saveMock).toHaveBeenCalled();
      expect(result.status).toBe(MatchStatus.SCHEDULED);
      expect(result.teamA.name).toBe('Royal Strikers');
      expect(result.teamB.name).toBe('Chennai Kings');
      expect(mockNotificationProducerService.emitMany).toHaveBeenCalledWith(
        expect.arrayContaining([mockTeamA.ownerId.toString(), mockTeamB.ownerId.toString()]),
        expect.objectContaining({
          type: NotificationType.ADDED_TO_MATCH,
          title: 'New Match Scheduled',
        }),
        creatorId.toString(),
      );
    });
  });

  describe('setPlayingXI', () => {
    it('should set playing XI for teamA when members are valid active squad players', async () => {
      mockMatchModel.findById = jest.fn().mockResolvedValue(mockMatchDoc);
      mockTeamModel.findById = jest.fn().mockReturnValue({
        lean: jest.fn().mockResolvedValue(mockTeamA),
      });

      mockTeamMemberModel.find = jest.fn().mockReturnValue({
        lean: jest.fn().mockResolvedValue([
          {
            userId: player1Id,
            playerSnapshot: {
              userId: player1Id,
              fullName: 'Virat Kohli',
              playerRole: 'TOP_ORDER_BATTER',
            },
            status: MembershipStatus.ACTIVE,
          },
          {
            userId: player2Id,
            playerSnapshot: {
              userId: player2Id,
              fullName: 'AB de Villiers',
              playerRole: 'MIDDLE_ORDER_BATTER',
            },
            status: MembershipStatus.ACTIVE,
          },
        ]),
      });

      const result = await service.setPlayingXI(
        matchId.toString(),
        creatorId.toString(),
        {
          teamSlot: 'teamA',
          playerUserIds: [player1Id.toString(), player2Id.toString()],
          captainId: player1Id.toString(),
          wicketKeeperId: player2Id.toString(),
        },
      );

      expect(result.teamA.playingXI.length).toBe(2);
      expect(result.teamA.captainId.toString()).toBe(player1Id.toString());
      expect(result.teamA.wicketKeeperId.toString()).toBe(player2Id.toString());
    });

    it('should throw BadRequestException if captain is not in playingXI', async () => {
      mockMatchModel.findById = jest.fn().mockResolvedValue(mockMatchDoc);
      mockTeamModel.findById = jest.fn().mockReturnValue({
        lean: jest.fn().mockResolvedValue(mockTeamA),
      });

      mockTeamMemberModel.find = jest.fn().mockReturnValue({
        lean: jest.fn().mockResolvedValue([
          {
            userId: player1Id,
            playerSnapshot: { userId: player1Id, fullName: 'Player 1' },
          },
        ]),
      });

      await expect(
        service.setPlayingXI(matchId.toString(), creatorId.toString(), {
          teamSlot: 'teamA',
          playerUserIds: [player1Id.toString()],
          captainId: player2Id.toString(), // not in playing XI
        }),
      ).rejects.toThrow(BadRequestException);
    });

    it('should throw BadRequestException if playingXI contains duplicate players', async () => {
      mockMatchModel.findById = jest.fn().mockResolvedValue(mockMatchDoc);
      mockTeamModel.findById = jest.fn().mockReturnValue({
        lean: jest.fn().mockResolvedValue(mockTeamA),
      });

      await expect(
        service.setPlayingXI(matchId.toString(), creatorId.toString(), {
          teamSlot: 'teamA',
          playerUserIds: [player1Id.toString(), player1Id.toString()],
        }),
      ).rejects.toThrow(BadRequestException);
    });

    it('should throw BadRequestException if player is already in opposing team lineup', async () => {
      const opposingPlayerId = new Types.ObjectId('672000000000000000000201');
      mockMatchModel.findById = jest.fn().mockResolvedValue(mockMatchDoc);
      mockTeamModel.findById = jest.fn().mockReturnValue({
        lean: jest.fn().mockResolvedValue(mockTeamA),
      });

      await expect(
        service.setPlayingXI(matchId.toString(), creatorId.toString(), {
          teamSlot: 'teamA',
          playerUserIds: [opposingPlayerId.toString()],
        }),
      ).rejects.toThrow(
        "Player MS Dhoni is already selected in the opposing team's Playing XI",
      );
    });
  });

  describe('recordToss', () => {
    it('should throw BadRequestException if both teams have not announced Playing XI', async () => {
      const matchWithoutLineup: any = {
        ...mockMatchDoc,
        teamA: { ...mockMatchDoc.teamA, playingXI: [] },
      };
      mockMatchModel.findById = jest.fn().mockResolvedValue(matchWithoutLineup);

      await expect(
        service.recordToss(matchId.toString(), creatorId.toString(), {
          wonByTeamId: teamAId.toString(),
          decision: TossDecision.BAT,
        }),
      ).rejects.toThrow(BadRequestException);
    });

    it('should record toss, transition to LIVE, and initialize Inning 1', async () => {
      mockMatchModel.findById = jest.fn().mockResolvedValue(mockMatchDoc);
      mockInningModel.findOne = jest.fn().mockResolvedValue(null);

      const inningSaveMock = jest.fn().mockResolvedValue(true);
      mockInningModel.mockImplementation((dto) => ({
        ...dto,
        _id: new Types.ObjectId(),
        save: inningSaveMock,
      }));

      const result = await service.recordToss(
        matchId.toString(),
        creatorId.toString(),
        {
          wonByTeamId: teamAId.toString(),
          decision: TossDecision.BAT,
        },
      );

      expect(result.match.status).toBe(MatchStatus.LIVE);
      expect(result.match.toss.decision).toBe(TossDecision.BAT);
      expect(result.inning.inningsNumber).toBe(1);
      expect(result.inning.battingTeamId).toBe(teamAId);
      expect(result.inning.bowlingTeamId).toBe(teamBId);
      expect(inningSaveMock).toHaveBeenCalled();
      expect(mockNotificationProducerService.emitMany).toHaveBeenCalledWith(
        expect.arrayContaining([player1Id.toString(), player2Id.toString()]),
        expect.objectContaining({
          type: NotificationType.MATCH_START,
          title: 'Match Live',
          body: expect.stringContaining('has started!'),
        }),
        creatorId.toString(),
      );
    });
  });

  describe('nextInnings', () => {
    it('should complete Inning 1, calculate target runs, and initialize Inning 2 with swapped teams', async () => {
      mockMatchDoc.currentInningsNumber = 1;
      mockMatchModel.findById = jest.fn().mockResolvedValue(mockMatchDoc);

      const inning1Doc = {
        _id: new Types.ObjectId(),
        inningsNumber: 1,
        totalRuns: 180,
        battingTeamId: teamAId,
        bowlingTeamId: teamBId,
        isCompleted: false,
        save: jest.fn().mockResolvedValue(true),
      };

      mockInningModel.findOne = jest
        .fn()
        .mockResolvedValueOnce(inning1Doc) // inning 1
        .mockResolvedValueOnce(null); // inning 2 not yet created

      const inning2SaveMock = jest.fn().mockResolvedValue(true);
      mockInningModel.mockImplementation((dto) => ({
        ...dto,
        save: inning2SaveMock,
      }));

      const result = await service.nextInnings(
        matchId.toString(),
        creatorId.toString(),
      );

      expect(inning1Doc.isCompleted).toBe(true);
      expect(result.match.currentInningsNumber).toBe(2);
      expect(result.inning.inningsNumber).toBe(2);
      expect(result.inning.targetRuns).toBe(181);
      expect(result.inning.battingTeamId).toBe(teamBId);
      expect(result.inning.bowlingTeamId).toBe(teamAId);
    });

    it('should initialize Inning 2 with openers and opening bowler when dto is provided', async () => {
      mockMatchDoc.currentInningsNumber = 1;
      mockMatchModel.findById = jest.fn().mockResolvedValue(mockMatchDoc);

      const inning1Doc = {
        _id: new Types.ObjectId(),
        inningsNumber: 1,
        totalRuns: 160,
        battingTeamId: teamAId,
        bowlingTeamId: teamBId,
        isCompleted: false,
        save: jest.fn().mockResolvedValue(true),
      };

      mockInningModel.findOne = jest
        .fn()
        .mockResolvedValueOnce(inning1Doc)
        .mockResolvedValueOnce(null);

      const inning2SaveMock = jest.fn().mockResolvedValue(true);
      mockInningModel.mockImplementation((dto) => ({
        ...dto,
        save: inning2SaveMock,
      }));

      const dhoniId = new Types.ObjectId('672000000000000000000201');
      const rainaId = new Types.ObjectId('672000000000000000000202');

      const result = await service.nextInnings(
        matchId.toString(),
        creatorId.toString(),
        {
          strikerId: dhoniId.toString(),
          nonStrikerId: rainaId.toString(),
          bowlerId: player1Id.toString(),
        },
      );

      expect(inning1Doc.isCompleted).toBe(true);
      expect(result.match.status).toBe(MatchStatus.LIVE);
      expect(result.match.currentInningsNumber).toBe(2);
      expect(result.inning.currentState.strikerId.toString()).toBe(
        dhoniId.toString(),
      );
      expect(result.inning.currentState.nonStrikerId.toString()).toBe(
        rainaId.toString(),
      );
      expect(result.inning.currentState.currentBowlerId.toString()).toBe(
        player1Id.toString(),
      );
      expect(result.inning.battingCard.length).toBe(2);
      expect(result.inning.bowlingCard.length).toBe(1);
    });
  });

  describe('completeMatch', () => {
    it('should finalize result, mark status COMPLETED, and increment team stats', async () => {
      mockMatchModel.findById = jest.fn().mockResolvedValue(mockMatchDoc);

      const result = await service.completeMatch(
        matchId.toString(),
        creatorId.toString(),
        {
          winnerTeamId: teamAId.toString(),
          marginText: 'Royal Strikers won by 15 runs',
        },
      );

      expect(result.status).toBe(MatchStatus.COMPLETED);
      expect(result.result.winnerTeamId.toString()).toBe(teamAId.toString());
      expect(mockTeamModel.findByIdAndUpdate).toHaveBeenCalledWith(teamAId, {
        $inc: { 'stats.matchesPlayed': 1, 'stats.won': 1 },
      });
      expect(mockTeamModel.findByIdAndUpdate).toHaveBeenCalledWith(teamBId, {
        $inc: { 'stats.matchesPlayed': 1, 'stats.lost': 1 },
      });
    });
  });

  describe('updateOfficials', () => {
    it('should update match officials when requested by authorized user', async () => {
      mockMatchModel.findById = jest.fn().mockResolvedValue(mockMatchDoc);

      const newScorerId = new Types.ObjectId('672000000000000000000088');
      const newUmpireId = new Types.ObjectId('672000000000000000000089');
      const newRefereeId = new Types.ObjectId('672000000000000000000095');
      const newStreamerId = new Types.ObjectId('672000000000000000000090');
      const newCommentatorId = new Types.ObjectId('672000000000000000000091');

      const result = await service.updateOfficials(
        matchId.toString(),
        creatorId.toString(),
        {
          scorerIds: [newScorerId.toString()],
          activeScorerId: newScorerId.toString(),
          umpireIds: [newUmpireId.toString()],
          matchRefereeId: newRefereeId.toString(),
          liveStreamerIds: [newStreamerId.toString()],
          commentatorIds: [newCommentatorId.toString()],
        },
      );

      expect(result.officials.scorerIds[0].toString()).toBe(
        newScorerId.toString(),
      );
      expect(result.officials.scorerId.toString()).toBe(newScorerId.toString());
      expect(result.officials.activeScorerId.toString()).toBe(
        newScorerId.toString(),
      );
      expect(result.officials.umpireIds[0].toString()).toBe(
        newUmpireId.toString(),
      );
      expect(result.officials.matchRefereeId.toString()).toBe(
        newRefereeId.toString(),
      );
      expect(result.officials.liveStreamerIds[0].toString()).toBe(
        newStreamerId.toString(),
      );
      expect(result.officials.streamerId.toString()).toBe(
        newStreamerId.toString(),
      );
      expect(result.officials.commentatorIds[0].toString()).toBe(
        newCommentatorId.toString(),
      );
      expect(mockMatchModel.findByIdAndUpdate).toHaveBeenCalled();
    });

    it('should throw ForbiddenException if user is not match official or creator', async () => {
      mockMatchModel.findById = jest.fn().mockResolvedValue(mockMatchDoc);
      const unauthorizedUserId = new Types.ObjectId(
        '672000000000000000000999',
      );

      await expect(
        service.updateOfficials(
          matchId.toString(),
          unauthorizedUserId.toString(),
          {
            scorerId: scorerId.toString(),
          },
        ),
      ).rejects.toThrow(ForbiddenException);
    });
  });

  describe('assignScorer', () => {
    it('should assign a new active scorer and add to scorerIds when requested by creator', async () => {
      mockMatchModel.findById = jest.fn().mockResolvedValue(mockMatchDoc);
      const newScorerId = new Types.ObjectId('672000000000000000000888');

      const result = await service.assignScorer(
        matchId.toString(),
        creatorId.toString(),
        {
          scorerUserId: newScorerId.toString(),
        },
      );

      expect(result.officials.activeScorerId.toString()).toBe(
        newScorerId.toString(),
      );
      expect(result.officials.scorerId.toString()).toBe(newScorerId.toString());
      expect(
        result.officials.scorerIds.some(
          (id: any) => id.toString() === newScorerId.toString(),
        ),
      ).toBe(true);
      expect(mockMatchModel.findByIdAndUpdate).toHaveBeenCalled();
    });

    it('should throw ForbiddenException if requester is not authorized', async () => {
      mockMatchModel.findById = jest.fn().mockResolvedValue(mockMatchDoc);
      mockTeamModel.findById = jest.fn().mockReturnValue({
        lean: jest.fn().mockResolvedValue(null),
      });
      const unauthorizedUserId = new Types.ObjectId('672000000000000000000999');

      await expect(
        service.assignScorer(
          matchId.toString(),
          unauthorizedUserId.toString(),
          {
            scorerUserId: '672000000000000000000888',
          },
        ),
      ).rejects.toThrow(ForbiddenException);
    });
  });

  describe('startMatch', () => {
    it('should start match and initialize Inning 1 with openers and bowler', async () => {
      mockMatchDoc.toss = {
        wonByTeamId: teamAId,
        decision: TossDecision.BAT,
      };
      mockMatchModel.findById = jest.fn().mockResolvedValue(mockMatchDoc);
      mockInningModel.findOne = jest.fn().mockResolvedValue(null);

      const inningSaveMock = jest.fn().mockResolvedValue(true);
      mockInningModel.mockImplementation((dto) => ({
        ...dto,
        _id: new Types.ObjectId(),
        save: inningSaveMock,
      }));

      const bowlerId = new Types.ObjectId('672000000000000000000201'); // Dhoni from teamB
      const result = await service.startMatch(
        matchId.toString(),
        creatorId.toString(),
        {
          strikerId: player1Id.toString(),
          nonStrikerId: player2Id.toString(),
          bowlerId: bowlerId.toString(),
        },
      );

      expect(result.match.status).toBe(MatchStatus.LIVE);
      expect(result.inning.currentState.strikerId.toString()).toBe(
        player1Id.toString(),
      );
      expect(result.inning.currentState.nonStrikerId.toString()).toBe(
        player2Id.toString(),
      );
      expect(result.inning.currentState.currentBowlerId.toString()).toBe(
        bowlerId.toString(),
      );
      expect(result.inning.battingCard.length).toBe(2);
      expect(result.inning.bowlingCard.length).toBe(1);
      expect(inningSaveMock).toHaveBeenCalled();
      expect(mockNotificationProducerService.emitMany).toHaveBeenCalledWith(
        expect.arrayContaining([player1Id.toString(), player2Id.toString()]),
        expect.objectContaining({
          type: NotificationType.MATCH_START,
          title: 'Match Live',
          body: expect.stringContaining('has started!'),
        }),
        creatorId.toString(),
      );
    });

    it('should reject if striker and non-striker are identical', async () => {
      mockMatchDoc.toss = {
        wonByTeamId: teamAId,
        decision: TossDecision.BAT,
      };
      mockMatchModel.findById = jest.fn().mockResolvedValue(mockMatchDoc);

      await expect(
        service.startMatch(matchId.toString(), creatorId.toString(), {
          strikerId: player1Id.toString(),
          nonStrikerId: player1Id.toString(),
        }),
      ).rejects.toThrow(BadRequestException);
    });

    it('should reject if toss is not recorded and not provided in start payload', async () => {
      mockMatchDoc.toss = null;
      mockMatchModel.findById = jest.fn().mockResolvedValue(mockMatchDoc);

      await expect(
        service.startMatch(matchId.toString(), creatorId.toString(), {}),
      ).rejects.toThrow(BadRequestException);
    });
  });

  describe('getMatches and findAll filters', () => {
    it('should compose $and filter with status, city, teamId, and userId', async () => {
      let capturedFilter: any = null;
      mockMatchModel.find = jest.fn().mockImplementation((filter) => {
        capturedFilter = filter;
        return {
          sort: jest.fn().mockReturnThis(),
          skip: jest.fn().mockReturnThis(),
          limit: jest.fn().mockReturnThis(),
          lean: jest.fn().mockResolvedValue([mockMatchDoc]),
        };
      });
      mockMatchModel.countDocuments = jest.fn().mockResolvedValue(1);

      const targetUserId = new Types.ObjectId('672000000000000000000777');
      const result = await service.findAll({
        status: MatchStatus.LIVE,
        city: 'Bengaluru',
        teamId: teamAId.toString(),
        userId: targetUserId.toString(),
      });

      expect(result.total).toBe(1);
      expect(capturedFilter.status).toBe(MatchStatus.LIVE);
      expect(capturedFilter['venue.city']).toBeDefined();
      expect(capturedFilter.$and).toBeDefined();
      expect(capturedFilter.$and.length).toBe(3); // status, teamId ($or), and userId ($or)
      expect(
        capturedFilter.$and.some(
          (c: any) => c.status === MatchStatus.LIVE,
        ),
      ).toBe(true);
    });

    it('should filter by cityId with fallback to city regex in $or condition', async () => {
      let capturedFilter: any = null;
      mockMatchModel.find = jest.fn().mockImplementation((filter) => {
        capturedFilter = filter;
        return {
          sort: jest.fn().mockReturnThis(),
          skip: jest.fn().mockReturnThis(),
          limit: jest.fn().mockReturnThis(),
          lean: jest.fn().mockResolvedValue([mockMatchDoc]),
        };
      });

      await service.findAll({
        status: MatchStatus.LIVE,
        cityId: 'city_delhi_101',
        city: 'Delhi',
      });

      expect(capturedFilter.status).toBe(MatchStatus.LIVE);
      expect(capturedFilter.$and).toBeDefined();

      const cityOrCondition = capturedFilter.$and.find((cond: any) => cond.$or);
      expect(cityOrCondition).toBeDefined();
      expect(cityOrCondition.$or).toEqual(
        expect.arrayContaining([
          { 'venue.cityId': 'city_delhi_101' },
          { cityId: 'city_delhi_101' },
          { 'venue.city': expect.any(RegExp) },
          { city: expect.any(RegExp) },
        ]),
      );
    });

    it('should persist cityId, state, and location on venue and root during createMatch', async () => {
      mockTeamModel.findOne = jest
        .fn()
        .mockResolvedValueOnce(mockTeamA)
        .mockResolvedValueOnce(mockTeamB);

      const matchSaveMock = jest.fn().mockResolvedValue(true);
      mockMatchModel.mockImplementation((doc) => ({
        ...doc,
        _id: matchId,
        save: matchSaveMock,
      }));

      const result = await service.createMatch(creatorId.toString(), {
        teamAId: teamAId.toString(),
        teamBId: teamBId.toString(),
        matchType: MatchType.LIMITED_OVERS,
        oversPerInnings: 20,
        venue: {
          ground: 'Feroz Shah Kotla',
          city: 'Delhi',
          cityId: 'city_delhi_101',
          state: 'Delhi',
          location: {
            type: 'Point',
            coordinates: [77.24, 28.63],
          },
        },
        scheduledAt: '2026-12-01T10:00:00Z',
      });

      expect(result.cityId).toBe('city_delhi_101');
      expect(result.state).toBe('Delhi');
      expect(result.location).toEqual({
        type: 'Point',
        coordinates: [77.24, 28.63],
      });
      expect(result.venue.cityId).toBe('city_delhi_101');
      expect(result.venue.state).toBe('Delhi');
      expect(result.venue.location).toEqual({
        type: 'Point',
        coordinates: [77.24, 28.63],
      });
    });
  });

  describe('profile-aware match official invites & tournament scorer authority', () => {
    const invitedUserId = new Types.ObjectId('672000000000000000000777');

    it('should directly activate match scorer when allowDirectAssignment defaults to true', async () => {
      mockMatchModel.findById = jest.fn().mockResolvedValue(mockMatchDoc);
      mockIdentityClientService.getUserSnapshot.mockResolvedValue({
        userId: invitedUserId.toString(),
        fullName: 'Quick Scorer',
        username: 'quick_scorer',
        playerRole: null,
        jerseyNumber: null,
        avatarUrl: null,
        allowDirectTeamAdd: false,
      });

      const result: any = await service.inviteOfficial(
        matchId.toString(),
        creatorId.toString(),
        { userId: invitedUserId.toString(), role: OfficialRole.SCORER, expertId: 'exp_s1' },
      );

      expect(result.officialInvites).toHaveLength(1);
      expect(result.officialInvites[0].status).toBe(OfficialInviteStatus.ACTIVE);
      expect(result.scorers).toHaveLength(1);
      expect(result.scorers[0].status).toBe(OfficialInviteStatus.ACTIVE);
      expect(result.scorers[0].expertId).toBe('exp_s1');
      expect(
        result.officials.scorerIds.some(
          (id: any) => id.toString() === invitedUserId.toString(),
        ),
      ).toBe(true);
      expect(mockNotificationProducerService.emit).toHaveBeenCalledWith(
        expect.objectContaining({
          userId: invitedUserId.toString(),
          type: NotificationType.ADDED_TO_MATCH,
          data: {
            matchId: matchId.toString(),
            userId: invitedUserId.toString(),
            expertId: 'exp_s1',
            role: OfficialRole.SCORER,
          },
        }),
        creatorId.toString(),
      );
    });

    it('should save PENDING when authoritative resolveExpertDirectAssignment returns false even if DTO fallback is true', async () => {
      mockMatchModel.findById = jest.fn().mockResolvedValue(mockMatchDoc);
      mockIdentityClientService.getUserSnapshot.mockResolvedValue({
        userId: invitedUserId.toString(),
        fullName: 'Restricted Umpire',
        username: 'restricted_umpire',
        playerRole: null,
        jerseyNumber: null,
        avatarUrl: null,
        allowDirectTeamAdd: true,
        allowDirectAssignment: true,
      });
      mockIdentityClientService.resolveExpertDirectAssignment.mockResolvedValue(false);

      const invited: any = await service.inviteOfficial(
        matchId.toString(),
        creatorId.toString(),
        {
          userId: invitedUserId.toString(),
          role: OfficialRole.UMPIRE,
          expertId: 'exp_u1',
          allowDirectAssignment: true,
        },
      );

      expect(mockIdentityClientService.resolveExpertDirectAssignment).toHaveBeenCalledWith(
        invitedUserId.toString(),
        OfficialRole.UMPIRE,
        'exp_u1',
        true,
      );
      expect(invited.officialInvites[0].status).toBe(OfficialInviteStatus.PENDING);
      expect(mockNotificationProducerService.emit).toHaveBeenCalledWith(
        expect.objectContaining({
          userId: invitedUserId.toString(),
          type: NotificationType.MATCH_EXPERT_INVITE,
          actionStatus: 'PENDING',
          data: {
            matchId: matchId.toString(),
            userId: invitedUserId.toString(),
            expertId: 'exp_u1',
            role: OfficialRole.UMPIRE,
          },
        }),
        creatorId.toString(),
      );
    });

    it('should send PENDING MATCH_EXPERT_INVITE when allowDirectAssignment is false and activate on APPROVED', async () => {
      mockMatchModel.findById = jest.fn().mockResolvedValue(mockMatchDoc);
      mockIdentityClientService.getUserSnapshot.mockResolvedValue({
        userId: invitedUserId.toString(),
        fullName: 'Pro Umpire',
        username: 'pro_umpire',
        playerRole: null,
        jerseyNumber: null,
        avatarUrl: null,
        allowDirectTeamAdd: true,
        allowDirectAssignment: false,
      });

      const invited = await service.inviteOfficial(
        matchId.toString(),
        creatorId.toString(),
        { userId: invitedUserId.toString(), role: OfficialRole.UMPIRE },
      );

      expect(invited.officialInvites[0].status).toBe(OfficialInviteStatus.PENDING);
      expect(invited.officials.umpireIds).toHaveLength(0);
      expect(mockNotificationProducerService.emit).toHaveBeenCalledWith(
        expect.objectContaining({
          userId: invitedUserId.toString(),
          type: NotificationType.MATCH_EXPERT_INVITE,
          actionStatus: 'PENDING',
        }),
        creatorId.toString(),
      );

      const approved = await service.respondToOfficialInvite(
        matchId.toString(),
        invitedUserId.toString(),
        { action: PersonnelResponseAction.APPROVED, role: OfficialRole.UMPIRE },
      );

      expect(approved.officialInvites[0].status).toBe(OfficialInviteStatus.ACTIVE);
      expect(
        approved.officials.umpireIds.some(
          (id: any) => id.toString() === invitedUserId.toString(),
        ),
      ).toBe(true);
      expect(mockNotificationProducerService.resolveNotification).toHaveBeenCalledWith({
        type: NotificationType.MATCH_EXPERT_INVITE,
        matchData: {
          matchId: matchId.toString(),
          userId: invitedUserId.toString(),
        },
        actionStatus: PersonnelResponseAction.APPROVED,
      });
    });

    it('should return scorers and officialInvites arrays from getMatchById', async () => {
      mockMatchModel.findById = jest.fn().mockReturnValue({
        lean: jest.fn().mockResolvedValue({
          ...mockMatchDoc,
          scorers: [
            {
              userId: invitedUserId,
              fullName: 'Quick Scorer',
              role: OfficialRole.SCORER,
              status: OfficialInviteStatus.PENDING,
            },
          ],
          officialInvites: [],
        }),
      });
      mockInningModel.find = jest.fn().mockReturnValue({
        sort: jest.fn().mockReturnValue({
          lean: jest.fn().mockResolvedValue([]),
        }),
      });
      mockBallModel.find = jest.fn().mockReturnValue({
        sort: jest.fn().mockReturnValue({
          limit: jest.fn().mockReturnValue({
            lean: jest.fn().mockResolvedValue([]),
          }),
        }),
      });

      const result: any = await service.getMatchById(matchId.toString());
      expect(result.scorers).toHaveLength(1);
      expect(result.scorers[0].status).toBe(OfficialInviteStatus.PENDING);
      expect(result.officialInvites).toEqual([]);
    });

    it('should authorize approved tournament scorer via hasMatchScorerAuthority', async () => {
      const tournamentMatch = {
        ...mockMatchDoc,
        tournamentId: new Types.ObjectId('672000000000000000000100'),
      };
      mockTournamentsService.isApprovedTournamentScorer.mockResolvedValue(true);

      const allowed = await service.hasMatchScorerAuthority(
        tournamentMatch,
        invitedUserId.toString(),
      );

      expect(allowed).toBe(true);
      expect(mockTournamentsService.isApprovedTournamentScorer).toHaveBeenCalledWith(
        tournamentMatch.tournamentId,
        invitedUserId.toString(),
      );
    });

    it('should authorize both ACTIVE and legacy APPROVED scorers in match.scorers / officialInvites', () => {
      const legacyScorerId = new Types.ObjectId('672000000000000000000888');
      const matchWithScorers: any = {
        ...mockMatchDoc,
        scorers: [
          {
            userId: invitedUserId,
            role: OfficialRole.SCORER,
            status: OfficialInviteStatus.ACTIVE,
          },
        ],
        officialInvites: [
          {
            userId: legacyScorerId,
            role: OfficialRole.SCORER,
            status: OfficialInviteStatus.APPROVED,
          },
        ],
      };

      expect(
        service.isMatchScorerOrCreator(
          matchWithScorers,
          invitedUserId.toString(),
        ),
      ).toBe(true);
      expect(
        service.isMatchScorerOrCreator(
          matchWithScorers,
          legacyScorerId.toString(),
        ),
      ).toBe(true);
    });
  });

  describe('MatchSchema validation & atomic official/scorer updates', () => {
    it('should validate MatchSchema with matchFormat T20 and omitted venue.ground', async () => {
      const TestMatchModel =
        models['MatchValidationTest'] ||
        model('MatchValidationTest', MatchSchema);

      const doc = new TestMatchModel({
        matchType: MatchType.T20,
        matchFormat: 'T20',
        oversPerInnings: 20,
        venue: { city: 'Bengaluru' },
        scheduledAt: new Date(),
        createdBy: creatorId,
        teamA: { teamId: teamAId, name: 'Team A', shortName: 'TA' },
        teamB: { teamId: teamBId, name: 'Team B', shortName: 'TB' },
      });

      await expect(doc.validate()).resolves.toBeUndefined();
      expect(doc.venue.ground).toBeNull();
    });

    it('should use findByIdAndUpdate atomically for inviteOfficial, respondToOfficialInvite (DECLINED), and removeOfficialInvite without full-doc save', async () => {
      const targetUserId = new Types.ObjectId('672000000000000000000777');
      mockMatchModel.findById = jest.fn().mockResolvedValue(mockMatchDoc);

      await service.inviteOfficial(
        matchId.toString(),
        creatorId.toString(),
        {
          userId: targetUserId.toString(),
          role: OfficialRole.SCORER,
          allowDirectAssignment: false,
        },
      );

      expect(mockMatchDoc.save).not.toHaveBeenCalled();
      expect(mockMatchModel.findByIdAndUpdate).toHaveBeenCalledWith(
        matchId.toString(),
        expect.objectContaining({
          $push: expect.objectContaining({
            officialInvites: expect.objectContaining({
              role: OfficialRole.SCORER,
              status: OfficialInviteStatus.PENDING,
            }),
            scorers: expect.objectContaining({
              role: OfficialRole.SCORER,
              status: OfficialInviteStatus.PENDING,
            }),
          }),
        }),
        { new: true },
      );

      await expect(
        service.inviteOfficial(matchId.toString(), creatorId.toString(), {
          userId: targetUserId.toString(),
          role: OfficialRole.SCORER,
        }),
      ).rejects.toThrow(ConflictException);

      await service.respondToOfficialInvite(
        matchId.toString(),
        targetUserId.toString(),
        { action: PersonnelResponseAction.DECLINED, role: OfficialRole.SCORER },
      );

      expect(mockMatchDoc.save).not.toHaveBeenCalled();
      expect(mockMatchDoc.officialInvites).toHaveLength(0);
      expect(mockMatchDoc.scorers).toHaveLength(0);

      await service.inviteOfficial(
        matchId.toString(),
        creatorId.toString(),
        {
          userId: targetUserId.toString(),
          role: OfficialRole.SCORER,
          allowDirectAssignment: true,
        },
      );

      expect(mockMatchDoc.officialInvites).toHaveLength(1);
      expect(mockMatchDoc.officials.scorerIds.length).toBeGreaterThanOrEqual(1);

      await service.removeOfficialInvite(
        matchId.toString(),
        targetUserId.toString(),
        creatorId.toString(),
        OfficialRole.SCORER,
      );

      expect(mockMatchDoc.save).not.toHaveBeenCalled();
      expect(mockMatchDoc.officialInvites).toHaveLength(0);
      expect(mockMatchDoc.scorers).toHaveLength(0);
    });

    it('should unwrap Mongoose subdocuments and ignore entries missing userId in respondToOfficialInvite', async () => {
      const targetUserId = new Types.ObjectId('672000000000000000000778');
      const protoInvite = Object.create(
        {
          toObject() {
            return {
              userId: targetUserId,
              expertId: 'exp_subdoc',
              fullName: 'Subdoc Scorer',
              role: OfficialRole.SCORER,
              status: OfficialInviteStatus.PENDING,
            };
          },
        },
        {
          _doc: {
            value: { userId: targetUserId, role: OfficialRole.SCORER },
            enumerable: true,
          },
        },
      );

      mockMatchDoc.officialInvites = [{ role: OfficialRole.UMPIRE } as any, protoInvite];
      mockMatchDoc.scorers = [{ fullName: 'Legacy Missing ID' } as any, protoInvite];
      mockMatchModel.findById = jest.fn().mockResolvedValue(mockMatchDoc);

      const approved = await service.respondToOfficialInvite(
        matchId.toString(),
        targetUserId.toString(),
        { action: PersonnelResponseAction.APPROVED, role: OfficialRole.SCORER },
      );

      expect(approved.officialInvites[1].status).toBe(
        OfficialInviteStatus.ACTIVE,
      );
      expect(approved.officialInvites[1].userId.toString()).toBe(
        targetUserId.toString(),
      );
      expect(
        mockNotificationProducerService.resolveNotification,
      ).toHaveBeenCalledWith({
        type: NotificationType.MATCH_EXPERT_INVITE,
        matchData: {
          matchId: matchId.toString(),
          userId: targetUserId.toString(),
        },
        actionStatus: PersonnelResponseAction.APPROVED,
      });
    });

    it('should safely resolve req.user userId/sub/_id in MatchesController.respondToExpertInvite and throw UnauthorizedException if missing', () => {
      const mockService = {
        respondToOfficialInvite: jest.fn().mockReturnValue('ok'),
      } as unknown as MatchesService;
      const controller = new MatchesController(mockService);
      const dto = {
        action: PersonnelResponseAction.APPROVED,
        role: OfficialRole.SCORER,
      };

      controller.respondToExpertInvite(
        matchId.toString(),
        { user: { sub: 'user-from-sub' } },
        dto,
      );
      expect(mockService.respondToOfficialInvite).toHaveBeenCalledWith(
        matchId.toString(),
        'user-from-sub',
        dto,
      );

      controller.respondToExpertInvite(
        matchId.toString(),
        { user: { _id: new Types.ObjectId('672000000000000000000779') } },
        dto,
      );
      expect(mockService.respondToOfficialInvite).toHaveBeenCalledWith(
        matchId.toString(),
        '672000000000000000000779',
        dto,
      );

      expect(() =>
        controller.respondToExpertInvite(matchId.toString(), { user: {} }, dto),
      ).toThrow(UnauthorizedException);
    });
  });
});
