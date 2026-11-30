import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Schema as MongooseSchema, Types } from 'mongoose';
import { BallType, MatchType, PitchType } from './match.schema';
import { GeoLocation, GeoLocationSchema } from './geo-location.schema';

export type TournamentDocument = HydratedDocument<Tournament>;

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

  @Prop({ required: true, type: Date })
  startDate: Date;

  @Prop({ required: true, type: Date })
  endDate: Date;

  @Prop({ required: true, type: Number, min: 2, max: 64, default: 8 })
  maxTeams: number;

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
    enum: Object.values(TournamentStatus),
    default: TournamentStatus.UPCOMING,
    index: true,
  })
  status: TournamentStatus;

  @Prop({ type: [String], default: ['Group A'] })
  groups: string[];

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
