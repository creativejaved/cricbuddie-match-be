import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { nanoid } from 'nanoid';
import {
  Tournament,
  TournamentCategory,
  TournamentDocument,
  TournamentFormat,
  TournamentStatus,
} from '../../schemas/tournament.schema';
import {
  RegistrationStatus,
  TournamentTeam,
  TournamentTeamDocument,
} from '../../schemas/tournament-team.schema';
import {
  BallType,
  Match,
  MatchDocument,
  MatchStatus,
  MatchType,
  PitchType,
} from '../../schemas/match.schema';
import { Inning, InningDocument } from '../../schemas/inning.schema';
import { Team, TeamDocument } from '../../schemas/team.schema';
import { CreateTournamentDto } from './dto/create-tournament.dto';
import { UpdateTournamentDto } from './dto/update-tournament.dto';
import { QueryTournamentsDto } from './dto/query-tournaments.dto';
import { RegisterTeamDto } from './dto/register-team.dto';
import { UpdateTeamRegistrationDto } from './dto/update-team-registration.dto';
import { AddSponsorDto } from './dto/add-sponsor.dto';
import { CreateTournamentMatchDto } from './dto/create-tournament-match.dto';
import { S3Service } from '../media/s3.service';
import { NotificationProducerService } from '../notifications-producer/notifications-producer.service';
import { NotificationType } from '../notifications-producer/notifications-producer.constants';

@Injectable()
export class TournamentsService {
  private readonly logger = new Logger(TournamentsService.name);

  constructor(
    @InjectModel(Tournament.name)
    private readonly tournamentModel: Model<TournamentDocument>,
    @InjectModel(TournamentTeam.name)
    private readonly tournamentTeamModel: Model<TournamentTeamDocument>,
    @InjectModel(Match.name)
    private readonly matchModel: Model<MatchDocument>,
    @InjectModel(Inning.name)
    private readonly inningModel: Model<InningDocument>,
    @InjectModel(Team.name)
    private readonly teamModel: Model<TeamDocument>,
    private readonly s3Service: S3Service,
    private readonly notificationProducerService: NotificationProducerService,
  ) {}

  /**
   * Helper to verify if user has administrative rights on a tournament
   */
  public isTournamentOrganizerOrAdmin(
    tournament: TournamentDocument,
    userId: string,
  ): boolean {
    const isOrganizer = tournament.organizerId.toString() === userId;
    const isAdmin = tournament.adminIds?.some(
      (id) => id.toString() === userId,
    );
    return isOrganizer || isAdmin;
  }

  /**
   * 1. Create a new tournament
   */
  async create(userId: string, dto: CreateTournamentDto) {
    const organizerId = new Types.ObjectId(userId);

    // Auto-derive shortName if omitted
    let shortName = dto.shortName?.trim().toUpperCase();
    if (!shortName) {
      shortName = dto.name
        .split(' ')
        .map((word) => word[0])
        .join('')
        .slice(0, 8)
        .toUpperCase();
      if (!shortName) {
        shortName = dto.name.slice(0, 4).toUpperCase();
      }
    }

    // Auto-generate unique inviteCode
    const inviteCode = nanoid(8).toUpperCase();

    const groups =
      dto.groups && dto.groups.length > 0 ? dto.groups : ['Group A'];

    const tournament = new this.tournamentModel({
      name: dto.name,
      shortName,
      logoUrl: dto.logoUrl || null,
      logoKey: dto.logoKey || null,
      bannerUrl: dto.bannerUrl || null,
      bannerKey: dto.bannerKey || null,
      city: dto.city,
      cityId: dto.cityId ? dto.cityId.trim() : null,
      state: dto.state ? dto.state.trim() : null,
      location: dto.location || null,
      ground: dto.ground,
      organizerId,
      adminIds: [organizerId],
      organizerName: dto.organizerName,
      organizerPhone: dto.organizerPhone,
      organizerEmail: dto.organizerEmail.toLowerCase(),
      category: dto.category || TournamentCategory.OPEN,
      format: dto.format || TournamentFormat.LEAGUE,
      matchType: dto.matchType || MatchType.LIMITED_OVERS,
      oversPerInnings: dto.oversPerInnings || 20,
      ballType: dto.ballType || BallType.LEATHER,
      pitchType: dto.pitchType || PitchType.TURF,
      startDate: new Date(dto.startDate),
      endDate: new Date(dto.endDate),
      maxTeams: dto.maxTeams,
      needsMoreTeams: dto.needsMoreTeams ?? false,
      needsOfficials: dto.needsOfficials ?? false,
      officialsNeeded: dto.officialsNeeded ?? [],
      entryFee: dto.entryFee ?? 0,
      prizePool: dto.prizePool,
      recruitmentNotes: dto.recruitmentNotes,
      inviteCode,
      status: TournamentStatus.UPCOMING,
      groups,
      pointsConfig: dto.pointsConfig || {
        win: 2,
        loss: 0,
        tie: 1,
        noResult: 1,
      },
      sponsors: [],
    });

    await tournament.save();
    return tournament;
  }

  /**
   * 2. Query paginated tournaments with filters
   */
  async findAll(query: QueryTournamentsDto, currentUserId?: string) {
    const filter: Record<string, any> = {};
    const andConditions: any[] = [];

    if (query.status) {
      filter.status = query.status;
      andConditions.push({ status: query.status });
    }

    const cityId = query.cityId?.trim();
    const city = query.city?.trim();

    if (cityId) {
      const cityRegexTarget = city || cityId;
      const cityRegex = new RegExp(
        cityRegexTarget.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'),
        'i',
      );
      andConditions.push({
        $or: [{ cityId }, { city: cityRegex }],
      });
    } else if (city) {
      andConditions.push({
        city: new RegExp(city.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i'),
      });
    }

    if (query.category) {
      andConditions.push({ category: query.category });
    }

    if (query.search) {
      const searchRegex = new RegExp(query.search.trim(), 'i');
      andConditions.push({
        $or: [{ name: searchRegex }, { city: searchRegex }, { ground: searchRegex }],
      });
    }

    if (query.myTournaments) {
      if (!currentUserId) {
        throw new ForbiddenException(
          'Authentication required to filter personal tournaments',
        );
      }
      const userObjectId = new Types.ObjectId(currentUserId);
      andConditions.push({
        $or: [
          { organizerId: userObjectId },
          { adminIds: userObjectId },
        ],
      });
    }

    if (andConditions.length > 0) {
      filter.$and = andConditions;
    }

    const page = query.page && query.page > 0 ? query.page : 1;
    const limit = query.limit && query.limit > 0 ? query.limit : 20;
    const skip = (page - 1) * limit;

    const [items, total] = await Promise.all([
      this.tournamentModel
        .find(filter)
        .sort({ startDate: -1 })
        .skip(skip)
        .limit(limit)
        .lean(),
      this.tournamentModel.countDocuments(filter),
    ]);

    return {
      items,
      total,
      page,
      limit,
    };
  }

  /**
   * 3. Get tournament details with team registration metrics
   */
  async findById(id: string) {
    if (!Types.ObjectId.isValid(id)) {
      throw new BadRequestException('Invalid tournament ID format');
    }

    const tournament = await this.tournamentModel.findById(id).lean();
    if (!tournament) {
      throw new NotFoundException('Tournament not found');
    }

    const [approvedTeamsCount, pendingTeamsCount] = await Promise.all([
      this.tournamentTeamModel.countDocuments({
        tournamentId: tournament._id,
        registrationStatus: RegistrationStatus.APPROVED,
      }),
      this.tournamentTeamModel.countDocuments({
        tournamentId: tournament._id,
        registrationStatus: RegistrationStatus.PENDING,
      }),
    ]);

    return Object.assign({}, tournament, {
      approvedTeamsCount,
      pendingTeamsCount,
      remainingSlots: Math.max(0, tournament.maxTeams - approvedTeamsCount),
    });
  }

  /**
   * 4. Update tournament details
   */
  async update(id: string, userId: string, dto: UpdateTournamentDto) {
    if (!Types.ObjectId.isValid(id)) {
      throw new BadRequestException('Invalid tournament ID format');
    }

    const tournament = await this.tournamentModel.findById(id);
    if (!tournament) {
      throw new NotFoundException('Tournament not found');
    }

    if (!this.isTournamentOrganizerOrAdmin(tournament, userId)) {
      throw new ForbiddenException(
        'Only tournament organizer or administrators can update details',
      );
    }

    if (dto.startDate) {
      dto.startDate = new Date(dto.startDate) as any;
    }
    if (dto.endDate) {
      dto.endDate = new Date(dto.endDate) as any;
    }

    const oldLogoKey = tournament.logoKey;
    const oldBannerKey = tournament.bannerKey;

    Object.assign(tournament, dto);
    await tournament.save();

    // Safe S3 replacement cleanup: delete old assets if keys were updated or cleared
    if (
      dto.logoKey !== undefined &&
      oldLogoKey &&
      oldLogoKey !== dto.logoKey
    ) {
      await this.s3Service.deleteObject(oldLogoKey);
    }

    if (
      dto.bannerKey !== undefined &&
      oldBannerKey &&
      oldBannerKey !== dto.bannerKey
    ) {
      await this.s3Service.deleteObject(oldBannerKey);
    }

    return tournament;
  }

  /**
   * 5. Transition tournament to LIVE status
   */
  async goLive(id: string, userId: string) {
    if (!Types.ObjectId.isValid(id)) {
      throw new BadRequestException('Invalid tournament ID format');
    }

    const tournament = await this.tournamentModel.findById(id);
    if (!tournament) {
      throw new NotFoundException('Tournament not found');
    }

    if (!this.isTournamentOrganizerOrAdmin(tournament, userId)) {
      throw new ForbiddenException(
        'Only tournament organizer or administrators can start the tournament',
      );
    }

    const approvedTeamsCount = await this.tournamentTeamModel.countDocuments({
      tournamentId: tournament._id,
      registrationStatus: RegistrationStatus.APPROVED,
    });

    if (approvedTeamsCount < 2) {
      throw new BadRequestException(
        'At least 2 approved teams are required to start the tournament',
      );
    }

    tournament.status = TournamentStatus.LIVE;
    await tournament.save();

    return tournament;
  }

  /**
   * 6. Register a team for the tournament
   */
  async registerTeam(tournamentId: string, userId: string, dto: RegisterTeamDto) {
    if (
      !Types.ObjectId.isValid(tournamentId) ||
      !Types.ObjectId.isValid(dto.teamId)
    ) {
      throw new BadRequestException('Invalid ID format');
    }

    const [tournament, team] = await Promise.all([
      this.tournamentModel.findById(tournamentId),
      this.teamModel.findById(dto.teamId),
    ]);

    if (!tournament) {
      throw new NotFoundException('Tournament not found');
    }
    if (!team) {
      throw new NotFoundException('Team not found');
    }

    const isOrganizerOrAdmin = this.isTournamentOrganizerOrAdmin(
      tournament,
      userId,
    );
    const isTeamAdmin =
      team.ownerId.toString() === userId ||
      team.adminIds?.some((id) => id.toString() === userId);

    if (!isOrganizerOrAdmin && !isTeamAdmin) {
      throw new ForbiddenException(
        'Only tournament organizers or team administrators can register a team',
      );
    }

    // Check duplicate
    const existing = await this.tournamentTeamModel.findOne({
      tournamentId: tournament._id,
      teamId: team._id,
    });
    if (existing) {
      throw new BadRequestException('Team is already registered for this tournament');
    }

    // Status assignment: organizer -> APPROVED; others -> PENDING
    const targetStatus = isOrganizerOrAdmin
      ? RegistrationStatus.APPROVED
      : RegistrationStatus.PENDING;

    if (targetStatus === RegistrationStatus.APPROVED) {
      const approvedCount = await this.tournamentTeamModel.countDocuments({
        tournamentId: tournament._id,
        registrationStatus: RegistrationStatus.APPROVED,
      });

      if (approvedCount >= tournament.maxTeams) {
        throw new BadRequestException(
          `Tournament team limit reached (maxTeams: ${tournament.maxTeams})`,
        );
      }
    }

    const groupName =
      dto.groupName ||
      (tournament.groups && tournament.groups[0]) ||
      'Group A';

    const tournamentTeam = new this.tournamentTeamModel({
      tournamentId: tournament._id,
      teamId: team._id,
      teamSnapshot: {
        name: team.name,
        shortName: team.shortName,
        logoUrl: team.logoUrl,
        city: team.city,
      },
      groupName,
      registrationStatus: targetStatus,
    });

    await tournamentTeam.save();

    if (targetStatus === RegistrationStatus.APPROVED) {
      const teamRecipientIds = [
        team.ownerId.toString(),
        ...(team.adminIds || []).map((id) => id.toString()),
      ];
      await this.notificationProducerService.emitMany(
        teamRecipientIds,
        {
          type: NotificationType.ADDED_TO_TOURNAMENT,
          title: 'Added to Tournament',
          body: `${team.name} was added to ${tournament.name}`,
          data: {
            tournamentId: tournament._id.toString(),
            teamId: team._id.toString(),
          },
        },
        userId,
      );
    }

    return tournamentTeam;
  }

  /**
   * 7. List registered teams for a tournament
   */
  async getTeams(
    tournamentId: string,
    status?: RegistrationStatus,
    groupName?: string,
  ) {
    if (!Types.ObjectId.isValid(tournamentId)) {
      throw new BadRequestException('Invalid tournament ID format');
    }

    const filter: Record<string, any> = {
      tournamentId: new Types.ObjectId(tournamentId),
    };

    if (status) {
      filter.registrationStatus = status;
    }
    if (groupName) {
      filter.groupName = groupName;
    }

    return this.tournamentTeamModel.find(filter).sort({ createdAt: 1 }).lean();
  }

  /**
   * 8. Update team registration (Approve / Reject / Change Group)
   */
  async updateTeamRegistration(
    tournamentId: string,
    regId: string,
    userId: string,
    dto: UpdateTeamRegistrationDto,
  ) {
    if (
      !Types.ObjectId.isValid(tournamentId) ||
      !Types.ObjectId.isValid(regId)
    ) {
      throw new BadRequestException('Invalid ID format');
    }

    const tournament = await this.tournamentModel.findById(tournamentId);
    if (!tournament) {
      throw new NotFoundException('Tournament not found');
    }

    if (!this.isTournamentOrganizerOrAdmin(tournament, userId)) {
      throw new ForbiddenException(
        'Only tournament organizer or administrators can manage team registrations',
      );
    }

    const reg = await this.tournamentTeamModel.findOne({
      _id: new Types.ObjectId(regId),
      tournamentId: tournament._id,
    });
    if (!reg) {
      throw new NotFoundException('Team registration not found');
    }

    if (
      dto.status === RegistrationStatus.APPROVED &&
      reg.registrationStatus !== RegistrationStatus.APPROVED
    ) {
      const approvedCount = await this.tournamentTeamModel.countDocuments({
        tournamentId: tournament._id,
        registrationStatus: RegistrationStatus.APPROVED,
      });

      if (approvedCount >= tournament.maxTeams) {
        throw new BadRequestException(
          `Tournament team limit reached (maxTeams: ${tournament.maxTeams})`,
        );
      }
    }

    const wasApproved =
      reg.registrationStatus === RegistrationStatus.APPROVED;

    if (dto.status) {
      reg.registrationStatus = dto.status;
    }
    if (dto.groupName) {
      reg.groupName = dto.groupName;
    }

    await reg.save();

    if (!wasApproved && dto.status === RegistrationStatus.APPROVED) {
      const team = await this.teamModel.findById(reg.teamId);
      if (team) {
        const teamRecipientIds = [
          team.ownerId.toString(),
          ...(team.adminIds || []).map((id) => id.toString()),
        ];
        await this.notificationProducerService.emitMany(
          teamRecipientIds,
          {
            type: NotificationType.ADDED_TO_TOURNAMENT,
            title: 'Added to Tournament',
            body: `${team.name} was added to ${tournament.name}`,
            data: {
              tournamentId: tournament._id.toString(),
              teamId: team._id.toString(),
            },
          },
          userId,
        );
      }
    }

    return reg;
  }

  /**
   * 9. Remove team registration
   */
  async removeTeam(tournamentId: string, regId: string, userId: string) {
    if (
      !Types.ObjectId.isValid(tournamentId) ||
      !Types.ObjectId.isValid(regId)
    ) {
      throw new BadRequestException('Invalid ID format');
    }

    const tournament = await this.tournamentModel.findById(tournamentId);
    if (!tournament) {
      throw new NotFoundException('Tournament not found');
    }

    if (!this.isTournamentOrganizerOrAdmin(tournament, userId)) {
      throw new ForbiddenException(
        'Only tournament organizer or administrators can remove teams',
      );
    }

    const deleted = await this.tournamentTeamModel.findOneAndDelete({
      _id: new Types.ObjectId(regId),
      tournamentId: tournament._id,
    });

    if (!deleted) {
      throw new NotFoundException('Team registration not found');
    }

    return { message: 'Team registration removed successfully' };
  }

  /**
   * 10. Public preview for tournament invite/QR link
   */
  async getInvitePreview(inviteCode: string) {
    const tournament = await this.tournamentModel
      .findOne({ inviteCode: inviteCode.trim().toUpperCase() })
      .lean();

    if (!tournament) {
      throw new NotFoundException('Tournament with this invite code not found');
    }

    const approvedTeams = await this.tournamentTeamModel
      .find({
        tournamentId: tournament._id,
        registrationStatus: RegistrationStatus.APPROVED,
      })
      .select('teamSnapshot groupName')
      .lean();

    const approvedTeamsCount = approvedTeams.length;
    const remainingSlots = Math.max(0, tournament.maxTeams - approvedTeamsCount);

    return {
      _id: tournament._id,
      name: tournament.name,
      shortName: tournament.shortName,
      logoUrl: tournament.logoUrl,
      city: tournament.city,
      ground: tournament.ground,
      category: tournament.category,
      format: tournament.format,
      matchType: tournament.matchType,
      oversPerInnings: tournament.oversPerInnings,
      ballType: tournament.ballType,
      startDate: tournament.startDate,
      endDate: tournament.endDate,
      maxTeams: tournament.maxTeams,
      approvedTeamsCount,
      remainingSlots,
      entryFee: tournament.entryFee,
      prizePool: tournament.prizePool,
      needsMoreTeams: tournament.needsMoreTeams,
      approvedTeams,
    };
  }

  /**
   * 11. Join tournament via public invite code
   */
  async joinByInvite(inviteCode: string, userId: string, teamId: string) {
    if (!Types.ObjectId.isValid(teamId)) {
      throw new BadRequestException('Invalid team ID format');
    }

    const tournament = await this.tournamentModel.findOne({
      inviteCode: inviteCode.trim().toUpperCase(),
    });
    if (!tournament) {
      throw new NotFoundException('Tournament not found');
    }

    return this.registerTeam(tournament._id.toString(), userId, { teamId });
  }

  /**
   * 12. Auto-generate round-robin or knockout tournament fixtures
   */
  async generateFixtures(tournamentId: string, userId: string) {
    if (!Types.ObjectId.isValid(tournamentId)) {
      throw new BadRequestException('Invalid tournament ID format');
    }

    const tournament = await this.tournamentModel.findById(tournamentId);
    if (!tournament) {
      throw new NotFoundException('Tournament not found');
    }

    if (!this.isTournamentOrganizerOrAdmin(tournament, userId)) {
      throw new ForbiddenException(
        'Only tournament organizer or administrators can generate fixtures',
      );
    }

    const approvedTeams = await this.tournamentTeamModel
      .find({
        tournamentId: tournament._id,
        registrationStatus: RegistrationStatus.APPROVED,
      })
      .lean();

    if (approvedTeams.length < 2) {
      throw new BadRequestException(
        'At least 2 approved teams are required to generate fixtures',
      );
    }

    // Group teams by groupName
    const grouped = new Map<string, typeof approvedTeams>();
    for (const team of approvedTeams) {
      const g = team.groupName || 'Group A';
      if (!grouped.has(g)) {
        grouped.set(g, []);
      }
      grouped.get(g)!.push(team);
    }

    const teamDocs = await this.teamModel
      .find({
        _id: { $in: approvedTeams.map((t) => t.teamId) },
      })
      .lean();
    const teamDocMap = new Map(teamDocs.map((t) => [t._id.toString(), t]));

    const createdMatches: MatchDocument[] = [];
    let matchSequenceNumber = 1;
    let scheduledTimeOffset = new Date(tournament.startDate).getTime();

    // Round-robin generation within groups
    for (const [groupName, teamsInGroup] of grouped.entries()) {
      if (tournament.format === TournamentFormat.KNOCKOUT) {
        // Knockout pairing (1 vs 2, 3 vs 4)
        for (let i = 0; i < teamsInGroup.length; i += 2) {
          if (i + 1 < teamsInGroup.length) {
            const teamADoc = teamDocMap.get(teamsInGroup[i].teamId.toString())!;
            const teamBDoc = teamDocMap.get(teamsInGroup[i + 1].teamId.toString())!;

            let stage: any = 'QUARTER_FINAL';
            if (teamsInGroup.length <= 2) {
              stage = 'FINAL';
            } else if (teamsInGroup.length <= 4) {
              stage = 'SEMI_FINAL';
            }

            const match = new this.matchModel({
              tournamentId: tournament._id,
              tournamentMeta: {
                stage,
                groupName,
                matchNumber: matchSequenceNumber++,
              },
              matchType: tournament.matchType,
              matchFormat: tournament.matchType,
              ballsPerOver: 6,
              pitchType: tournament.pitchType,
              oversPerInnings: tournament.oversPerInnings,
              ballType: tournament.ballType,
              venue: {
                ground: tournament.ground,
                groundName: tournament.ground,
                city: tournament.city,
                cityId: tournament.cityId || null,
                state: tournament.state || null,
                location: tournament.location || null,
              },
              cityId: tournament.cityId || null,
              state: tournament.state || null,
              location: tournament.location || null,
              scheduledAt: new Date(scheduledTimeOffset),
              status: MatchStatus.SCHEDULED,
              createdBy: tournament.organizerId,
              teamA: {
                teamId: teamADoc._id,
                name: teamADoc.name,
                shortName: teamADoc.shortName,
                logoUrl: teamADoc.logoUrl,
                playingXI: [],
                runs: 0,
                wickets: 0,
                oversText: '0.0',
              },
              teamB: {
                teamId: teamBDoc._id,
                name: teamBDoc.name,
                shortName: teamBDoc.shortName,
                logoUrl: teamBDoc.logoUrl,
                playingXI: [],
                runs: 0,
                wickets: 0,
                oversText: '0.0',
              },
              officials: {
                scorerIds: [tournament.organizerId],
                scorerId: tournament.organizerId,
                activeScorerId: tournament.organizerId,
                umpireIds: [],
                matchRefereeId: null,
                liveStreamerIds: [],
                streamerId: null,
                commentatorIds: [],
              },
              toss: {},
              currentInningsNumber: 1,
              result: {},
              lastSyncedSequence: 0,
            });

            await match.save();
            createdMatches.push(match);
            scheduledTimeOffset += 4 * 3600 * 1000; // 4 hours spacing
          }
        }
      } else {
        // Round-Robin pairs: all pairs (i, j)
        for (let i = 0; i < teamsInGroup.length; i++) {
          for (let j = i + 1; j < teamsInGroup.length; j++) {
            const teamADoc = teamDocMap.get(teamsInGroup[i].teamId.toString())!;
            const teamBDoc = teamDocMap.get(teamsInGroup[j].teamId.toString())!;

            const match = new this.matchModel({
              tournamentId: tournament._id,
              tournamentMeta: {
                stage: 'GROUP',
                groupName,
                matchNumber: matchSequenceNumber++,
              },
              matchType: tournament.matchType,
              matchFormat: tournament.matchType,
              ballsPerOver: 6,
              pitchType: tournament.pitchType,
              oversPerInnings: tournament.oversPerInnings,
              ballType: tournament.ballType,
              venue: {
                ground: tournament.ground,
                groundName: tournament.ground,
                city: tournament.city,
                cityId: tournament.cityId || null,
                state: tournament.state || null,
                location: tournament.location || null,
              },
              cityId: tournament.cityId || null,
              state: tournament.state || null,
              location: tournament.location || null,
              scheduledAt: new Date(scheduledTimeOffset),
              status: MatchStatus.SCHEDULED,
              createdBy: tournament.organizerId,
              teamA: {
                teamId: teamADoc._id,
                name: teamADoc.name,
                shortName: teamADoc.shortName,
                logoUrl: teamADoc.logoUrl,
                playingXI: [],
                runs: 0,
                wickets: 0,
                oversText: '0.0',
              },
              teamB: {
                teamId: teamBDoc._id,
                name: teamBDoc.name,
                shortName: teamBDoc.shortName,
                logoUrl: teamBDoc.logoUrl,
                playingXI: [],
                runs: 0,
                wickets: 0,
                oversText: '0.0',
              },
              officials: {
                scorerIds: [tournament.organizerId],
                scorerId: tournament.organizerId,
                activeScorerId: tournament.organizerId,
                umpireIds: [],
                matchRefereeId: null,
                liveStreamerIds: [],
                streamerId: null,
                commentatorIds: [],
              },
              toss: {},
              currentInningsNumber: 1,
              result: {},
              lastSyncedSequence: 0,
            });

            await match.save();
            createdMatches.push(match);
            scheduledTimeOffset += 4 * 3600 * 1000; // 4 hours spacing
          }
        }
      }
    }

    return {
      message: `Generated ${createdMatches.length} tournament matches`,
      matches: createdMatches,
    };
  }

  /**
   * 13. Create a single manual fixture for a tournament
   */
  async createManualFixture(
    tournamentId: string,
    userId: string,
    dto: CreateTournamentMatchDto,
  ) {
    if (
      !Types.ObjectId.isValid(tournamentId) ||
      !Types.ObjectId.isValid(dto.teamAId) ||
      !Types.ObjectId.isValid(dto.teamBId)
    ) {
      throw new BadRequestException('Invalid ID format');
    }

    if (dto.teamAId === dto.teamBId) {
      throw new BadRequestException('teamA and teamB must be distinct teams');
    }

    const [tournament, teamA, teamB] = await Promise.all([
      this.tournamentModel.findById(tournamentId),
      this.teamModel.findById(dto.teamAId),
      this.teamModel.findById(dto.teamBId),
    ]);

    if (!tournament) {
      throw new NotFoundException('Tournament not found');
    }
    if (!this.isTournamentOrganizerOrAdmin(tournament, userId)) {
      throw new ForbiddenException(
        'Only tournament organizer or administrators can schedule fixtures',
      );
    }
    if (!teamA || !teamB) {
      throw new NotFoundException('One or both teams not found');
    }

    const count = await this.matchModel.countDocuments({
      tournamentId: tournament._id,
    });

    const match = new this.matchModel({
      tournamentId: tournament._id,
      tournamentMeta: {
        stage: dto.stage || 'GROUP',
        groupName: dto.groupName || 'Group A',
        matchNumber: count + 1,
      },
      matchType: tournament.matchType,
      matchFormat: tournament.matchType,
      ballsPerOver: 6,
      pitchType: tournament.pitchType,
      oversPerInnings: tournament.oversPerInnings,
      ballType: tournament.ballType,
      venue: {
        ground: dto.ground || tournament.ground,
        groundName: dto.ground || tournament.ground,
        city: tournament.city,
        cityId: tournament.cityId || null,
        state: tournament.state || null,
        location: tournament.location || null,
      },
      cityId: tournament.cityId || null,
      state: tournament.state || null,
      location: tournament.location || null,
      scheduledAt: new Date(dto.scheduledAt),
      status: MatchStatus.SCHEDULED,
      createdBy: tournament.organizerId,
      teamA: {
        teamId: teamA._id,
        name: teamA.name,
        shortName: teamA.shortName,
        logoUrl: teamA.logoUrl,
        playingXI: [],
        runs: 0,
        wickets: 0,
        oversText: '0.0',
      },
      teamB: {
        teamId: teamB._id,
        name: teamB.name,
        shortName: teamB.shortName,
        logoUrl: teamB.logoUrl,
        playingXI: [],
        runs: 0,
        wickets: 0,
        oversText: '0.0',
      },
      officials: {
        scorerIds: [tournament.organizerId],
        scorerId: tournament.organizerId,
        activeScorerId: tournament.organizerId,
        umpireIds: [],
        matchRefereeId: null,
        liveStreamerIds: [],
        streamerId: null,
        commentatorIds: [],
      },
      toss: {},
      currentInningsNumber: 1,
      result: {},
      lastSyncedSequence: 0,
    });

    await match.save();
    return match;
  }

  /**
   * 14. Get all fixtures for a tournament
   */
  async getFixtures(
    tournamentId: string,
    stage?: string,
    groupName?: string,
    status?: MatchStatus,
  ) {
    if (!Types.ObjectId.isValid(tournamentId)) {
      throw new BadRequestException('Invalid tournament ID format');
    }

    const filter: Record<string, any> = {
      tournamentId: new Types.ObjectId(tournamentId),
    };

    if (stage) {
      filter['tournamentMeta.stage'] = stage;
    }
    if (groupName) {
      filter['tournamentMeta.groupName'] = groupName;
    }
    if (status) {
      filter.status = status;
    }

    return this.matchModel.find(filter).sort({ scheduledAt: 1 }).lean();
  }

  /**
   * 15. Add tournament sponsor
   */
  async addSponsor(tournamentId: string, userId: string, dto: AddSponsorDto) {
    if (!Types.ObjectId.isValid(tournamentId)) {
      throw new BadRequestException('Invalid tournament ID format');
    }

    const tournament = await this.tournamentModel.findById(tournamentId);
    if (!tournament) {
      throw new NotFoundException('Tournament not found');
    }

    if (!this.isTournamentOrganizerOrAdmin(tournament, userId)) {
      throw new ForbiddenException(
        'Only tournament organizer or administrators can manage sponsors',
      );
    }

    const sponsor = {
      _id: new Types.ObjectId(),
      name: dto.name,
      logoUrl: dto.logoUrl,
      websiteUrl: dto.websiteUrl,
      tier: dto.tier,
    };

    tournament.sponsors.push(sponsor as any);
    await tournament.save();

    return tournament;
  }

  /**
   * 16. Remove tournament sponsor
   */
  async removeSponsor(
    tournamentId: string,
    sponsorId: string,
    userId: string,
  ) {
    if (
      !Types.ObjectId.isValid(tournamentId) ||
      !Types.ObjectId.isValid(sponsorId)
    ) {
      throw new BadRequestException('Invalid ID format');
    }

    const tournament = await this.tournamentModel.findById(tournamentId);
    if (!tournament) {
      throw new NotFoundException('Tournament not found');
    }

    if (!this.isTournamentOrganizerOrAdmin(tournament, userId)) {
      throw new ForbiddenException(
        'Only tournament organizer or administrators can manage sponsors',
      );
    }

    tournament.sponsors = tournament.sponsors.filter(
      (s) => s._id.toString() !== sponsorId,
    );
    await tournament.save();

    return tournament;
  }

  /**
   * 17. Automated Recalculation of Points Table & Net Run Rate (ICC Official Rules)
   */
  async recalculateStandingsForTournament(
    tournamentId: Types.ObjectId | string,
  ) {
    const tId = new Types.ObjectId(tournamentId);
    const tournament = await this.tournamentModel.findById(tId);
    if (!tournament) {
      return null;
    }

    const teams = await this.tournamentTeamModel.find({
      tournamentId: tId,
      registrationStatus: RegistrationStatus.APPROVED,
    });

    if (teams.length === 0) {
      return [];
    }

    const matches = await this.matchModel.find({
      tournamentId: tId,
      status: MatchStatus.COMPLETED,
    });

    const matchIds = matches.map((m) => m._id);
    const innings = await this.inningModel.find({
      matchId: { $in: matchIds },
    });

    const inningsMap = new Map<string, InningDocument>();
    for (const inn of innings) {
      inningsMap.set(`${inn.matchId.toString()}_${inn.battingTeamId.toString()}`, inn);
    }

    const pointsConfig = tournament.pointsConfig || {
      win: 2,
      loss: 0,
      tie: 1,
      noResult: 1,
    };

    for (const team of teams) {
      let played = 0;
      let won = 0;
      let lost = 0;
      let tied = 0;
      let noResult = 0;
      let points = 0;
      let runsScored = 0;
      let ballsFaced = 0;
      let runsConceded = 0;
      let ballsBowled = 0;

      const teamMatches = matches.filter(
        (m) =>
          m.teamA.teamId.equals(team.teamId) ||
          m.teamB.teamId.equals(team.teamId),
      );

      for (const m of teamMatches) {
        played += 1;
        const isTeamA = m.teamA.teamId.equals(team.teamId);
        const opponentId = isTeamA ? m.teamB.teamId : m.teamA.teamId;

        if (m.result?.isTie) {
          tied += 1;
          points += pointsConfig.tie;
        } else if (m.result?.isNoResult) {
          noResult += 1;
          points += pointsConfig.noResult;
        } else if (m.result?.winnerTeamId?.equals(team.teamId)) {
          won += 1;
          points += pointsConfig.win;
        } else {
          lost += 1;
          points += pointsConfig.loss;
        }

        // Net Run Rate calculation (ICC rules - ignore if noResult)
        if (!m.result?.isNoResult) {
          const ballsPerOver = m.ballsPerOver || 6;
          const maxLegalBalls =
            (m.oversPerInnings || tournament.oversPerInnings || 20) *
            ballsPerOver;

          // 1. Team's batting innings
          const batInning = inningsMap.get(`${m._id.toString()}_${team.teamId.toString()}`);
          if (batInning) {
            runsScored += batInning.totalRuns;
            const battingSlot = isTeamA ? m.teamA : m.teamB;
            const maxWickets = Math.max(
              1,
              (battingSlot.playingXI?.length || 11) - 1,
            );

            // ICC all-out rule: If a team is all out, balls faced count as full overs quota
            if (batInning.totalWickets >= maxWickets) {
              ballsFaced += maxLegalBalls;
            } else {
              ballsFaced += batInning.legalBallsBowled;
            }
          }

          // 2. Opponent's batting innings (Team's bowling)
          const bowlInning = inningsMap.get(
            `${m._id.toString()}_${opponentId.toString()}`,
          );
          if (bowlInning) {
            runsConceded += bowlInning.totalRuns;
            const oppSlot = isTeamA ? m.teamB : m.teamA;
            const maxWickets = Math.max(
              1,
              (oppSlot.playingXI?.length || 11) - 1,
            );

            // If opponent is all out, balls bowled count as full overs quota
            if (bowlInning.totalWickets >= maxWickets) {
              ballsBowled += maxLegalBalls;
            } else {
              ballsBowled += bowlInning.legalBallsBowled;
            }
          }
        }
      }

      // NRR = (runsScored / oversFaced) - (runsConceded / oversBowled)
      const oversFaced =
        Math.floor(ballsFaced / 6) + (ballsFaced % 6) / 6;
      const oversBowled =
        Math.floor(ballsBowled / 6) + (ballsBowled % 6) / 6;

      const runRateFor = oversFaced > 0 ? runsScored / oversFaced : 0;
      const runRateAgainst =
        oversBowled > 0 ? runsConceded / oversBowled : 0;

      const netRunRate = parseFloat((runRateFor - runRateAgainst).toFixed(3));

      team.played = played;
      team.won = won;
      team.lost = lost;
      team.tied = tied;
      team.noResult = noResult;
      team.points = points;
      team.runsScored = runsScored;
      team.ballsFaced = ballsFaced;
      team.runsConceded = runsConceded;
      team.ballsBowled = ballsBowled;
      team.netRunRate = netRunRate;

      await team.save();
    }

    return teams;
  }

  /**
   * 18. Get formatted Points Table sorted by Points, NRR, Wins
   */
  async getPointsTable(tournamentId: string) {
    if (!Types.ObjectId.isValid(tournamentId)) {
      throw new BadRequestException('Invalid tournament ID format');
    }

    const teams = await this.tournamentTeamModel
      .find({
        tournamentId: new Types.ObjectId(tournamentId),
        registrationStatus: RegistrationStatus.APPROVED,
      })
      .lean();

    // Group by groupName
    const groupsMap = new Map<string, typeof teams>();

    for (const team of teams) {
      const g = team.groupName || 'Group A';
      if (!groupsMap.has(g)) {
        groupsMap.set(g, []);
      }
      groupsMap.get(g)!.push(team);
    }

    const result: Record<string, typeof teams> = {};

    for (const [groupName, groupTeams] of groupsMap.entries()) {
      // Sort: points DESC, netRunRate DESC, won DESC, name ASC
      groupTeams.sort((a, b) => {
        if (b.points !== a.points) {
          return b.points - a.points;
        }
        if (b.netRunRate !== a.netRunRate) {
          return b.netRunRate - a.netRunRate;
        }
        if (b.won !== a.won) {
          return b.won - a.won;
        }
        return a.teamSnapshot.name.localeCompare(b.teamSnapshot.name);
      });

      result[groupName] = groupTeams;
    }

    return result;
  }
}
