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
   * 5. Get tournament details by ID (including team counts and slot metrics)
   */
  @Get(':id')
  @ApiOperation({
    summary: 'Get tournament details, approved/pending team counts, and metrics',
  })
  @ApiParam({ name: 'id', example: '672000000000000000000001' })
  findById(@Param('id', ObjectIdValidationPipe) id: string) {
    return this.tournamentsService.findById(id);
  }

  /**
   * 6. Update tournament details
   */
  @Patch(':id')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth('JWT-auth')
  @ApiOperation({ summary: 'Update tournament configuration (Organizer/Admin only)' })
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
      'Transition tournament to LIVE status (requires at least 2 approved teams)',
  })
  @ApiParam({ name: 'id', example: '672000000000000000000001' })
  goLive(
    @Param('id', ObjectIdValidationPipe) id: string,
    @CurrentUser('userId') userId: string,
  ) {
    return this.tournamentsService.goLive(id, userId);
  }

  /**
   * 8. Register a team for the tournament
   */
  @Post(':id/teams')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth('JWT-auth')
  @ApiOperation({
    summary:
      'Register a team for the tournament (Organizer -> APPROVED, Team Admin -> PENDING, enforces maxTeams)',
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
   * 11. Remove team from tournament
   */
  @Delete(':id/teams/:regId')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth('JWT-auth')
  @ApiOperation({ summary: 'Remove team registration from tournament' })
  @ApiParam({ name: 'id', example: '672000000000000000000001' })
  @ApiParam({ name: 'regId', example: '672000000000000000000099' })
  removeTeam(
    @Param('id', ObjectIdValidationPipe) id: string,
    @Param('regId', ObjectIdValidationPipe) regId: string,
    @CurrentUser('userId') userId: string,
  ) {
    return this.tournamentsService.removeTeam(id, regId, userId);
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
}
