import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Schema as MongooseSchema, Types } from 'mongoose';

export type TournamentTeamDocument = HydratedDocument<TournamentTeam>;

export enum RegistrationStatus {
  APPROVED = 'APPROVED',
  PENDING = 'PENDING',
  REJECTED = 'REJECTED',
}

@Schema({ _id: false })
export class TournamentTeamSnapshot {
  @Prop({ required: true, type: String })
  name: string;

  @Prop({ required: true, type: String })
  shortName: string;

  @Prop({ type: String, default: null })
  logoUrl?: string | null;

  @Prop({ type: String, default: null })
  city?: string | null;

  @Prop({ type: String, default: null })
  captainName?: string | null;
}

export const TournamentTeamSnapshotSchema =
  SchemaFactory.createForClass(TournamentTeamSnapshot);

@Schema({ timestamps: true })
export class TournamentTeam {
  @Prop({
    type: MongooseSchema.Types.ObjectId,
    ref: 'Tournament',
    required: true,
    index: true,
  })
  tournamentId: Types.ObjectId;

  @Prop({
    type: MongooseSchema.Types.ObjectId,
    ref: 'Team',
    required: true,
    index: true,
  })
  teamId: Types.ObjectId;

  @Prop({ type: TournamentTeamSnapshotSchema, required: true })
  teamSnapshot: TournamentTeamSnapshot;

  @Prop({ type: String, default: 'Group A', trim: true })
  groupName: string;

  @Prop({
    type: String,
    enum: Object.values(RegistrationStatus),
    default: RegistrationStatus.APPROVED,
    index: true,
  })
  registrationStatus: RegistrationStatus;

  @Prop({ type: Number, default: 0 })
  played: number;

  @Prop({ type: Number, default: 0 })
  won: number;

  @Prop({ type: Number, default: 0 })
  lost: number;

  @Prop({ type: Number, default: 0 })
  tied: number;

  @Prop({ type: Number, default: 0 })
  noResult: number;

  @Prop({ type: Number, default: 0 })
  points: number;

  @Prop({ type: Number, default: 0 })
  runsScored: number;

  @Prop({ type: Number, default: 0 })
  ballsFaced: number;

  @Prop({ type: Number, default: 0 })
  runsConceded: number;

  @Prop({ type: Number, default: 0 })
  ballsBowled: number;

  @Prop({ type: Number, default: 0 })
  netRunRate: number;
}

export const TournamentTeamSchema =
  SchemaFactory.createForClass(TournamentTeam);

TournamentTeamSchema.index({ tournamentId: 1, teamId: 1 }, { unique: true });
