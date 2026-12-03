import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import {
  AUTHORIZED_INVITE_STATUSES,
  Match,
  MatchDocument,
  MatchStatus,
  OfficialRole,
  TossDecision,
} from '../../schemas/match.schema';
import {
  Tournament,
  TournamentDocument,
} from '../../schemas/tournament.schema';
import {
  BatterLine,
  BowlerLine,
  FallOfWicket,
  Inning,
  InningCurrentState,
  InningDocument,
} from '../../schemas/inning.schema';
import {
  Ball,
  BallDocument,
  DismissalType,
  ExtraType,
} from '../../schemas/ball.schema';
import { SyncBallsDto } from './dto/sync-balls.dto';
import { UndoBallsDto } from './dto/undo-balls.dto';
import { UpdateInningsStateDto } from './dto/update-innings-state.dto';

@Injectable()
export class ScoringService {
  private readonly logger = new Logger(ScoringService.name);

  constructor(
    @InjectModel(Match.name)
    private readonly matchModel: Model<MatchDocument>,
    @InjectModel(Inning.name)
    private readonly inningModel: Model<InningDocument>,
    @InjectModel(Ball.name)
    private readonly ballModel: Model<BallDocument>,
    @Optional()
    @InjectModel(Tournament.name)
    private readonly tournamentModel?: Model<TournamentDocument>,
  ) {}

  /**
   * Helper to format cricket overs into string notation (e.g. 26 balls -> "4.2")
   */
  public formatOvers(legalBalls: number, ballsPerOver = 6): string {
    const completedOvers = Math.floor(legalBalls / ballsPerOver);
    const ballsInOver = legalBalls % ballsPerOver;
    return `${completedOvers}.${ballsInOver}`;
  }

  /**
   * Helper to verify if user has authority to score this match
   */
  public isAuthorizedScorer(match: MatchDocument, userId: string): boolean {
    const isCreator =
      match.createdBy?.toString() === userId ||
      (match as any).organizerId?.toString() === userId;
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
   * Check match-level scorer authority plus tournament-level approved scorers
   */
  public async hasScoringAuthority(
    match: MatchDocument,
    userId: string,
  ): Promise<boolean> {
    if (this.isAuthorizedScorer(match, userId)) {
      return true;
    }

    if (!match.tournamentId || !this.tournamentModel || !userId) {
      return false;
    }

    const userMatchers: Array<Types.ObjectId | string> = Types.ObjectId.isValid(
      userId,
    )
      ? [new Types.ObjectId(userId), userId]
      : [userId];

    const authorizedTournament = await this.tournamentModel.exists({
      _id: match.tournamentId,
      $or: [
        { organizerId: { $in: userMatchers } },
        { adminIds: { $in: userMatchers } },
        {
          scorers: {
            $elemMatch: {
              userId: { $in: userMatchers },
              status: { $in: AUTHORIZED_INVITE_STATUSES },
            },
          },
        },
        {
          officials: {
            $elemMatch: {
              userId: { $in: userMatchers },
              role: OfficialRole.SCORER,
              status: { $in: AUTHORIZED_INVITE_STATUSES },
            },
          },
        },
      ],
    });

    return Boolean(authorizedTournament);
  }

  private isDuplicateKeyError(error: any): boolean {
    if (!error) return false;
    if (error.code === 11000) return true;
    if (
      Array.isArray(error.writeErrors) &&
      error.writeErrors.length > 0 &&
      error.writeErrors.every((we: any) => we?.code === 11000)
    ) {
      return true;
    }
    return typeof error.message === 'string' && error.message.includes('E11000');
  }

  private resolveInningsTeamsFromToss(match: MatchDocument): {
    battingTeamId: Types.ObjectId;
    bowlingTeamId: Types.ObjectId;
  } {
    const wonByTeamId = match.toss?.wonByTeamId;
    const decision = match.toss?.decision;
    if (!wonByTeamId || !decision) {
      throw new BadRequestException('Record the toss before scoring');
    }

    const isTeamA = match.teamA.teamId.equals(wonByTeamId);
    const teamABatsFirst =
      (isTeamA && decision === TossDecision.BAT) ||
      (!isTeamA && decision === TossDecision.BOWL);

    return {
      battingTeamId: teamABatsFirst ? match.teamA.teamId : match.teamB.teamId,
      bowlingTeamId: teamABatsFirst ? match.teamB.teamId : match.teamA.teamId,
    };
  }

  private async ensureInningAndLiveStatus(
    match: MatchDocument,
    inningsNumber: number,
    firstEvent?: { strikerId: string; nonStrikerId: string; bowlerId: string },
  ): Promise<InningDocument> {
    if (
      match.status === MatchStatus.COMPLETED ||
      match.status === MatchStatus.ABANDONED
    ) {
      throw new BadRequestException(
        `Cannot score deliveries when match status is ${match.status}`,
      );
    }

    let inning = await this.inningModel.findOne({
      matchId: match._id,
      inningsNumber,
    });

    const isPreLiveStatus = match.status !== MatchStatus.LIVE;
    let inningModified = false;

    if (!inning || isPreLiveStatus) {
      const canAutoStartStatus =
        match.status === MatchStatus.LIVE ||
        match.status === MatchStatus.TOSS ||
        match.status === MatchStatus.INNINGS_BREAK ||
        match.status === MatchStatus.SCHEDULED ||
        (match.status as string) === 'UPCOMING';

      if (!canAutoStartStatus) {
        throw new BadRequestException(
          `Cannot score deliveries when match status is ${match.status}`,
        );
      }

      if (!inning) {
        if (
          !match.teamA?.playingXI?.length ||
          match.teamA.playingXI.length < 2 ||
          !match.teamB?.playingXI?.length ||
          match.teamB.playingXI.length < 2
        ) {
          throw new BadRequestException(
            'Set Playing XI for both teams before scoring',
          );
        }

        if (inningsNumber === 1) {
          const { battingTeamId, bowlingTeamId } =
            this.resolveInningsTeamsFromToss(match);
          inning = new this.inningModel({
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
          inningModified = true;
        } else if (inningsNumber === 2) {
          const inning1 = await this.inningModel.findOne({
            matchId: match._id,
            inningsNumber: 1,
          });
          if (!inning1) {
            throw new BadRequestException(
              'Innings 1 must be initialized before scoring Innings 2',
            );
          }
          if (!inning1.isCompleted) {
            inning1.isCompleted = true;
            await inning1.save();
          }
          inning = new this.inningModel({
            matchId: match._id,
            inningsNumber: 2,
            battingTeamId: inning1.bowlingTeamId,
            bowlingTeamId: inning1.battingTeamId,
            targetRuns: (inning1.totalRuns || 0) + 1,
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
          inningModified = true;
        } else {
          throw new NotFoundException(
            `Innings ${inningsNumber} not found for this match`,
          );
        }
      }

      if (isPreLiveStatus) {
        if (inning.isCompleted) {
          throw new BadRequestException(
            'Innings is already completed. No further deliveries can be recorded.',
          );
        }

        if (inningsNumber === 1 && (!match.toss?.wonByTeamId || !match.toss?.decision)) {
          throw new BadRequestException('Record the toss before scoring');
        }

        if (!inning.currentState) {
          inning.currentState = { currentOverNumber: 1 };
        }
        const hasOpenersAndBowler = Boolean(
          inning.currentState.strikerId &&
            inning.currentState.nonStrikerId &&
            inning.currentState.currentBowlerId,
        );
        if (!hasOpenersAndBowler) {
          if (
            firstEvent?.strikerId &&
            firstEvent?.nonStrikerId &&
            firstEvent?.bowlerId
          ) {
            inning.currentState.strikerId =
              inning.currentState.strikerId ||
              new Types.ObjectId(firstEvent.strikerId);
            inning.currentState.nonStrikerId =
              inning.currentState.nonStrikerId ||
              new Types.ObjectId(firstEvent.nonStrikerId);
            inning.currentState.currentBowlerId =
              inning.currentState.currentBowlerId ||
              new Types.ObjectId(firstEvent.bowlerId);
            inningModified = true;
          } else {
            throw new BadRequestException(
              'Set opening striker, non-striker, and bowler before scoring',
            );
          }
        }

        if (inningModified) {
          if (typeof inning.markModified === 'function') {
            inning.markModified('currentState');
          }
          await inning.save();
        }

        match.status = MatchStatus.LIVE;
        match.currentInningsNumber = inningsNumber;
        await match.save();
      } else if (inningModified) {
        await inning.save();
      }
    }

    return inning;
  }

  /**
   * 1. Idempotent Batch Sync for Deliveries (Offline-First)
   */
  async syncBalls(matchId: string, userId: string, dto: SyncBallsDto) {
    if (!Types.ObjectId.isValid(matchId)) {
      throw new BadRequestException('Invalid match ID format');
    }

    const match = await this.matchModel.findById(matchId);
    if (!match) {
      throw new NotFoundException('Match not found');
    }

    if (!(await this.hasScoringAuthority(match, userId))) {
      throw new ForbiddenException(
        'You do not have authorization to score deliveries for this match',
      );
    }

    // 1. Normalize and deduplicate incoming batch & existing deliveries
    const seenBatchIds = new Set<string>();
    const normalizedEvents: Array<{
      clientEventId: string;
      sequenceNumber?: number;
      overNumber: number;
      legalBallInOver: number;
      bowlerId: string;
      strikerId: string;
      nonStrikerId: string;
      runsOffBat: number;
      extraType: ExtraType;
      extraRuns: number;
      isLegalDelivery: boolean;
      isBoundaryFour: boolean;
      isBoundarySix: boolean;
      wicket?: SyncBallsDto['events'][number]['wicket'];
      recordedAt: string;
    }> = [];
    let batchDuplicateCount = 0;

    for (const e of dto.events) {
      const clientEventId = (e.clientEventId || e.clientDeliveryId || '').trim();
      if (!clientEventId || seenBatchIds.has(clientEventId)) {
        batchDuplicateCount += 1;
        continue;
      }
      seenBatchIds.add(clientEventId);

      const extraType = e.extraType || ExtraType.NONE;
      const isLegalDelivery =
        typeof e.isLegalDelivery === 'boolean'
          ? e.isLegalDelivery
          : extraType !== ExtraType.WIDE &&
            extraType !== ExtraType.NO_BALL &&
            extraType !== ExtraType.PENALTY;

      normalizedEvents.push({
        clientEventId,
        sequenceNumber: e.sequenceNumber,
        overNumber: e.overNumber,
        legalBallInOver: e.legalBallInOver ?? e.ballInOver ?? 0,
        bowlerId: e.bowlerId,
        strikerId: e.strikerId,
        nonStrikerId: e.nonStrikerId,
        runsOffBat: e.runsOffBat ?? 0,
        extraType,
        extraRuns: e.extraRuns ?? 0,
        isLegalDelivery,
        isBoundaryFour: Boolean(e.isBoundaryFour),
        isBoundarySix: Boolean(e.isBoundarySix),
        wicket: e.wicket,
        recordedAt: e.recordedAt || new Date().toISOString(),
      });
    }

    const clientEventIds = normalizedEvents.map((e) => e.clientEventId);
    const seqNumbers = normalizedEvents
      .map((e) => e.sequenceNumber)
      .filter((seq): seq is number => typeof seq === 'number');
    const legalSlots = normalizedEvents
      .filter((e) => e.isLegalDelivery)
      .map((e) => ({
        overNumber: e.overNumber,
        legalBallInOver: e.legalBallInOver,
      }));

    const dedupeOr: Record<string, any>[] = [
      { clientEventId: { $in: clientEventIds } },
    ];
    if (seqNumbers.length > 0) {
      dedupeOr.push({
        inningsNumber: dto.inningsNumber,
        sequenceNumber: { $in: seqNumbers },
        isUndone: false,
      });
    }
    if (legalSlots.length > 0) {
      dedupeOr.push({
        inningsNumber: dto.inningsNumber,
        isUndone: false,
        isLegalDelivery: true,
        $or: legalSlots,
      });
    }

    const existingBalls =
      clientEventIds.length > 0
        ? await this.ballModel
            .find(
              {
                matchId: match._id,
                $or: dedupeOr,
              },
              {
                clientEventId: 1,
                sequenceNumber: 1,
                overNumber: 1,
                legalBallInOver: 1,
                isLegalDelivery: 1,
                isUndone: 1,
              },
            )
            .lean()
        : [];

    const existingIdSet = new Set(existingBalls.map((b) => b.clientEventId));
    const existingSeqSet = new Set(
      existingBalls
        .filter((b) => b.isUndone === false && typeof b.sequenceNumber === 'number')
        .map((b) => b.sequenceNumber),
    );
    const existingLegalSlotSet = new Set(
      existingBalls
        .filter((b) => b.isUndone === false && b.isLegalDelivery === true)
        .map((b) => `${b.overNumber}:${b.legalBallInOver}`),
    );

    const newEvents = normalizedEvents.filter((e) => {
      if (existingIdSet.has(e.clientEventId)) return false;
      if (
        typeof e.sequenceNumber === 'number' &&
        existingSeqSet.has(e.sequenceNumber)
      ) {
        return false;
      }
      if (
        e.isLegalDelivery &&
        existingLegalSlotSet.has(`${e.overNumber}:${e.legalBallInOver}`)
      ) {
        return false;
      }
      return true;
    });

    let duplicateCount =
      batchDuplicateCount + (normalizedEvents.length - newEvents.length);

    // 2. Ensure match status/innings prerequisites and check innings completion before inserting
    if (newEvents.length > 0) {
      const inning = await this.ensureInningAndLiveStatus(
        match,
        dto.inningsNumber,
        newEvents[0],
      );

      const ballsPerOver = match.ballsPerOver || 6;
      const oversPerInnings = match.oversPerInnings || 20;
      const maxLegalBalls = oversPerInnings * ballsPerOver;
      const isTeamABatting = match.teamA.teamId.equals(inning.battingTeamId);
      const battingSlot = isTeamABatting ? match.teamA : match.teamB;
      const maxWickets = Math.max(1, (battingSlot.playingXI?.length || 11) - 1);

      if (
        inning.isCompleted ||
        inning.legalBallsBowled >= maxLegalBalls ||
        inning.totalWickets >= maxWickets ||
        (inning.inningsNumber === 2 &&
          inning.targetRuns &&
          inning.totalRuns >= inning.targetRuns)
      ) {
        throw new BadRequestException(
          'Innings is already completed. No further deliveries can be recorded.',
        );
      }
    }

    // 3. Insert new events (handling concurrent E11000 duplicate-key races idempotently)
    let nextSequence = (match.lastSyncedSequence || 0) + 1;
    let syncedCount = 0;

    if (newEvents.length > 0) {
      const ballDocs = newEvents.map((e) => {
        const sequenceNumber =
          typeof e.sequenceNumber === 'number'
            ? e.sequenceNumber
            : nextSequence++;
        if (sequenceNumber >= nextSequence) {
          nextSequence = sequenceNumber + 1;
        }
        return {
          matchId: match._id,
          inningsNumber: dto.inningsNumber,
          clientEventId: e.clientEventId,
          sequenceNumber,
          overNumber: e.overNumber,
          legalBallInOver: e.legalBallInOver,
          bowlerId: new Types.ObjectId(e.bowlerId),
          strikerId: new Types.ObjectId(e.strikerId),
          nonStrikerId: new Types.ObjectId(e.nonStrikerId),
          runsOffBat: e.runsOffBat,
          extraType: e.extraType,
          extraRuns: e.extraRuns,
          isLegalDelivery: e.isLegalDelivery,
          isBoundaryFour: e.isBoundaryFour,
          isBoundarySix: e.isBoundarySix,
          wicket: {
            isWicket: Boolean(e.wicket?.isWicket),
            dismissalType: e.wicket?.dismissalType || null,
            dismissedPlayerId: e.wicket?.dismissedPlayerId
              ? new Types.ObjectId(e.wicket.dismissedPlayerId)
              : null,
            fielderId: e.wicket?.fielderId
              ? new Types.ObjectId(e.wicket.fielderId)
              : null,
          },
          isUndone: false,
          recordedAt: new Date(e.recordedAt),
        };
      });

      try {
        await this.ballModel.insertMany(ballDocs, { ordered: false });
        syncedCount = ballDocs.length;
      } catch (error: any) {
        if (this.isDuplicateKeyError(error)) {
          const dupErrors = Array.isArray(error?.writeErrors)
            ? error.writeErrors.length
            : ballDocs.length;
          syncedCount = Math.max(0, ballDocs.length - dupErrors);
          duplicateCount += ballDocs.length - syncedCount;
          this.logger.warn(
            `Idempotent duplicate delivery suppressed during syncBalls for match ${matchId}`,
          );
        } else {
          throw error;
        }
      }
    }

    // 4. Deterministically recompute innings state from active deliveries
    const recomputeResult = await this.recomputeInningsState(
      match._id,
      dto.inningsNumber,
    );
    const updatedMatch = recomputeResult?.match || match;

    // 5. Update last synced sequence if any
    const maxEventSeq = normalizedEvents.reduce(
      (max, e, idx) =>
        Math.max(
          max,
          typeof e.sequenceNumber === 'number'
            ? e.sequenceNumber
            : (updatedMatch.lastSyncedSequence || 0) + idx + 1,
        ),
      updatedMatch.lastSyncedSequence || 0,
    );
    if (maxEventSeq > (updatedMatch.lastSyncedSequence || 0)) {
      updatedMatch.lastSyncedSequence = maxEventSeq;
      await updatedMatch.save();
    }

    return {
      syncedCount,
      duplicateCount,
      inning: recomputeResult?.inning ?? null,
      match: updatedMatch,
      matchSummary: {
        _id: updatedMatch._id,
        status: updatedMatch.status,
        currentInningsNumber: updatedMatch.currentInningsNumber,
        teamA: updatedMatch.teamA,
        teamB: updatedMatch.teamB,
        lastSyncedSequence: updatedMatch.lastSyncedSequence,
      },
    };
  }

  /**
   * 2. Reversible Undo Deliveries
   */
  async undoBalls(matchId: string, userId: string, dto: UndoBallsDto) {
    if (!Types.ObjectId.isValid(matchId)) {
      throw new BadRequestException('Invalid match ID format');
    }

    const match = await this.matchModel.findById(matchId);
    if (!match) {
      throw new NotFoundException('Match not found');
    }

    if (!(await this.hasScoringAuthority(match, userId))) {
      throw new ForbiddenException(
        'You do not have authorization to undo deliveries for this match',
      );
    }

    let filter: Record<string, any>;
    if (dto.upToSequence !== undefined) {
      filter = {
        matchId: match._id,
        inningsNumber: dto.inningsNumber,
        sequenceNumber: { $gte: dto.upToSequence },
        isUndone: false,
      };
    } else {
      const count = dto.count && dto.count > 0 ? dto.count : 1;
      const recentActiveBalls = await this.ballModel
        .find({
          matchId: match._id,
          inningsNumber: dto.inningsNumber,
          isUndone: false,
        })
        .sort({ sequenceNumber: -1 })
        .limit(count)
        .lean();

      const idsToUndo = recentActiveBalls.map((b) => b._id);
      filter = { _id: { $in: idsToUndo } };
    }

    await this.ballModel.updateMany(filter, { $set: { isUndone: true } });

    // Deterministically recompute innings state
    const recomputeResult = await this.recomputeInningsState(
      match._id,
      dto.inningsNumber,
    );

    return {
      message: 'Deliveries undone successfully',
      inning: recomputeResult?.inning,
      matchSummary: {
        currentInningsNumber: match.currentInningsNumber,
        teamA: match.teamA,
        teamB: match.teamB,
      },
    };
  }

  /**
   * 3. Get deliveries grouped over-by-over for live commentary and timeline views
   */
  async getInningsBalls(matchId: string, inningsNumber: number) {
    if (!Types.ObjectId.isValid(matchId)) {
      throw new BadRequestException('Invalid match ID format');
    }

    const balls = await this.ballModel
      .find({
        matchId: new Types.ObjectId(matchId),
        inningsNumber,
        isUndone: false,
      })
      .sort({ sequenceNumber: 1 })
      .lean();

    const oversMap = new Map<
      number,
      {
        overNumber: number;
        bowlerId: Types.ObjectId;
        legalBalls: number;
        runsInOver: number;
        wicketsInOver: number;
        balls: any[];
      }
    >();

    for (const b of balls) {
      if (!oversMap.has(b.overNumber)) {
        oversMap.set(b.overNumber, {
          overNumber: b.overNumber,
          bowlerId: b.bowlerId,
          legalBalls: 0,
          runsInOver: 0,
          wicketsInOver: 0,
          balls: [],
        });
      }

      const over = oversMap.get(b.overNumber)!;
      over.balls.push(b);
      const totalBallRuns = (b.runsOffBat || 0) + (b.extraRuns || 0);
      over.runsInOver += totalBallRuns;
      if (b.isLegalDelivery) {
        over.legalBalls += 1;
      }
      if (b.wicket?.isWicket) {
        over.wicketsInOver += 1;
      }
      over.bowlerId = b.bowlerId;
    }

    return Array.from(oversMap.values());
  }

  /**
   * 4. Update live innings state (striker, non-striker, bowler, strike swaps)
   */
  async updateInningsState(
    matchId: string,
    inningsNumber: number,
    userId: string,
    dto: UpdateInningsStateDto,
  ) {
    if (!Types.ObjectId.isValid(matchId)) {
      throw new BadRequestException('Invalid match ID format');
    }

    const match = await this.matchModel.findById(matchId);
    if (!match) {
      throw new NotFoundException('Match not found');
    }

    if (!(await this.hasScoringAuthority(match, userId))) {
      throw new ForbiddenException(
        'You do not have authorization to update innings state for this match',
      );
    }

    const inning = await this.inningModel.findOne({
      matchId: match._id,
      inningsNumber,
    });
    if (!inning) {
      throw new NotFoundException(
        `Innings ${inningsNumber} not found for this match`,
      );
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

    if (dto.currentBowlerId) {
      if (!Types.ObjectId.isValid(dto.currentBowlerId)) {
        throw new BadRequestException('Invalid bowler ID format');
      }
      const player = (bowlingSlot.playingXI || []).find(
        (p) => p.userId?.toString() === dto.currentBowlerId,
      );
      if (!player) {
        throw new BadRequestException(
          'Bowler must be an announced player in the bowling team Playing XI',
        );
      }
      const bowlerObjectId = new Types.ObjectId(dto.currentBowlerId);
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
    await inning.save();

    return { match, inning };
  }

  /**
   * 5. Deterministic Recompute Engine
   * Replays all active deliveries for (matchId, inningsNumber) to reconstruct:
   * - Inning totals, wickets, legal balls, extras breakdown
   * - Batting card (runs, balls faced, boundaries, dismissals)
   * - Bowling card (legal balls, maidens, runs conceded, wickets, extras conceded)
   * - Fall of wickets
   * - Current live match summary
   */
  public async recomputeInningsState(
    matchId: Types.ObjectId,
    inningsNumber: number,
  ) {
    const [inning, match] = await Promise.all([
      this.inningModel.findOne({ matchId, inningsNumber }),
      this.matchModel.findById(matchId),
    ]);

    if (!inning || !match) {
      return null;
    }

    const activeBalls = await this.ballModel
      .find({
        matchId,
        inningsNumber,
        isUndone: false,
      })
      .sort({ sequenceNumber: 1 })
      .lean();

    // Seed player names from team playing XI
    const playerMap = new Map<
      string,
      { fullName: string; username?: string | null }
    >();

    for (const p of [
      ...(match.teamA?.playingXI || []),
      ...(match.teamB?.playingXI || []),
    ]) {
      if (p.userId) {
        playerMap.set(p.userId.toString(), {
          fullName: p.fullName,
          username: p.username,
        });
      }
    }

    const ballsPerOver = match.ballsPerOver || 6;

    let totalRuns = 0;
    let totalWickets = 0;
    let legalBallsBowled = 0;
    const extras = {
      wides: 0,
      noBalls: 0,
      byes: 0,
      legByes: 0,
      penalty: 0,
    };

    const battersMap = new Map<string, BatterLine>();
    const bowlersMap = new Map<string, BowlerLine>();
    const fallOfWickets: FallOfWicket[] = [];

    // Bowler over tracking for calculating maidens
    // bowlerId -> Map<overNumber, { legalBalls: number, runsConceded: number }>
    const bowlerOvers = new Map<
      string,
      Map<number, { legalBalls: number; runsConceded: number }>
    >();

    const getOrCreateBatter = (id: Types.ObjectId): BatterLine => {
      const key = id.toString();
      if (!battersMap.has(key)) {
        const info = playerMap.get(key) || {
          fullName: `Player ${key.slice(-4)}`,
        };
        battersMap.set(key, {
          playerId: id,
          fullName: info.fullName,
          username: info.username || null,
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
      return battersMap.get(key)!;
    };

    const getOrCreateBowler = (id: Types.ObjectId): BowlerLine => {
      const key = id.toString();
      if (!bowlersMap.has(key)) {
        const info = playerMap.get(key) || {
          fullName: `Player ${key.slice(-4)}`,
        };
        bowlersMap.set(key, {
          playerId: id,
          fullName: info.fullName,
          username: info.username || null,
          legalBalls: 0,
          maidens: 0,
          runsConceded: 0,
          wickets: 0,
          wides: 0,
          noBalls: 0,
        });
      }
      return bowlersMap.get(key)!;
    };

    for (const b of activeBalls) {
      const runsOffBat = b.runsOffBat || 0;
      const extraRuns = b.extraRuns || 0;
      totalRuns += runsOffBat + extraRuns;

      // Extras breakdown
      switch (b.extraType) {
        case ExtraType.WIDE:
          extras.wides += extraRuns;
          break;
        case ExtraType.NO_BALL:
          extras.noBalls += extraRuns;
          break;
        case ExtraType.BYE:
          extras.byes += extraRuns;
          break;
        case ExtraType.LEG_BYE:
          extras.legByes += extraRuns;
          break;
        case ExtraType.PENALTY:
          extras.penalty += extraRuns;
          break;
      }

      // Legal delivery counter
      if (b.isLegalDelivery) {
        legalBallsBowled += 1;
      }

      // Batter stats
      const striker = getOrCreateBatter(b.strikerId);
      getOrCreateBatter(b.nonStrikerId); // ensure non-striker is recorded on the batting card

      striker.runs += runsOffBat;
      // In cricket, balls faced counts on all deliveries except WIDES
      if (b.extraType !== ExtraType.WIDE) {
        striker.ballsFaced += 1;
      }
      if (b.isBoundaryFour) {
        striker.fours += 1;
      }
      if (b.isBoundarySix) {
        striker.sixes += 1;
      }

      // Bowler stats
      const bowler = getOrCreateBowler(b.bowlerId);
      if (b.isLegalDelivery) {
        bowler.legalBalls += 1;
      }

      // In cricket, Byes, Leg Byes and Penalties do NOT count against the bowler's runs conceded
      if (
        b.extraType !== ExtraType.BYE &&
        b.extraType !== ExtraType.LEG_BYE &&
        b.extraType !== ExtraType.PENALTY
      ) {
        bowler.runsConceded += runsOffBat + extraRuns;
      }

      if (b.extraType === ExtraType.WIDE) {
        bowler.wides += extraRuns;
      }
      if (b.extraType === ExtraType.NO_BALL) {
        bowler.noBalls += extraRuns;
      }

      // Maiden over tracking
      const bKey = b.bowlerId.toString();
      if (!bowlerOvers.has(bKey)) {
        bowlerOvers.set(bKey, new Map());
      }
      const overMap = bowlerOvers.get(bKey)!;
      if (!overMap.has(b.overNumber)) {
        overMap.set(b.overNumber, { legalBalls: 0, runsConceded: 0 });
      }
      const oData = overMap.get(b.overNumber)!;
      if (b.isLegalDelivery) {
        oData.legalBalls += 1;
      }
      if (
        b.extraType !== ExtraType.BYE &&
        b.extraType !== ExtraType.LEG_BYE &&
        b.extraType !== ExtraType.PENALTY
      ) {
        oData.runsConceded += runsOffBat + extraRuns;
      }

      // Wickets
      if (b.wicket?.isWicket) {
        totalWickets += 1;
        const dismissedId = b.wicket.dismissedPlayerId || b.strikerId;
        const dismissedBatter = getOrCreateBatter(dismissedId);
        dismissedBatter.isOut = true;

        const bowlerName =
          playerMap.get(b.bowlerId.toString())?.fullName || 'bowler';
        const fielderName = b.wicket.fielderId
          ? playerMap.get(b.wicket.fielderId.toString())?.fullName || 'fielder'
          : '';

        let dismissalText = 'out';
        switch (b.wicket.dismissalType) {
          case DismissalType.BOWLED:
            dismissalText = `b ${bowlerName}`;
            break;
          case DismissalType.CAUGHT:
            dismissalText = fielderName
              ? `c ${fielderName} b ${bowlerName}`
              : `c & b ${bowlerName}`;
            break;
          case DismissalType.LBW:
            dismissalText = `lbw b ${bowlerName}`;
            break;
          case DismissalType.RUN_OUT:
            dismissalText = fielderName
              ? `run out (${fielderName})`
              : 'run out';
            break;
          case DismissalType.STUMPED:
            dismissalText = fielderName
              ? `st ${fielderName} b ${bowlerName}`
              : `st b ${bowlerName}`;
            break;
          case DismissalType.HIT_WICKET:
            dismissalText = `hit wicket b ${bowlerName}`;
            break;
          case DismissalType.RETIRED_HURT:
            dismissalText = 'retired hurt';
            break;
          default:
            dismissalText = `b ${bowlerName}`;
        }

        dismissedBatter.dismissalText = dismissalText;
        dismissedBatter.bowlerId = b.bowlerId;
        dismissedBatter.fielderId = b.wicket.fielderId || null;

        // Credit wicket to bowler (Run out and retired hurt do not credit bowler)
        if (
          b.wicket.dismissalType !== DismissalType.RUN_OUT &&
          b.wicket.dismissalType !== DismissalType.RETIRED_HURT
        ) {
          bowler.wickets += 1;
        }

        fallOfWickets.push({
          wicketNumber: totalWickets,
          score: totalRuns,
          overText: this.formatOvers(legalBallsBowled, ballsPerOver),
          dismissedPlayerId: dismissedId,
          ballSequence: b.sequenceNumber,
        });
      }
    }

    // Maidens calculation
    for (const [bKey, overMap] of bowlerOvers.entries()) {
      const bowler = bowlersMap.get(bKey);
      if (bowler) {
        let maidens = 0;
        for (const oData of overMap.values()) {
          if (oData.legalBalls >= ballsPerOver && oData.runsConceded === 0) {
            maidens += 1;
          }
        }
        bowler.maidens = maidens;
      }
    }

    // Current State
    const latestBall = activeBalls[activeBalls.length - 1];
    let currentState: InningCurrentState;

    if (activeBalls.length === 0) {
      // Preserve initialized openers & opening bowler when 0 deliveries
      currentState = {
        strikerId: inning.currentState?.strikerId || null,
        nonStrikerId: inning.currentState?.nonStrikerId || null,
        currentBowlerId: inning.currentState?.currentBowlerId || null,
        currentOverNumber: 1,
      };
      if (currentState.strikerId) {
        getOrCreateBatter(currentState.strikerId);
      }
      if (currentState.nonStrikerId) {
        getOrCreateBatter(currentState.nonStrikerId);
      }
      if (currentState.currentBowlerId) {
        getOrCreateBowler(currentState.currentBowlerId);
      }
    } else {
      currentState = {
        strikerId: latestBall ? latestBall.strikerId : null,
        nonStrikerId: latestBall ? latestBall.nonStrikerId : null,
        currentBowlerId: latestBall ? latestBall.bowlerId : null,
        currentOverNumber: Math.floor(legalBallsBowled / ballsPerOver) + 1,
      };
    }

    // Completion checks
    const oversPerInnings = match.oversPerInnings || 20;
    const maxLegalBalls = oversPerInnings * ballsPerOver;
    const isTeamABatting = match.teamA.teamId.equals(inning.battingTeamId);
    const battingSlot = isTeamABatting ? match.teamA : match.teamB;
    const maxWickets = Math.max(1, (battingSlot.playingXI?.length || 11) - 1);

    const isOversCompleted = legalBallsBowled >= maxLegalBalls;
    const isAllOut = totalWickets >= maxWickets;
    const isTargetChased = Boolean(
      inning.inningsNumber === 2 &&
        inning.targetRuns &&
        totalRuns >= inning.targetRuns,
    );

    if (isOversCompleted || isAllOut || isTargetChased) {
      inning.isCompleted = true;
      if (inning.inningsNumber === 1 && match.currentInningsNumber === 1) {
        match.status = MatchStatus.INNINGS_BREAK;
      }
    } else {
      if (inning.isCompleted) {
        inning.isCompleted = false;
        if (inning.inningsNumber === 1 && match.currentInningsNumber === 1) {
          match.status = MatchStatus.LIVE;
        }
      }
    }

    // Save Inning
    inning.totalRuns = totalRuns;
    inning.totalWickets = totalWickets;
    inning.legalBallsBowled = legalBallsBowled;
    inning.extras = extras;
    inning.currentState = currentState;
    inning.battingCard = Array.from(battersMap.values());
    inning.bowlingCard = Array.from(bowlersMap.values());
    inning.fallOfWickets = fallOfWickets;
    await inning.save();

    // Sync summary score into Match document
    battingSlot.runs = totalRuns;
    battingSlot.wickets = totalWickets;
    battingSlot.oversText = this.formatOvers(legalBallsBowled, ballsPerOver);

    match.markModified(isTeamABatting ? 'teamA' : 'teamB');
    await match.save();

    return { inning, match };
  }
}
