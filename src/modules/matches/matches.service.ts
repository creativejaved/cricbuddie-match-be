import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  forwardRef,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  Optional,
  UnauthorizedException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import {
  AUTHORIZED_INVITE_STATUSES,
  Match,
  MatchDocument,
  MatchStatus,
  MatchType,
  OfficialInviteStatus,
  OfficialRole,
  PitchType,
  TossDecision,
} from '../../schemas/match.schema';
import { Inning, InningDocument } from '../../schemas/inning.schema';
import { Ball, BallDocument } from '../../schemas/ball.schema';
import { Team, TeamDocument } from '../../schemas/team.schema';
import {
  MembershipStatus,
  TeamMember,
  TeamMemberDocument,
} from '../../schemas/team-member.schema';
import { CreateMatchDto } from './dto/create-match.dto';
import { QueryMatchesDto } from './dto/query-matches.dto';
import { SetPlayingXIDto } from './dto/set-playing-xi.dto';
import { RecordTossDto } from './dto/record-toss.dto';
import { CompleteMatchDto } from './dto/complete-match.dto';
import { UpdateMatchOfficialsDto } from './dto/update-match-officials.dto';
import { AssignScorerDto } from './dto/assign-scorer.dto';
import { StartMatchDto } from './dto/start-match.dto';
import { StartNextInningsDto } from './dto/start-next-innings.dto';
import {
  InviteMatchOfficialDto,
  RespondMatchOfficialInviteDto,
} from './dto/invite-match-official.dto';
import { PersonnelResponseAction } from '../tournaments/dto/manage-personnel.dto';
import { IdentityClientService } from '../identity-client/identity-client.service';
import { TournamentsService } from '../tournaments/tournaments.service';
import { NotificationProducerService } from '../notifications-producer/notifications-producer.service';
import { NotificationType } from '../notifications-producer/notifications-producer.constants';

@Injectable()
export class MatchesService {
  private readonly logger = new Logger(MatchesService.name);

  constructor(
    @InjectModel(Match.name)
    private readonly matchModel: Model<MatchDocument>,
    @InjectModel(Inning.name)
    private readonly inningModel: Model<InningDocument>,
    @InjectModel(Ball.name)
    private readonly ballModel: Model<BallDocument>,
    @InjectModel(Team.name)
    private readonly teamModel: Model<TeamDocument>,
    @InjectModel(TeamMember.name)
    private readonly teamMemberModel: Model<TeamMemberDocument>,
    private readonly notificationProducerService: NotificationProducerService,
    @Inject(forwardRef(() => TournamentsService))
    @Optional()
    private readonly tournamentsService?: TournamentsService,
    @Optional()
    private readonly identityClientService?: IdentityClientService,
  ) {}

  /**
   * Helper to verify whether a user has scoring or administrative authority on a match
   */
  public isMatchScorerOrCreator(match: MatchDocument, userId: string): boolean {
    const isCreator = match.createdBy.toString() === userId;
    const isScorer =
      match.officials?.scorerIds?.some((id) => id.toString() === userId) ||
      match.officials?.scorerId?.toString() === userId;
    const isActiveScorer =
      match.officials?.activeScorerId?.toString() === userId;
    const isAuthorizedScorerEntry =
      Array.isArray((match as any).scorers) &&
      (match as any).scorers.some(
        (s: any) =>
          s.userId?.toString() === userId &&
          AUTHORIZED_INVITE_STATUSES.includes(s.status),
      );
    const isAuthorizedOfficialScorer =
      Array.isArray((match as any).officialInvites) &&
      (match as any).officialInvites.some(
        (o: any) =>
          o.userId?.toString() === userId &&
          o.role === OfficialRole.SCORER &&
          AUTHORIZED_INVITE_STATUSES.includes(o.status),
      );
    return (
      isCreator ||
      isScorer ||
      isActiveScorer ||
      isAuthorizedScorerEntry ||
      isAuthorizedOfficialScorer
    );
  }

  /**
   * Check match-level authority plus approved tournament-level scorers for tournament matches
   */
  public async hasMatchScorerAuthority(
    match: MatchDocument,
    userId: string,
  ): Promise<boolean> {
    if (this.isMatchScorerOrCreator(match, userId)) {
      return true;
    }

    if (match.tournamentId && this.tournamentsService) {
      return this.tournamentsService.isApprovedTournamentScorer(
        match.tournamentId,
        userId,
      );
    }

    return false;
  }

  /**
   * Helper to notify playing squad members of both teams when match goes LIVE
   */
  private async emitMatchStartNotification(
    match: MatchDocument,
    actorId?: string,
  ): Promise<void> {
    const playingPlayerIds = [
      ...(match.teamA.playingXI || []).map((p: any) =>
        (p.userId || p.playerId)?.toString(),
      ),
      ...(match.teamB.playingXI || []).map((p: any) =>
        (p.userId || p.playerId)?.toString(),
      ),
    ].filter(Boolean) as string[];

    await this.notificationProducerService.emitMany(
      playingPlayerIds,
      {
        type: NotificationType.MATCH_START,
        title: 'Match Live',
        body: `${match.teamA.name} vs ${match.teamB.name} has started!`,
        data: { matchId: match._id.toString() },
      },
      actorId,
    );
  }

  /**
   * 1. Create a new Match
   */
  async createMatch(userId: string, dto: CreateMatchDto) {
    if (dto.teamAId === dto.teamBId) {
      throw new BadRequestException('teamA and teamB must be distinct teams');
    }

    if (
      !Types.ObjectId.isValid(dto.teamAId) ||
      !Types.ObjectId.isValid(dto.teamBId)
    ) {
      throw new BadRequestException('Invalid Team ID format');
    }

    const [teamA, teamB] = await Promise.all([
      this.teamModel.findOne({
        _id: new Types.ObjectId(dto.teamAId),
        isActive: true,
      }),
      this.teamModel.findOne({
        _id: new Types.ObjectId(dto.teamBId),
        isActive: true,
      }),
    ]);

    if (!teamA) {
      throw new NotFoundException(`Team A (${dto.teamAId}) not found`);
    }
    if (!teamB) {
      throw new NotFoundException(`Team B (${dto.teamBId}) not found`);
    }

    const creatorObjectId = new Types.ObjectId(userId);

    // Resolve officials with defaults
    const officialsDto = dto.officials || {};
    const rawScorerIds =
      officialsDto.scorerIds ||
      dto.scorerIds ||
      (dto.scorerId ? [dto.scorerId] : []);

    let scorerObjectIds: Types.ObjectId[];
    let activeScorerObjectId: Types.ObjectId;

    if (rawScorerIds && rawScorerIds.length > 0) {
      scorerObjectIds = rawScorerIds
        .slice(0, 2)
        .map((id) => new Types.ObjectId(id));
      activeScorerObjectId = officialsDto.activeScorerId
        ? new Types.ObjectId(officialsDto.activeScorerId)
        : scorerObjectIds[0];
    } else {
      scorerObjectIds = [creatorObjectId];
      activeScorerObjectId = creatorObjectId;
    }

    const umpireObjectIds = (officialsDto.umpireIds || dto.umpireIds || [])
      .slice(0, 4)
      .map((id) => new Types.ObjectId(id));

    const matchRefereeObjectId =
      officialsDto.matchRefereeId || dto.matchRefereeId
        ? new Types.ObjectId(officialsDto.matchRefereeId || dto.matchRefereeId)
        : null;

    const rawStreamerIds =
      officialsDto.liveStreamerIds ||
      dto.liveStreamerIds ||
      (dto.streamerId ? [dto.streamerId] : []);
    const liveStreamerObjectIds = rawStreamerIds
      .slice(0, 2)
      .map((id) => new Types.ObjectId(id));

    const commentatorObjectIds = (
      officialsDto.commentatorIds ||
      dto.commentatorIds ||
      []
    )
      .slice(0, 2)
      .map((id) => new Types.ObjectId(id));

    const matchType =
      dto.matchType || dto.matchFormat || MatchType.LIMITED_OVERS;
    const ballsPerOver =
      dto.ballsPerOver ?? (matchType === MatchType.THE_HUNDRED ? 5 : 6);
    const pitchType = dto.pitchType || PitchType.TURF;
    const venueGround = dto.venue.ground || (dto.venue as any).groundName || null;

    const venueCityId = dto.venue.cityId?.trim() || dto.cityId?.trim() || null;
    const venueState = dto.venue.state?.trim() || dto.state?.trim() || null;
    const venueLocation = dto.venue.location || dto.location || null;

    const match = new this.matchModel({
      tournamentId: dto.tournamentId
        ? new Types.ObjectId(dto.tournamentId)
        : null,
      matchType,
      matchFormat: matchType,
      ballsPerOver,
      pitchType,
      oversPerInnings: dto.oversPerInnings,
      ballType: dto.ballType,
      venue: {
        ground: venueGround,
        groundName: venueGround,
        city: dto.venue.city,
        cityId: venueCityId,
        state: venueState,
        location: venueLocation,
      },
      cityId: venueCityId,
      state: venueState,
      location: venueLocation,
      scheduledAt: dto.scheduledAt
        ? new Date(dto.scheduledAt)
        : new Date(),
      status: MatchStatus.SCHEDULED,
      createdBy: creatorObjectId,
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
        scorerIds: scorerObjectIds,
        scorerId: scorerObjectIds[0],
        activeScorerId: activeScorerObjectId,
        umpireIds: umpireObjectIds,
        matchRefereeId: matchRefereeObjectId,
        liveStreamerIds: liveStreamerObjectIds,
        streamerId: liveStreamerObjectIds[0] || null,
        commentatorIds: commentatorObjectIds,
      },
      toss: {},
      currentInningsNumber: 1,
      result: {},
      lastSyncedSequence: 0,
    });

    await match.save();

    // Notify participating teams' owners, admins, and squad members
    try {
      const activeMembers = await this.teamMemberModel
        .find({
          teamId: { $in: [teamA._id, teamB._id] },
          status: MembershipStatus.ACTIVE,
        })
        .select('userId')
        .lean();

      const recipientIds = [
        teamA.ownerId.toString(),
        ...(teamA.adminIds || []).map((id) => id.toString()),
        teamB.ownerId.toString(),
        ...(teamB.adminIds || []).map((id) => id.toString()),
        ...activeMembers.map((m) => m.userId.toString()),
      ];

      await this.notificationProducerService.emitMany(
        recipientIds,
        {
          type: NotificationType.ADDED_TO_MATCH,
          title: 'New Match Scheduled',
          body: `${teamA.name} vs ${teamB.name}`,
          data: { matchId: match._id.toString() },
        },
        userId,
      );
    } catch (err: any) {
      this.logger.error(
        `Failed to dispatch ADDED_TO_MATCH notification: ${err?.message}`,
      );
    }

    return match;
  }

  /**
   * 2. Paginated list of Matches
   */
  async getMatches(query: QueryMatchesDto, currentUserId?: string) {
    const filter: Record<string, any> = {};
    const andConditions: any[] = [];

    if (query.status) {
      filter.status = query.status;
      andConditions.push({ status: query.status });
    }

    if (query.pitchType) {
      filter.pitchType = query.pitchType;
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
        $or: [
          { 'venue.cityId': cityId },
          { cityId: cityId },
          { 'venue.city': cityRegex },
          { city: cityRegex },
        ],
      });
    } else if (city) {
      filter['venue.city'] = new RegExp(city.trim(), 'i');
    }

    if (query.matchType) {
      andConditions.push({
        $or: [
          { matchType: query.matchType },
          { matchFormat: query.matchType },
        ],
      });
    }

    if (query.teamId && Types.ObjectId.isValid(query.teamId)) {
      const teamObjectId = new Types.ObjectId(query.teamId);
      andConditions.push({
        $or: [
          { 'teamA.teamId': teamObjectId },
          { 'teamB.teamId': teamObjectId },
        ],
      });
    }

    const targetUserId =
      query.userId || (query.myMatches ? currentUserId : null);
    if (targetUserId) {
      if (query.myMatches && !currentUserId) {
        throw new ForbiddenException(
          'Authentication required to filter personal matches',
        );
      }
      if (Types.ObjectId.isValid(targetUserId)) {
        const userObjectId = new Types.ObjectId(targetUserId);
        andConditions.push({
          $or: [
            { createdBy: userObjectId },
            { 'officials.scorerIds': userObjectId },
            { 'officials.scorerId': userObjectId },
            { 'officials.activeScorerId': userObjectId },
            { 'officials.umpireIds': userObjectId },
            { 'teamA.playingXI.userId': userObjectId },
            { 'teamB.playingXI.userId': userObjectId },
          ],
        });
      }
    }

    if (andConditions.length > 0) {
      filter.$and = andConditions;
    }

    const page = query.page && query.page > 0 ? query.page : 1;
    const limit = query.limit && query.limit > 0 ? query.limit : 20;
    const skip = (page - 1) * limit;

    const [items, total] = await Promise.all([
      this.matchModel
        .find(filter)
        .sort({ scheduledAt: -1 })
        .skip(skip)
        .limit(limit)
        .lean(),
      this.matchModel.countDocuments(filter),
    ]);

    return {
      items,
      total,
      page,
      limit,
    };
  }

  /**
   * Alias for getMatches to support findAll query conventions
   */
  async findAll(query: QueryMatchesDto, currentUserId?: string) {
    return this.getMatches(query, currentUserId);
  }

  /**
   * 3. Get match details + innings scorecards + recent deliveries
   */
  async getMatchById(matchId: string) {
    if (!Types.ObjectId.isValid(matchId)) {
      throw new BadRequestException('Invalid match ID format');
    }

    const match = await this.matchModel.findById(matchId).lean();
    if (!match) {
      throw new NotFoundException('Match not found');
    }

    const [innings, recentBalls] = await Promise.all([
      this.inningModel
        .find({ matchId: match._id })
        .sort({ inningsNumber: 1 })
        .lean(),
      this.ballModel
        .find({
          matchId: match._id,
          inningsNumber: match.currentInningsNumber,
          isUndone: false,
        })
        .sort({ sequenceNumber: -1 })
        .limit(18)
        .lean(),
    ]);

    // Reverse to chronological order for live score timeline
    recentBalls.reverse();

    return Object.assign({}, match, {
      scorers: Array.isArray((match as any).scorers)
        ? (match as any).scorers
        : [],
      officialInvites: Array.isArray((match as any).officialInvites)
        ? (match as any).officialInvites
        : [],
      innings,
      recentBalls,
    });
  }

  /**
   * 4. Set Playing XI for Team A or Team B
   */
  async setPlayingXI(matchId: string, userId: string, dto: SetPlayingXIDto) {
    if (!Types.ObjectId.isValid(matchId)) {
      throw new BadRequestException('Invalid match ID format');
    }

    const match = await this.matchModel.findById(matchId);
    if (!match) {
      throw new NotFoundException('Match not found');
    }

    if (
      match.status !== MatchStatus.SCHEDULED &&
      match.status !== MatchStatus.TOSS
    ) {
      throw new BadRequestException(
        `Cannot modify Playing XI when match status is ${match.status}`,
      );
    }

    const targetTeamId =
      dto.teamSlot === 'teamA' ? match.teamA.teamId : match.teamB.teamId;

    // Check permissions: creator, scorer, tournament approved scorer, or team owner/admin
    const isScorerOrCreator = await this.hasMatchScorerAuthority(match, userId);
    let isTeamAdmin = false;
    const teamDoc = await this.teamModel.findById(targetTeamId).lean();
    if (teamDoc) {
      const isOwner = teamDoc.ownerId.toString() === userId;
      const isAdmin =
        teamDoc.adminIds?.some((id) => id.toString() === userId) || false;
      isTeamAdmin = isOwner || isAdmin;
    }

    if (!isScorerOrCreator && !isTeamAdmin) {
      throw new ForbiddenException(
        'Only match officials or team administrators can set the Playing XI',
      );
    }

    // 1. Check for duplicate player IDs
    const uniqueIds = new Set(dto.playerUserIds);
    if (uniqueIds.size !== dto.playerUserIds.length) {
      throw new BadRequestException('Playing XI contains duplicate players');
    }

    // 2. Prevent cross-team player overlap (cannot play for both teams)
    const opposingSlot = dto.teamSlot === 'teamA' ? match.teamB : match.teamA;
    const opposingPlayerIds = new Set(
      (opposingSlot.playingXI || []).map((p) => p.userId.toString()),
    );
    const conflictingPlayer = dto.playerUserIds.find((id) =>
      opposingPlayerIds.has(id),
    );
    if (conflictingPlayer) {
      const opposingPlayer = (opposingSlot.playingXI || []).find(
        (p) => p.userId?.toString() === conflictingPlayer,
      );
      const playerName = opposingPlayer?.fullName || conflictingPlayer;
      throw new BadRequestException(
        `Player ${playerName} is already selected in the opposing team's Playing XI`,
      );
    }

    // Verify all players are active squad members
    const playerObjectIds = dto.playerUserIds.map(
      (id) => new Types.ObjectId(id),
    );
    const activeMembers = await this.teamMemberModel
      .find({
        teamId: targetTeamId,
        userId: { $in: playerObjectIds },
        status: MembershipStatus.ACTIVE,
      })
      .lean();

    if (activeMembers.length !== playerObjectIds.length) {
      const foundIds = new Set(activeMembers.map((m) => m.userId.toString()));
      const missingIds = dto.playerUserIds.filter((id) => !foundIds.has(id));
      throw new BadRequestException(
        `Selected players are not active squad members: ${missingIds.join(', ')}`,
      );
    }

    if (dto.captainId) {
      if (!dto.playerUserIds.includes(dto.captainId)) {
        throw new BadRequestException('Captain must be part of the Playing XI');
      }
    }

    if (dto.wicketKeeperId) {
      if (!dto.playerUserIds.includes(dto.wicketKeeperId)) {
        throw new BadRequestException(
          'Wicket keeper must be part of the Playing XI',
        );
      }
    }

    const snapshots = activeMembers.map((m) => m.playerSnapshot);
    const targetSlot = dto.teamSlot === 'teamA' ? match.teamA : match.teamB;
    targetSlot.playingXI = snapshots;

    if (dto.captainId) {
      targetSlot.captainId = new Types.ObjectId(dto.captainId);
    }
    if (dto.wicketKeeperId) {
      targetSlot.wicketKeeperId = new Types.ObjectId(dto.wicketKeeperId);
    }

    match.markModified(dto.teamSlot);
    await match.save();

    return match;
  }

  /**
   * Helper to initialize openers, bowler, and active scorer on an Inning and Match
   */
  private applyOpenersAndBowler(
    match: MatchDocument,
    inning: InningDocument,
    dto: {
      strikerId?: string;
      nonStrikerId?: string;
      bowlerId?: string;
      scorerUserId?: string;
    },
  ) {
    if (dto.scorerUserId && Types.ObjectId.isValid(dto.scorerUserId)) {
      const sId = new Types.ObjectId(dto.scorerUserId);
      if (!match.officials) {
        match.officials = {
          scorerIds: [],
          scorerId: null,
          activeScorerId: null,
          umpireIds: [],
          matchRefereeId: null,
          liveStreamerIds: [],
          streamerId: null,
          commentatorIds: [],
        };
      }
      match.officials.activeScorerId = sId;
      match.officials.scorerId = sId;
      if (!match.officials.scorerIds.some((id) => id.equals(sId))) {
        if (match.officials.scorerIds.length >= 2) {
          match.officials.scorerIds[1] = sId;
        } else {
          match.officials.scorerIds.push(sId);
        }
      }
      match.markModified('officials');
    }

    const isTeamABatting = match.teamA.teamId.equals(inning.battingTeamId);
    const battingSlot = isTeamABatting ? match.teamA : match.teamB;
    const bowlingSlot = isTeamABatting ? match.teamB : match.teamA;

    if (
      dto.strikerId &&
      dto.nonStrikerId &&
      dto.strikerId === dto.nonStrikerId
    ) {
      throw new BadRequestException(
        'Striker and non-striker must be distinct players',
      );
    }

    if (!inning.currentState) {
      inning.currentState = { currentOverNumber: 1 };
    }
    if (!inning.battingCard) {
      inning.battingCard = [];
    }
    if (!inning.bowlingCard) {
      inning.bowlingCard = [];
    }

    if (dto.strikerId) {
      if (!Types.ObjectId.isValid(dto.strikerId)) {
        throw new BadRequestException('Invalid striker ID format');
      }
      const player = (battingSlot.playingXI || []).find(
        (p) => p.userId?.toString() === dto.strikerId,
      );
      if (!player) {
        throw new BadRequestException(
          'Striker must be an announced player in the batting team Playing XI',
        );
      }
      const strikerObjectId = new Types.ObjectId(dto.strikerId);
      inning.currentState.strikerId = strikerObjectId;

      if (!inning.battingCard.some((b) => b.playerId.equals(strikerObjectId))) {
        inning.battingCard.push({
          playerId: strikerObjectId,
          fullName: player.fullName,
          username: player.username || null,
          runs: 0,
          ballsFaced: 0,
          fours: 0,
          sixes: 0,
          isOut: false,
          dismissalText: 'not out',
          bowlerId: null,
          fielderId: null,
        });
      }
    }

    if (dto.nonStrikerId) {
      if (!Types.ObjectId.isValid(dto.nonStrikerId)) {
        throw new BadRequestException('Invalid non-striker ID format');
      }
      const player = (battingSlot.playingXI || []).find(
        (p) => p.userId?.toString() === dto.nonStrikerId,
      );
      if (!player) {
        throw new BadRequestException(
          'Non-striker must be an announced player in the batting team Playing XI',
        );
      }
      const nonStrikerObjectId = new Types.ObjectId(dto.nonStrikerId);
      inning.currentState.nonStrikerId = nonStrikerObjectId;

      if (
        !inning.battingCard.some((b) => b.playerId.equals(nonStrikerObjectId))
      ) {
        inning.battingCard.push({
          playerId: nonStrikerObjectId,
          fullName: player.fullName,
          username: player.username || null,
          runs: 0,
          ballsFaced: 0,
          fours: 0,
          sixes: 0,
          isOut: false,
          dismissalText: 'not out',
          bowlerId: null,
          fielderId: null,
        });
      }
    }

    if (dto.bowlerId) {
      if (!Types.ObjectId.isValid(dto.bowlerId)) {
        throw new BadRequestException('Invalid bowler ID format');
      }
      const player = (bowlingSlot.playingXI || []).find(
        (p) => p.userId?.toString() === dto.bowlerId,
      );
      if (!player) {
        throw new BadRequestException(
          'Opening bowler must be an announced player in the bowling team Playing XI',
        );
      }
      const bowlerObjectId = new Types.ObjectId(dto.bowlerId);
      inning.currentState.currentBowlerId = bowlerObjectId;

      if (!inning.bowlingCard.some((b) => b.playerId.equals(bowlerObjectId))) {
        inning.bowlingCard.push({
          playerId: bowlerObjectId,
          fullName: player.fullName,
          username: player.username || null,
          legalBalls: 0,
          maidens: 0,
          runsConceded: 0,
          wickets: 0,
          wides: 0,
          noBalls: 0,
        });
      }
    }

    if (typeof inning.markModified === 'function') {
      inning.markModified('currentState');
      inning.markModified('battingCard');
      inning.markModified('bowlingCard');
    }
  }

  /**
   * Reassign or set active match scorer
   */
  async assignScorer(
    matchId: string,
    requesterId: string,
    dto: AssignScorerDto,
  ) {
    if (
      !Types.ObjectId.isValid(matchId) ||
      !Types.ObjectId.isValid(dto.scorerUserId)
    ) {
      throw new BadRequestException('Invalid ID format');
    }

    const match = await this.matchModel.findById(matchId);
    if (!match) {
      throw new NotFoundException('Match not found');
    }

    const isScorerOrCreator = await this.hasMatchScorerAuthority(
      match,
      requesterId,
    );
    let isTeamAdmin = false;

    if (!isScorerOrCreator) {
      const [teamA, teamB] = await Promise.all([
        this.teamModel.findById(match.teamA.teamId).lean(),
        this.teamModel.findById(match.teamB.teamId).lean(),
      ]);
      const isTeamAAdmin =
        teamA?.ownerId.toString() === requesterId ||
        teamA?.adminIds?.some((id) => id.toString() === requesterId);
      const isTeamBAdmin =
        teamB?.ownerId.toString() === requesterId ||
        teamB?.adminIds?.some((id) => id.toString() === requesterId);
      isTeamAdmin = Boolean(isTeamAAdmin || isTeamBAdmin);
    }

    if (!isScorerOrCreator && !isTeamAdmin) {
      throw new ForbiddenException(
        'Only match officials, creator, or team administrators can assign scorers',
      );
    }

    if (!match.officials) {
      match.officials = {
        scorerIds: [],
        scorerId: null,
        activeScorerId: null,
        umpireIds: [],
        matchRefereeId: null,
        liveStreamerIds: [],
        streamerId: null,
        commentatorIds: [],
      };
    }

    const scorerObjectId = new Types.ObjectId(dto.scorerUserId);
    match.officials.activeScorerId = scorerObjectId;
    match.officials.scorerId = scorerObjectId;

    if (!match.officials.scorerIds.some((id) => id.equals(scorerObjectId))) {
      if (match.officials.scorerIds.length >= 2) {
        match.officials.scorerIds[1] = scorerObjectId;
      } else {
        match.officials.scorerIds.push(scorerObjectId);
      }
    }

    const updatedMatch = await this.matchModel.findByIdAndUpdate(
      matchId,
      { $set: { officials: match.officials } },
      { new: true },
    );
    return updatedMatch || match;
  }

  /**
   * Explicitly start a match and initialize Inning #1 with openers & opening bowler
   */
  async startMatch(matchId: string, userId: string, dto: StartMatchDto) {
    if (!Types.ObjectId.isValid(matchId)) {
      throw new BadRequestException('Invalid match ID format');
    }

    const match = await this.matchModel.findById(matchId);
    if (!match) {
      throw new NotFoundException('Match not found');
    }

    if (!(await this.hasMatchScorerAuthority(match, userId))) {
      throw new ForbiddenException(
        'Only match officials or creator can start the match',
      );
    }

    if (
      match.status === MatchStatus.COMPLETED ||
      match.status === MatchStatus.ABANDONED
    ) {
      throw new BadRequestException(
        `Cannot start match when status is ${match.status}`,
      );
    }

    // Both teams must announce Playing XI before starting
    if (
      !match.teamA?.playingXI?.length ||
      match.teamA.playingXI.length < 2 ||
      !match.teamB?.playingXI?.length ||
      match.teamB.playingXI.length < 2
    ) {
      throw new BadRequestException(
        'Both teams must announce Playing XI before starting the match',
      );
    }

    // Handle toss if provided or already recorded
    if (dto.wonByTeamId && dto.decision) {
      const wonByTeamId = new Types.ObjectId(dto.wonByTeamId);
      const isTeamA = match.teamA.teamId.equals(wonByTeamId);
      const isTeamB = match.teamB.teamId.equals(wonByTeamId);
      if (!isTeamA && !isTeamB) {
        throw new BadRequestException('Toss winner must be teamA or teamB');
      }
      match.toss = {
        wonByTeamId,
        decision: dto.decision,
      };
    } else if (!match.toss?.wonByTeamId || !match.toss?.decision) {
      throw new BadRequestException(
        'Toss must be recorded before starting the match',
      );
    }

    const wonByTeamId = match.toss.wonByTeamId;
    const isTeamA = match.teamA.teamId.equals(wonByTeamId);
    let battingTeamId: Types.ObjectId;
    let bowlingTeamId: Types.ObjectId;

    if (isTeamA) {
      if (match.toss.decision === TossDecision.BAT) {
        battingTeamId = match.teamA.teamId;
        bowlingTeamId = match.teamB.teamId;
      } else {
        battingTeamId = match.teamB.teamId;
        bowlingTeamId = match.teamA.teamId;
      }
    } else {
      if (match.toss.decision === TossDecision.BAT) {
        battingTeamId = match.teamB.teamId;
        bowlingTeamId = match.teamA.teamId;
      } else {
        battingTeamId = match.teamA.teamId;
        bowlingTeamId = match.teamB.teamId;
      }
    }

    match.status = MatchStatus.LIVE;
    match.currentInningsNumber = 1;

    let inning1 = await this.inningModel.findOne({
      matchId: match._id,
      inningsNumber: 1,
    });

    if (!inning1) {
      inning1 = new this.inningModel({
        matchId: match._id,
        inningsNumber: 1,
        battingTeamId,
        bowlingTeamId,
        isCompleted: false,
        totalRuns: 0,
        totalWickets: 0,
        legalBallsBowled: 0,
        extras: { wides: 0, noBalls: 0, byes: 0, legByes: 0, penalty: 0 },
        currentState: { currentOverNumber: 1 },
        battingCard: [],
        bowlingCard: [],
        fallOfWickets: [],
      });
    } else {
      inning1.battingTeamId = battingTeamId;
      inning1.bowlingTeamId = bowlingTeamId;
    }

    this.applyOpenersAndBowler(match, inning1, dto);

    await Promise.all([match.save(), inning1.save()]);

    await this.emitMatchStartNotification(match, userId);

    return {
      match,
      inning: inning1,
    };
  }

  /**
   * 5. Record Toss and initialize Innings #1
   */
  async recordToss(matchId: string, userId: string, dto: RecordTossDto) {
    if (
      !Types.ObjectId.isValid(matchId) ||
      !Types.ObjectId.isValid(dto.wonByTeamId)
    ) {
      throw new BadRequestException('Invalid ID format');
    }

    const match = await this.matchModel.findById(matchId);
    if (!match) {
      throw new NotFoundException('Match not found');
    }

    if (!(await this.hasMatchScorerAuthority(match, userId))) {
      throw new ForbiddenException(
        'Only match officials or creator can record the toss',
      );
    }

    if (
      match.status !== MatchStatus.SCHEDULED &&
      match.status !== MatchStatus.TOSS
    ) {
      throw new BadRequestException(
        `Cannot record toss when match status is ${match.status}`,
      );
    }

    // Both teams must announce Playing XI before recording toss
    if (
      !match.teamA?.playingXI?.length ||
      match.teamA.playingXI.length < 2 ||
      !match.teamB?.playingXI?.length ||
      match.teamB.playingXI.length < 2
    ) {
      throw new BadRequestException(
        'Both teams must announce Playing XI before recording toss',
      );
    }

    const wonByTeamId = new Types.ObjectId(dto.wonByTeamId);
    const isTeamA = match.teamA.teamId.equals(wonByTeamId);
    const isTeamB = match.teamB.teamId.equals(wonByTeamId);

    if (!isTeamA && !isTeamB) {
      throw new BadRequestException('Toss winner must be teamA or teamB');
    }

    let battingTeamId: Types.ObjectId;
    let bowlingTeamId: Types.ObjectId;

    if (isTeamA) {
      if (dto.decision === TossDecision.BAT) {
        battingTeamId = match.teamA.teamId;
        bowlingTeamId = match.teamB.teamId;
      } else {
        battingTeamId = match.teamB.teamId;
        bowlingTeamId = match.teamA.teamId;
      }
    } else {
      if (dto.decision === TossDecision.BAT) {
        battingTeamId = match.teamB.teamId;
        bowlingTeamId = match.teamA.teamId;
      } else {
        battingTeamId = match.teamA.teamId;
        bowlingTeamId = match.teamB.teamId;
      }
    }

    match.toss = {
      wonByTeamId,
      decision: dto.decision,
    };
    match.status = MatchStatus.LIVE;
    match.currentInningsNumber = 1;

    let inning1 = await this.inningModel.findOne({
      matchId: match._id,
      inningsNumber: 1,
    });

    if (!inning1) {
      inning1 = new this.inningModel({
        matchId: match._id,
        inningsNumber: 1,
        battingTeamId,
        bowlingTeamId,
        isCompleted: false,
        totalRuns: 0,
        totalWickets: 0,
        legalBallsBowled: 0,
        extras: { wides: 0, noBalls: 0, byes: 0, legByes: 0, penalty: 0 },
        currentState: { currentOverNumber: 1 },
        battingCard: [],
        bowlingCard: [],
        fallOfWickets: [],
      });
    } else {
      inning1.battingTeamId = battingTeamId;
      inning1.bowlingTeamId = bowlingTeamId;
    }

    this.applyOpenersAndBowler(match, inning1, dto);

    await Promise.all([match.save(), inning1.save()]);

    await this.emitMatchStartNotification(match, userId);

    return {
      match,
      inning: inning1,
    };
  }

  /**
   * 6. Transition to Next Innings (Innings 1 -> Innings 2)
   */
  async nextInnings(
    matchId: string,
    userId: string,
    dto?: StartNextInningsDto,
  ) {
    if (!Types.ObjectId.isValid(matchId)) {
      throw new BadRequestException('Invalid match ID format');
    }

    const match = await this.matchModel.findById(matchId);
    if (!match) {
      throw new NotFoundException('Match not found');
    }

    if (!(await this.hasMatchScorerAuthority(match, userId))) {
      throw new ForbiddenException(
        'Only match officials or creator can transition innings',
      );
    }

    if (match.currentInningsNumber !== 1) {
      throw new BadRequestException('Match is already on or past Innings 2');
    }

    const inning1 = await this.inningModel.findOne({
      matchId: match._id,
      inningsNumber: 1,
    });

    if (!inning1) {
      throw new NotFoundException('Innings 1 not found for this match');
    }

    inning1.isCompleted = true;
    await inning1.save();

    const targetRuns = inning1.totalRuns + 1;

    let inning2 = await this.inningModel.findOne({
      matchId: match._id,
      inningsNumber: 2,
    });

    if (!inning2) {
      inning2 = new this.inningModel({
        matchId: match._id,
        inningsNumber: 2,
        battingTeamId: inning1.bowlingTeamId,
        bowlingTeamId: inning1.battingTeamId,
        targetRuns,
        isCompleted: false,
        totalRuns: 0,
        totalWickets: 0,
        legalBallsBowled: 0,
        extras: { wides: 0, noBalls: 0, byes: 0, legByes: 0, penalty: 0 },
        currentState: { currentOverNumber: 1 },
        battingCard: [],
        bowlingCard: [],
        fallOfWickets: [],
      });
    } else {
      inning2.battingTeamId = inning1.bowlingTeamId;
      inning2.bowlingTeamId = inning1.battingTeamId;
      inning2.targetRuns = targetRuns;
    }

    if (dto) {
      this.applyOpenersAndBowler(match, inning2, dto);
    }

    await inning2.save();

    match.currentInningsNumber = 2;
    match.status = MatchStatus.LIVE;
    await match.save();

    return {
      match,
      inning: inning2,
    };
  }

  /**
   * 7. Finalize and complete match with atomic Team.stats update
   */
  async completeMatch(matchId: string, userId: string, dto: CompleteMatchDto) {
    if (!Types.ObjectId.isValid(matchId)) {
      throw new BadRequestException('Invalid match ID format');
    }

    const match = await this.matchModel.findById(matchId);
    if (!match) {
      throw new NotFoundException('Match not found');
    }

    if (!(await this.hasMatchScorerAuthority(match, userId))) {
      throw new ForbiddenException(
        'Only match officials or creator can complete the match',
      );
    }

    // Complete active inning if any
    await this.inningModel.updateMany(
      { matchId: match._id, isCompleted: false },
      { $set: { isCompleted: true } },
    );

    match.status = MatchStatus.COMPLETED;
    match.result = {
      winnerTeamId: dto.winnerTeamId
        ? new Types.ObjectId(dto.winnerTeamId)
        : null,
      isTie: Boolean(dto.isTie),
      isNoResult: Boolean(dto.isNoResult),
      marginText: dto.marginText || null,
      playerOfMatchId: dto.playerOfMatchId
        ? new Types.ObjectId(dto.playerOfMatchId)
        : null,
    };

    await match.save();

    // Atomically increment team stats
    const teamAId = match.teamA.teamId;
    const teamBId = match.teamB.teamId;

    if (dto.isTie) {
      await Promise.all([
        this.teamModel.findByIdAndUpdate(teamAId, {
          $inc: { 'stats.matchesPlayed': 1, 'stats.tied': 1 },
        }),
        this.teamModel.findByIdAndUpdate(teamBId, {
          $inc: { 'stats.matchesPlayed': 1, 'stats.tied': 1 },
        }),
      ]);
    } else if (dto.isNoResult) {
      await Promise.all([
        this.teamModel.findByIdAndUpdate(teamAId, {
          $inc: { 'stats.matchesPlayed': 1, 'stats.noResult': 1 },
        }),
        this.teamModel.findByIdAndUpdate(teamBId, {
          $inc: { 'stats.matchesPlayed': 1, 'stats.noResult': 1 },
        }),
      ]);
    } else if (dto.winnerTeamId) {
      const winnerId = new Types.ObjectId(dto.winnerTeamId);
      const loserId = winnerId.equals(teamAId) ? teamBId : teamAId;
      await Promise.all([
        this.teamModel.findByIdAndUpdate(winnerId, {
          $inc: { 'stats.matchesPlayed': 1, 'stats.won': 1 },
        }),
        this.teamModel.findByIdAndUpdate(loserId, {
          $inc: { 'stats.matchesPlayed': 1, 'stats.lost': 1 },
        }),
      ]);
    }

    // Automatically recalculate tournament standings if match belongs to a tournament
    if (match.tournamentId && this.tournamentsService) {
      try {
        await this.tournamentsService.recalculateStandingsForTournament(
          match.tournamentId,
        );
      } catch (err: any) {
        this.logger.error(
          `Failed to recalculate standings for tournament ${match.tournamentId.toString()}: ${err?.message}`,
        );
      }
    }

    return match;
  }

  /**
   * 8. Update Match Officials (Scorer, Umpires, Streamers, Commentators)
   */
  async updateOfficials(
    matchId: string,
    userId: string,
    dto: UpdateMatchOfficialsDto,
  ) {
    if (!Types.ObjectId.isValid(matchId)) {
      throw new BadRequestException('Invalid match ID format');
    }

    const match = await this.matchModel.findById(matchId);
    if (!match) {
      throw new NotFoundException('Match not found');
    }

    if (!(await this.hasMatchScorerAuthority(match, userId))) {
      throw new ForbiddenException(
        'Only match officials or creator can update officials',
      );
    }

    if (!match.officials) {
      match.officials = {
        scorerIds: [],
        scorerId: null,
        activeScorerId: null,
        umpireIds: [],
        matchRefereeId: null,
        liveStreamerIds: [],
        streamerId: null,
        commentatorIds: [],
      };
    }

    if (dto.scorerIds !== undefined) {
      match.officials.scorerIds = dto.scorerIds
        .slice(0, 2)
        .map((id) => new Types.ObjectId(id));
      match.officials.scorerId = match.officials.scorerIds[0] || null;
      if (!match.officials.activeScorerId && match.officials.scorerIds.length > 0) {
        match.officials.activeScorerId = match.officials.scorerIds[0];
      }
    } else if (dto.scorerId !== undefined) {
      const sId = dto.scorerId ? new Types.ObjectId(dto.scorerId) : null;
      match.officials.scorerId = sId;
      match.officials.scorerIds = sId ? [sId] : [];
    }

    if (dto.activeScorerId !== undefined) {
      match.officials.activeScorerId = dto.activeScorerId
        ? new Types.ObjectId(dto.activeScorerId)
        : null;
    }

    if (dto.umpireIds !== undefined) {
      match.officials.umpireIds = dto.umpireIds
        .slice(0, 4)
        .map((id) => new Types.ObjectId(id));
    }

    if (dto.matchRefereeId !== undefined) {
      match.officials.matchRefereeId = dto.matchRefereeId
        ? new Types.ObjectId(dto.matchRefereeId)
        : null;
    }

    if (dto.liveStreamerIds !== undefined) {
      match.officials.liveStreamerIds = dto.liveStreamerIds
        .slice(0, 2)
        .map((id) => new Types.ObjectId(id));
      match.officials.streamerId = match.officials.liveStreamerIds[0] || null;
    } else if (dto.streamerId !== undefined) {
      const stId = dto.streamerId ? new Types.ObjectId(dto.streamerId) : null;
      match.officials.streamerId = stId;
      match.officials.liveStreamerIds = stId ? [stId] : [];
    }

    if (dto.commentatorIds !== undefined) {
      match.officials.commentatorIds = dto.commentatorIds
        .slice(0, 2)
        .map((id) => new Types.ObjectId(id));
    }

    const updatedMatch = await this.matchModel.findByIdAndUpdate(
      matchId,
      { $set: { officials: match.officials } },
      { new: true },
    );

    return updatedMatch || match;
  }

  /**
   * Get aggregated career batting & match outcome stats for a player
   */
  async getPlayerStats(userId: string) {
    if (!Types.ObjectId.isValid(userId)) {
      throw new BadRequestException('Invalid user ID format');
    }

    const playerObjectId = new Types.ObjectId(userId);

    const playedMatches = await this.matchModel
      .find({
        status: {
          $in: [
            MatchStatus.LIVE,
            MatchStatus.INNINGS_BREAK,
            MatchStatus.COMPLETED,
          ],
        },
        $or: [
          { 'teamA.playingXI.userId': playerObjectId },
          { 'teamB.playingXI.userId': playerObjectId },
        ],
      })
      .select('_id status teamA teamB result')
      .lean();

    const matches = playedMatches.length;
    let won = 0;
    let loss = 0;

    for (const match of playedMatches) {
      if (match.status !== MatchStatus.COMPLETED) continue;
      const winnerId = match.result?.winnerTeamId?.toString();
      if (!winnerId || match.result?.isTie || match.result?.isNoResult) {
        continue;
      }

      const inTeamA = match.teamA?.playingXI?.some(
        (p) => p.userId?.toString() === userId,
      );
      const inTeamB = match.teamB?.playingXI?.some(
        (p) => p.userId?.toString() === userId,
      );

      if (inTeamA && !inTeamB) {
        if (winnerId === match.teamA.teamId.toString()) won += 1;
        else if (winnerId === match.teamB.teamId.toString()) loss += 1;
      } else if (inTeamB && !inTeamA) {
        if (winnerId === match.teamB.teamId.toString()) won += 1;
        else if (winnerId === match.teamA.teamId.toString()) loss += 1;
      }
    }

    let inns = 0;
    let runs = 0;
    let ballsFaced = 0;
    let highest = 0;
    let dismissals = 0;
    let fifties = 0;
    let hundreds = 0;
    let fours = 0;
    let sixes = 0;
    let wickets = 0;

    if (playedMatches.length > 0) {
      const matchIds = playedMatches.map((m) => m._id);
      const innings = await this.inningModel
        .find({
          matchId: { $in: matchIds },
          $or: [
            { 'battingCard.playerId': playerObjectId },
            { 'bowlingCard.playerId': playerObjectId },
          ],
        })
        .select('battingCard bowlingCard')
        .lean();

      for (const inning of innings) {
        for (const batter of inning.battingCard || []) {
          if (batter.playerId?.toString() !== userId) continue;
          const bRuns = batter.runs || 0;
          inns += 1;
          runs += bRuns;
          ballsFaced += batter.ballsFaced || 0;
          fours += batter.fours || 0;
          sixes += batter.sixes || 0;
          if (batter.isOut) dismissals += 1;
          if (bRuns > highest) highest = bRuns;
          if (bRuns >= 100) hundreds += 1;
          else if (bRuns >= 50) fifties += 1;
        }

        for (const bowler of inning.bowlingCard || []) {
          if (bowler.playerId?.toString() !== userId) continue;
          wickets += bowler.wickets || 0;
        }
      }
    }

    const sr =
      ballsFaced > 0 ? Number(((runs / ballsFaced) * 100).toFixed(1)) : 0;
    const avg =
      dismissals > 0
        ? Number((runs / dismissals).toFixed(1))
        : inns > 0
          ? Number(runs.toFixed(1))
          : 0;

    return {
      matches,
      inns,
      runs,
      highest,
      sr,
      avg,
      fifties,
      hundreds,
      fours,
      sixes,
      won,
      loss,
      wickets,
    };
  }

  /**
   * Remove an official userId from match.officials role fields
   */
  private removeOfficialFromMatch(
    match: MatchDocument,
    targetUserId: string,
    role?: OfficialRole,
  ) {
    if (!match.officials) return;

    const removeAll = !role;
    if (removeAll || role === OfficialRole.SCORER) {
      match.officials.scorerIds = (match.officials.scorerIds || []).filter(
        (id) => id.toString() !== targetUserId,
      );
      if (match.officials.scorerId?.toString() === targetUserId) {
        match.officials.scorerId = match.officials.scorerIds[0] || null;
      }
      if (match.officials.activeScorerId?.toString() === targetUserId) {
        match.officials.activeScorerId = match.officials.scorerIds[0] || null;
      }
    }
    if (removeAll || role === OfficialRole.UMPIRE) {
      match.officials.umpireIds = (match.officials.umpireIds || []).filter(
        (id) => id.toString() !== targetUserId,
      );
    }
    if (
      (removeAll || role === OfficialRole.REFEREE) &&
      match.officials.matchRefereeId?.toString() === targetUserId
    ) {
      match.officials.matchRefereeId = null;
    }
    if (removeAll || role === OfficialRole.STREAMER) {
      match.officials.liveStreamerIds = (
        match.officials.liveStreamerIds || []
      ).filter((id) => id.toString() !== targetUserId);
      if (match.officials.streamerId?.toString() === targetUserId) {
        match.officials.streamerId = match.officials.liveStreamerIds[0] || null;
      }
    }
    if (removeAll || role === OfficialRole.COMMENTATOR) {
      match.officials.commentatorIds = (
        match.officials.commentatorIds || []
      ).filter((id) => id.toString() !== targetUserId);
    }

    match.markModified('officials');
  }

  /**
   * Build atomic Mongo update operators ($addToSet / $set) to wire an approved official into match.officials
   */
  private buildOfficialActivationUpdate(
    match: MatchDocument,
    userObjectId: Types.ObjectId,
    role: OfficialRole,
  ): { $set?: Record<string, any>; $addToSet?: Record<string, any> } {
    if (!match.officials) {
      const officials = {
        scorerIds: [] as Types.ObjectId[],
        scorerId: null as Types.ObjectId | null,
        activeScorerId: null as Types.ObjectId | null,
        umpireIds: [] as Types.ObjectId[],
        matchRefereeId: null as Types.ObjectId | null,
        liveStreamerIds: [] as Types.ObjectId[],
        streamerId: null as Types.ObjectId | null,
        commentatorIds: [] as Types.ObjectId[],
      };
      if (role === OfficialRole.SCORER) {
        officials.scorerIds = [userObjectId];
        officials.scorerId = userObjectId;
        officials.activeScorerId = userObjectId;
      } else if (role === OfficialRole.UMPIRE) {
        officials.umpireIds = [userObjectId];
      } else if (role === OfficialRole.REFEREE) {
        officials.matchRefereeId = userObjectId;
      } else if (role === OfficialRole.STREAMER) {
        officials.liveStreamerIds = [userObjectId];
        officials.streamerId = userObjectId;
      } else if (role === OfficialRole.COMMENTATOR) {
        officials.commentatorIds = [userObjectId];
      }
      return { $set: { officials } };
    }

    const $set: Record<string, any> = {};
    const $addToSet: Record<string, any> = {};

    if (role === OfficialRole.SCORER) {
      $addToSet['officials.scorerIds'] = userObjectId;
      if (!match.officials.scorerId) {
        $set['officials.scorerId'] = userObjectId;
      }
      if (!match.officials.activeScorerId) {
        $set['officials.activeScorerId'] = userObjectId;
      }
    } else if (role === OfficialRole.UMPIRE) {
      $addToSet['officials.umpireIds'] = userObjectId;
    } else if (role === OfficialRole.REFEREE) {
      $set['officials.matchRefereeId'] = userObjectId;
    } else if (role === OfficialRole.STREAMER) {
      $addToSet['officials.liveStreamerIds'] = userObjectId;
      if (!match.officials.streamerId) {
        $set['officials.streamerId'] = userObjectId;
      }
    } else if (role === OfficialRole.COMMENTATOR) {
      $addToSet['officials.commentatorIds'] = userObjectId;
    }

    const ops: { $set?: Record<string, any>; $addToSet?: Record<string, any> } = {};
    if (Object.keys($set).length > 0) ops.$set = $set;
    if (Object.keys($addToSet).length > 0) ops.$addToSet = $addToSet;
    return ops;
  }

  private toPlainSubdoc<T = Record<string, any>>(item: any): T {
    if (!item || typeof item !== 'object') {
      return {} as T;
    }
    if (typeof item.toObject === 'function') {
      return item.toObject();
    }
    return { ...item };
  }

  private extractEntryUserId(entry: any): string {
    return String(entry?.userId?._id ?? entry?.userId ?? entry?.id ?? '');
  }

  private extractEntryExpertId(entry: any): string {
    return String(entry?.expertId ?? '');
  }

  /**
   * 10. Invite or directly add an individual match official/scorer (respects allowDirectAssignment)
   */
  async inviteOfficial(
    matchId: string,
    requesterId: string,
    dto: InviteMatchOfficialDto,
  ) {
    if (
      !Types.ObjectId.isValid(matchId) ||
      !Types.ObjectId.isValid(dto.userId)
    ) {
      throw new BadRequestException('Invalid ID format');
    }

    const match = await this.matchModel.findById(matchId);
    if (!match) {
      throw new NotFoundException('Match not found');
    }

    if (!(await this.hasMatchScorerAuthority(match, requesterId))) {
      throw new ForbiddenException(
        'Only match officials or creator can invite officials',
      );
    }

    const targetUserId = String(dto.userId);
    const invites = (Array.isArray(match.officialInvites) ? match.officialInvites : [])
      .filter(Boolean)
      .map((item) => this.toPlainSubdoc(item));
    const scorers = (Array.isArray((match as any).scorers) ? (match as any).scorers : [])
      .filter(Boolean)
      .map((item: any) => this.toPlainSubdoc(item));
    const existing =
      invites.find(
        (item) =>
          this.extractEntryUserId(item) === targetUserId &&
          item.role === dto.role,
      ) ||
      (dto.role === OfficialRole.SCORER
        ? scorers.find(
            (item: any) => this.extractEntryUserId(item) === targetUserId,
          )
        : undefined);

    if (existing) {
      if (AUTHORIZED_INVITE_STATUSES.includes(existing.status)) {
        throw new ConflictException(
          'User is already an active official for this role',
        );
      }
      throw new ConflictException(
        'An invitation is already pending for this official role',
      );
    }

    const snapshot = this.identityClientService
      ? await this.identityClientService.getUserSnapshot(dto.userId)
      : null;

    const resolvedExpertId = dto.expertId ?? snapshot?.expertId ?? null;
    const canDirectAdd = this.identityClientService
      ? await this.identityClientService.resolveExpertDirectAssignment(
          dto.userId,
          dto.role,
          resolvedExpertId,
          dto.allowDirectAssignment ?? snapshot?.allowDirectAssignment,
        )
      : (dto.allowDirectAssignment ?? true);
    const isDirectAdd = canDirectAdd === true;
    const status = isDirectAdd
      ? OfficialInviteStatus.ACTIVE
      : OfficialInviteStatus.PENDING;

    const userObjectId = new Types.ObjectId(dto.userId);
    const entry = {
      userId: userObjectId,
      expertId: resolvedExpertId,
      fullName: (dto.fullName || snapshot?.fullName || 'User').trim(),
      username:
        dto.username !== undefined ? dto.username : snapshot?.username ?? null,
      phone: dto.phone ?? null,
      avatarUrl:
        dto.avatarUrl !== undefined
          ? dto.avatarUrl
          : snapshot?.avatarUrl ?? null,
      role: dto.role,
      status,
      addedAt: new Date(),
    };

    const updateOps: Record<string, any> = {
      $push: {
        officialInvites: entry,
        ...(dto.role === OfficialRole.SCORER ? { scorers: entry } : {}),
      },
    };

    if (isDirectAdd) {
      const activationOps = this.buildOfficialActivationUpdate(
        match,
        userObjectId,
        dto.role,
      );
      if (activationOps.$set) updateOps.$set = activationOps.$set;
      if (activationOps.$addToSet) updateOps.$addToSet = activationOps.$addToSet;
    }

    const updatedMatch = await this.matchModel.findByIdAndUpdate(
      matchId,
      updateOps,
      { new: true },
    );

    await this.notificationProducerService.emit(
      isDirectAdd
        ? {
            userId: dto.userId,
            type: NotificationType.ADDED_TO_MATCH,
            title: `Added as Match ${dto.role}`,
            body: `You were added as ${dto.role.toLowerCase()} for ${match.teamA.name} vs ${match.teamB.name}`,
            data: {
              matchId: match._id.toString(),
              userId: dto.userId,
              expertId: resolvedExpertId,
              role: dto.role,
            },
          }
        : {
            userId: dto.userId,
            type: NotificationType.MATCH_EXPERT_INVITE,
            title: `Match ${dto.role} Invite`,
            body: `You have been invited as ${dto.role.toLowerCase()} for ${match.teamA.name} vs ${match.teamB.name}`,
            actionStatus: 'PENDING',
            data: {
              matchId: match._id.toString(),
              userId: dto.userId,
              expertId: resolvedExpertId,
              role: dto.role,
            },
          },
      requesterId,
    );

    return updatedMatch || match;
  }

  /**
   * 11. Respond (APPROVED/DECLINED) to a pending individual match official/scorer invite
   */
  async respondToOfficialInvite(
    matchId: string,
    userId: string,
    dto: RespondMatchOfficialInviteDto,
  ) {
    if (!Types.ObjectId.isValid(matchId)) {
      throw new BadRequestException('Invalid match ID format');
    }
    if (!userId) {
      throw new UnauthorizedException('Authenticated user ID not found');
    }

    const match = await this.matchModel.findById(matchId);
    if (!match) {
      throw new NotFoundException('Match not found');
    }

    const normalizedUserId = String(userId);
    const invites = (Array.isArray(match.officialInvites) ? match.officialInvites : [])
      .filter(Boolean)
      .map((item) => this.toPlainSubdoc(item));
    const targetIdx = invites.findIndex(
      (item) =>
        this.extractEntryUserId(item) === normalizedUserId &&
        item.status === OfficialInviteStatus.PENDING &&
        (!dto.role || item.role === dto.role),
    );

    const scorers = (Array.isArray((match as any).scorers) ? (match as any).scorers : [])
      .filter(Boolean)
      .map((item: any) => this.toPlainSubdoc(item));
    const scorerIdx = scorers.findIndex(
      (item: any) =>
        this.extractEntryUserId(item) === normalizedUserId &&
        item.status === OfficialInviteStatus.PENDING &&
        (!dto.role || dto.role === OfficialRole.SCORER),
    );

    if (targetIdx === -1 && scorerIdx === -1) {
      const anyMatch =
        invites.find(
          (item) =>
            this.extractEntryUserId(item) === normalizedUserId &&
            (!dto.role || item.role === dto.role),
        ) ||
        scorers.find(
          (item: any) => this.extractEntryUserId(item) === normalizedUserId,
        );
      if (anyMatch) {
        throw new BadRequestException(
          `Invite has already been processed (status: ${anyMatch.status})`,
        );
      }
      throw new NotFoundException('Pending match official invitation not found');
    }

    const inviteRole =
      targetIdx !== -1 ? invites[targetIdx].role : OfficialRole.SCORER;

    const updateOps: Record<string, any> = {};

    if (dto.action === PersonnelResponseAction.APPROVED) {
      if (targetIdx !== -1) {
        invites[targetIdx].status = OfficialInviteStatus.ACTIVE;
      }
      if (scorerIdx !== -1) {
        scorers[scorerIdx].status = OfficialInviteStatus.ACTIVE;
      }
      const $set: Record<string, any> = {
        officialInvites: invites,
      };
      if (Array.isArray((match as any).scorers) || scorerIdx !== -1) {
        $set.scorers = scorers;
      }
      const userObjectId = Types.ObjectId.isValid(normalizedUserId)
        ? new Types.ObjectId(normalizedUserId)
        : (normalizedUserId as any);
      const activationOps = this.buildOfficialActivationUpdate(
        match,
        userObjectId,
        inviteRole,
      );
      if (activationOps.$set) {
        Object.assign($set, activationOps.$set);
      }
      updateOps.$set = $set;
      if (activationOps.$addToSet) {
        updateOps.$addToSet = activationOps.$addToSet;
      }
    } else {
      const userMatchers: Array<Types.ObjectId | string> = Types.ObjectId.isValid(
        normalizedUserId,
      )
        ? [new Types.ObjectId(normalizedUserId), normalizedUserId]
        : [normalizedUserId];
      const pullOps: Record<string, any> = {
        officialInvites: dto.role
          ? {
              userId: { $in: userMatchers },
              role: dto.role,
              status: OfficialInviteStatus.PENDING,
            }
          : { userId: { $in: userMatchers }, status: OfficialInviteStatus.PENDING },
      };
      if (!dto.role || inviteRole === OfficialRole.SCORER) {
        pullOps.scorers = {
          userId: { $in: userMatchers },
          status: OfficialInviteStatus.PENDING,
        };
      }
      updateOps.$pull = pullOps;
    }

    const updatedMatch = await this.matchModel.findByIdAndUpdate(
      matchId,
      updateOps,
      { new: true },
    );

    await this.notificationProducerService.resolveNotification({
      type: NotificationType.MATCH_EXPERT_INVITE,
      matchData: {
        matchId: String(match._id),
        userId: normalizedUserId,
      },
      actionStatus: dto.action,
    });

    return updatedMatch || match;
  }

  /**
   * 12. Remove an official invite or assignment from a match
   */
  async removeOfficialInvite(
    matchId: string,
    targetUserId: string,
    requesterId: string,
    role?: OfficialRole,
  ) {
    if (!Types.ObjectId.isValid(matchId)) {
      throw new BadRequestException('Invalid match ID format');
    }

    const match = await this.matchModel.findById(matchId);
    if (!match) {
      throw new NotFoundException('Match not found');
    }

    if (!(await this.hasMatchScorerAuthority(match, requesterId))) {
      throw new ForbiddenException(
        'Only match officials or creator can remove officials',
      );
    }

    this.removeOfficialFromMatch(match, targetUserId, role);

    const userMatchers: Array<Types.ObjectId | string> = Types.ObjectId.isValid(
      targetUserId,
    )
      ? [new Types.ObjectId(targetUserId), targetUserId]
      : [targetUserId];
    const pullOps: Record<string, any> = {
      officialInvites: role
        ? { userId: { $in: userMatchers }, role }
        : { userId: { $in: userMatchers } },
    };
    if (!role || role === OfficialRole.SCORER) {
      pullOps.scorers = { userId: { $in: userMatchers } };
    }

    const updateOps: Record<string, any> = { $pull: pullOps };
    if (match.officials) {
      updateOps.$set = { officials: match.officials };
    }

    const updatedMatch = await this.matchModel.findByIdAndUpdate(
      matchId,
      updateOps,
      { new: true },
    );
    return updatedMatch || match;
  }
}
