export const NOTIFICATIONS_QUEUE = 'notifications';
export const RESOLVE_NOTIFICATION_JOB = 'RESOLVE_NOTIFICATION';

export enum NotificationType {
  TEAM_INVITE = 'TEAM_INVITE',
  JOIN_REQUEST = 'JOIN_REQUEST',
  REQUEST_APPROVED = 'REQUEST_APPROVED',
  REQUEST_REJECTED = 'REQUEST_REJECTED',
  TEAM_JOINED = 'TEAM_JOINED',
  ADDED_TO_TOURNAMENT = 'ADDED_TO_TOURNAMENT',
  ADDED_TO_MATCH = 'ADDED_TO_MATCH',
  MATCH_START = 'MATCH_START',
  TOURNAMENT_SCORER_INVITE = 'TOURNAMENT_SCORER_INVITE',
  TOURNAMENT_OFFICIAL_INVITE = 'TOURNAMENT_OFFICIAL_INVITE',
  TOURNAMENT_EXPERT_INVITE = 'TOURNAMENT_EXPERT_INVITE',
  MATCH_OFFICIAL_INVITE = 'MATCH_OFFICIAL_INVITE',
  MATCH_EXPERT_INVITE = 'MATCH_EXPERT_INVITE',
}

export interface NotificationJobPayload {
  userId: string;
  type: NotificationType;
  title: string;
  body: string;
  actionStatus?: 'PENDING' | 'APPROVED' | 'DECLINED';
  data?: Record<string, any>;
}

export interface ResolveNotificationJobPayload {
  type: string;
  matchData: Record<string, any>;
  actionStatus: 'APPROVED' | 'DECLINED';
  resolveNotification?: boolean;
  action?: string;
}

