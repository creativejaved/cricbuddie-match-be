import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Query,
  Req,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiParam,
  ApiQuery,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { MatchesService } from './matches.service';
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
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { OptionalJwtAuthGuard } from '../../common/guards/optional-jwt-auth.guard';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { ObjectIdValidationPipe } from '../../common/pipes/object-id-validation.pipe';
import { MatchStatus, OfficialRole } from '../../schemas/match.schema';

@ApiTags('Matches')
@Controller('matches')
export class MatchesController {
  constructor(private readonly matchesService: MatchesService) {}

  private extractUserId(req: any): string {
    const userId =
      req?.user?.userId || req?.user?.sub || req?.user?._id?.toString();
    if (!userId) {
      throw new UnauthorizedException('Authenticated user ID not found');
    }
    return String(userId);
  }

  /**
   * 1. Schedule a new cricket match
   */
  @Post()
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth('JWT-auth')
  @ApiOperation({ summary: 'Schedule a new cricket match' })
  @ApiResponse({ status: 201, description: 'Match created successfully' })
  createMatch(
    @CurrentUser('userId') userId: string,
    @Body() dto: CreateMatchDto,
  ) {
    return this.matchesService.createMatch(userId, dto);
  }

  /**
   * 2. Paginated list of matches filtered by status, city, team, or personal participation
   */
  @Get()
  @UseGuards(OptionalJwtAuthGuard)
  @ApiBearerAuth('JWT-auth')
  @ApiOperation({
    summary:
      'Get paginated list of matches with filters (status, city, team, myMatches)',
  })
  getMatches(
    @Query() query: QueryMatchesDto,
    @CurrentUser('userId') currentUserId?: string,
  ) {
    return this.matchesService.getMatches(query, currentUserId);
  }

  /**
   * 2b. Get aggregated career batting & match stats for a player
   */
  @Get('player/:userId/stats')
  @ApiOperation({
    summary: 'Get aggregated career match and batting stats for a player',
  })
  @ApiParam({ name: 'userId', example: '672000000000000000000010' })
  getPlayerStats(@Param('userId', ObjectIdValidationPipe) userId: string) {
    return this.matchesService.getPlayerStats(userId);
  }

  /**
   * 2c. Get paginated list of live matches with optional city/cityId filtering
   */
  @Get('live')
  @UseGuards(OptionalJwtAuthGuard)
  @ApiBearerAuth('JWT-auth')
  @ApiOperation({
    summary:
      'Get paginated list of live matches with optional city/cityId filtering',
  })
  getLiveMatches(
    @Query() query: QueryMatchesDto,
    @CurrentUser('userId') currentUserId?: string,
  ) {
    query.status = MatchStatus.LIVE;
    return this.matchesService.getMatches(query, currentUserId);
  }

  /**
   * 3. Get match details with innings scorecards and live delivery timeline
   */
  @Get(':matchId')
  @ApiOperation({
    summary:
      'Get complete match details, inning scorecards, and recent ball timeline',
  })
  @ApiParam({ name: 'matchId', example: '672000000000000000000050' })
  getMatchById(@Param('matchId', ObjectIdValidationPipe) matchId: string) {
    return this.matchesService.getMatchById(matchId);
  }

  /**
   * 4. Set Playing XI for Team A or Team B
   */
  @Patch(':matchId/playing-xi')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth('JWT-auth')
  @ApiOperation({
    summary:
      'Set Playing XI squad members, captain, and wicket keeper for Team A or B',
  })
  @ApiParam({ name: 'matchId', example: '672000000000000000000050' })
  setPlayingXI(
    @Param('matchId', ObjectIdValidationPipe) matchId: string,
    @CurrentUser('userId') userId: string,
    @Body() dto: SetPlayingXIDto,
  ) {
    return this.matchesService.setPlayingXI(matchId, userId, dto);
  }

  /**
   * 5. Record Toss and transition match to LIVE
   */
  @Patch(':matchId/toss')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth('JWT-auth')
  @ApiOperation({
    summary:
      'Record match toss, determine batting order, and initialize Innings 1',
  })
  @ApiParam({ name: 'matchId', example: '672000000000000000000050' })
  recordToss(
    @Param('matchId', ObjectIdValidationPipe) matchId: string,
    @CurrentUser('userId') userId: string,
    @Body() dto: RecordTossDto,
  ) {
    return this.matchesService.recordToss(matchId, userId, dto);
  }

  /**
   * 6. Transition to Next Innings (Innings 1 -> Innings 2)
   */
  @Post(':matchId/innings/next')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth('JWT-auth')
  @ApiOperation({
    summary:
      'Complete Innings 1, set target runs, and initialize Innings 2 with optional openers & opening bowler',
  })
  @ApiParam({ name: 'matchId', example: '672000000000000000000050' })
  nextInnings(
    @Param('matchId', ObjectIdValidationPipe) matchId: string,
    @CurrentUser('userId') userId: string,
    @Body() dto?: StartNextInningsDto,
  ) {
    return this.matchesService.nextInnings(matchId, userId, dto);
  }

  /**
   * 7. Finalize match, record result, and update team stats
   */
  @Patch(':matchId/complete')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth('JWT-auth')
  @ApiOperation({
    summary:
      'Finalize match, record winner/margin, and atomically update team stats',
  })
  @ApiParam({ name: 'matchId', example: '672000000000000000000050' })
  completeMatch(
    @Param('matchId', ObjectIdValidationPipe) matchId: string,
    @CurrentUser('userId') userId: string,
    @Body() dto: CompleteMatchDto,
  ) {
    return this.matchesService.completeMatch(matchId, userId, dto);
  }

  /**
   * 8. Update match officials (scorers, umpires, streamers, commentators)
   */
  @Patch(':matchId/officials')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth('JWT-auth')
  @ApiOperation({
    summary:
      'Update match officials (scorers, umpires, streamers, commentators)',
  })
  @ApiParam({ name: 'matchId', example: '672000000000000000000050' })
  updateOfficials(
    @Param('matchId', ObjectIdValidationPipe) matchId: string,
    @CurrentUser('userId') userId: string,
    @Body() dto: UpdateMatchOfficialsDto,
  ) {
    return this.matchesService.updateOfficials(matchId, userId, dto);
  }

  /**
   * 9. Reassign or set active match scorer
   */
  @Patch(':matchId/scorer')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth('JWT-auth')
  @ApiOperation({
    summary: 'Reassign or set active match scorer',
  })
  @ApiParam({ name: 'matchId', example: '672000000000000000000050' })
  assignScorer(
    @Param('matchId', ObjectIdValidationPipe) matchId: string,
    @CurrentUser('userId') userId: string,
    @Body() dto: AssignScorerDto,
  ) {
    return this.matchesService.assignScorer(matchId, userId, dto);
  }

  /**
   * 10. Start match explicitly and initialize Inning #1 with openers & opening bowler
   */
  @Patch(':matchId/start')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth('JWT-auth')
  @ApiOperation({
    summary:
      'Explicitly transition match to LIVE, record toss (if needed), and initialize openers and opening bowler',
  })
  @ApiParam({ name: 'matchId', example: '672000000000000000000050' })
  startMatch(
    @Param('matchId', ObjectIdValidationPipe) matchId: string,
    @CurrentUser('userId') userId: string,
    @Body() dto: StartMatchDto,
  ) {
    return this.matchesService.startMatch(matchId, userId, dto);
  }

  /**
   * 11. Invite or directly add a match official/scorer (respects allowDirectTeamAdd)
   */
  @Post(':matchId/officials')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth('JWT-auth')
  @ApiOperation({
    summary:
      'Add/invite a match official or scorer (direct ACTIVE if allowDirectAssignment!==false, otherwise PENDING + MATCH_EXPERT_INVITE)',
  })
  @ApiParam({ name: 'matchId', example: '672000000000000000000050' })
  inviteOfficial(
    @Param('matchId', ObjectIdValidationPipe) matchId: string,
    @CurrentUser('userId') userId: string,
    @Body() dto: InviteMatchOfficialDto,
  ) {
    return this.matchesService.inviteOfficial(matchId, userId, dto);
  }

  /**
   * 11b. Unified respond endpoint for match scorer/official invites
   */
  @Patch(':matchId/invites/respond')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth('JWT-auth')
  @ApiOperation({
    summary:
      'Accept or decline a pending match official/scorer invite (sets ACTIVE or removes on DECLINED)',
  })
  @ApiParam({ name: 'matchId', example: '672000000000000000000050' })
  respondToExpertInvite(
    @Param('matchId', ObjectIdValidationPipe) matchId: string,
    @Req() req: any,
    @Body() dto: RespondMatchOfficialInviteDto,
  ) {
    return this.matchesService.respondToOfficialInvite(
      matchId,
      this.extractUserId(req),
      dto,
    );
  }

  /**
   * 12. Respond to a pending match official/scorer invitation
   */
  @Patch(':matchId/officials/respond')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth('JWT-auth')
  @ApiOperation({ summary: 'Accept or decline a pending match official/scorer invite' })
  @ApiParam({ name: 'matchId', example: '672000000000000000000050' })
  respondToOfficialInvite(
    @Param('matchId', ObjectIdValidationPipe) matchId: string,
    @Req() req: any,
    @Body() dto: RespondMatchOfficialInviteDto,
  ) {
    return this.matchesService.respondToOfficialInvite(
      matchId,
      this.extractUserId(req),
      dto,
    );
  }

  /**
   * 13. Remove a match official/scorer invite or assignment
   */
  @Delete(':matchId/officials/:userId')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth('JWT-auth')
  @ApiOperation({ summary: 'Remove a match official or pending invite' })
  @ApiParam({ name: 'matchId', example: '672000000000000000000050' })
  @ApiParam({ name: 'userId', example: '672000000000000000000055' })
  @ApiQuery({ name: 'role', enum: OfficialRole, required: false })
  removeOfficialInvite(
    @Param('matchId', ObjectIdValidationPipe) matchId: string,
    @Param('userId', ObjectIdValidationPipe) targetUserId: string,
    @CurrentUser('userId') userId: string,
    @Query('role') role?: OfficialRole,
  ) {
    return this.matchesService.removeOfficialInvite(
      matchId,
      targetUserId,
      userId,
      role,
    );
  }
}
