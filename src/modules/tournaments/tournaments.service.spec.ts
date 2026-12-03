import { jest } from '@jest/globals';
import { Test, TestingModule } from '@nestjs/testing';
import { getModelToken } from '@nestjs/mongoose';
import { Types } from 'mongoose';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
} from '@nestjs/common';
import { TournamentsService } from './tournaments.service';
import {
  Tournament,
  TournamentCategory,
  TournamentFormat,
  TournamentRoundFormat,
  TournamentStatus,
  SponsorTier,
} from '../../schemas/tournament.schema';
import {
  RegistrationStatus,
  TournamentTeam,
} from '../../schemas/tournament-team.schema';
import {
  Match,
  MatchStatus,
  MatchType,
  OfficialInviteStatus,
  OfficialRole,
  PitchType,
  BallType,
} from '../../schemas/match.schema';
import { Inning } from '../../schemas/inning.schema';
import { Team } from '../../schemas/team.schema';
import { SquadRole, TeamMember } from '../../schemas/team-member.schema';
import {
  PersonnelResponseAction,
  TournamentExpertRoleType,
} from './dto/manage-personnel.dto';
import { IdentityClientService } from '../identity-client/identity-client.service';
import { S3Service } from '../media/s3.service';
import { NotificationProducerService } from '../notifications-producer/notifications-producer.service';
import { NotificationType } from '../notifications-producer/notifications-producer.constants';

describe('TournamentsService', () => {
  let service: TournamentsService;

  const mockS3Service = {
    generatePresignedUploadUrl: jest.fn(),
    deleteObject: jest.fn<any>().mockResolvedValue(undefined),
  };

  const mockNotificationProducerService = {
    emit: jest.fn<any>().mockResolvedValue(undefined),
    emitMany: jest.fn<any>().mockResolvedValue(undefined),
    resolveNotification: jest.fn<any>().mockResolvedValue(undefined),
  };

  const mockIdentityClientService = {
    getUserSnapshot: jest.fn<any>(),
    resolveExpertDirectAssignment: jest.fn<any>(),
  };

  const mockTournamentModel: any = jest.fn();
  const mockTournamentTeamModel: any = jest.fn();
  const mockMatchModel: any = jest.fn();
  const mockInningModel: any = jest.fn();
  const mockTeamModel: any = jest.fn();
  const mockTeamMemberModel: any = jest.fn();

  const organizerId = new Types.ObjectId('672000000000000000000001');
  const tournamentId = new Types.ObjectId('672000000000000000000100');
  const team1Id = new Types.ObjectId('672000000000000000000010');
  const team2Id = new Types.ObjectId('672000000000000000000020');

  let mockTournamentDoc: any;
  let mockTeam1: any;
  let mockTeam2: any;

  beforeEach(async () => {
    mockTournamentDoc = {
      _id: tournamentId,
      name: 'Delhi Premier League 2026',
      shortName: 'DPL',
      city: 'Delhi',
      ground: 'Feroz Shah Kotla',
      organizerId,
      adminIds: [organizerId],
      organizerName: 'Arun Sharma',
      organizerPhone: '+919876543210',
      organizerEmail: 'arun@dpl.com',
      category: TournamentCategory.OPEN,
      format: TournamentFormat.LEAGUE,
      matchType: MatchType.LIMITED_OVERS,
      oversPerInnings: 20,
      ballType: BallType.LEATHER,
      pitchType: PitchType.TURF,
      startDate: new Date('2026-12-01'),
      endDate: new Date('2026-12-15'),
      maxTeams: 8,
      status: TournamentStatus.UPCOMING,
      rounds: [],
      groups: [],
      pointsTablePublished: false,
      scorers: [],
      officials: [],
      awards: [],
      pointsConfig: { win: 2, loss: 0, tie: 1, noResult: 1 },
      sponsors: [],
      markModified: jest.fn(),
      save: jest.fn().mockResolvedValue(true),
    };

    mockTeam1 = {
      _id: team1Id,
      name: 'Delhi Capitals XI',
      shortName: 'DC',
      logoUrl: null,
      city: 'Delhi',
      ownerId: organizerId,
      adminIds: [organizerId],
      isActive: true,
    };

    mockTeam2 = {
      _id: team2Id,
      name: 'Noida Mavericks',
      shortName: 'NOI',
      logoUrl: null,
      city: 'Noida',
      ownerId: organizerId,
      adminIds: [organizerId],
      isActive: true,
    };

    mockTournamentModel.mockClear();
    mockTournamentTeamModel.mockClear();
    mockMatchModel.mockClear();
    mockInningModel.mockClear();
    mockTeamModel.mockClear();
    mockTeamMemberModel.mockClear();

    mockTournamentModel.findById = jest.fn();
    mockTournamentModel.findOne = jest.fn();
    mockTournamentModel.find = jest.fn();
    mockTournamentModel.countDocuments = jest.fn();
    mockTournamentModel.exists = jest.fn().mockResolvedValue(null);
    mockTournamentModel.updateMany = jest.fn().mockResolvedValue({ modifiedCount: 0 });
    mockTournamentModel.updateOne = jest.fn().mockResolvedValue({ modifiedCount: 1 });
    mockTournamentModel.findByIdAndDelete = jest.fn().mockResolvedValue(true);

    mockTournamentTeamModel.findById = jest.fn();
    mockTournamentTeamModel.findOne = jest.fn();
    mockTournamentTeamModel.find = jest.fn().mockReturnValue({
      sort: jest.fn().mockReturnValue({
        lean: jest.fn().mockResolvedValue([]),
      }),
      lean: jest.fn().mockResolvedValue([]),
    });
    mockTournamentTeamModel.countDocuments = jest.fn();
    mockTournamentTeamModel.findOneAndDelete = jest.fn();
    mockTournamentTeamModel.deleteMany = jest.fn().mockResolvedValue({ deletedCount: 0 });

    mockMatchModel.findById = jest.fn();
    mockMatchModel.find = jest.fn();
    mockMatchModel.countDocuments = jest.fn();
    mockMatchModel.exists = jest.fn().mockResolvedValue(null);
    mockMatchModel.deleteMany = jest.fn().mockResolvedValue({ deletedCount: 0 });

    mockInningModel.find = jest.fn();
    mockTeamModel.findById = jest.fn();
    mockTeamModel.find = jest.fn();
    mockTeamMemberModel.find = jest.fn().mockReturnValue({
      select: jest.fn().mockReturnValue({
        lean: jest.fn().mockResolvedValue([]),
      }),
    });
    mockS3Service.deleteObject = jest.fn<any>().mockResolvedValue(undefined);
    mockNotificationProducerService.emit.mockClear();
    mockNotificationProducerService.emitMany.mockClear();
    mockNotificationProducerService.resolveNotification.mockClear();
    mockIdentityClientService.getUserSnapshot.mockReset();
    mockIdentityClientService.resolveExpertDirectAssignment
      .mockReset()
      .mockImplementation(
        async (_u: string, _r: string, _e?: string, fallback?: boolean) =>
          fallback ?? true,
      );

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        TournamentsService,
        {
          provide: getModelToken(Tournament.name),
          useValue: mockTournamentModel,
        },
        {
          provide: getModelToken(TournamentTeam.name),
          useValue: mockTournamentTeamModel,
        },
        {
          provide: getModelToken(Match.name),
          useValue: mockMatchModel,
        },
        {
          provide: getModelToken(Inning.name),
          useValue: mockInningModel,
        },
        {
          provide: getModelToken(Team.name),
          useValue: mockTeamModel,
        },
        {
          provide: getModelToken(TeamMember.name),
          useValue: mockTeamMemberModel,
        },
        {
          provide: IdentityClientService,
          useValue: mockIdentityClientService,
        },
        {
          provide: S3Service,
          useValue: mockS3Service,
        },
        {
          provide: NotificationProducerService,
          useValue: mockNotificationProducerService,
        },
      ],
    }).compile();

    service = module.get<TournamentsService>(TournamentsService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  describe('create', () => {
    it('should create tournament with auto-derived shortName and inviteCode', async () => {
      const saveMock = jest.fn().mockResolvedValue(true);
      mockTournamentModel.mockImplementation((dto) => ({
        ...dto,
        _id: tournamentId,
        save: saveMock,
      }));

      const result = await service.create(organizerId.toString(), {
        name: 'Bengaluru Super League',
        city: 'Bengaluru',
        ground: 'Chinnaswamy Stadium',
        organizerName: 'Rahul Dravid',
        organizerPhone: '+919876543211',
        organizerEmail: 'rahul@bsl.com',
        startDate: '2026-12-01T00:00:00Z',
        endDate: '2026-12-10T00:00:00Z',
      });

      expect(result.shortName).toBe('BSL');
      expect(result.inviteCode).toBeDefined();
      expect(result.inviteCode.length).toBe(8);
      expect(result.organizerId.toString()).toBe(organizerId.toString());
      expect(saveMock).toHaveBeenCalled();
    });

    it('should persist cityId, state, and location during tournament creation', async () => {
      const saveMock = jest.fn<any>().mockResolvedValue(true);
      mockTournamentModel.mockImplementation((dto) => ({
        ...dto,
        _id: tournamentId,
        save: saveMock,
      }));

      const result = await service.create(organizerId.toString(), {
        name: 'Delhi Premier League',
        city: 'Delhi',
        cityId: 'city_delhi_101',
        state: 'Delhi',
        location: {
          type: 'Point',
          coordinates: [77.24, 28.63],
        },
        ground: 'Feroz Shah Kotla',
        organizerName: 'Arun Sharma',
        organizerPhone: '+919876543210',
        organizerEmail: 'arun@dpl.com',
        startDate: '2026-12-01T00:00:00Z',
        endDate: '2026-12-10T00:00:00Z',
      });

      expect(result.cityId).toBe('city_delhi_101');
      expect(result.state).toBe('Delhi');
      expect(result.location).toEqual({
        type: 'Point',
        coordinates: [77.24, 28.63],
      });
    });
  });

  describe('update', () => {
    it('should update flow-safe fields and delete old S3 banner if replaced', async () => {
      const existingTournament = {
        ...mockTournamentDoc,
        bannerKey: 'tournaments/tourn1/old-banner.png',
        save: jest.fn<any>().mockResolvedValue(true),
      };
      mockTournamentModel.findById = jest.fn().mockResolvedValue(existingTournament);
      mockMatchModel.exists = jest.fn().mockResolvedValue(null);

      const updated = await service.update(
        tournamentId.toString(),
        organizerId.toString(),
        {
          name: 'New Tournament Name',
          bannerUrl: 'https://new-banner.png',
          bannerKey: 'tournaments/tourn1/new-banner.png',
          groundId: 'ground_101',
          groundName: 'Wankhede Stadium',
          pitchSurface: PitchType.ASTROTURF,
          ballType: BallType.TENNIS,
          category: TournamentCategory.CORPORATE,
          description: 'Annual corporate cup',
        },
      );

      expect(existingTournament.save).toHaveBeenCalled();
      expect(existingTournament.ground).toBe('Wankhede Stadium');
      expect(existingTournament.groundName).toBe('Wankhede Stadium');
      expect(existingTournament.pitchType).toBe(PitchType.ASTROTURF);
      expect(existingTournament.pitchSurface).toBe(PitchType.ASTROTURF);
      expect(updated.description).toBe('Annual corporate cup');
      expect(mockS3Service.deleteObject).toHaveBeenCalledWith(
        'tournaments/tourn1/old-banner.png',
      );
    });

    it('should delete old S3 banner if bannerKey is set to null (cleared)', async () => {
      const existingTournament = {
        ...mockTournamentDoc,
        bannerKey: 'tournaments/tourn1/old-banner.png',
        save: jest.fn<any>().mockResolvedValue(true),
      };
      mockTournamentModel.findById = jest.fn().mockResolvedValue(existingTournament);

      await service.update(tournamentId.toString(), organizerId.toString(), {
        bannerUrl: null,
        bannerKey: null,
      });

      expect(existingTournament.save).toHaveBeenCalled();
      expect(mockS3Service.deleteObject).toHaveBeenCalledWith(
        'tournaments/tourn1/old-banner.png',
      );
    });

    it('should not delete S3 banner if bannerKey is omitted', async () => {
      const existingTournament = {
        ...mockTournamentDoc,
        bannerKey: 'tournaments/tourn1/old-banner.png',
        save: jest.fn<any>().mockResolvedValue(true),
      };
      mockTournamentModel.findById = jest.fn().mockResolvedValue(existingTournament);

      await service.update(tournamentId.toString(), organizerId.toString(), {
        city: 'Mumbai',
      });

      expect(existingTournament.save).toHaveBeenCalled();
      expect(mockS3Service.deleteObject).not.toHaveBeenCalled();
    });

    it('should reject edits if tournament status is not UPCOMING', async () => {
      const liveTournament = {
        ...mockTournamentDoc,
        status: TournamentStatus.LIVE,
        save: jest.fn<any>().mockResolvedValue(true),
      };
      mockTournamentModel.findById = jest.fn().mockResolvedValue(liveTournament);

      await expect(
        service.update(tournamentId.toString(), organizerId.toString(), {
          name: 'Blocked Edit',
        }),
      ).rejects.toThrow(BadRequestException);
    });

    it('should reject edits if any tournament match has started or completed', async () => {
      mockTournamentModel.findById = jest.fn().mockResolvedValue(mockTournamentDoc);
      mockMatchModel.exists = jest.fn().mockResolvedValue({ _id: new Types.ObjectId() });

      await expect(
        service.update(tournamentId.toString(), organizerId.toString(), {
          name: 'Blocked Edit',
        }),
      ).rejects.toThrow(BadRequestException);
    });

    it('should reject edits from non-organizer users', async () => {
      mockTournamentModel.findById = jest.fn().mockResolvedValue(mockTournamentDoc);

      await expect(
        service.update(
          tournamentId.toString(),
          new Types.ObjectId().toString(),
          { name: 'Unauthorized' },
        ),
      ).rejects.toThrow(ForbiddenException);
    });
  });

  describe('maxTeams Cap Enforcement', () => {
    it('should reject team registration when approvedTeamsCount reaches maxTeams', async () => {
      mockTournamentDoc.maxTeams = 2;
      mockTournamentModel.findById = jest.fn().mockResolvedValue(mockTournamentDoc);
      mockTeamModel.findById = jest.fn().mockResolvedValue(mockTeam1);
      mockTournamentTeamModel.findOne = jest.fn().mockResolvedValue(null);
      // Already 2 approved teams
      mockTournamentTeamModel.countDocuments = jest.fn().mockResolvedValue(2);

      await expect(
        service.registerTeam(tournamentId.toString(), organizerId.toString(), {
          teamId: team1Id.toString(),
        }),
      ).rejects.toThrow(BadRequestException);
    });

    it('should emit ADDED_TO_TOURNAMENT when team is approved in tournament', async () => {
      mockTournamentDoc.maxTeams = 8;
      mockTournamentModel.findById = jest.fn().mockResolvedValue(mockTournamentDoc);
      mockTeamModel.findById = jest.fn().mockResolvedValue(mockTeam1);
      mockTournamentTeamModel.findOne = jest.fn().mockResolvedValue(null);
      mockTournamentTeamModel.countDocuments = jest.fn().mockResolvedValue(0);

      const saveMock = jest.fn().mockResolvedValue(true);
      mockTournamentTeamModel.mockImplementation((dto) => ({
        ...dto,
        save: saveMock,
      }));

      await service.registerTeam(tournamentId.toString(), organizerId.toString(), {
        teamId: team1Id.toString(),
      });

      expect(mockNotificationProducerService.emitMany).toHaveBeenCalledWith(
        expect.arrayContaining([mockTeam1.ownerId.toString()]),
        expect.objectContaining({
          type: NotificationType.ADDED_TO_TOURNAMENT,
          title: 'Added to Tournament',
        }),
        organizerId.toString(),
      );
    });

    it('should reject approving a pending team registration when cap is reached', async () => {
      mockTournamentDoc.maxTeams = 2;
      mockTournamentModel.findById = jest.fn().mockResolvedValue(mockTournamentDoc);
      const pendingReg = {
        _id: new Types.ObjectId(),
        tournamentId,
        teamId: team1Id,
        registrationStatus: RegistrationStatus.PENDING,
        save: jest.fn().mockResolvedValue(true),
      };
      mockTournamentTeamModel.findOne = jest.fn().mockResolvedValue(pendingReg);
      mockTournamentTeamModel.countDocuments = jest.fn().mockResolvedValue(2);

      await expect(
        service.updateTeamRegistration(
          tournamentId.toString(),
          pendingReg._id.toString(),
          organizerId.toString(),
          { status: RegistrationStatus.APPROVED },
        ),
      ).rejects.toThrow(BadRequestException);
    });

    it('should be idempotent when adding a team that is already registered', async () => {
      mockTournamentModel.findById = jest.fn().mockResolvedValue(mockTournamentDoc);
      mockTeamModel.findById = jest.fn().mockResolvedValue(mockTeam1);
      const existingReg = {
        _id: new Types.ObjectId(),
        tournamentId,
        teamId: team1Id,
        registrationStatus: RegistrationStatus.APPROVED,
        teamSnapshot: {
          name: mockTeam1.name,
          shortName: mockTeam1.shortName,
          logoUrl: null,
          city: 'Delhi',
          captainName: 'Virat Kohli',
        },
        save: jest.fn<any>().mockResolvedValue(true),
      };
      mockTournamentTeamModel.findOne = jest.fn().mockResolvedValue(existingReg);

      const result = await service.registerTeam(
        tournamentId.toString(),
        organizerId.toString(),
        { teamId: team1Id.toString() },
      );

      expect(result).toBe(existingReg);
      expect(mockTournamentTeamModel).not.toHaveBeenCalled();
    });
  });

  describe('findById', () => {
    it('should return normalized tournament profile and populated team info with captainName', async () => {
      mockTournamentModel.findById = jest.fn().mockReturnValue({
        lean: jest.fn().mockResolvedValue({
          ...mockTournamentDoc,
          bannerUrl: 'https://cdn.example.com/banner.png',
        }),
      });
      mockTournamentTeamModel.find = jest.fn().mockReturnValue({
        sort: jest.fn().mockReturnValue({
          lean: jest.fn().mockResolvedValue([
            {
              _id: new Types.ObjectId(),
              tournamentId,
              teamId: team1Id,
              groupName: 'Group A',
              registrationStatus: RegistrationStatus.APPROVED,
              teamSnapshot: {
                name: 'Delhi Capitals XI',
                shortName: 'DC',
                logoUrl: 'https://cdn.example.com/dc.png',
                city: 'Delhi',
                captainName: null,
              },
            },
          ]),
        }),
      });
      mockTeamModel.find = jest.fn().mockReturnValue({
        select: jest.fn().mockReturnValue({
          lean: jest.fn().mockResolvedValue([
            {
              _id: team1Id,
              name: 'Delhi Capitals XI',
              shortName: 'DC',
              logoUrl: 'https://cdn.example.com/dc.png',
              city: 'Delhi',
            },
          ]),
        }),
      });
      mockTeamMemberModel.find = jest.fn().mockReturnValue({
        select: jest.fn().mockReturnValue({
          lean: jest.fn().mockResolvedValue([
            {
              teamId: team1Id,
              squadRole: SquadRole.CAPTAIN,
              playerSnapshot: { fullName: 'Rishabh Pant' },
            },
          ]),
        }),
      });

      const result: any = await service.findById(tournamentId.toString());

      expect(result._id).toEqual(tournamentId);
      expect(result.bannerUrl).toBe('https://cdn.example.com/banner.png');
      expect(result.pitchSurface).toBe(PitchType.TURF);
      expect(result.groundName).toBe('Feroz Shah Kotla');
      expect(result.teams).toHaveLength(1);
      expect(result.teams[0]).toEqual(
        expect.objectContaining({
          _id: team1Id,
          name: 'Delhi Capitals XI',
          logoUrl: 'https://cdn.example.com/dc.png',
          city: 'Delhi',
          captainName: 'Rishabh Pant',
        }),
      );
    });
  });

  describe('goLive', () => {
    it('should throw BadRequestException if tournament status is not UPCOMING', async () => {
      mockTournamentModel.findById = jest.fn().mockResolvedValue({
        ...mockTournamentDoc,
        status: TournamentStatus.LIVE,
      });

      await expect(
        service.goLive(tournamentId.toString(), organizerId.toString()),
      ).rejects.toThrow(BadRequestException);
    });
    it('should throw BadRequestException if approved teams count < 2', async () => {
      mockTournamentModel.findById = jest.fn().mockResolvedValue(mockTournamentDoc);
      mockTournamentTeamModel.countDocuments = jest.fn().mockResolvedValue(1);

      await expect(
        service.goLive(tournamentId.toString(), organizerId.toString()),
      ).rejects.toThrow(BadRequestException);
    });

    it('should transition to LIVE if approved teams count >= 2', async () => {
      mockTournamentModel.findById = jest.fn().mockResolvedValue(mockTournamentDoc);
      mockTournamentTeamModel.countDocuments = jest.fn().mockResolvedValue(4);

      const result = await service.goLive(
        tournamentId.toString(),
        organizerId.toString(),
      );

      expect(result.status).toBe(TournamentStatus.LIVE);
      expect(mockTournamentDoc.save).toHaveBeenCalled();
    });
  });

  describe('generateFixtures', () => {
    it('should generate round-robin match fixtures for approved teams', async () => {
      mockTournamentModel.findById = jest.fn().mockResolvedValue(mockTournamentDoc);
      mockTournamentTeamModel.find = jest.fn().mockReturnValue({
        lean: jest.fn().mockResolvedValue([
          { teamId: team1Id, groupName: 'Group A' },
          { teamId: team2Id, groupName: 'Group A' },
        ]),
      });

      mockTeamModel.find = jest.fn().mockReturnValue({
        lean: jest.fn().mockResolvedValue([mockTeam1, mockTeam2]),
      });

      const matchSaveMock = jest.fn().mockResolvedValue(true);
      mockMatchModel.mockImplementation((dto) => ({
        ...dto,
        _id: new Types.ObjectId(),
        save: matchSaveMock,
      }));

      const result = await service.generateFixtures(
        tournamentId.toString(),
        organizerId.toString(),
      );

      expect(result.matches.length).toBe(1);
      expect(result.matches[0].tournamentId.toString()).toBe(
        tournamentId.toString(),
      );
      expect(result.matches[0].tournamentMeta.stage).toBe('GROUP');
      expect(result.matches[0].tournamentMeta.groupName).toBe('Group A');
      expect(matchSaveMock).toHaveBeenCalled();
    });
  });

  describe('recalculateStandingsForTournament & NRR calculation', () => {
    it('should calculate points and apply ICC all-out overs quota for Net Run Rate', async () => {
      mockTournamentModel.findById = jest.fn().mockResolvedValue(mockTournamentDoc);

      const team1Doc = {
        _id: new Types.ObjectId(),
        tournamentId,
        teamId: team1Id,
        registrationStatus: RegistrationStatus.APPROVED,
        teamSnapshot: { name: 'Delhi Capitals XI' },
        groupName: 'Group A',
        played: 0,
        won: 0,
        lost: 0,
        points: 0,
        netRunRate: 0,
        save: jest.fn().mockResolvedValue(true),
      };

      const team2Doc = {
        _id: new Types.ObjectId(),
        tournamentId,
        teamId: team2Id,
        registrationStatus: RegistrationStatus.APPROVED,
        teamSnapshot: { name: 'Noida Mavericks' },
        groupName: 'Group A',
        played: 0,
        won: 0,
        lost: 0,
        points: 0,
        netRunRate: 0,
        save: jest.fn().mockResolvedValue(true),
      };

      mockTournamentTeamModel.find = jest.fn().mockResolvedValue([team1Doc, team2Doc]);

      const match1Id = new Types.ObjectId();
      const completedMatch = {
        _id: match1Id,
        tournamentId,
        status: MatchStatus.COMPLETED,
        oversPerInnings: 20,
        ballsPerOver: 6,
        teamA: { teamId: team1Id, playingXI: Array.from({ length: 11 }, () => ({})) },
        teamB: { teamId: team2Id, playingXI: Array.from({ length: 11 }, () => ({})) },
        result: {
          winnerTeamId: team1Id,
          isTie: false,
          isNoResult: false,
        },
      };

      mockMatchModel.find = jest.fn().mockResolvedValue([completedMatch]);

      // Team 1 scored 180 in 20.0 overs (120 legal balls)
      // Team 2 was bowled ALL OUT for 100 in only 14.0 overs (84 legal balls, but counts as 120 balls due to all-out rule)
      const inning1 = {
        matchId: match1Id,
        battingTeamId: team1Id,
        totalRuns: 180,
        legalBallsBowled: 120,
        totalWickets: 4,
      };

      const inning2 = {
        matchId: match1Id,
        battingTeamId: team2Id,
        totalRuns: 100,
        legalBallsBowled: 84,
        totalWickets: 10, // All out (maxWickets = 10)
      };

      mockInningModel.find = jest.fn().mockResolvedValue([inning1, inning2]);

      const standings = await service.recalculateStandingsForTournament(tournamentId);

      expect(standings).toBeDefined();
      // Team 1 won: 2 points
      expect(team1Doc.points).toBe(2);
      expect(team1Doc.won).toBe(1);
      // Team 1 NRR: (180 / 20) - (100 / 20) = 9.0 - 5.0 = +4.000
      expect(team1Doc.netRunRate).toBe(4);

      // Team 2 lost: 0 points
      expect(team2Doc.points).toBe(0);
      expect(team2Doc.lost).toBe(1);
      // Team 2 NRR: (100 / 20) - (180 / 20) = 5.0 - 9.0 = -4.000
      expect(team2Doc.netRunRate).toBe(-4);
    });
  });

  describe('sponsors', () => {
    it('should add and remove tournament sponsor', async () => {
      mockTournamentModel.findById = jest.fn().mockResolvedValue(mockTournamentDoc);

      const updated = await service.addSponsor(
        tournamentId.toString(),
        organizerId.toString(),
        {
          name: 'Red Bull',
          tier: SponsorTier.TITLE,
        },
      );

      expect(updated.sponsors.length).toBe(1);
      expect(updated.sponsors[0].name).toBe('Red Bull');

      const sponsorId = updated.sponsors[0]._id.toString();
      const afterRemoval = await service.removeSponsor(
        tournamentId.toString(),
        sponsorId,
        organizerId.toString(),
      );

      expect(afterRemoval.sponsors.length).toBe(0);
    });
  });

  describe('findAll', () => {
    it('should filter tournaments by cityId with fallback to city regex in $or condition', async () => {
      let capturedFilter: any = null;
      mockTournamentModel.find = jest.fn().mockImplementation((filter) => {
        capturedFilter = filter;
        return {
          sort: jest.fn().mockReturnThis(),
          skip: jest.fn().mockReturnThis(),
          limit: jest.fn().mockReturnThis(),
          lean: jest.fn().mockResolvedValue([mockTournamentDoc]),
        };
      });
      mockTournamentModel.countDocuments = jest.fn().mockResolvedValue(1);

      const result = await service.findAll({
        cityId: 'city_delhi_101',
        city: 'Delhi',
      });

      expect(result.total).toBe(1);
      expect(capturedFilter.$and).toBeDefined();

      const cityOrCondition = capturedFilter.$and.find((c: any) => c.$or);
      expect(cityOrCondition).toBeDefined();
      expect(cityOrCondition.$or).toEqual([
        { cityId: 'city_delhi_101' },
        { city: expect.any(RegExp) },
      ]);
    });
  });

  describe('maxTeams optional & limit enforcement', () => {
    it('should allow registering teams without cap when maxTeams is null (unlimited)', async () => {
      mockTournamentDoc.maxTeams = null;
      mockTournamentModel.findById = jest.fn().mockResolvedValue(mockTournamentDoc);
      mockTeamModel.findById = jest.fn().mockResolvedValue(mockTeam1);
      mockTournamentTeamModel.findOne = jest.fn().mockResolvedValue(null);
      mockTournamentTeamModel.countDocuments = jest.fn().mockResolvedValue(40);
      mockTournamentTeamModel.mockImplementation((dto) => ({
        ...dto,
        save: jest.fn<any>().mockResolvedValue(true),
      }));

      const result = await service.registerTeam(
        tournamentId.toString(),
        organizerId.toString(),
        { teamId: team1Id.toString() },
      );

      expect(result.registrationStatus).toBe(RegistrationStatus.APPROVED);
      expect(mockTournamentTeamModel.countDocuments).not.toHaveBeenCalled();
    });
  });

  describe('rounds, groups & points table', () => {
    it('should append deduplicated rounds and cascade-remove groups on deleteRound', async () => {
      mockTournamentModel.findById = jest.fn().mockResolvedValue(mockTournamentDoc);

      const afterAdd = await service.addRounds(
        tournamentId.toString(),
        organizerId.toString(),
        {
          format: TournamentRoundFormat.ROUND_ROBIN,
          rounds: ['League Stage', 'league stage', 'Semi Finals'],
        },
      );

      expect(afterAdd.rounds).toHaveLength(2);
      expect(afterAdd.rounds[0].name).toBe('League Stage');
      expect(afterAdd.rounds[0].order).toBe(1);
      expect(afterAdd.rounds[1].name).toBe('Semi Finals');
      expect(afterAdd.rounds[1].order).toBe(2);

      const round1Id = afterAdd.rounds[0]._id.toString();
      mockTournamentDoc.groups = [
        {
          _id: new Types.ObjectId(),
          roundId: round1Id,
          name: 'Group A',
          teamIds: [team1Id.toString()],
          createdAt: new Date(),
        },
      ];

      const afterRemove = await service.removeRound(
        tournamentId.toString(),
        round1Id,
        organizerId.toString(),
      );

      expect(afterRemove.rounds).toHaveLength(1);
      expect(afterRemove.groups).toHaveLength(0);
    });

    it('should reject group creation if no rounds exist or teamIds are not approved in tournament', async () => {
      mockTournamentModel.findById = jest.fn().mockResolvedValue(mockTournamentDoc);

      await expect(
        service.createGroup(tournamentId.toString(), organizerId.toString(), {
          roundId: new Types.ObjectId().toString(),
          name: 'Group A',
          teamIds: [team1Id.toString()],
        }),
      ).rejects.toThrow(BadRequestException);

      const roundId = new Types.ObjectId();
      mockTournamentDoc.rounds = [
        {
          _id: roundId,
          name: 'League',
          format: TournamentRoundFormat.ROUND_ROBIN,
          order: 1,
          createdAt: new Date(),
        },
      ];
      mockTournamentTeamModel.countDocuments = jest.fn().mockResolvedValue(1);

      await expect(
        service.createGroup(tournamentId.toString(), organizerId.toString(), {
          roundId: roundId.toString(),
          name: 'Group A',
          teamIds: [team1Id.toString(), team2Id.toString()],
        }),
      ).rejects.toThrow(BadRequestException);
    });

    it('should require rounds and groups before publishing points table and compute groupId-keyed standings', async () => {
      mockTournamentModel.findById = jest.fn().mockResolvedValue(mockTournamentDoc);

      await expect(
        service.publishPointsTable(
          tournamentId.toString(),
          organizerId.toString(),
        ),
      ).rejects.toThrow(BadRequestException);

      const roundId = new Types.ObjectId();
      const groupId = new Types.ObjectId();
      mockTournamentDoc.rounds = [
        {
          _id: roundId,
          name: 'League',
          format: TournamentRoundFormat.ROUND_ROBIN,
          order: 1,
          createdAt: new Date(),
        },
      ];
      mockTournamentDoc.groups = [
        {
          _id: groupId,
          roundId: roundId.toString(),
          name: 'Group A',
          teamIds: [team1Id.toString(), team2Id.toString()],
          createdAt: new Date(),
        },
      ];

      const published = await service.publishPointsTable(
        tournamentId.toString(),
        organizerId.toString(),
      );
      expect(published.pointsTablePublished).toBe(true);

      mockTournamentModel.findById = jest.fn().mockReturnValue({
        lean: jest.fn().mockResolvedValue({
          ...mockTournamentDoc,
          pointsTablePublished: true,
        }),
      });
      mockTournamentTeamModel.find = jest.fn().mockReturnValue({
        lean: jest.fn().mockResolvedValue([
          {
            teamId: team1Id,
            teamSnapshot: { name: 'Delhi Capitals XI', shortName: 'DC', logoUrl: null },
          },
          {
            teamId: team2Id,
            teamSnapshot: { name: 'Noida Mavericks', shortName: 'NOI', logoUrl: null },
          },
        ]),
      });
      mockMatchModel.find = jest.fn().mockReturnValue({
        lean: jest.fn().mockResolvedValue([]),
      });

      const table = await service.getPointsTable(tournamentId.toString());
      expect(table.published).toBe(true);
      expect(table.rounds).toHaveLength(1);
      expect(table.groups).toHaveLength(1);
      const groupStandings = table.standings[groupId.toString()];
      expect(groupStandings).toHaveLength(2);
      expect(groupStandings[0]).toEqual(
        expect.objectContaining({
          played: 0,
          won: 0,
          lost: 0,
          points: 0,
          nrr: 0,
        }),
      );
    });
  });

  describe('profile-aware scorers and officials', () => {
    const targetUserId = new Types.ObjectId('672000000000000000000055');

    it('should directly activate scorer when allowDirectAssignment is true (or default)', async () => {
      mockTournamentModel.findById = jest.fn().mockResolvedValue(mockTournamentDoc);
      mockIdentityClientService.getUserSnapshot.mockResolvedValue({
        userId: targetUserId.toString(),
        fullName: 'Direct Scorer',
        username: 'direct_scorer',
        playerRole: null,
        jerseyNumber: null,
        avatarUrl: null,
        allowDirectTeamAdd: true,
        allowDirectAssignment: true,
      });

      const updated = await service.inviteScorer(
        tournamentId.toString(),
        organizerId.toString(),
        { userId: targetUserId.toString(), expertId: 'exp_123' },
      );

      expect(updated.scorers).toHaveLength(1);
      expect(updated.scorers[0].status).toBe(OfficialInviteStatus.ACTIVE);
      expect(updated.scorers[0].expertId).toBe('exp_123');
      expect(mockNotificationProducerService.emit).toHaveBeenCalledWith(
        expect.objectContaining({
          userId: targetUserId.toString(),
          type: NotificationType.ADDED_TO_TOURNAMENT,
          data: {
            tournamentId: tournamentId.toString(),
            userId: targetUserId.toString(),
            expertId: 'exp_123',
            role: OfficialRole.SCORER,
          },
        }),
        organizerId.toString(),
      );
    });

    it('should save PENDING when authoritative resolveExpertDirectAssignment returns false even if DTO fallback is true', async () => {
      mockTournamentModel.findById = jest.fn().mockResolvedValue(mockTournamentDoc);
      mockIdentityClientService.getUserSnapshot.mockResolvedValue({
        userId: targetUserId.toString(),
        fullName: 'Restricted Scorer',
        username: 'restricted_scorer',
        playerRole: null,
        jerseyNumber: null,
        avatarUrl: null,
        allowDirectTeamAdd: true,
        allowDirectAssignment: true,
      });
      mockIdentityClientService.resolveExpertDirectAssignment.mockResolvedValue(false);

      const invited = await service.inviteScorer(
        tournamentId.toString(),
        organizerId.toString(),
        {
          userId: targetUserId.toString(),
          expertId: 'exp_restricted',
          allowDirectAssignment: true,
        },
      );

      expect(mockIdentityClientService.resolveExpertDirectAssignment).toHaveBeenCalledWith(
        targetUserId.toString(),
        OfficialRole.SCORER,
        'exp_restricted',
        true,
      );
      expect(invited.scorers[0].status).toBe(OfficialInviteStatus.PENDING);
      expect(mockNotificationProducerService.emit).toHaveBeenCalledWith(
        expect.objectContaining({
          userId: targetUserId.toString(),
          type: NotificationType.TOURNAMENT_EXPERT_INVITE,
          actionStatus: 'PENDING',
          data: {
            tournamentId: tournamentId.toString(),
            userId: targetUserId.toString(),
            expertId: 'exp_restricted',
            role: OfficialRole.SCORER,
          },
        }),
        organizerId.toString(),
      );
    });

    it('should add scorer as PENDING when allowDirectAssignment is false, emit TOURNAMENT_EXPERT_INVITE, and activate on respondToExpertInvite', async () => {
      mockTournamentModel.findById = jest.fn().mockResolvedValue(mockTournamentDoc);
      mockIdentityClientService.getUserSnapshot.mockResolvedValue({
        userId: targetUserId.toString(),
        fullName: 'Expert Scorer',
        username: 'expert_scorer',
        playerRole: null,
        jerseyNumber: null,
        avatarUrl: null,
        allowDirectTeamAdd: false,
        allowDirectAssignment: false,
      });

      const invited = await service.inviteScorer(
        tournamentId.toString(),
        organizerId.toString(),
        { userId: targetUserId.toString() },
      );

      expect(invited.scorers[0].status).toBe(OfficialInviteStatus.PENDING);
      expect(mockNotificationProducerService.emit).toHaveBeenCalledWith(
        expect.objectContaining({
          userId: targetUserId.toString(),
          type: NotificationType.TOURNAMENT_EXPERT_INVITE,
          actionStatus: 'PENDING',
          data: {
            tournamentId: tournamentId.toString(),
            userId: targetUserId.toString(),
            expertId: null,
            role: OfficialRole.SCORER,
          },
        }),
        organizerId.toString(),
      );

      const responded = await service.respondToExpertInvite(
        tournamentId.toString(),
        targetUserId.toString(),
        {
          roleType: TournamentExpertRoleType.SCORER,
          action: PersonnelResponseAction.APPROVED,
        },
      );

      expect(responded.scorers[0].status).toBe(OfficialInviteStatus.ACTIVE);
      expect(mockNotificationProducerService.resolveNotification).toHaveBeenCalledWith({
        type: NotificationType.TOURNAMENT_EXPERT_INVITE,
        matchData: {
          tournamentId: tournamentId.toString(),
          userId: targetUserId.toString(),
        },
        actionStatus: PersonnelResponseAction.APPROVED,
      });
    });

    it('should invite official as PENDING when allowDirectAssignment is false and remove on DECLINED', async () => {
      mockTournamentModel.findById = jest.fn().mockResolvedValue(mockTournamentDoc);
      mockIdentityClientService.getUserSnapshot.mockResolvedValue({
        userId: targetUserId.toString(),
        fullName: 'Elite Umpire',
        username: 'elite_umpire',
        playerRole: null,
        jerseyNumber: null,
        avatarUrl: null,
        allowDirectTeamAdd: false,
      });

      const invited = await service.inviteOfficial(
        tournamentId.toString(),
        organizerId.toString(),
        {
          userId: targetUserId.toString(),
          role: OfficialRole.UMPIRE,
          allowDirectAssignment: false,
        },
      );
      expect(invited.officials).toHaveLength(1);
      expect(invited.officials[0].status).toBe(OfficialInviteStatus.PENDING);

      const declined = await service.respondToExpertInvite(
        tournamentId.toString(),
        targetUserId.toString(),
        {
          roleType: TournamentExpertRoleType.OFFICIAL,
          action: PersonnelResponseAction.DECLINED,
        },
      );
      expect(declined.officials).toHaveLength(0);
      expect(mockNotificationProducerService.resolveNotification).toHaveBeenCalledWith({
        type: NotificationType.TOURNAMENT_EXPERT_INVITE,
        matchData: {
          tournamentId: tournamentId.toString(),
          userId: targetUserId.toString(),
        },
        actionStatus: PersonnelResponseAction.DECLINED,
      });
    });

    it('should allow PENDING, ACTIVE, and APPROVED in OfficialInviteStatus enum and treat legacy APPROVED as active', async () => {
      expect(Object.values(OfficialInviteStatus)).toEqual(
        expect.arrayContaining(['PENDING', 'ACTIVE', 'APPROVED']),
      );

      mockTournamentDoc.scorers = [
        {
          userId: targetUserId,
          fullName: 'Legacy Scorer',
          status: OfficialInviteStatus.APPROVED,
          addedAt: new Date(),
        },
      ];
      mockTournamentModel.findById = jest.fn().mockResolvedValue(mockTournamentDoc);

      await expect(
        service.inviteScorer(tournamentId.toString(), organizerId.toString(), {
          userId: targetUserId.toString(),
        }),
      ).rejects.toThrow(ConflictException);
    });

    it('should prevent duplicate pending scorer invites with ConflictException', async () => {
      mockTournamentDoc.scorers = [
        {
          userId: targetUserId,
          fullName: 'Expert Scorer',
          status: OfficialInviteStatus.PENDING,
          addedAt: new Date(),
        },
      ];
      mockTournamentModel.findById = jest.fn().mockResolvedValue(mockTournamentDoc);

      await expect(
        service.inviteScorer(tournamentId.toString(), organizerId.toString(), {
          userId: targetUserId.toString(),
        }),
      ).rejects.toThrow(ConflictException);
    });
  });

  describe('awards and deleteTournament', () => {
    it('should update tournament awards', async () => {
      mockTournamentModel.findById = jest.fn().mockResolvedValue(mockTournamentDoc);

      const updated = await service.updateAwards(
        tournamentId.toString(),
        organizerId.toString(),
        {
          awards: [
            {
              title: 'Player of the Series',
              playerName: 'Virat Kohli',
              teamName: 'Delhi Capitals XI',
            },
          ],
        },
      );

      expect(updated.awards).toHaveLength(1);
      expect(updated.awards[0].title).toBe('Player of the Series');
    });

    it('should block deletion if tournament has started and has completed matches, and allow when UPCOMING', async () => {
      mockTournamentModel.findById = jest.fn().mockResolvedValue({
        ...mockTournamentDoc,
        status: TournamentStatus.LIVE,
      });
      mockMatchModel.exists = jest.fn().mockResolvedValue({ _id: new Types.ObjectId() });

      await expect(
        service.deleteTournament(
          tournamentId.toString(),
          organizerId.toString(),
        ),
      ).rejects.toThrow(BadRequestException);

      mockTournamentModel.findById = jest.fn().mockResolvedValue(mockTournamentDoc);
      mockMatchModel.exists = jest.fn().mockResolvedValue(null);

      const deleted = await service.deleteTournament(
        tournamentId.toString(),
        organizerId.toString(),
      );
      expect(deleted.message).toBe('Tournament deleted successfully');
      expect(mockTournamentModel.findByIdAndDelete).toHaveBeenCalledWith(
        tournamentId,
      );
    });
  });

  describe('legacy groups sanitization, removeTeam, listing counts & tournamentCode', () => {
    it('should reset legacy string groups and backfill tournamentCode in onModuleInit', async () => {
      const legacyId = new Types.ObjectId();
      mockTournamentModel.find = jest.fn().mockReturnValue({
        select: jest.fn().mockReturnValue({
          lean: jest.fn().mockResolvedValue([{ _id: legacyId }]),
        }),
      });
      mockTournamentModel.exists = jest.fn().mockResolvedValue(null);

      await service.onModuleInit();

      expect(mockTournamentModel.updateMany).toHaveBeenCalledWith(
        {
          $or: [
            { 'groups.0': { $type: 'string' } },
            { groups: { $elemMatch: { $type: 'string' } } },
          ],
        },
        { $set: { groups: [] } },
      );
      expect(mockTournamentModel.updateOne).toHaveBeenCalledWith(
        { _id: legacyId },
        { $set: { tournamentCode: expect.stringMatching(/^\d{8,10}$/) } },
      );
    });

    it('should defensively sanitize legacy string groups before saving in addRounds', async () => {
      const legacyDoc = {
        ...mockTournamentDoc,
        groups: ['Group A'],
        rounds: [],
        markModified: jest.fn(),
        save: jest.fn<any>().mockResolvedValue(true),
      };
      mockTournamentModel.findById = jest.fn().mockResolvedValue(legacyDoc);

      const updated = await service.addRounds(
        tournamentId.toString(),
        organizerId.toString(),
        {
          format: TournamentRoundFormat.ROUND_ROBIN,
          rounds: ['League'],
        },
      );

      expect(legacyDoc.groups).toEqual([]);
      expect(updated.groups).toEqual([]);
      expect(legacyDoc.save).toHaveBeenCalled();
    });

    it('should assign unique 8-9 digit numeric tournamentCode on create and resolve via findById', async () => {
      mockTournamentModel.exists = jest.fn().mockResolvedValue(null);
      mockTournamentModel.mockImplementation((dto) => ({
        ...dto,
        _id: tournamentId,
        save: jest.fn<any>().mockResolvedValue(true),
      }));

      const created: any = await service.create(organizerId.toString(), {
        name: 'Numeric Code Cup',
        city: 'Delhi',
        ground: 'Kotla',
        organizerName: 'Arun',
        organizerPhone: '+919876543210',
        organizerEmail: 'arun@dpl.com',
        startDate: '2026-12-01T00:00:00Z',
        endDate: '2026-12-10T00:00:00Z',
      });

      expect(created.tournamentCode).toMatch(/^\d{8,9}$/);

      mockTournamentModel.findOne = jest.fn().mockReturnValue({
        lean: jest.fn().mockResolvedValue({
          ...mockTournamentDoc,
          tournamentCode: created.tournamentCode,
        }),
      });
      mockTournamentTeamModel.find = jest.fn().mockReturnValue({
        sort: jest.fn().mockReturnValue({
          lean: jest.fn().mockResolvedValue([]),
        }),
      });

      const found: any = await service.findById(created.tournamentCode);
      expect(found.tournamentCode).toBe(created.tournamentCode);
      expect(mockTournamentModel.findOne).toHaveBeenCalledWith({
        tournamentCode: created.tournamentCode,
      });
    });

    it('should return teams, teamsCount, and approvedTeamsCount in findAll', async () => {
      mockTournamentModel.find = jest.fn().mockReturnValue({
        sort: jest.fn().mockReturnThis(),
        skip: jest.fn().mockReturnThis(),
        limit: jest.fn().mockReturnThis(),
        lean: jest.fn().mockResolvedValue([{ ...mockTournamentDoc, maxTeams: 4 }]),
      });
      mockTournamentModel.countDocuments = jest.fn().mockResolvedValue(1);
      mockTournamentTeamModel.find = jest.fn().mockReturnValue({
        sort: jest.fn().mockReturnValue({
          lean: jest.fn().mockResolvedValue([
            {
              _id: new Types.ObjectId(),
              tournamentId,
              teamId: team1Id,
              registrationStatus: RegistrationStatus.APPROVED,
              groupName: 'Group A',
              teamSnapshot: {
                name: 'Delhi Capitals XI',
                shortName: 'DC',
                logoUrl: null,
                city: 'Delhi',
                captainName: null,
              },
            },
            {
              _id: new Types.ObjectId(),
              tournamentId,
              teamId: team2Id,
              registrationStatus: RegistrationStatus.APPROVED,
              groupName: 'Group A',
              teamSnapshot: {
                name: 'Noida Mavericks',
                shortName: 'NOI',
                logoUrl: null,
                city: 'Noida',
                captainName: null,
              },
            },
          ]),
        }),
      });

      const res: any = await service.findAll({});
      expect(res.items[0].teams).toHaveLength(2);
      expect(res.items[0].teamsCount).toBe(2);
      expect(res.items[0].approvedTeamsCount).toBe(2);
      expect(res.items[0].remainingSlots).toBe(2);
    });

    it('should remove team pre-match, pull from groups, and block if matches exist or started', async () => {
      const roundId = new Types.ObjectId();
      const groupId = new Types.ObjectId();
      const tournamentWithGroup = {
        ...mockTournamentDoc,
        status: TournamentStatus.UPCOMING,
        groups: [
          {
            _id: groupId,
            roundId: roundId.toString(),
            name: 'Group A',
            teamIds: [team1Id.toString(), team2Id.toString()],
            createdAt: new Date(),
          },
        ],
        markModified: jest.fn(),
        save: jest.fn<any>().mockResolvedValue(true),
      };

      // Blocked when matches exist
      mockTournamentModel.findById = jest.fn().mockResolvedValue(tournamentWithGroup);
      mockMatchModel.countDocuments = jest.fn().mockResolvedValue(1);
      await expect(
        service.removeTeam(
          tournamentId.toString(),
          team1Id.toString(),
          organizerId.toString(),
        ),
      ).rejects.toThrow(BadRequestException);

      // Succeeds when UPCOMING and 0 matches
      mockMatchModel.countDocuments = jest.fn().mockResolvedValue(0);
      mockTournamentTeamModel.findOneAndDelete = jest.fn().mockResolvedValue({
        _id: new Types.ObjectId(),
        tournamentId,
        teamId: team1Id,
      });
      mockTournamentModel.findById = jest
        .fn()
        .mockResolvedValueOnce(tournamentWithGroup)
        .mockReturnValueOnce({
          lean: jest.fn().mockResolvedValue(tournamentWithGroup),
        });
      mockTournamentTeamModel.find = jest.fn().mockReturnValue({
        sort: jest.fn().mockReturnValue({
          lean: jest.fn().mockResolvedValue([]),
        }),
      });

      const updated: any = await service.removeTeam(
        tournamentId.toString(),
        team1Id.toString(),
        organizerId.toString(),
      );

      expect(tournamentWithGroup.groups[0].teamIds).toEqual([
        team2Id.toString(),
      ]);
      expect(updated.groups[0].teamIds).toEqual([team2Id.toString()]);
    });
  });
});
