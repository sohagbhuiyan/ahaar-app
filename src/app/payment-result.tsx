import { useEffect, useRef, useState } from 'react';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { Alert, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { toast } from 'sonner-native';

import { OfflineBanner, ScreenHeader } from '@/components/shared';
import {
  Button,
  ErrorState,
  InlineError,
  Skeleton,
} from '@/components/ui';
import { api } from '@/lib/api/endpoints';
import { isApiError } from '@/lib/api/types/common';
import {
  destinationForPayment,
  isPayable,
  paymentResultHref,
  paymentResultState,
  paymentStatusLabel,
  type PaymentDestination,
} from '@/lib/payments';
import {
  useOpenCheckout,
  usePaymentStatus,
  useRetryPayment,
  useOrders,
  useSubscriptions,
} from '@/lib/query/hooks';
import { useCartStore } from '@/lib/store';
import { cn } from '@/lib/utils';
import { useSwitchPaymentMethod } from '@/lib/query/hooks/useSwitchPaymentMethod';

function parsePaymentParam(value: string | undefined): number | undefined {
  if (!value || !/^\d+$/.test(value)) return undefined;
  const id = Number(value);
  return id > 0 ? id : undefined;
}

/**
 * Where the customer lands after a Moyasar hosted page.
 *
 * The browser has already closed by the time this screen opens, so it does
 * not trust the redirect: it reads the payment from the API, polling while it
 * is pending, because only the webhook can mark a card payment paid. The
 * outcome is the server's, never the redirect's.
 */
export default function PaymentResultScreen() {
  const { t } = useTranslation();
  const router = useRouter();
  const { payment: paymentParam } = useLocalSearchParams<{ payment?: string }>();
  const paymentId = parsePaymentParam(paymentParam);

  const status = usePaymentStatus(paymentId);
  const { data: orders } = useOrders();
  const { data: subscriptions } = useSubscriptions();
  const openCheckout = useOpenCheckout();
  const retry = useRetryPayment();
  const switchMethod = useSwitchPaymentMethod();
  const [switching, setSwitching] = useState(false);
  const switchInFlight = useRef(false);
  const [retryError, setRetryError] = useState<unknown>(null);

  const payment = status.data;
  const state = paymentId === undefined
    ? 'notFound'
    : status.isError && !payment
      ? 'error'
      : paymentResultState(payment, status.timedOut);

  const destination: PaymentDestination | null =
    paymentId === undefined
      ? null
      : destinationForPayment(paymentId, {
          orders: orders ?? [],
          subscriptions: subscriptions ?? [],
        });

  // A card subscription only exists once it is paid, so its draft is kept until
  // here: a failed payment can be tried again without choosing everything anew.
  // A renewal is not made from the draft, so it leaves it alone.
  const boughtSubscription =
    state === 'success' &&
    (subscriptions ?? []).some((s) => s.payment?.id === paymentId && !s.renewed_from_id);
  useEffect(() => {
    if (boughtSubscription) useCartStore.getState().clear();
  }, [boughtSubscription]);

  const toDestination = (target: PaymentDestination | null) =>
    target ? router.replace({ pathname: target.pathname, params: target.params }) : router.replace('/orders');

  // Pay the pending payment (cancelled or not yet paid), then read it again.
  const payNow = async () => {
    if (!isPayable(payment)) return;
    const returnedId = await openCheckout(payment.checkout_url);
    if (returnedId !== null && returnedId !== paymentId) {
      router.replace(paymentResultHref(returnedId));
    } else {
      void status.restartPolling();
    }
  };

  // Cancel the card order, load its items into the basket, then open checkout to pick
  // cash, bKash or Nagad. Asked first: the card order is given up.
  const payAnotherWay = (target: PaymentDestination | null) => {
    if (!target || target.kind !== 'order') return toDestination(target);
    Alert.alert(
      t('ordering.paymentResult.switchConfirmTitle'),
      t('ordering.paymentResult.switchConfirmBody'),
      [
        { text: t('ordering.paymentResult.switchKeep'), style: 'cancel' },
        { text: t('ordering.paymentResult.switchConfirm'), style: 'destructive', onPress: () => void doSwitch(target) },
      ],
    );
  };

  const doSwitch = async (target: PaymentDestination) => {
    if (switchInFlight.current) return;
    switchInFlight.current = true;
    setSwitching(true);
    try {
      // The order is read first, so its lines are the ones the server has.
      const order = await api.orders.getOrder(target.params.id);
      const { skipped } = await switchMethod.mutateAsync(order);
      if (skipped > 0) toast.info(t('ordering.paymentResult.switchSomeSkipped', { count: skipped }));
      toast.success(t('ordering.paymentResult.switchDone'));
      router.replace('/order');
    } catch (error) {
      const message = error instanceof Error && error.message === 'nothing-to-switch'
        ? t('ordering.paymentResult.switchNothing')
        : error instanceof Error && error.message === 'cart-failed'
          ? t('ordering.paymentResult.switchCartFailed')
          : isApiError(error) ? error.message : t('ordering.paymentResult.switchCancelFailed');
      toast.error(message);
    } finally {
      switchInFlight.current = false;
      setSwitching(false);
    }
  };

  // A failed card payment gets a new attempt, then the browser opens on it.
  const tryAgain = () => {
    if (paymentId === undefined) return;
    setRetryError(null);
    retry.mutate(paymentId, {
      onSuccess: async (attempt) => {
        if (!attempt.checkout_url) {
          router.replace(paymentResultHref(attempt.id));
          return;
        }
        const returnedId = await openCheckout(attempt.checkout_url);
        // Whether or not the customer paid, show the new attempt: its own
        // status is the truth, and it keeps polling if it is still pending.
        router.replace(paymentResultHref(returnedId ?? attempt.id));
      },
      onError: (error) => {
        setRetryError(error);
        toast.error(isApiError(error) ? error.message : t('common.errorRetry'));
      },
    });
  };

  return (
    <SafeAreaView className="flex-1 bg-surface">
      <ScreenHeader title={t('ordering.paymentResult.processingTitle')} variant="close" />
      <OfflineBanner />

      {state === 'processing' ? (
        <Processing />
      ) : state === 'error' ? (
        <ErrorState
          error={status.error}
          onRetry={() => void status.refetch()}
          className="flex-1 justify-center"
        />
      ) : state === 'notFound' ? (
        <Message
          testID="payment-result-not-found"
          title={t('ordering.paymentResult.notFoundTitle')}
          body={t('ordering.paymentResult.notFoundBody')}
          tone="neutral"
          actions={[
            {
              key: 'orders',
              label: t('ordering.paymentResult.myOrders'),
              variant: 'primary',
              onPress: () => router.replace('/orders'),
            },
          ]}
        />
      ) : state === 'success' ? (
        <Message
          testID="payment-result-success"
          title={t('ordering.paymentResult.successTitle')}
          body={
            destination?.kind === 'subscription'
              ? t('ordering.paymentResult.successBodySubscription')
              : t('ordering.paymentResult.successBody')
          }
          tone="success"
          actions={[
            {
              key: 'view',
              label:
                destination?.kind === 'subscription'
                  ? t('ordering.paymentResult.viewPlan')
                  : t('ordering.paymentResult.viewOrder'),
              variant: 'primary',
              onPress: () => toDestination(destination),
            },
          ]}
        />
      ) : state === 'refund' ? (
        <Message
          testID="payment-result-refund"
          title={t('ordering.paymentResult.refundTitle')}
          body={t('ordering.paymentResult.refundBody')}
          tone="neutral"
          actions={[
            {
              key: 'view',
              label: t('ordering.paymentResult.viewOrder'),
              variant: 'primary',
              onPress: () => toDestination(destination),
            },
          ]}
        />
      ) : state === 'cancelled' ? (
        <Message
          testID="payment-result-cancelled"
          title={t('ordering.paymentResult.cancelledTitle')}
          body={t('ordering.paymentResult.cancelledBody')}
          tone="neutral"
          actions={[
            {
              key: 'checkout',
              label: t('ordering.paymentResult.goToCheckout'),
              variant: 'primary',
              onPress: () => router.replace('/order'),
            },
          ]}
        />
      ) : state === 'failed' ? (
        <Message
          testID="payment-result-failed"
          title={t('ordering.paymentResult.failedTitle')}
          body={t('ordering.paymentResult.failedBody')}
          tone="danger"
          footer={
            retryError ? (
              <InlineError error={retryError} className="mt-4" />
            ) : null
          }
          actions={[
            ...(payment?.can_retry
              ? [
                  {
                    key: 'retry',
                    label: t('ordering.paymentResult.tryAgain'),
                    variant: 'primary' as const,
                    loading: retry.isPending,
                    onPress: tryAgain,
                  },
                ]
              : []),
            {
              key: 'other',
              label: t('ordering.paymentResult.payAnotherWay'),
              variant: payment?.can_retry ? 'outline' : 'primary',
              onPress: () => payAnotherWay(destination), loading: switching,
            },
          ]}
        />
      ) : state === 'declined' ? (
        <Message
          testID="payment-result-declined"
          title={t('ordering.paymentResult.declinedTitle')}
          body={t('ordering.paymentResult.declinedBody')}
          tone="danger"
          actions={[
            ...(isPayable(payment)
              ? [
                  {
                    key: 'pay',
                    label: t('ordering.paymentResult.payNow'),
                    variant: 'primary' as const,
                    onPress: () => void payNow(),
                  },
                ]
              : []),
            {
              key: 'other',
              label: t('ordering.paymentResult.payAnotherWay'),
              variant: 'outline' as const,
              onPress: () => payAnotherWay(destination), loading: switching,
            },
          ]}
        />
      ) : state === 'pending' ? (
        <Message
          testID="payment-result-pending"
          title={t('ordering.paymentResult.pendingTitle')}
          body={t('ordering.paymentResult.pendingBody')}
          tone="warning"
          actions={[
            {
              key: 'again',
              label: t('ordering.paymentResult.checkAgain'),
              variant: 'primary',
              loading: status.isFetching,
              onPress: () => void status.restartPolling(),
            },
            ...(isPayable(payment)
              ? [
                  {
                    key: 'pay',
                    label: t('ordering.paymentResult.payNow'),
                    variant: 'outline' as const,
                    onPress: () => void payNow(),
                  },
                ]
              : []),
            {
              key: 'other',
              label: t('ordering.paymentResult.payAnotherWay'),
              variant: 'ghost',
              onPress: () => payAnotherWay(destination), loading: switching,
            },
          ]}
        />
      ) : (
        <Message
          testID="payment-result-other"
          title={t('ordering.paymentResult.otherTitle')}
          body={t('ordering.paymentResult.otherBody', {
            status: payment ? paymentStatusLabel(payment) : '',
          })}
          tone="neutral"
          actions={[
            {
              key: 'view',
              label: t('ordering.paymentResult.viewOrder'),
              variant: 'primary',
              onPress: () => toDestination(destination),
            },
          ]}
        />
      )}
    </SafeAreaView>
  );
}

function Processing() {
  const { t } = useTranslation();
  return (
    <View testID="payment-result-processing" className="flex-1 items-center justify-center gap-4 px-8">
      <Skeleton className="h-14 w-14 rounded-full" />
      <Text className="text-center text-lg font-bold text-text-primary">
        {t('ordering.paymentResult.processingTitle')}
      </Text>
      <Text className="text-center text-sm leading-6 text-text-secondary">
        {t('ordering.paymentResult.processingBody')}
      </Text>
    </View>
  );
}

interface MessageAction {
  key: string;
  label: string;
  variant: 'primary' | 'outline' | 'ghost';
  loading?: boolean;
  onPress: () => void;
}

interface MessageProps {
  testID: string;
  title: string;
  body: string;
  tone: 'success' | 'danger' | 'warning' | 'neutral';
  footer?: React.ReactNode;
  actions: MessageAction[];
}

const TONE_BADGE: Record<MessageProps['tone'], string> = {
  success: 'bg-success-soft',
  danger: 'bg-danger-soft',
  warning: 'bg-warning-soft',
  neutral: 'bg-brand-50',
};

const TONE_GLYPH: Record<MessageProps['tone'], string> = {
  success: '✓',
  danger: '!',
  warning: '…',
  neutral: 'i',
};

const TONE_TEXT: Record<MessageProps['tone'], string> = {
  success: 'text-success',
  danger: 'text-danger',
  warning: 'text-warning',
  neutral: 'text-brand-700',
};

/** A result the customer has to act on or read: one glyph, one message, its actions. */
function Message({ testID, title, body, tone, footer, actions }: MessageProps) {
  return (
    <ScrollView
      className="flex-1"
      contentContainerStyle={{ flexGrow: 1, justifyContent: 'center', padding: 24 }}
      showsVerticalScrollIndicator={false}
    >
      <View testID={testID} accessibilityLiveRegion="polite" className="items-center gap-4">
        <View className={cn('h-16 w-16 items-center justify-center rounded-full', TONE_BADGE[tone])}>
          <Text className={cn('text-2xl font-bold', TONE_TEXT[tone])}>{TONE_GLYPH[tone]}</Text>
        </View>
        <Text accessibilityRole="header" className="text-center text-lg font-bold text-text-primary">
          {title}
        </Text>
        <Text className="text-center text-sm leading-6 text-text-secondary">{body}</Text>
        {footer}
      </View>

      <View className="mt-8 gap-3">
        {actions.map((action) => (
          <Button
            key={action.key}
            testID={`payment-result-${action.key}`}
            label={action.label}
            variant={action.variant}
            size="lg"
            loading={action.loading}
            onPress={action.onPress}
          />
        ))}
      </View>
    </ScrollView>
  );
}
