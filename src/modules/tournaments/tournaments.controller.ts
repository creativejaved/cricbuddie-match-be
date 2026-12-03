import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Query,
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
import { TournamentsService } from './tournaments.service';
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
  RespondInviteDto,
  RespondTournamentExpertInviteDto,
} from './dto/manage-personnel.dto';
import { UpdateTournamentAwardsDto } from './dto/update-awards.dto';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { OptionalJwtAuthGuard } from '../../common/guards/optional-jwt-auth.guard';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { ObjectIdValidationPipe } from '../../common/pipes/object-id-validation.pipe';
import { RegistrationStatus } from '../../schemas/tournament-team.schema';
import { MatchStatus } from '../../schemas/match.schema';

@ApiTags('Tournaments')
@Controller('tournaments')
export class TournamentsController {
  constructor(private readonly tournamentsService: TournamentsService) {}

  /**
   * 1. Create a new cricket tournament
   */
  @Post()
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth('JWT-auth')
  @ApiOperation({ summary: 'Create a new cricket tournament' })
  @ApiResponse({ status: 201, description: 'Tournament created successfully' })
  create(
    @CurrentUser('userId') userId: string,
    @Body() dto: CreateTournamentDto,
  ) {
    return this.tournamentsService.create(userId, dto);
  }

  /**
   * 2. Paginated list of tournaments with filters
   */
  @Get()
  @UseGuards(OptionalJwtAuthGuard)
  @ApiBearerAuth('JWT-auth')
  @ApiOperation({
    summary:
      'Get paginated list of tournaments with filters (status, city, category, search, myTournaments)',
  })
  findAll(
    @Query() query: QueryTournamentsDto,
    @CurrentUser('userId') currentUserId?: string,
  ) {
    return this.tournamentsService.findAll(query, currentUserId);
  }

  /**
   * 3. Public landing preview for tournament invite code / QR scan
   */
  @Get('invite/:inviteCode')
  @ApiOperation({
    summary: 'Public preview and slot availability for tournament invite code or QR scan',
  })
  @ApiParam({ name: 'inviteCode', example: 'A8B9C1D2' })
  getInvitePreview(@Param('inviteCode') inviteCode: string) {
    return this.tournamentsService.getInvitePreview(inviteCode);
  }

  /**
   * 4. Join tournament via public invite code
   */
  @Post('invite/:inviteCode/join')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth('JWT-auth')
  @ApiOperation({ summary: 'Join tournament using invite code with a team' })
  @ApiParam({ name: 'inviteCode', example: 'A8B9C1D2' })
  joinByInvite(
    @Param('inviteCode') inviteCode: string,
    @CurrentUser('userId') userId: string,
    @Body('teamId', ObjectIdValidationPipe) teamId: string,
  ) {
    return this.tournamentsService.joinByInvite(inviteCode, userId, teamId);
  }

  /**
   * 5. Get tournament details by ID or numeric tournamentCode (including populated teams and slot metrics)
   */
  @Get(':id')
  @ApiOperation({
    summary:
      'Get tournament details by MongoDB _id or 8-10 digit tournamentCode, including populated teams and slot metrics',
  })
  @ApiParam({
    name: 'id',
    example: '672000000000000000000001',
    description: 'MongoDB ObjectId or 8-10 digit numeric tournamentCode',
  })
  findById(@Param('id') id: string) {
    return this.tournamentsService.findById(id);
  }

  /**
   * 6. Safe pre-start update of tournament details
   */
  @Patch(':id')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth('JWT-auth')
  @ApiOperation({
    summary:
      'Update flow-safe tournament details before tournament starts (Organizer/Admin only, UPCOMING status)',
  })
  @ApiParam({ name: 'id', example: '672000000000000000000001' })
  update(
    @Param('id', ObjectIdValidationPipe) id: string,
    @CurrentUser('userId') userId: string,
    @Body() dto: UpdateTournamentDto,
  ) {
    return this.tournamentsService.update(id, userId, dto);
  }

  /**
   * 7. Transition tournament to LIVE status
   */
  @Patch(':id/go-live')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth('JWT-auth')
  @ApiOperation({
    summary:
      'Transition UPCOMING tournament to LIVE status (requires at least 2 approved teams)',
  })
  @ApiParam({ name: 'id', example: '672000000000000000000001' })
  goLive(
    @Param('id', ObjectIdValidationPipe) id: string,
    @CurrentUser('userId') userId: string,
  ) {
    return this.tournamentsService.goLive(id, userId);
  }

  /**
   * 8. Register a team for the tournament (idempotent)
   */
  @Post(':id/teams')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth('JWT-auth')
  @ApiOperation({
    summary:
      'Idempotently register/attach a team for the tournament (Organizer -> APPROVED, Team Admin -> PENDING, enforces maxTeams)',
  })
  @ApiParam({ name: 'id', example: '672000000000000000000001' })
  registerTeam(
    @Param('id', ObjectIdValidationPipe) id: string,
    @CurrentUser('userId') userId: string,
    @Body() dto: RegisterTeamDto,
  ) {
    return this.tournamentsService.registerTeam(id, userId, dto);
  }

  /**
   * 9. List registered teams in the tournament
   */
  @Get(':id/teams')
  @ApiOperation({
    summary: 'List teams registered for tournament (filterable by status or group)',
  })
  @ApiParam({ name: 'id', example: '672000000000000000000001' })
  @ApiQuery({ name: 'status', enum: RegistrationStatus, required: false })
  @ApiQuery({ name: 'groupName', type: String, required: false })
  getTeams(
    @Param('id', ObjectIdValidationPipe) id: string,
    @Query('status') status?: RegistrationStatus,
    @Query('groupName') groupName?: string,
  ) {
    return this.tournamentsService.getTeams(id, status, groupName);
  }

  /**
   * 10. Update team registration (Approve/Reject or Reassign Group)
   */
  @Patch(':id/teams/:regId')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth('JWT-auth')
  @ApiOperation({
    summary:
      'Approve/Reject team registration or change group (Organizer/Admin only, enforces maxTeams on approval)',
  })
  @ApiParam({ name: 'id', example: '672000000000000000000001' })
  @ApiParam({ name: 'regId', example: '672000000000000000000099' })
  updateTeamRegistration(
    @Param('id', ObjectIdValidationPipe) id: string,
    @Param('regId', ObjectIdValidationPipe) regId: string,
    @CurrentUser('userId') userId: string,
    @Body() dto: UpdateTeamRegistrationDto,
  ) {
    return this.tournamentsService.updateTeamRegistration(
      id,
      regId,
      userId,
      dto,
    );
  }

  /**
   * 11. Remove team from tournament (pre-match only, returns updated tournament)
   */
  @Delete(':id/teams/:teamId')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth('JWT-auth')
  @ApiOperation({
    summary:
      'Remove team from tournament before matches are scheduled/started and return updated tournament',
  })
  @ApiParam({ name: 'id', example: '672000000000000000000001' })
  @ApiParam({ name: 'teamId', example: '672000000000000000000010' })
  removeTeam(
    @Param('id', ObjectIdValidationPipe) id: string,
    @Param('teamId', ObjectIdValidationPipe) teamId: string,
    @CurrentUser('userId') userId: string,
  ) {
    return this.tournamentsService.removeTeam(id, teamId, userId);
  }

  /**
   * 12. Auto-generate tournament fixtures (Round-Robin or Knockout)
   */
  @Post(':id/fixtures/generate')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth('JWT-auth')
  @ApiOperation({
    summary:
      'Auto-generate Round-Robin or Knockout Match fixtures for approved teams',
  })
  @ApiParam({ name: 'id', example: '672000000000000000000001' })
  generateFixtures(
    @Param('id', ObjectIdValidationPipe) id: string,
    @CurrentUser('userId') userId: string,
  ) {
    return this.tournamentsService.generateFixtures(id, userId);
  }

  /**
   * 13. Create a single tournament fixture manually
   */
  @Post(':id/fixtures')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth('JWT-auth')
  @ApiOperation({ summary: 'Manually schedule a single tournament match' })
  @ApiParam({ name: 'id', example: '672000000000000000000001' })
  createManualFixture(
    @Param('id', ObjectIdValidationPipe) id: string,
    @CurrentUser('userId') userId: string,
    @Body() dto: CreateTournamentMatchDto,
  ) {
    return this.tournamentsService.createManualFixture(id, userId, dto);
  }

  /**
   * 14. List all fixtures/matches for a tournament
   */
  @Get(':id/fixtures')
  @ApiOperation({ summary: 'List all matches and fixtures for this tournament' })
  @ApiParam({ name: 'id', example: '672000000000000000000001' })
  @ApiQuery({ name: 'stage', type: String, required: false })
  @ApiQuery({ name: 'groupName', type: String, required: false })
  @ApiQuery({ name: 'status', enum: MatchStatus, required: false })
  getFixtures(
    @Param('id', ObjectIdValidationPipe) id: string,
    @Query('stage') stage?: string,
    @Query('groupName') groupName?: string,
    @Query('status') status?: MatchStatus,
  ) {
    return this.tournamentsService.getFixtures(id, stage, groupName, status);
  }

  /**
   * 15. Get tournament points table (Ranked by Points, NRR, Wins)
   */
  @Get(':id/points-table')
  @ApiOperation({
    summary:
      'Get live tournament standings / points table grouped by pool, sorted by points, NRR, and wins',
  })
  @ApiParam({ name: 'id', example: '672000000000000000000001' })
  getPointsTable(@Param('id', ObjectIdValidationPipe) id: string) {
    return this.tournamentsService.getPointsTable(id);
  }

  /**
   * 16. Add a sponsor to the tournament
   */
  @Post(':id/sponsors')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth('JWT-auth')
  @ApiOperation({ summary: 'Add a sponsor to the tournament' })
  @ApiParam({ name: 'id', example: '672000000000000000000001' })
  addSponsor(
    @Param('id', ObjectIdValidationPipe) id: string,
    @CurrentUser('userId') userId: string,
    @Body() dto: AddSponsorDto,
  ) {
    return this.tournamentsService.addSponsor(id, userId, dto);
  }

  /**
   * 17. Remove a sponsor from the tournament
   */
  @Delete(':id/sponsors/:sponsorId')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth('JWT-auth')
  @ApiOperation({ summary: 'Remove a sponsor from the tournament' })
  @ApiParam({ name: 'id', example: '672000000000000000000001' })
  @ApiParam({ name: 'sponsorId', example: '672000000000000000000055' })
  removeSponsor(
    @Param('id', ObjectIdValidationPipe) id: string,
    @Param('sponsorId', ObjectIdValidationPipe) sponsorId: string,
    @CurrentUser('userId') userId: string,
  ) {
    return this.tournamentsService.removeSponsor(id, sponsorId, userId);
  }

  /**
   * 18. Append rounds to tournament
   */
  @Post(':id/rounds')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth('JWT-auth')
  @ApiOperation({ summary: 'Append deduplicated rounds to tournament (Organizer/Admin only)' })
  @ApiParam({ name: 'id', example: '672000000000000000000001' })
  addRounds(
    @Param('id', ObjectIdValidationPipe) id: string,
    @CurrentUser('userId') userId: string,
    @Body() dto: AddRoundsDto,
  ) {
    return this.tournamentsService.addRounds(id, userId, dto);
  }

  /**
   * 19. Remove a round and its dependent groups
   */
  @Delete(':id/rounds/:roundId')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth('JWT-auth')
  @ApiOperation({ summary: 'Remove a round and its dependent groups (Organizer/Admin only)' })
  @ApiParam({ name: 'id', example: '672000000000000000000001' })
  @ApiParam({ name: 'roundId', example: '672000000000000000000301' })
  removeRound(
    @Param('id', ObjectIdValidationPipe) id: string,
    @Param('roundId', ObjectIdValidationPipe) roundId: string,
    @CurrentUser('userId') userId: string,
  ) {
    return this.tournamentsService.removeRound(id, roundId, userId);
  }

  /**
   * 20. Create a group under an existing round
   */
  @Post(':id/groups')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth('JWT-auth')
  @ApiOperation({ summary: 'Create a tournament group under a round (Organizer/Admin only)' })
  @ApiParam({ name: 'id', example: '672000000000000000000001' })
  createGroup(
    @Param('id', ObjectIdValidationPipe) id: string,
    @CurrentUser('userId') userId: string,
    @Body() dto: CreateGroupDto,
  ) {
    return this.tournamentsService.createGroup(id, userId, dto);
  }

  /**
   * 21. Update a tournament group
   */
  @Patch(':id/groups/:groupId')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth('JWT-auth')
  @ApiOperation({ summary: 'Update a tournament group name or teams (Organizer/Admin only)' })
  @ApiParam({ name: 'id', example: '672000000000000000000001' })
  @ApiParam({ name: 'groupId', example: '672000000000000000000401' })
  updateGroup(
    @Param('id', ObjectIdValidationPipe) id: string,
    @Param('groupId', ObjectIdValidationPipe) groupId: string,
    @CurrentUser('userId') userId: string,
    @Body() dto: UpdateGroupDto,
  ) {
    return this.tournamentsService.updateGroup(id, groupId, userId, dto);
  }

  /**
   * 22. Remove a tournament group
   */
  @Delete(':id/groups/:groupId')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth('JWT-auth')
  @ApiOperation({ summary: 'Remove a tournament group (Organizer/Admin only)' })
  @ApiParam({ name: 'id', example: '672000000000000000000001' })
  @ApiParam({ name: 'groupId', example: '672000000000000000000401' })
  removeGroup(
    @Param('id', ObjectIdValidationPipe) id: string,
    @Param('groupId', ObjectIdValidationPipe) groupId: string,
    @CurrentUser('userId') userId: string,
  ) {
    return this.tournamentsService.removeGroup(id, groupId, userId);
  }

  /**
   * 23. Publish tournament points table
   */
  @Patch(':id/points-table/publish')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth('JWT-auth')
  @ApiOperation({
    summary: 'Publish tournament points table (requires at least 1 round and 1 group)',
  })
  @ApiParam({ name: 'id', example: '672000000000000000000001' })
  publishPointsTable(
    @Param('id', ObjectIdValidationPipe) id: string,
    @CurrentUser('userId') userId: string,
  ) {
    return this.tournamentsService.publishPointsTable(id, userId);
  }

  /**
   * 24. Invite or directly add a tournament scorer
   */
  @Post(':id/scorers')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth('JWT-auth')
  @ApiOperation({
    summary:
      'Add/invite a tournament scorer (direct ACTIVE if allowDirectAssignment!==false, otherwise PENDING + TOURNAMENT_EXPERT_INVITE)',
  })
  @ApiParam({ name: 'id', example: '672000000000000000000001' })
  inviteScorer(
    @Param('id', ObjectIdValidationPipe) id: string,
    @CurrentUser('userId') userId: string,
    @Body() dto: InviteScorerDto,
  ) {
    return this.tournamentsService.inviteScorer(id, userId, dto);
  }

  /**
   * 24b. Unified respond endpoint for tournament scorer/official invites
   */
  @Patch(':id/invites/respond')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth('JWT-auth')
  @ApiOperation({
    summary:
      'Accept or decline a pending tournament scorer or official invite (updates status to ACTIVE or removes on DECLINED)',
  })
  @ApiParam({ name: 'id', example: '672000000000000000000001' })
  respondToExpertInvite(
    @Param('id', ObjectIdValidationPipe) id: string,
    @CurrentUser('userId') userId: string,
    @Body() dto: RespondTournamentExpertInviteDto,
  ) {
    return this.tournamentsService.respondToExpertInvite(id, userId, dto);
  }

  /**
   * 25. Respond to a tournament scorer invitation
   */
  @Patch(':id/scorers/respond')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth('JWT-auth')
  @ApiOperation({ summary: 'Accept or decline a pending tournament scorer invite' })
  @ApiParam({ name: 'id', example: '672000000000000000000001' })
  respondToScorerInvite(
    @Param('id', ObjectIdValidationPipe) id: string,
    @CurrentUser('userId') userId: string,
    @Body() dto: RespondInviteDto,
  ) {
    return this.tournamentsService.respondToScorerInvite(id, userId, dto);
  }

  /**
   * 26. Remove a scorer from tournament
   */
  @Delete(':id/scorers/:userId')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth('JWT-auth')
  @ApiOperation({ summary: 'Remove a scorer from the tournament (Organizer/Admin only)' })
  @ApiParam({ name: 'id', example: '672000000000000000000001' })
  @ApiParam({ name: 'userId', example: '672000000000000000000055' })
  removeScorer(
    @Param('id', ObjectIdValidationPipe) id: string,
    @Param('userId', ObjectIdValidationPipe) targetUserId: string,
    @CurrentUser('userId') userId: string,
  ) {
    return this.tournamentsService.removeScorer(id, targetUserId, userId);
  }

  /**
   * 27. Invite or directly add a tournament official
   */
  @Post(':id/officials')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth('JWT-auth')
  @ApiOperation({
    summary:
      'Add/invite a tournament official (direct ACTIVE if allowDirectAssignment!==false, otherwise PENDING + TOURNAMENT_EXPERT_INVITE)',
  })
  @ApiParam({ name: 'id', example: '672000000000000000000001' })
  inviteOfficial(
    @Param('id', ObjectIdValidationPipe) id: string,
    @CurrentUser('userId') userId: string,
    @Body() dto: InviteOfficialDto,
  ) {
    return this.tournamentsService.inviteOfficial(id, userId, dto);
  }

  /**
   * 28. Respond to a tournament official invitation
   */
  @Patch(':id/officials/respond')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth('JWT-auth')
  @ApiOperation({ summary: 'Accept or decline a pending tournament official invite' })
  @ApiParam({ name: 'id', example: '672000000000000000000001' })
  respondToOfficialInvite(
    @Param('id', ObjectIdValidationPipe) id: string,
    @CurrentUser('userId') userId: string,
    @Body() dto: RespondInviteDto,
  ) {
    return this.tournamentsService.respondToOfficialInvite(id, userId, dto);
  }

  /**
   * 29. Remove an official from tournament
   */
  @Delete(':id/officials/:userId')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth('JWT-auth')
  @ApiOperation({ summary: 'Remove an official from the tournament (Organizer/Admin only)' })
  @ApiParam({ name: 'id', example: '672000000000000000000001' })
  @ApiParam({ name: 'userId', example: '672000000000000000000055' })
  removeOfficial(
    @Param('id', ObjectIdValidationPipe) id: string,
    @Param('userId', ObjectIdValidationPipe) targetUserId: string,
    @CurrentUser('userId') userId: string,
  ) {
    return this.tournamentsService.removeOfficial(id, targetUserId, userId);
  }

  /**
   * 30. Update tournament awards
   */
  @Patch(':id/awards')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth('JWT-auth')
  @ApiOperation({ summary: 'Update tournament awards (Organizer/Admin only)' })
  @ApiParam({ name: 'id', example: '672000000000000000000001' })
  updateAwards(
    @Param('id', ObjectIdValidationPipe) id: string,
    @CurrentUser('userId') userId: string,
    @Body() dto: UpdateTournamentAwardsDto,
  ) {
    return this.tournamentsService.updateAwards(id, userId, dto);
  }

  /**
   * 31. Delete tournament
   */
  @Delete(':id')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth('JWT-auth')
  @ApiOperation({
    summary:
      'Delete tournament (Organizer/Admin only; allowed when UPCOMING or no completed matches exist)',
  })
  @ApiParam({ name: 'id', example: '672000000000000000000001' })
  deleteTournament(
    @Param('id', ObjectIdValidationPipe) id: string,
    @CurrentUser('userId') userId: string,
  ) {
    return this.tournamentsService.deleteTournament(id, userId);
  }
}
