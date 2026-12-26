import type { Plan } from '@/lib/api/types/catalog';

/** Whether a plan is only there to be looked at: announced, or not ready to be sold. */
export function planUnavailable(plan: Pick<Plan, 'coming_soon' | 'available' | 'slots'>): boolean {
  return Boolean(plan.coming_soon) || plan.available === false || plan.slots?.length === 0;
}
