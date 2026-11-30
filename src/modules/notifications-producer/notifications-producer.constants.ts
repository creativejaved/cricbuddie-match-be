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
}

export interface NotificationJobPayload {
  userId: string;
  type: NotificationType;
  title: string;
  body: string;
  data?: Record<string, any>;
}

export interface ResolveNotificationJobPayload {
  type: string;
  matchData: Record<string, any>;
  actionStatus: 'APPROVED' | 'DECLINED';
  resolveNotification?: boolean;
  action?: string;
}

