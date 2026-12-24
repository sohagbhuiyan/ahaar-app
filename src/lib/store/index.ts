/**
 * Client/session state. Server data does NOT belong here — that is TanStack
 * Query's job (`../query`).
 */
export {
  useAuthStore,
  useIsAuthenticated,
  useCurrentUser,
  useAuthHydrated,
  type SessionUser,
} from './useAuthStore';

export { useCartStore } from './useCartStore';

export { useAuthPromptStore } from './useAuthPromptStore';

export { useFilterStore, useHasActiveFilters } from './useFilterStore';

export {
  MAX_LINE_QUANTITY,
  useInstantOrderStore,
  useInstantOrderCount,
  useInstantOrderIsEmpty,
  useInstantOrderTotal,
  type InstantOrderLine,
  type InstantOrderPackageLine,
} from './useInstantOrderStore';

export { useLocationStore } from './useLocationStore';

export { useNetworkStore, useIsOffline } from './useNetworkStore';

export {
  useOnboardingStore,
  useOnboardingHydrated,
  useNeedsOnboarding,
} from './useOnboardingStore';

export { useUIStore, useIsSheetOpen, type SheetId } from './useUIStore';
