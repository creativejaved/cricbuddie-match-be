import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
  OnModuleInit,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { randomInt } from 'crypto';
import { Model, Types } from 'mongoose';
import { nanoid } from 'nanoid';
import {
  Tournament,
  TournamentCategory,
  TournamentDocument,
  TournamentFormat,
  TournamentGroup,
  TournamentRound,
  TournamentStatus,
} from '../../schemas/tournament.schema';
import {
  RegistrationStatus,
  TournamentTeam,
  TournamentTeamDocument,
} from '../../schemas/tournament-team.schema';
import {
  AUTHORIZED_INVITE_STATUSES,
  BallType,
  Match,
  MatchDocument,
  MatchStatus,
  MatchType,
  OfficialInviteStatus,
  OfficialRole,
  PitchType,
} from '../../schemas/match.schema';
import { Inning, InningDocument } from '../../schemas/inning.schema';
import { Team, TeamDocument } from '../../schemas/team.schema';
import {
  MembershipStatus,
  SquadRole,
  TeamMember,
  TeamMemberDocument,
} from '../../schemas/team-member.schema';
import { CreateTournamentDto } from './dto/create-tournament.dto';
import { UpdateTournamentDto } from './dto/update-tournament.dto';
import { QueryTournamentsDto } from './dto/query-tournaments.dto';
import { RegisterTeamDto } from './dto/register-team.dto';
import { UpdateTeamRegistrationDto } from './dto/update-team-registration.dto';
import { AddSponsorDto } from './dto/add-sponsor.dto';
import { CreateTournamentMatchDto } from './dto/create-tournament-match.dto';
import { AddRoundsDto } from './dto/manage-rounds.dto';
import { CreateGroupDto, UpdateGroupDto } from './dto/manage-groups.dto';
import {
  InviteOfficialDto,
  InviteScorerDto,
  PersonnelResponseAction,
  RespondInviteDto,
  RespondTournamentExpertInviteDto,
  TournamentExpertRoleType,
} from './dto/manage-personnel.dto';
import { UpdateTournamentAwardsDto } from './dto/update-awards.dto';
import { IdentityClientService } from '../identity-client/identity-client.service';
import { S3Service } from '../media/s3.service';
import { NotificationProducerService } from '../notifications-producer/notifications-producer.service';
import { NotificationType } from '../notifications-producer/notifications-producer.constants';

@Injectable()
export class TournamentsService implements OnModuleInit {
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
    @InjectModel(TeamMember.name)
    private readonly teamMemberModel: Model<TeamMemberDocument>,
    private readonly identityClientService: IdentityClientService,
    private readonly s3Service: S3Service,
    private readonly notificationProducerService: NotificationProducerService,
  ) {}

  /**
   * Startup migration:
   * 1. Reset any legacy primitive string-array `groups` (e.g. ['Group A']) to []
   * 2. Backfill unique 8-9 digit numeric `tournamentCode` on existing tournaments
   */
  async onModuleInit(): Promise<void> {
    try {
      await this.tournamentModel.updateMany(
        {
          $or: [
            { 'groups.0': { $type: 'string' } },
            { groups: { $elemMatch: { $type: 'string' } } },
          ],
        },
        { $set: { groups: [] } },
      );

      const missingCodeTournaments = await this.tournamentModel
        .find({
          $or: [
            { tournamentCode: { $exists: false } },
            { tournamentCode: null },
            { tournamentCode: { $not: /^\d{8,10}$/ } },
          ],
        })
        .select('_id')
        .lean();

      for (const doc of missingCodeTournaments) {
        const tournamentCode = await this.generateUniqueTournamentCode();
        await this.tournamentModel.updateOne(
          { _id: doc._id },
          { $set: { tournamentCode } },
        );
      }
    } catch (error: any) {
      this.logger.error(
        `Tournament startup migration/backfill failed: ${error?.message}`,
        error?.stack,
      );
    }
  }

  /**
   * Generate a unique 8-9 digit numeric tournament code (10000000 - 999999999)
   */
  async generateUniqueTournamentCode(): Promise<string> {
    for (let attempt = 0; attempt < 20; attempt++) {
      const candidate = randomInt(10_000_000, 1_000_000_000).toString();
      const exists = await this.tournamentModel.exists({
        tournamentCode: candidate,
      });
      if (!exists) {
        return candidate;
      }
    }

    return String(Date.now()).slice(-9);
  }

  /**
   * Defensively sanitize legacy string entries out of `tournament.groups` before saving
   */
  private sanitizeStructuredGroups(tournament: TournamentDocument): void {
    const raw = (tournament as any).groups;
    const sanitized = this.getStructuredGroups(tournament);
    if (!Array.isArray(raw) || raw.length !== sanitized.length) {
      (tournament as any).groups = sanitized;
      if (typeof (tournament as any).markModified === 'function') {
        tournament.markModified('groups');
      }
    }
  }

  /**
   * Sanitize legacy fields and persist a Tournament document
   */
  private async saveTournament(tournament: TournamentDocument): Promise<void> {
    this.sanitizeStructuredGroups(tournament);
    await tournament.save();
  }

  /**
   * Normalize tournament response fields for backward/forward compatibility
   */
  private serializeTournament(
    tournament: TournamentDocument | Record<string, any>,
  ) {
    const plain =
      typeof (tournament as any).toObject === 'function'
        ? (tournament as any).toObject()
        : { ...tournament };

    return {
      ...plain,
      tournamentCode: plain.tournamentCode ?? null,
      groups: this.getStructuredGroups(plain),
      scorers: Array.isArray(plain.scorers) ? plain.scorers : [],
      officials: Array.isArray(plain.officials) ? plain.officials : [],
      groundName: plain.groundName ?? plain.ground ?? null,
      groundId: plain.groundId ?? null,
      pitchSurface: plain.pitchSurface ?? plain.pitchType ?? null,
      description: plain.description ?? null,
    };
  }

  /**
   * Resolve active captain names (falling back to owner) for a batch of teams
   */
  private async resolveCaptainNamesByTeamIds(
    teamIds: Types.ObjectId[],
  ): Promise<Map<string, string | null>> {
    const captainMap = new Map<string, string | null>();
    if (!teamIds.length) {
      return captainMap;
    }

    const members = await this.teamMemberModel
      .find({
        teamId: { $in: teamIds },
        status: MembershipStatus.ACTIVE,
        squadRole: { $in: [SquadRole.CAPTAIN, SquadRole.OWNER] },
      })
      .select('teamId squadRole playerSnapshot.fullName')
      .lean();

    for (const member of members) {
      const key = member.teamId.toString();
      const fullName = member.playerSnapshot?.fullName ?? null;
      if (member.squadRole === SquadRole.CAPTAIN || !captainMap.has(key)) {
        captainMap.set(key, fullName);
      }
    }

    return captainMap;
  }

  /**
   * Ensure tournament has not reached its approved teams cap (when maxTeams is set)
   */
  private async ensureTeamSlotAvailable(tournament: TournamentDocument) {
    if (tournament.maxTeams === null || tournament.maxTeams === undefined) {
      return;
    }

    const approvedCount = await this.tournamentTeamModel.countDocuments({
      tournamentId: tournament._id,
      registrationStatus: RegistrationStatus.APPROVED,
    });

    if (approvedCount >= tournament.maxTeams) {
      throw new BadRequestException('Tournament team limit reached');
    }
  }

  /**
   * Extract structured TournamentGroup entries (ignoring any legacy string items)
   */
  private getStructuredGroups(
    tournament: Pick<Tournament, 'groups'>,
  ): TournamentGroup[] {
    if (!Array.isArray(tournament.groups)) {
      return [];
    }
    return tournament.groups.filter(
      (g): g is TournamentGroup =>
        typeof g === 'object' && g !== null && 'roundId' in g,
    );
  }

  /**
   * Compute ICC match standings and NRR metrics for a single team over completed matches
   */
  private computeTeamMatchMetrics(
    teamId: Types.ObjectId,
    teamMatches: Array<Match & { _id: Types.ObjectId }>,
    inningsMap: Map<string, InningDocument>,
    pointsConfig: { win: number; loss: number; tie: number; noResult: number },
    defaultOversPerInnings: number,
  ) {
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

    for (const m of teamMatches) {
      played += 1;
      const isTeamA = m.teamA.teamId.equals(teamId);
      const opponentId = isTeamA ? m.teamB.teamId : m.teamA.teamId;

      if (m.result?.isTie) {
        tied += 1;
        points += pointsConfig.tie;
      } else if (m.result?.isNoResult) {
        noResult += 1;
        points += pointsConfig.noResult;
      } else if (m.result?.winnerTeamId?.equals(teamId)) {
        won += 1;
        points += pointsConfig.win;
      } else {
        lost += 1;
        points += pointsConfig.loss;
      }

      if (!m.result?.isNoResult) {
        const ballsPerOver = m.ballsPerOver || 6;
        const maxLegalBalls =
          (m.oversPerInnings || defaultOversPerInnings || 20) * ballsPerOver;

        const batInning = inningsMap.get(
          `${m._id.toString()}_${teamId.toString()}`,
        );
        if (batInning) {
          runsScored += batInning.totalRuns;
          const battingSlot = isTeamA ? m.teamA : m.teamB;
          const maxWickets = Math.max(
            1,
            (battingSlot.playingXI?.length || 11) - 1,
          );
          ballsFaced +=
            batInning.totalWickets >= maxWickets
              ? maxLegalBalls
              : batInning.legalBallsBowled;
        }

        const bowlInning = inningsMap.get(
          `${m._id.toString()}_${opponentId.toString()}`,
        );
        if (bowlInning) {
          runsConceded += bowlInning.totalRuns;
          const oppSlot = isTeamA ? m.teamB : m.teamA;
          const maxWickets = Math.max(1, (oppSlot.playingXI?.length || 11) - 1);
          ballsBowled +=
            bowlInning.totalWickets >= maxWickets
              ? maxLegalBalls
              : bowlInning.legalBallsBowled;
        }
      }
    }

    const oversFaced = Math.floor(ballsFaced / 6) + (ballsFaced % 6) / 6;
    const oversBowled = Math.floor(ballsBowled / 6) + (ballsBowled % 6) / 6;
    const runRateFor = oversFaced > 0 ? runsScored / oversFaced : 0;
    const runRateAgainst = oversBowled > 0 ? runsConceded / oversBowled : 0;
    const netRunRate = parseFloat((runRateFor - runRateAgainst).toFixed(3));

    return {
      played,
      won,
      lost,
      tied,
      noResult,
      points,
      runsScored,
      ballsFaced,
      runsConceded,
      ballsBowled,
      netRunRate,
    };
  }

  /**
   * Notify team owner and admins when their team is approved in a tournament
   */
  private async emitAddedToTournamentNotification(
    tournament: TournamentDocument,
    team: TeamDocument,
    actorUserId: string,
  ) {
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
      actorUserId,
    );
  }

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

    // Auto-generate unique inviteCode and 8-9 digit numeric tournamentCode
    const inviteCode = nanoid(8).toUpperCase();
    const tournamentCode = await this.generateUniqueTournamentCode();

    const ground = (dto.ground || dto.groundName || '').trim();
    if (!ground) {
      throw new BadRequestException('Tournament ground or groundName is required');
    }
    const pitchType = dto.pitchSurface || dto.pitchType || PitchType.TURF;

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
      ground,
      groundId: dto.groundId ? dto.groundId.trim() : null,
      groundName: (dto.groundName || ground).trim(),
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
      pitchType,
      pitchSurface: pitchType,
      description: dto.description ? dto.description.trim() : null,
      startDate: new Date(dto.startDate),
      endDate: new Date(dto.endDate),
      maxTeams: dto.maxTeams === undefined ? null : dto.maxTeams,
      needsMoreTeams: dto.needsMoreTeams ?? false,
      needsOfficials: dto.needsOfficials ?? false,
      officialsNeeded: dto.officialsNeeded ?? [],
      entryFee: dto.entryFee ?? 0,
      prizePool: dto.prizePool,
      recruitmentNotes: dto.recruitmentNotes,
      inviteCode,
      tournamentCode,
      status: TournamentStatus.UPCOMING,
      rounds: [],
      groups: [],
      pointsTablePublished: false,
      scorers: [],
      officials: [],
      awards: [],
      pointsConfig: dto.pointsConfig || {
        win: 2,
        loss: 0,
        tie: 1,
        noResult: 1,
      },
      sponsors: [],
    });

    await tournament.save();
    return this.serializeTournament(tournament);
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
        $or: [
          { name: searchRegex },
          { city: searchRegex },
          { ground: searchRegex },
          { groundName: searchRegex },
          { tournamentCode: searchRegex },
        ],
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

    const tournamentIds = items.map((item) => item._id).filter(Boolean);
    const approvedRegistrations = tournamentIds.length
      ? await this.tournamentTeamModel
          .find({
            tournamentId: { $in: tournamentIds },
            registrationStatus: RegistrationStatus.APPROVED,
          })
          .sort({ createdAt: 1 })
          .lean()
      : [];

    const teamsByTournamentId = new Map<string, any[]>();
    for (const reg of approvedRegistrations) {
      const key = reg.tournamentId.toString();
      if (!teamsByTournamentId.has(key)) {
        teamsByTournamentId.set(key, []);
      }
      teamsByTournamentId.get(key)!.push({
        _id: reg.teamId,
        registrationId: reg._id,
        name: reg.teamSnapshot?.name,
        shortName: reg.teamSnapshot?.shortName,
        logoUrl: reg.teamSnapshot?.logoUrl ?? null,
        city: reg.teamSnapshot?.city ?? null,
        captainName: reg.teamSnapshot?.captainName ?? null,
        groupName: reg.groupName,
        registrationStatus: reg.registrationStatus,
      });
    }

    return {
      items: items.map((item) => {
        const teams = teamsByTournamentId.get(item._id.toString()) || [];
        const approvedTeamsCount = teams.length;
        return {
          ...this.serializeTournament(item),
          teams,
          teamsCount: approvedTeamsCount,
          approvedTeamsCount,
          remainingSlots:
            item.maxTeams !== null && item.maxTeams !== undefined
              ? Math.max(0, item.maxTeams - approvedTeamsCount)
              : null,
        };
      }),
      total,
      page,
      limit,
    };
  }

  /**
   * 3. Get tournament details by MongoDB _id or 8-10 digit numeric tournamentCode
   */
  async findById(id: string) {
    const trimmed = id?.trim();
    if (!trimmed) {
      throw new BadRequestException('Invalid tournament ID format');
    }

    let tournament: any = null;
    if (Types.ObjectId.isValid(trimmed)) {
      tournament = await this.tournamentModel.findById(trimmed).lean();
    } else if (/^\d{8,10}$/.test(trimmed)) {
      tournament = await this.tournamentModel
        .findOne({ tournamentCode: trimmed })
        .lean();
    } else {
      throw new BadRequestException(
        'Invalid tournament ID or tournamentCode format',
      );
    }

    if (!tournament) {
      throw new NotFoundException('Tournament not found');
    }

    const registrations = await this.tournamentTeamModel
      .find({ tournamentId: tournament._id })
      .sort({ createdAt: 1 })
      .lean();

    const approvedRegs = registrations.filter(
      (reg) => reg.registrationStatus === RegistrationStatus.APPROVED,
    );
    const pendingTeamsCount = registrations.filter(
      (reg) => reg.registrationStatus === RegistrationStatus.PENDING,
    ).length;

    const approvedTeamIds = approvedRegs.map((reg) => reg.teamId);
    const [teamDocs, captainMap] = await Promise.all([
      approvedTeamIds.length
        ? this.teamModel
            .find({ _id: { $in: approvedTeamIds } })
            .select('name shortName logoUrl city')
            .lean()
        : Promise.resolve([]),
      this.resolveCaptainNamesByTeamIds(approvedTeamIds),
    ]);

    const teamMap = new Map(
      teamDocs.map((team) => [team._id.toString(), team]),
    );

    const teams = approvedRegs.map((reg) => {
      const teamDoc = teamMap.get(reg.teamId.toString());
      return {
        _id: reg.teamId,
        registrationId: reg._id,
        name: teamDoc?.name ?? reg.teamSnapshot.name,
        shortName: teamDoc?.shortName ?? reg.teamSnapshot.shortName,
        logoUrl: teamDoc?.logoUrl ?? reg.teamSnapshot.logoUrl ?? null,
        city: teamDoc?.city ?? reg.teamSnapshot.city ?? null,
        captainName:
          reg.teamSnapshot.captainName ??
          captainMap.get(reg.teamId.toString()) ??
          null,
        groupName: reg.groupName,
        registrationStatus: reg.registrationStatus,
      };
    });

    const approvedTeamsCount = approvedRegs.length;

    return Object.assign({}, this.serializeTournament(tournament), {
      teams,
      approvedTeamsCount,
      pendingTeamsCount,
      remainingSlots:
        tournament.maxTeams !== null && tournament.maxTeams !== undefined
          ? Math.max(0, tournament.maxTeams - approvedTeamsCount)
          : null,
    });
  }

  /**
   * 4. Safe pre-start update of flow-safe tournament details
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

    if (tournament.status !== TournamentStatus.UPCOMING) {
      throw new BadRequestException(
        'Tournament details can only be edited before the tournament starts (UPCOMING status)',
      );
    }

    const hasStartedOrCompletedMatch = await this.matchModel.exists({
      tournamentId: tournament._id,
      status: {
        $in: [
          MatchStatus.TOSS,
          MatchStatus.LIVE,
          MatchStatus.INNINGS_BREAK,
          MatchStatus.COMPLETED,
        ],
      },
    });

    if (hasStartedOrCompletedMatch) {
      throw new BadRequestException(
        'Tournament details cannot be edited once matches have started or completed',
      );
    }

    const nextStartDate = dto.startDate
      ? new Date(dto.startDate)
      : tournament.startDate;
    const nextEndDate = dto.endDate
      ? new Date(dto.endDate)
      : tournament.endDate;

    if (nextEndDate < nextStartDate) {
      throw new BadRequestException('endDate cannot be earlier than startDate');
    }

    const oldBannerKey = tournament.bannerKey;

    if (dto.name !== undefined) {
      tournament.name = dto.name.trim();
    }
    if (dto.bannerUrl !== undefined) {
      tournament.bannerUrl = dto.bannerUrl;
    }
    if (dto.bannerKey !== undefined) {
      tournament.bannerKey = dto.bannerKey;
    }
    if (dto.startDate !== undefined) {
      tournament.startDate = nextStartDate;
    }
    if (dto.endDate !== undefined) {
      tournament.endDate = nextEndDate;
    }
    if (dto.cityId !== undefined) {
      tournament.cityId = dto.cityId ? dto.cityId.trim() : null;
    }
    if (dto.city !== undefined) {
      tournament.city = dto.city.trim();
    }
    if (dto.state !== undefined) {
      tournament.state = dto.state ? dto.state.trim() : null;
    }
    if (dto.groundId !== undefined) {
      tournament.groundId = dto.groundId ? dto.groundId.trim() : null;
    }
    if (dto.groundName !== undefined) {
      const trimmedGround = dto.groundName.trim();
      tournament.groundName = trimmedGround;
      tournament.ground = trimmedGround;
    }
    if (dto.ballType !== undefined) {
      tournament.ballType = dto.ballType;
    }
    if (dto.pitchSurface !== undefined) {
      tournament.pitchSurface = dto.pitchSurface;
      tournament.pitchType = dto.pitchSurface;
    }
    if (dto.category !== undefined) {
      tournament.category = dto.category;
    }
    if (dto.description !== undefined) {
      tournament.description = dto.description ? dto.description.trim() : null;
    }

    await this.saveTournament(tournament);

    if (
      dto.bannerKey !== undefined &&
      oldBannerKey &&
      oldBannerKey !== dto.bannerKey
    ) {
      await this.s3Service.deleteObject(oldBannerKey);
    }

    return this.serializeTournament(tournament);
  }

  /**
   * 5. Transition tournament to LIVE status (requires UPCOMING status)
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

    if (tournament.status !== TournamentStatus.UPCOMING) {
      throw new BadRequestException(
        `Only UPCOMING tournaments can transition to LIVE (current status: ${tournament.status})`,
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
    await this.saveTournament(tournament);

    return this.serializeTournament(tournament);
  }

  /**
   * 6. Register a team for the tournament (idempotent)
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
    if (
      tournament.status === TournamentStatus.COMPLETED ||
      tournament.status === TournamentStatus.CANCELLED
    ) {
      throw new BadRequestException(
        'Cannot add teams to a completed or cancelled tournament',
      );
    }
    if (!team || team.isActive === false) {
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

    const captainMap = await this.resolveCaptainNamesByTeamIds([team._id]);
    const captainName = captainMap.get(team._id.toString()) ?? null;

    const existing = await this.tournamentTeamModel.findOne({
      tournamentId: tournament._id,
      teamId: team._id,
    });

    if (existing) {
      if (
        isOrganizerOrAdmin &&
        existing.registrationStatus !== RegistrationStatus.APPROVED
      ) {
        await this.ensureTeamSlotAvailable(tournament);

        existing.registrationStatus = RegistrationStatus.APPROVED;
        existing.teamSnapshot = {
          name: team.name,
          shortName: team.shortName,
          logoUrl: team.logoUrl,
          city: team.city,
          captainName,
        };
        if (dto.groupName) {
          existing.groupName = dto.groupName;
        }
        await existing.save();

        await this.emitAddedToTournamentNotification(tournament, team, userId);
      }

      return existing;
    }

    // Status assignment: organizer -> APPROVED; others -> PENDING
    const targetStatus = isOrganizerOrAdmin
      ? RegistrationStatus.APPROVED
      : RegistrationStatus.PENDING;

    if (targetStatus === RegistrationStatus.APPROVED) {
      await this.ensureTeamSlotAvailable(tournament);
    }

    const firstGroupName =
      Array.isArray(tournament.groups) && tournament.groups.length > 0
        ? typeof tournament.groups[0] === 'string'
          ? (tournament.groups[0] as unknown as string)
          : tournament.groups[0]?.name
        : null;
    const groupName = dto.groupName || firstGroupName || 'Group A';

    const tournamentTeam = new this.tournamentTeamModel({
      tournamentId: tournament._id,
      teamId: team._id,
      teamSnapshot: {
        name: team.name,
        shortName: team.shortName,
        logoUrl: team.logoUrl,
        city: team.city,
        captainName,
      },
      groupName,
      registrationStatus: targetStatus,
    });

    await tournamentTeam.save();

    if (targetStatus === RegistrationStatus.APPROVED) {
      await this.emitAddedToTournamentNotification(tournament, team, userId);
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
      await this.ensureTeamSlotAvailable(tournament);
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
        await this.emitAddedToTournamentNotification(tournament, team, userId);
      }
    }

    return reg;
  }

  /**
   * 9. Remove team registration (pre-match only, pulls teamId from groups, returns updated tournament)
   */
  async removeTeam(
    tournamentId: string,
    teamOrRegId: string,
    userId: string,
  ) {
    if (
      !Types.ObjectId.isValid(tournamentId) ||
      !Types.ObjectId.isValid(teamOrRegId)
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

    if (tournament.status !== TournamentStatus.UPCOMING) {
      throw new BadRequestException(
        'Cannot remove team after matches have been scheduled or started',
      );
    }

    const matchCount = await this.matchModel.countDocuments({
      tournamentId: tournament._id,
    });
    if (matchCount > 0) {
      throw new BadRequestException(
        'Cannot remove team after matches have been scheduled or started',
      );
    }

    const targetObjectId = new Types.ObjectId(teamOrRegId);
    const deleted = await this.tournamentTeamModel.findOneAndDelete({
      tournamentId: tournament._id,
      $or: [{ teamId: targetObjectId }, { _id: targetObjectId }],
    });

    if (!deleted) {
      throw new NotFoundException('Team registration not found');
    }

    const removedTeamIdStr = deleted.teamId.toString();
    const structuredGroups = this.getStructuredGroups(tournament);
    const hadGroupChanges = structuredGroups.some((g) =>
      g.teamIds?.includes(removedTeamIdStr),
    );
    if (hadGroupChanges) {
      tournament.groups = structuredGroups.map((g) => ({
        ...g,
        teamIds: (g.teamIds || []).filter((id) => id !== removedTeamIdStr),
      }));
      tournament.markModified('groups');
      await this.saveTournament(tournament);
    } else if (
      Array.isArray((tournament as any).groups) &&
      (tournament as any).groups.length !== structuredGroups.length
    ) {
      await this.saveTournament(tournament);
    }

    return this.findById(tournament._id.toString());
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
    const remainingSlots =
      tournament.maxTeams !== null && tournament.maxTeams !== undefined
        ? Math.max(0, tournament.maxTeams - approvedTeamsCount)
        : null;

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
    await this.saveTournament(tournament);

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
    await this.saveTournament(tournament);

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
      const teamMatches = matches.filter(
        (m) =>
          m.teamA.teamId.equals(team.teamId) ||
          m.teamB.teamId.equals(team.teamId),
      );

      const metrics = this.computeTeamMatchMetrics(
        team.teamId,
        teamMatches,
        inningsMap,
        pointsConfig,
        tournament.oversPerInnings || 20,
      );

      Object.assign(team, metrics);
      await team.save();
    }

    return teams;
  }

  /**
   * 18. Get formatted Points Table with rounds, groups, publish state, and groupId-keyed standings
   */
  async getPointsTable(tournamentId: string) {
    if (!Types.ObjectId.isValid(tournamentId)) {
      throw new BadRequestException('Invalid tournament ID format');
    }

    const tId = new Types.ObjectId(tournamentId);
    const tournament = await this.tournamentModel.findById(tId).lean();
    if (!tournament) {
      throw new NotFoundException('Tournament not found');
    }

    const rounds = Array.isArray(tournament.rounds) ? tournament.rounds : [];
    const structuredGroups = this.getStructuredGroups(tournament);

    const [approvedRegistrations, completedMatches] = await Promise.all([
      this.tournamentTeamModel
        .find({
          tournamentId: tId,
          registrationStatus: RegistrationStatus.APPROVED,
        })
        .lean(),
      this.matchModel
        .find({
          tournamentId: tId,
          status: MatchStatus.COMPLETED,
        })
        .lean(),
    ]);

    const regMap = new Map(
      approvedRegistrations.map((reg) => [reg.teamId.toString(), reg]),
    );

    // Collect any teamIds referenced in groups that might need Team doc fallback
    const allGroupTeamIds = Array.from(
      new Set(structuredGroups.flatMap((g) => g.teamIds || [])),
    ).filter((id) => Types.ObjectId.isValid(id));

    const missingTeamObjectIds = allGroupTeamIds
      .filter((id) => !regMap.has(id))
      .map((id) => new Types.ObjectId(id));

    const [extraTeams, innings] = await Promise.all([
      missingTeamObjectIds.length
        ? this.teamModel
            .find({ _id: { $in: missingTeamObjectIds } })
            .select('name shortName logoUrl')
            .lean()
        : Promise.resolve([]),
      completedMatches.length
        ? this.inningModel
            .find({ matchId: { $in: completedMatches.map((m) => m._id) } })
            .lean()
        : Promise.resolve([]),
    ]);

    const extraTeamMap = new Map(
      extraTeams.map((t) => [t._id.toString(), t]),
    );

    const inningsMap = new Map<string, InningDocument>();
    for (const inn of innings) {
      inningsMap.set(
        `${inn.matchId.toString()}_${inn.battingTeamId.toString()}`,
        inn as InningDocument,
      );
    }

    const pointsConfig = tournament.pointsConfig || {
      win: 2,
      loss: 0,
      tie: 1,
      noResult: 1,
    };

    const standings: Record<string, any[]> = {};

    for (const group of structuredGroups) {
      const groupIdKey = group._id.toString();
      const groupTeamIdSet = new Set(group.teamIds || []);

      const groupMatches = completedMatches.filter((m) => {
        const teamAStr = m.teamA.teamId.toString();
        const teamBStr = m.teamB.teamId.toString();
        const bothInGroup =
          groupTeamIdSet.has(teamAStr) && groupTeamIdSet.has(teamBStr);
        if (!bothInGroup) return false;

        if (
          m.tournamentMeta?.groupName &&
          m.tournamentMeta.groupName !== group.name
        ) {
          return false;
        }
        return true;
      });

      const rows = (group.teamIds || []).map((teamIdStr) => {
        const reg = regMap.get(teamIdStr);
        const fallbackTeam = extraTeamMap.get(teamIdStr);
        const name = reg?.teamSnapshot?.name ?? fallbackTeam?.name ?? 'Unknown';
        const shortName =
          reg?.teamSnapshot?.shortName ?? fallbackTeam?.shortName ?? '';
        const logoUrl =
          reg?.teamSnapshot?.logoUrl ?? fallbackTeam?.logoUrl ?? null;

        const teamMatches = Types.ObjectId.isValid(teamIdStr)
          ? groupMatches.filter(
              (m) =>
                m.teamA.teamId.toString() === teamIdStr ||
                m.teamB.teamId.toString() === teamIdStr,
            )
          : [];

        const metrics = Types.ObjectId.isValid(teamIdStr)
          ? this.computeTeamMatchMetrics(
              new Types.ObjectId(teamIdStr),
              teamMatches,
              inningsMap,
              pointsConfig,
              tournament.oversPerInnings || 20,
            )
          : {
              played: 0,
              won: 0,
              lost: 0,
              tied: 0,
              noResult: 0,
              points: 0,
              runsScored: 0,
              ballsFaced: 0,
              runsConceded: 0,
              ballsBowled: 0,
              netRunRate: 0,
            };

        return {
          teamId: teamIdStr,
          name,
          shortName,
          logoUrl,
          played: metrics.played,
          won: metrics.won,
          lost: metrics.lost,
          tied: metrics.tied,
          noResult: metrics.noResult,
          points: metrics.points,
          nrr: metrics.netRunRate,
          netRunRate: metrics.netRunRate,
          runsScored: metrics.runsScored,
          ballsFaced: metrics.ballsFaced,
          runsConceded: metrics.runsConceded,
          ballsBowled: metrics.ballsBowled,
        };
      });

      rows.sort((a, b) => {
        if (b.points !== a.points) return b.points - a.points;
        if (b.nrr !== a.nrr) return b.nrr - a.nrr;
        if (b.won !== a.won) return b.won - a.won;
        return a.name.localeCompare(b.name);
      });

      standings[groupIdKey] = rows;
    }

    return {
      published: Boolean(tournament.pointsTablePublished),
      rounds,
      groups: structuredGroups,
      standings,
    };
  }

  /**
   * 19. Helper to load tournament and assert organizer/admin ownership
   */
  private async findTournamentForOrganizer(
    tournamentId: string,
    userId: string,
    forbiddenMessage = 'Only tournament organizer or administrators can perform this action',
  ): Promise<TournamentDocument> {
    if (!Types.ObjectId.isValid(tournamentId)) {
      throw new BadRequestException('Invalid tournament ID format');
    }

    const tournament = await this.tournamentModel.findById(tournamentId);
    if (!tournament) {
      throw new NotFoundException('Tournament not found');
    }

    if (!this.isTournamentOrganizerOrAdmin(tournament, userId)) {
      throw new ForbiddenException(forbiddenMessage);
    }

    return tournament;
  }

  /**
   * 20. Append deduplicated rounds to tournament
   */
  async addRounds(tournamentId: string, userId: string, dto: AddRoundsDto) {
    const tournament = await this.findTournamentForOrganizer(
      tournamentId,
      userId,
      'Only tournament organizer or administrators can manage rounds',
    );

    const existingRounds: TournamentRound[] = Array.isArray(tournament.rounds)
      ? [...tournament.rounds]
      : [];
    const seenNames = new Set(
      existingRounds.map((r) => r.name.trim().toLowerCase()),
    );

    let nextOrder =
      existingRounds.reduce((max, r) => Math.max(max, r.order || 0), 0) + 1;

    for (const rawName of dto.rounds) {
      const trimmed = rawName.trim();
      if (!trimmed) continue;
      const key = trimmed.toLowerCase();
      if (seenNames.has(key)) continue;

      seenNames.add(key);
      existingRounds.push({
        _id: new Types.ObjectId(),
        name: trimmed,
        format: dto.format,
        order: nextOrder++,
        createdAt: new Date(),
      });
    }

    tournament.rounds = existingRounds;
    tournament.markModified('rounds');
    await this.saveTournament(tournament);

    return this.serializeTournament(tournament);
  }

  /**
   * 21. Remove a round and its dependent groups
   */
  async removeRound(tournamentId: string, roundId: string, userId: string) {
    const tournament = await this.findTournamentForOrganizer(
      tournamentId,
      userId,
      'Only tournament organizer or administrators can manage rounds',
    );

    const existingRounds = Array.isArray(tournament.rounds)
      ? tournament.rounds
      : [];
    const nextRounds = existingRounds.filter(
      (r) => r._id.toString() !== roundId,
    );

    if (nextRounds.length === existingRounds.length) {
      throw new NotFoundException('Tournament round not found');
    }

    const structuredGroups = this.getStructuredGroups(tournament);
    tournament.rounds = nextRounds;
    tournament.groups = structuredGroups.filter(
      (g) => g.roundId.toString() !== roundId,
    );
    tournament.markModified('rounds');
    tournament.markModified('groups');
    await this.saveTournament(tournament);

    return this.serializeTournament(tournament);
  }

  /**
   * Validate that all teamIds belong to approved teams of the tournament
   */
  private async validateApprovedTournamentTeamIds(
    tournamentId: Types.ObjectId,
    teamIds: string[],
  ): Promise<string[]> {
    const uniqueIds = Array.from(new Set(teamIds.map((id) => id.trim())));
    if (uniqueIds.length === 0) {
      return [];
    }

    const objectIds = uniqueIds.map((id) => {
      if (!Types.ObjectId.isValid(id)) {
        throw new BadRequestException(`Invalid team ID format: ${id}`);
      }
      return new Types.ObjectId(id);
    });

    const approvedCount = await this.tournamentTeamModel.countDocuments({
      tournamentId,
      teamId: { $in: objectIds },
      registrationStatus: RegistrationStatus.APPROVED,
    });

    if (approvedCount !== objectIds.length) {
      throw new BadRequestException(
        'All group teamIds must belong to approved teams in this tournament',
      );
    }

    return uniqueIds;
  }

  /**
   * 22. Create a group under an existing round
   */
  async createGroup(
    tournamentId: string,
    userId: string,
    dto: CreateGroupDto,
  ) {
    const tournament = await this.findTournamentForOrganizer(
      tournamentId,
      userId,
      'Only tournament organizer or administrators can manage groups',
    );

    const rounds = Array.isArray(tournament.rounds) ? tournament.rounds : [];
    if (rounds.length === 0) {
      throw new BadRequestException(
        'At least one round must be created before adding groups',
      );
    }

    const roundExists = rounds.some(
      (r) => r._id.toString() === dto.roundId.trim(),
    );
    if (!roundExists) {
      throw new BadRequestException(
        'Specified roundId does not exist on this tournament',
      );
    }

    const trimmedName = dto.name.trim();
    const structuredGroups = this.getStructuredGroups(tournament);
    const duplicateName = structuredGroups.some(
      (g) =>
        g.roundId === dto.roundId.trim() &&
        g.name.trim().toLowerCase() === trimmedName.toLowerCase(),
    );
    if (duplicateName) {
      throw new BadRequestException(
        `Group "${trimmedName}" already exists in this round`,
      );
    }

    const validTeamIds = await this.validateApprovedTournamentTeamIds(
      tournament._id,
      dto.teamIds,
    );

    structuredGroups.push({
      _id: new Types.ObjectId(),
      roundId: dto.roundId.trim(),
      name: trimmedName,
      teamIds: validTeamIds,
      createdAt: new Date(),
    });

    tournament.groups = structuredGroups;
    tournament.markModified('groups');
    await this.saveTournament(tournament);

    return this.serializeTournament(tournament);
  }

  /**
   * 23. Update an existing group
   */
  async updateGroup(
    tournamentId: string,
    groupId: string,
    userId: string,
    dto: UpdateGroupDto,
  ) {
    const tournament = await this.findTournamentForOrganizer(
      tournamentId,
      userId,
      'Only tournament organizer or administrators can manage groups',
    );

    const structuredGroups = this.getStructuredGroups(tournament);
    const group = structuredGroups.find((g) => g._id.toString() === groupId);
    if (!group) {
      throw new NotFoundException('Tournament group not found');
    }

    if (dto.name !== undefined) {
      const trimmedName = dto.name.trim();
      const duplicate = structuredGroups.some(
        (g) =>
          g._id.toString() !== groupId &&
          g.roundId === group.roundId &&
          g.name.trim().toLowerCase() === trimmedName.toLowerCase(),
      );
      if (duplicate) {
        throw new BadRequestException(
          `Group "${trimmedName}" already exists in this round`,
        );
      }
      group.name = trimmedName;
    }

    if (dto.teamIds !== undefined) {
      group.teamIds = await this.validateApprovedTournamentTeamIds(
        tournament._id,
        dto.teamIds,
      );
    }

    tournament.groups = structuredGroups;
    tournament.markModified('groups');
    await this.saveTournament(tournament);

    return this.serializeTournament(tournament);
  }

  /**
   * 24. Delete a group from tournament
   */
  async removeGroup(tournamentId: string, groupId: string, userId: string) {
    const tournament = await this.findTournamentForOrganizer(
      tournamentId,
      userId,
      'Only tournament organizer or administrators can manage groups',
    );

    const structuredGroups = this.getStructuredGroups(tournament);
    const nextGroups = structuredGroups.filter(
      (g) => g._id.toString() !== groupId,
    );

    if (nextGroups.length === structuredGroups.length) {
      throw new NotFoundException('Tournament group not found');
    }

    tournament.groups = nextGroups;
    tournament.markModified('groups');
    await this.saveTournament(tournament);

    return this.serializeTournament(tournament);
  }

  /**
   * 25. Publish tournament points table (requires at least 1 round & 1 group)
   */
  async publishPointsTable(tournamentId: string, userId: string) {
    const tournament = await this.findTournamentForOrganizer(
      tournamentId,
      userId,
      'Only tournament organizer or administrators can publish the points table',
    );

    const rounds = Array.isArray(tournament.rounds) ? tournament.rounds : [];
    const structuredGroups = this.getStructuredGroups(tournament);

    if (rounds.length === 0 || structuredGroups.length === 0) {
      throw new BadRequestException(
        'At least 1 round and 1 group are required before publishing the points table',
      );
    }

    tournament.pointsTablePublished = true;
    await this.saveTournament(tournament);

    return this.serializeTournament(tournament);
  }

  /**
   * Shared helper for profile-aware tournament scorer/official invite flow
   */
  private async inviteTournamentPersonnel(
    tournamentId: string,
    requesterUserId: string,
    listKey: 'scorers' | 'officials',
    dto: InviteScorerDto & { role?: OfficialRole },
  ) {
    const tournament = await this.findTournamentForOrganizer(
      tournamentId,
      requesterUserId,
      `Only tournament organizer or administrators can invite ${listKey}`,
    );

    if (!Types.ObjectId.isValid(dto.userId)) {
      throw new BadRequestException('Invalid user ID format');
    }

    const list: any[] = Array.isArray(tournament[listKey])
      ? [...tournament[listKey]]
      : [];

    const existing = list.find(
      (item) =>
        item.userId.toString() === dto.userId &&
        (listKey === 'scorers' || item.role === dto.role),
    );

    if (existing) {
      if (AUTHORIZED_INVITE_STATUSES.includes(existing.status)) {
        throw new ConflictException(
          `User is already an active ${listKey === 'scorers' ? 'scorer' : 'official'} for this tournament`,
        );
      }
      throw new ConflictException(
        `An invitation is already pending for this ${listKey === 'scorers' ? 'scorer' : 'official'}`,
      );
    }

    const roleValue =
      listKey === 'scorers' ? OfficialRole.SCORER : dto.role || 'OFFICIAL';
    const roleLabel =
      listKey === 'scorers' ? 'Scorer' : dto.role || 'Official';

    const snapshot = await this.identityClientService.getUserSnapshot(
      dto.userId,
    );
    const resolvedExpertId = dto.expertId ?? snapshot?.expertId ?? null;
    const canDirectAdd =
      await this.identityClientService.resolveExpertDirectAssignment(
        dto.userId,
        roleValue,
        resolvedExpertId,
        dto.allowDirectAssignment ?? snapshot?.allowDirectAssignment,
      );
    const isDirectAdd = canDirectAdd === true;
    const status = isDirectAdd
      ? OfficialInviteStatus.ACTIVE
      : OfficialInviteStatus.PENDING;

    const entry: Record<string, any> = {
      userId: new Types.ObjectId(dto.userId),
      expertId: resolvedExpertId,
      fullName: (dto.fullName || snapshot?.fullName || 'User').trim(),
      username:
        dto.username !== undefined ? dto.username : snapshot?.username ?? null,
      phone: dto.phone ?? null,
      avatarUrl:
        dto.avatarUrl !== undefined
          ? dto.avatarUrl
          : snapshot?.avatarUrl ?? null,
      status,
      addedAt: new Date(),
    };

    if (listKey === 'officials') {
      entry.role = dto.role;
    }

    list.push(entry);
    (tournament as any)[listKey] = list;
    tournament.markModified(listKey);
    await this.saveTournament(tournament);

    await this.notificationProducerService.emit(
      isDirectAdd
        ? {
            userId: dto.userId,
            type: NotificationType.ADDED_TO_TOURNAMENT,
            title: `Added as Tournament ${roleLabel}`,
            body: `You were added as ${roleLabel.toLowerCase()} for ${tournament.name}`,
            data: {
              tournamentId: tournament._id.toString(),
              userId: dto.userId,
              expertId: resolvedExpertId,
              role: roleValue,
            },
          }
        : {
            userId: dto.userId,
            type: NotificationType.TOURNAMENT_EXPERT_INVITE,
            title: `Tournament ${roleLabel} Invite`,
            body: `You have been invited as ${roleLabel.toLowerCase()} for ${tournament.name}`,
            actionStatus: 'PENDING',
            data: {
              tournamentId: tournament._id.toString(),
              userId: dto.userId,
              expertId: resolvedExpertId,
              role: roleValue,
            },
          },
      requesterUserId,
    );

    return this.serializeTournament(tournament);
  }

  /**
   * Shared helper to respond (APPROVED/DECLINED) to a pending tournament scorer/official invite
   */
  private async respondTournamentPersonnelInvite(
    tournamentId: string,
    userId: string,
    listKey: 'scorers' | 'officials',
    dto: RespondInviteDto,
  ) {
    if (!Types.ObjectId.isValid(tournamentId)) {
      throw new BadRequestException('Invalid tournament ID format');
    }

    const tournament = await this.tournamentModel.findById(tournamentId);
    if (!tournament) {
      throw new NotFoundException('Tournament not found');
    }

    const list: any[] = Array.isArray(tournament[listKey])
      ? [...tournament[listKey]]
      : [];
    const targetIdx = list.findIndex(
      (item) =>
        item.userId.toString() === userId &&
        item.status === OfficialInviteStatus.PENDING,
    );

    if (targetIdx === -1) {
      const anyMatch = list.find((item) => item.userId.toString() === userId);
      if (anyMatch) {
        throw new BadRequestException(
          `Invite has already been processed (status: ${anyMatch.status})`,
        );
      }
      throw new NotFoundException('Pending tournament invitation not found');
    }

    if (dto.action === PersonnelResponseAction.APPROVED) {
      list[targetIdx].status = OfficialInviteStatus.ACTIVE;
    } else {
      list.splice(targetIdx, 1);
    }

    (tournament as any)[listKey] = list;
    tournament.markModified(listKey);
    await this.saveTournament(tournament);

    await this.notificationProducerService.resolveNotification({
      type: NotificationType.TOURNAMENT_EXPERT_INVITE,
      matchData: {
        tournamentId: tournament._id.toString(),
        userId,
      },
      actionStatus: dto.action,
    });

    return this.serializeTournament(tournament);
  }

  /**
   * Unified respond endpoint handler for tournament scorer/official invites
   */
  respondToExpertInvite(
    tournamentId: string,
    userId: string,
    dto: RespondTournamentExpertInviteDto,
  ) {
    const listKey =
      dto.roleType === TournamentExpertRoleType.SCORER
        ? 'scorers'
        : 'officials';
    return this.respondTournamentPersonnelInvite(
      tournamentId,
      userId,
      listKey,
      dto,
    );
  }

  /**
   * Shared helper to remove a scorer or official from tournament
   */
  private async removeTournamentPersonnel(
    tournamentId: string,
    targetUserId: string,
    requesterUserId: string,
    listKey: 'scorers' | 'officials',
  ) {
    const tournament = await this.findTournamentForOrganizer(
      tournamentId,
      requesterUserId,
      `Only tournament organizer or administrators can remove ${listKey}`,
    );

    const list: any[] = Array.isArray(tournament[listKey])
      ? tournament[listKey]
      : [];
    const filtered = list.filter(
      (item) => item.userId.toString() !== targetUserId,
    );

    if (filtered.length === list.length) {
      throw new NotFoundException(
        `${listKey === 'scorers' ? 'Scorer' : 'Official'} not found on tournament`,
      );
    }

    (tournament as any)[listKey] = filtered;
    tournament.markModified(listKey);
    await this.saveTournament(tournament);

    return this.serializeTournament(tournament);
  }

  /**
   * 26. Invite or directly add a tournament scorer
   */
  inviteScorer(tournamentId: string, userId: string, dto: InviteScorerDto) {
    return this.inviteTournamentPersonnel(tournamentId, userId, 'scorers', dto);
  }

  /**
   * 27. Respond to a pending tournament scorer invitation
   */
  respondToScorerInvite(
    tournamentId: string,
    userId: string,
    dto: RespondInviteDto,
  ) {
    return this.respondTournamentPersonnelInvite(
      tournamentId,
      userId,
      'scorers',
      dto,
    );
  }

  /**
   * 28. Remove a scorer from tournament
   */
  removeScorer(
    tournamentId: string,
    targetUserId: string,
    requesterUserId: string,
  ) {
    return this.removeTournamentPersonnel(
      tournamentId,
      targetUserId,
      requesterUserId,
      'scorers',
    );
  }

  /**
   * 29. Invite or directly add a tournament official
   */
  inviteOfficial(
    tournamentId: string,
    userId: string,
    dto: InviteOfficialDto,
  ) {
    return this.inviteTournamentPersonnel(
      tournamentId,
      userId,
      'officials',
      dto,
    );
  }

  /**
   * 30. Respond to a pending tournament official invitation
   */
  respondToOfficialInvite(
    tournamentId: string,
    userId: string,
    dto: RespondInviteDto,
  ) {
    return this.respondTournamentPersonnelInvite(
      tournamentId,
      userId,
      'officials',
      dto,
    );
  }

  /**
   * 31. Remove an official from tournament
   */
  removeOfficial(
    tournamentId: string,
    targetUserId: string,
    requesterUserId: string,
  ) {
    return this.removeTournamentPersonnel(
      tournamentId,
      targetUserId,
      requesterUserId,
      'officials',
    );
  }

  /**
   * 32. Check whether a user is authorized as an approved scorer on a tournament
   */
  async isApprovedTournamentScorer(
    tournamentId: Types.ObjectId | string,
    userId: string,
  ): Promise<boolean> {
    if (!Types.ObjectId.isValid(userId)) {
      return false;
    }

    const tId =
      typeof tournamentId === 'string'
        ? Types.ObjectId.isValid(tournamentId)
          ? new Types.ObjectId(tournamentId)
          : null
        : tournamentId;
    if (!tId) {
      return false;
    }

    const userObjectId = new Types.ObjectId(userId);
    const match = await this.tournamentModel.exists({
      _id: tId,
      $or: [
        { organizerId: userObjectId },
        { adminIds: userObjectId },
        {
          scorers: {
            $elemMatch: {
              userId: userObjectId,
              status: { $in: AUTHORIZED_INVITE_STATUSES },
            },
          },
        },
        {
          officials: {
            $elemMatch: {
              userId: userObjectId,
              role: OfficialRole.SCORER,
              status: { $in: AUTHORIZED_INVITE_STATUSES },
            },
          },
        },
      ],
    });

    return Boolean(match);
  }

  /**
   * 33. Update tournament awards (Organizer/Admin only)
   */
  async updateAwards(
    tournamentId: string,
    userId: string,
    dto: UpdateTournamentAwardsDto,
  ) {
    const tournament = await this.findTournamentForOrganizer(
      tournamentId,
      userId,
      'Only tournament organizer or administrators can manage awards',
    );

    tournament.awards = dto.awards.map((award) => ({
      title: award.title.trim(),
      playerId: award.playerId ? award.playerId.trim() : null,
      playerName: award.playerName ? award.playerName.trim() : null,
      teamName: award.teamName ? award.teamName.trim() : null,
    }));
    tournament.markModified('awards');
    await this.saveTournament(tournament);

    return this.serializeTournament(tournament);
  }

  /**
   * 34. Delete tournament (Organizer/Admin only, allowed when UPCOMING or no completed matches exist)
   */
  async deleteTournament(tournamentId: string, userId: string) {
    const tournament = await this.findTournamentForOrganizer(
      tournamentId,
      userId,
      'Only tournament organizer or administrators can delete the tournament',
    );

    if (tournament.status !== TournamentStatus.UPCOMING) {
      const hasCompletedMatch = await this.matchModel.exists({
        tournamentId: tournament._id,
        status: MatchStatus.COMPLETED,
      });

      if (hasCompletedMatch) {
        throw new BadRequestException(
          'Cannot delete a tournament with completed matches after it has started',
        );
      }
    }

    await Promise.all([
      this.tournamentTeamModel.deleteMany({ tournamentId: tournament._id }),
      this.matchModel.deleteMany({
        tournamentId: tournament._id,
        status: { $ne: MatchStatus.COMPLETED },
      }),
      this.tournamentModel.findByIdAndDelete(tournament._id),
    ]);

    if (tournament.logoKey) {
      await this.s3Service.deleteObject(tournament.logoKey);
    }
    if (tournament.bannerKey) {
      await this.s3Service.deleteObject(tournament.bannerKey);
    }

    return { message: 'Tournament deleted successfully' };
  }
}
