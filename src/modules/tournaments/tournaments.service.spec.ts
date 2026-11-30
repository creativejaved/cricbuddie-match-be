import { jest } from '@jest/globals';
import { Test, TestingModule } from '@nestjs/testing';
import { getModelToken } from '@nestjs/mongoose';
import { Types } from 'mongoose';
import { BadRequestException } from '@nestjs/common';
import { TournamentsService } from './tournaments.service';
import {
  Tournament,
  TournamentCategory,
  TournamentFormat,
  TournamentStatus,
  SponsorTier,
} from '../../schemas/tournament.schema';
import {
  RegistrationStatus,
  TournamentTeam,
} from '../../schemas/tournament-team.schema';
import { Match, MatchStatus, MatchType, PitchType, BallType } from '../../schemas/match.schema';
import { Inning } from '../../schemas/inning.schema';
import { Team } from '../../schemas/team.schema';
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
  };

  const mockTournamentModel: any = jest.fn();
  const mockTournamentTeamModel: any = jest.fn();
  const mockMatchModel: any = jest.fn();
  const mockInningModel: any = jest.fn();
  const mockTeamModel: any = jest.fn();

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
      groups: ['Group A'],
      pointsConfig: { win: 2, loss: 0, tie: 1, noResult: 1 },
      sponsors: [],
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

    mockTournamentModel.findById = jest.fn();
    mockTournamentModel.findOne = jest.fn();
    mockTournamentModel.find = jest.fn();
    mockTournamentModel.countDocuments = jest.fn();

    mockTournamentTeamModel.findById = jest.fn();
    mockTournamentTeamModel.findOne = jest.fn();
    mockTournamentTeamModel.find = jest.fn();
    mockTournamentTeamModel.countDocuments = jest.fn();
    mockTournamentTeamModel.findOneAndDelete = jest.fn();

    mockMatchModel.findById = jest.fn();
    mockMatchModel.find = jest.fn();
    mockMatchModel.countDocuments = jest.fn();

    mockInningModel.find = jest.fn();
    mockTeamModel.findById = jest.fn();
    mockTeamModel.find = jest.fn();
    mockS3Service.deleteObject = jest.fn<any>().mockResolvedValue(undefined);
    mockNotificationProducerService.emit.mockClear();
    mockNotificationProducerService.emitMany.mockClear();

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
    it('should update tournament details and delete old S3 logo and banner if replaced', async () => {
      const existingTournament = {
        ...mockTournamentDoc,
        logoKey: 'tournaments/tourn1/old-logo.png',
        bannerKey: 'tournaments/tourn1/old-banner.png',
        save: jest.fn<any>().mockResolvedValue(true),
      };
      mockTournamentModel.findById = jest.fn().mockResolvedValue(existingTournament);

      await service.update(tournamentId.toString(), organizerId.toString(), {
        name: 'New Tournament Name',
        logoUrl: 'https://new-logo.png',
        logoKey: 'tournaments/tourn1/new-logo.png',
        bannerUrl: 'https://new-banner.png',
        bannerKey: 'tournaments/tourn1/new-banner.png',
      });

      expect(existingTournament.save).toHaveBeenCalled();
      expect(mockS3Service.deleteObject).toHaveBeenCalledWith('tournaments/tourn1/old-logo.png');
      expect(mockS3Service.deleteObject).toHaveBeenCalledWith('tournaments/tourn1/old-banner.png');
    });

    it('should delete old S3 logo if logoKey is set to null (cleared)', async () => {
      const existingTournament = {
        ...mockTournamentDoc,
        logoKey: 'tournaments/tourn1/old-logo.png',
        save: jest.fn<any>().mockResolvedValue(true),
      };
      mockTournamentModel.findById = jest.fn().mockResolvedValue(existingTournament);

      await service.update(tournamentId.toString(), organizerId.toString(), {
        logoUrl: null,
        logoKey: null,
      });

      expect(existingTournament.save).toHaveBeenCalled();
      expect(mockS3Service.deleteObject).toHaveBeenCalledWith('tournaments/tourn1/old-logo.png');
    });

    it('should not delete S3 objects if logoKey and bannerKey are omitted', async () => {
      const existingTournament = {
        ...mockTournamentDoc,
        logoKey: 'tournaments/tourn1/old-logo.png',
        save: jest.fn<any>().mockResolvedValue(true),
      };
      mockTournamentModel.findById = jest.fn().mockResolvedValue(existingTournament);

      await service.update(tournamentId.toString(), organizerId.toString(), {
        city: 'Mumbai',
      });

      expect(existingTournament.save).toHaveBeenCalled();
      expect(mockS3Service.deleteObject).not.toHaveBeenCalled();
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
  });

  describe('goLive', () => {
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
});
