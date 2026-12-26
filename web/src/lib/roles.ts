const ROLES = ['free', 'pro'] as const;
export type Role = (typeof ROLES)[number];

export const DEFAULT_ROLE: Role = 'free';

export const isRole = (value: unknown): value is Role => ROLES.includes(value as Role);

/** Pro that ends (a bought month or quarter) can be extended; Pro with no end date (lifetime, or set by an admin) can't. */
export function proPlan(account: { role: Role; proUntil: string | null }): 'timed' | 'lifetime' | null {
  if (account.role !== 'pro') return null;
  return account.proUntil ? 'timed' : 'lifetime';
}
