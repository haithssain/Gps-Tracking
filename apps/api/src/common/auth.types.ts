export type UserRole = 'ADMIN' | 'MANAGER' | 'VIEWER';

export interface AuthenticatedUser {
  userId: string;
  resellerId: string;
  organizationId: string;
  role: UserRole;
}
