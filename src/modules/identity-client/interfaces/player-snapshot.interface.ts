export interface PlayerSnapshotDto {
  userId: string;
  expertId?: string | null;
  fullName: string;
  username: string | null;
  playerRole: string | null;
  jerseyNumber: number | null;
  avatarUrl: string | null;
  allowDirectTeamAdd: boolean;
  allowDirectAssignment?: boolean;
}

export interface BatchSnapshotsResponse {
  snapshots: Record<string, PlayerSnapshotDto>;
}
