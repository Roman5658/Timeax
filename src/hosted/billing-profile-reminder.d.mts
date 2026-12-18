export const BILLING_PROFILE_SNOOZE_MS: number;
export function billingReminderKey(organizationId: string, membershipId: string): string;
export function snoozeUntil(value: string | null, now: number): number;
