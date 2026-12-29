/**
 * Server-state hooks. One file per domain, each wrapping the thin endpoint
 * functions in `../../api/endpoints`.
 *
 * Every list/detail hook returns the standard TanStack result, so screens have
 * `data`, `isLoading`, `isFetching`, `isError`, `error` and `refetch`
 * available — use `isFetching && !isLoading` to drive pull-to-refresh rather
 * than a full-screen loader on every background refetch.
 */
export { usePlans, usePlan, useFeaturedPlanId, useDeliverySlots, useDeliverySlotMap } from './usePlans';
export {
  useMenu,
  useFilteredFoods,
  useFoodCategories,
  useCategoryTiles,
  type CategoryTile,
  useFood,
  useAddonCatalogue,
} from './useFoods';
export { useIsSignedIn } from './useIsSignedIn';
export { useHomeContent, useHomeLayout, FALLBACK_HOME_LAYOUT, type HomeLayout } from './useHome';
export {
  useDeliveries,
  useDelivery,
  useSubscriptionDeliveries,
  useDeliveriesOnDate,
  useDeliveryDates,
  useTodaysDelivery,
} from './useMenu';
export { useQuota, useQuotaForDate, remainingFor } from './useQuota';
export {
  useSubscriptionSchedule,
  useSwapOptions,
  useBoxChangeOptions,
  useChangeBox,
  useSwapHistory,
  useApplyMealSwap,
  swapError,
} from './useSwap';
export { usePackages, usePackagesOnSale, usePackage } from './usePackages';
export {
  useBuilderOptions,
  useBuilderMatches,
  useBuilderBoxes,
  useSubscriptionQuote,
} from './useBuilder';
export {
  useMediaVideos,
  useMediaVideo,
  useMediaComments,
  useCreateMediaComment,
  useDeleteMediaComment,
} from './useMedia';
export {
  useSubscriptions,
  useSubscription,
  useCurrentSubscription,
  useCreateSubscription,
  useRenewal,
  useRenewSubscription,
  useWithdrawRenewal,
  usePauseSubscription,
  useResumeSubscription,
  useChangeMealAddress,
} from './useSubscription';
export {
  useAddonsApiAvailable,
  useAddPaidAddons,
  useAddFreeAddon,
  useRemoveAddon,
} from './useAddons';
export {
  useOrders,
  useFilteredOrders,
  useOrder,
  useCreateExtraOrder,
  useCreateGuestOrder,
  useCreateInstantOrder,
  useCancelOrder,
  useExtraOptions,
  useOrderQuote,
} from './useOrders';
export {
  useProfile,
  useUpdateProfile,
  useUpdateDietaryPreferences,
  useLinkGoogle,
  useUnlinkGoogle,
  useAddresses,
  useCreateAddress,
  useUpdateAddress,
  useDeleteAddress,
  useSetDefaultAddress,
  useDeleteAccount,
} from './useProfile';
export {
  useCurrentLocation,
  useChangeLocation,
  useGuestLocationSync,
  useFirstLocationPrompt,
  draftToPayload,
  type CurrentLocation,
  type LocationSource,
  type SaveLocationResult,
} from './useLocation';
export {
  useDeleteSavedCard,
  useSavedCards,
  useSetDefaultCard,
} from './useSavedCards';
export {
  usePaymentMethods,
  usePaymentStatus,
  usePayments,
  useOpenCheckout,
  useRetryPayment,
} from './usePayments';
export {
  useOrderTracking,
  useDeliveryTracking,
  useAppActive,
  trackingRefetchInterval,
} from './useTracking';
export { useOrderChat, type OrderChat, type ChatDraft } from './useOrderChat';
export {
  useNotifications,
  useUnreadNotificationCount,
  useMarkNotificationRead,
  useMarkAllNotificationsRead,
} from './useNotifications';
export {
  useLogin,
  useRegister,
  useVerifyEmail,
  useResendEmailCode,
  useGoogleLogin,
  useLogout,
} from './useAuth';
export { useCartPricing, useCheckoutCart, useCartSync, useCartSyncOnSignIn, syncCart, CART_KEY, CART_PRICING_KEY } from './useCart';
export { useOrderingStatus, ORDERING_STATUS_KEY } from './useOrdering';
export {
  useSupportThreads,
  useSupportConversation,
  useOpenSupportThread,
  useSupportReply,
} from './useSupport';
