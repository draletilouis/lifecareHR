// Nothing leaves the organisation until an administrator turns it on.
export interface CommConfig { publicLinks: boolean; email: boolean }
export const defaultCommConfig: CommConfig = { publicLinks: false, email: false };
export const linkDays = [7, 30, 90] as const;
export const MAX_ATTEMPTS = 3;
export const DAILY_EMAILS = 200;
export const linkState = (l: { revoked: string; expiresOn: string }, today: string) => l.revoked ? "Revoked" : l.expiresOn < today ? "Expired" : "Active";
