import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Schema as MongooseSchema, Types } from 'mongoose';
import {
  BallType,
  MatchType,
  OfficialInviteStatus,
  OfficialRole,
  PitchType,
} from './match.schema';
import { GeoLocation, GeoLocationSchema } from './geo-location.schema';

export type TournamentDocument = HydratedDocument<Tournament>;

export {
  OfficialRole as TournamentOfficialRole,
  OfficialInviteStatus as TournamentRoleStatus,
};

export enum TournamentRoundFormat {
  ROUND_ROBIN = 'ROUND_ROBIN',
  KNOCK_OUT = 'KNOCK_OUT',
}

export enum TournamentCategory {
  OPEN = 'OPEN',
  CORPORATE = 'CORPORATE',
  COMMUNITY = 'COMMUNITY',
  SCHOOL = 'SCHOOL',
  COLLEGE = 'COLLEGE',
  UNIVERSITY = 'UNIVERSITY',
  SERIES = 'SERIES',
  OTHERS = 'OTHERS',
}

export enum TournamentFormat {
  LEAGUE = 'LEAGUE',
  KNOCKOUT = 'KNOCKOUT',
  LEAGUE_KNOCKOUT = 'LEAGUE_KNOCKOUT',
}

export enum TournamentStatus {
  UPCOMING = 'UPCOMING',
  REGISTRATION_OPEN = 'REGISTRATION_OPEN',
  LIVE = 'LIVE',
  COMPLETED = 'COMPLETED',
  CANCELLED = 'CANCELLED',
}

export enum SponsorTier {
  TITLE = 'TITLE',
  POWERED_BY = 'POWERED_BY',
  ASSOCIATE = 'ASSOCIATE',
  PARTNER = 'PARTNER',
}

@Schema({ _id: false })
export class TournamentPointsConfig {
  @Prop({ type: Number, default: 2 })
  win: number;

  @Prop({ type: Number, default: 0 })
  loss: number;

  @Prop({ type: Number, default: 1 })
  tie: number;

  @Prop({ type: Number, default: 1 })
  noResult: number;
}

export const TournamentPointsConfigSchema =
  SchemaFactory.createForClass(TournamentPointsConfig);

@Schema()
export class TournamentSponsor {
  @Prop({ type: MongooseSchema.Types.ObjectId, default: () => new Types.ObjectId() })
  _id: Types.ObjectId;

  @Prop({ required: true, trim: true, type: String })
  name: string;

  @Prop({
    required: true,
    type: String,
    enum: Object.values(SponsorTier),
    default: SponsorTier.PARTNER,
  })
  tier: SponsorTier;

  @Prop({ type: String, trim: true, default: null })
  tagline?: string | null;

  @Prop({ type: String, trim: true, default: null })
  websiteUrl?: string | null;

  @Prop({ type: String, default: null })
  logoUrl?: string | null;
}

export const TournamentSponsorSchema =
  SchemaFactory.createForClass(TournamentSponsor);

@Schema()
export class TournamentRound {
  @Prop({ type: MongooseSchema.Types.ObjectId, default: () => new Types.ObjectId() })
  _id: Types.ObjectId;

  @Prop({ required: true, trim: true, type: String })
  name: string;

  @Prop({
    required: true,
    type: String,
    enum: Object.values(TournamentRoundFormat),
  })
  format: TournamentRoundFormat;

  @Prop({ required: true, type: Number, min: 1 })
  order: number;

  @Prop({ type: Date, default: () => new Date() })
  createdAt: Date;
}

export const TournamentRoundSchema =
  SchemaFactory.createForClass(TournamentRound);

@Schema()
export class TournamentGroup {
  @Prop({ type: MongooseSchema.Types.ObjectId, default: () => new Types.ObjectId() })
  _id: Types.ObjectId;

  @Prop({ required: true, trim: true, type: String })
  roundId: string;

  @Prop({ required: true, trim: true, type: String })
  name: string;

  @Prop({ type: [String], default: [] })
  teamIds: string[];

  @Prop({ type: Date, default: () => new Date() })
  createdAt: Date;
}

export const TournamentGroupSchema =
  SchemaFactory.createForClass(TournamentGroup);

@Schema({ _id: false })
export class TournamentScorer {
  @Prop({ type: MongooseSchema.Types.ObjectId, required: true })
  userId: Types.ObjectId;

  @Prop({ type: String, trim: true, default: null })
  expertId?: string | null;

  @Prop({ required: true, trim: true, type: String })
  fullName: string;

  @Prop({ type: String, trim: true, default: null })
  username?: string | null;

  @Prop({ type: String, trim: true, default: null })
  phone?: string | null;

  @Prop({ type: String, default: null })
  avatarUrl?: string | null;

  @Prop({
    required: true,
    type: String,
    enum: Object.values(OfficialInviteStatus),
    default: OfficialInviteStatus.ACTIVE,
  })
  status: OfficialInviteStatus;

  @Prop({ type: Date, default: () => new Date() })
  addedAt: Date;
}

export const TournamentScorerSchema =
  SchemaFactory.createForClass(TournamentScorer);

@Schema({ _id: false })
export class TournamentOfficial {
  @Prop({ type: MongooseSchema.Types.ObjectId, required: true })
  userId: Types.ObjectId;

  @Prop({ type: String, trim: true, default: null })
  expertId?: string | null;

  @Prop({ required: true, trim: true, type: String })
  fullName: string;

  @Prop({ type: String, trim: true, default: null })
  username?: string | null;

  @Prop({ type: String, trim: true, default: null })
  phone?: string | null;

  @Prop({ type: String, default: null })
  avatarUrl?: string | null;

  @Prop({
    required: true,
    type: String,
    enum: Object.values(OfficialRole),
  })
  role: OfficialRole;

  @Prop({
    required: true,
    type: String,
    enum: Object.values(OfficialInviteStatus),
    default: OfficialInviteStatus.ACTIVE,
  })
  status: OfficialInviteStatus;

  @Prop({ type: Date, default: () => new Date() })
  addedAt: Date;
}

export const TournamentOfficialSchema =
  SchemaFactory.createForClass(TournamentOfficial);

@Schema({ _id: false })
export class TournamentAward {
  @Prop({ required: true, trim: true, type: String })
  title: string;

  @Prop({ type: String, trim: true, default: null })
  playerId?: string | null;

  @Prop({ type: String, trim: true, default: null })
  playerName?: string | null;

  @Prop({ type: String, trim: true, default: null })
  teamName?: string | null;
}

export const TournamentAwardSchema =
  SchemaFactory.createForClass(TournamentAward);

@Schema({ timestamps: true })
export class Tournament {
  @Prop({ required: true, trim: true, type: String })
  name: string;

  @Prop({
    required: true,
    trim: true,
    uppercase: true,
    maxlength: 8,
    type: String,
  })
  shortName: string;

  @Prop({ type: String, default: null })
  logoUrl?: string | null;

  @Prop({ type: String, default: null })
  logoKey?: string | null;

  @Prop({ type: String, default: null })
  bannerUrl?: string | null;

  @Prop({ type: String, default: null })
  bannerKey?: string | null;

  @Prop({ required: true, trim: true, type: String, index: true })
  city: string;

  @Prop({ type: String, default: null, trim: true })
  cityId?: string | null;

  @Prop({ type: String, default: null, trim: true })
  state?: string | null;

  @Prop({ type: GeoLocationSchema, required: false })
  location?: GeoLocation;

  @Prop({ required: true, trim: true, type: String })
  ground: string;

  @Prop({ type: String, default: null, trim: true })
  groundId?: string | null;

  @Prop({ type: String, default: null, trim: true })
  groundName?: string | null;

  @Prop({
    type: MongooseSchema.Types.ObjectId,
    required: true,
    index: true,
  })
  organizerId: Types.ObjectId;

  @Prop({
    type: [{ type: MongooseSchema.Types.ObjectId }],
    default: [],
  })
  adminIds: Types.ObjectId[];

  @Prop({ required: true, trim: true, type: String })
  organizerName: string;

  @Prop({ required: true, trim: true, type: String })
  organizerPhone: string;

  @Prop({ required: true, trim: true, lowercase: true, type: String })
  organizerEmail: string;

  @Prop({
    type: String,
    enum: Object.values(TournamentCategory),
    default: TournamentCategory.OPEN,
  })
  category: TournamentCategory;

  @Prop({
    type: String,
    enum: Object.values(TournamentFormat),
    default: TournamentFormat.LEAGUE,
  })
  format: TournamentFormat;

  @Prop({
    type: String,
    enum: Object.values(MatchType),
    default: MatchType.LIMITED_OVERS,
  })
  matchType: MatchType;

  @Prop({ type: Number, default: 20, min: 1 })
  oversPerInnings: number;

  @Prop({
    type: String,
    enum: Object.values(BallType),
    default: BallType.LEATHER,
  })
  ballType: BallType;

  @Prop({
    type: String,
    enum: Object.values(PitchType),
    default: PitchType.TURF,
  })
  pitchType: PitchType;

  @Prop({
    type: String,
    enum: Object.values(PitchType),
    default: null,
  })
  pitchSurface?: PitchType | null;

  @Prop({ type: String, default: null, trim: true })
  description?: string | null;

  @Prop({ required: true, type: Date })
  startDate: Date;

  @Prop({ required: true, type: Date })
  endDate: Date;

  @Prop({ required: false, type: Number, min: 2, max: 32, default: null })
  maxTeams?: number | null;

  @Prop({ type: Boolean, default: false })
  needsMoreTeams: boolean;

  @Prop({ type: Boolean, default: false })
  needsOfficials: boolean;

  @Prop({ type: [String], default: [] })
  officialsNeeded: string[];

  @Prop({ type: Number, default: 0, min: 0 })
  entryFee: number;

  @Prop({ type: String, trim: true, default: null })
  prizePool?: string | null;

  @Prop({ type: String, trim: true, default: null })
  recruitmentNotes?: string | null;

  @Prop({
    required: true,
    unique: true,
    type: String,
    index: true,
  })
  inviteCode: string;

  @Prop({
    type: String,
    trim: true,
    default: null,
  })
  tournamentCode?: string | null;

  @Prop({
    type: String,
    enum: Object.values(TournamentStatus),
    default: TournamentStatus.UPCOMING,
    index: true,
  })
  status: TournamentStatus;

  @Prop({ type: [TournamentRoundSchema], default: [] })
  rounds: TournamentRound[];

  @Prop({ type: [TournamentGroupSchema], default: [] })
  groups: TournamentGroup[];

  @Prop({ type: Boolean, default: false })
  pointsTablePublished: boolean;

  @Prop({ type: [TournamentScorerSchema], default: [] })
  scorers: TournamentScorer[];

  @Prop({ type: [TournamentOfficialSchema], default: [] })
  officials: TournamentOfficial[];

  @Prop({ type: [TournamentAwardSchema], default: [] })
  awards: TournamentAward[];

  @Prop({ type: TournamentPointsConfigSchema, default: () => ({}) })
  pointsConfig: TournamentPointsConfig;

  @Prop({ type: [TournamentSponsorSchema], default: [] })
  sponsors: TournamentSponsor[];

  @Prop({ type: MongooseSchema.Types.ObjectId, default: null })
  winnerTeamId?: Types.ObjectId | null;

  @Prop({ type: MongooseSchema.Types.ObjectId, default: null })
  runnerUpTeamId?: Types.ObjectId | null;
}

export const TournamentSchema = SchemaFactory.createForClass(Tournament);

TournamentSchema.index({ cityId: 1 }, { sparse: true });
TournamentSchema.index({ location: '2dsphere' }, { sparse: true });
TournamentSchema.index(
  { tournamentCode: 1 },
  { unique: true, sparse: true },
);
