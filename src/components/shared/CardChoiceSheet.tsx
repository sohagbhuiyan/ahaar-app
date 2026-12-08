/**
 * Choosing how to pay by card: a saved card, or a new one.
 *
 * `CardChoiceProvider` sits at the root and owns one sheet. `useChooseCard()`
 * returns a function that opens it for a payment and resolves with what the
 * customer chose, or `null` if they backed out. The checkout hook uses that to
 * decide whether to charge a saved card (API call, then maybe a bank page) or
 * to open the hosted page for a new one.
 *
 * Nothing about a card is entered here except the optional security code, which
 * goes straight to the API for that one charge and is not kept.
 */
import { useQuery } from '@tanstack/react-query';
import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { ActivityIndicator, Alert, Pressable, Text, View } from 'react-native';

import { Button, Checkbox, InlineError, Input, Sheet } from '@/components/ui';
import { getPayment } from '@/lib/api/endpoints/payments';
import { payWithSavedCard, type SavedCard } from '@/lib/api/endpoints/savedCards';
import {
  brandLabel,
  cleanCvc,
  expiryLabel,
  preselectedCard,
  type CardOutcome,
} from '@/lib/savedCards';
// Imported from the file, not the barrel: usePayments imports this module, and the barrel would close a cycle.
import {
  useDeleteSavedCard,
  useSavedCards,
  useSetDefaultCard,
} from '@/lib/query/hooks/useSavedCards';
import { queryKeys } from '@/lib/query/keys';
import { formatMoney } from '@/lib/utils';

type Choose = (paymentId: number) => Promise<CardOutcome | null>;

const ChooseCardContext = createContext<Choose | null>(null);

/**
 * The picker, or `null` when no provider is mounted (tests, or a screen outside
 * the root). Callers then open the hosted page for a new card, as before.
 */
export function useChooseCard(): Choose | null {
  return useContext(ChooseCardContext);
}

export function CardChoiceProvider({ children }: { children: ReactNode }) {
  const [paymentId, setPaymentId] = useState<number | null>(null);
  const resolver = useRef<((outcome: CardOutcome | null) => void) | null>(null);

  const choose = useCallback<Choose>(
    (id) =>
      new Promise((resolve) => {
        // A second request while one is open cancels the first, so no caller is left waiting.
        resolver.current?.(null);
        resolver.current = resolve;
        setPaymentId(id);
      }),
    [],
  );

  const finish = useCallback((outcome: CardOutcome | null) => {
    resolver.current?.(outcome);
    resolver.current = null;
    setPaymentId(null);
  }, []);

  const value = useMemo(() => choose, [choose]);

  return (
    <ChooseCardContext.Provider value={value}>
      {children}
      {paymentId !== null && (
        <CardChoiceSheet key={paymentId} paymentId={paymentId} onFinish={finish} />
      )}
    </ChooseCardContext.Provider>
  );
}

interface SheetProps {
  paymentId: number;
  onFinish: (outcome: CardOutcome | null) => void;
}

function CardChoiceSheet({ paymentId, onFinish }: SheetProps) {
  const { t } = useTranslation();
  const cards = useSavedCards();
  const payment = useQuery({
    queryKey: queryKeys.payments.detail(paymentId),
    queryFn: () => getPayment(paymentId),
    staleTime: 0,
  });
  const removeCard = useDeleteSavedCard();
  const makeDefault = useSetDefaultCard();

  const [picked, setPicked] = useState<number | 'new' | null>(null);
  const [saveNew, setSaveNew] = useState(false);
  const [cvc, setCvc] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);

  const list: SavedCard[] = cards.data ?? [];
  const usable = (id: number) => list.some((c) => c.id === id && !c.expired);
  const fallback = preselectedCard(list);
  const selected: number | 'new' =
    picked === 'new' || (picked !== null && usable(picked)) ? picked : (fallback?.id ?? 'new');
  const selectedCard = selected === 'new' ? null : (list.find((c) => c.id === selected) ?? null);

  const amount = payment.data ? formatMoney(payment.data.amount) : '';
  const payable = payment.data?.status === 'pending';
  const loading = cards.isLoading || payment.isLoading;

  const pay = async () => {
    if (!payable) {
      onFinish(null);
      return;
    }
    if (selectedCard === null) {
      onFinish({ kind: 'new', save: saveNew });
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const charge = await payWithSavedCard(paymentId, selectedCard.id, cvc || undefined);
      onFinish({ kind: 'charged', transactionUrl: charge.transactionUrl });
    } catch (e) {
      setError(e);
      setBusy(false);
    }
  };

  const confirmRemove = (card: SavedCard) => {
    Alert.alert(
      t('savedCards.removeTitle'),
      t('savedCards.removeBody', { brand: brandLabel(card.brand), last: card.last_four }),
      [
        { text: t('savedCards.cancel'), style: 'cancel' },
        {
          text: t('savedCards.remove'),
          style: 'destructive',
          onPress: () => {
            removeCard.mutate(card.id, {
              onSuccess: () => {
                if (picked === card.id) setPicked(null);
              },
              onError: (e) => setError(e),
            });
          },
        },
      ],
    );
  };

  const footer = (
    <View className="gap-3">
      <Button
        label={t('savedCards.pay', { amount })}
        onPress={pay}
        loading={busy}
        disabled={!payable || loading || busy}
        accessibilityHint={t('savedCards.payHint')}
      />
      <Button
        label={t('savedCards.cancel')}
        variant="outline"
        onPress={() => onFinish(null)}
        disabled={busy}
      />
    </View>
  );

  return (
    <Sheet
      open
      onClose={() => onFinish(null)}
      title={t('savedCards.title')}
      description={t('savedCards.subtitle')}
      footer={footer}
    >
      {loading ? (
        <View className="items-center py-8">
          <ActivityIndicator color="#EA580C" />
        </View>
      ) : (
        <View className="gap-3 pb-2">
          {cards.isError && (
            <View className="gap-1">
              <Text className="text-sm text-text-muted">{t('savedCards.loadFailed')}</Text>
            </View>
          )}

          {!cards.isError && list.length === 0 && (
            <Text className="text-sm text-text-muted">{t('savedCards.empty')}</Text>
          )}

          {list.map((card) => {
            const isSelected = selected === card.id;
            return (
              <View
                key={card.id}
                className={`rounded-2xl border p-4 ${isSelected ? 'border-brand-500 bg-brand-50' : 'border-border bg-surface'}`}
              >
                <Pressable
                  accessibilityRole="radio"
                  accessibilityState={{ checked: isSelected, disabled: card.expired || busy }}
                  accessibilityLabel={t('savedCards.cardLine', {
                    brand: brandLabel(card.brand),
                    last: card.last_four,
                  })}
                  disabled={card.expired || busy}
                  onPress={() => setPicked(card.id)}
                  className="flex-row items-center gap-3"
                >
                  <View
                    className={`h-5 w-5 rounded-full border-2 ${isSelected ? 'border-brand-500 bg-brand-500' : 'border-border'}`}
                  />
                  <View className="flex-1">
                    <Text className="text-base font-semibold text-text-primary">
                      {t('savedCards.cardLine', { brand: brandLabel(card.brand), last: card.last_four })}
                    </Text>
                    <Text className="text-sm text-text-muted">
                      {card.expired
                        ? t('savedCards.expired')
                        : t('savedCards.expires', { expiry: expiryLabel(card) })}
                    </Text>
                  </View>
                  {card.is_default && (
                    <Text className="text-xs font-semibold text-brand-700">{t('savedCards.default')}</Text>
                  )}
                </Pressable>

                <View className="mt-3 flex-row gap-4">
                  {!card.is_default && !card.expired && (
                    <Pressable
                      accessibilityRole="button"
                      disabled={busy || makeDefault.isPending}
                      onPress={() => makeDefault.mutate(card.id, { onError: (e) => setError(e) })}
                    >
                      <Text className="text-sm font-semibold text-brand-700">{t('savedCards.setDefault')}</Text>
                    </Pressable>
                  )}
                  <Pressable
                    accessibilityRole="button"
                    disabled={busy || removeCard.isPending}
                    onPress={() => confirmRemove(card)}
                  >
                    <Text className="text-sm font-semibold text-danger">{t('savedCards.remove')}</Text>
                  </Pressable>
                </View>
              </View>
            );
          })}

          <Pressable
            accessibilityRole="radio"
            accessibilityState={{ checked: selected === 'new', disabled: busy }}
            disabled={busy}
            onPress={() => setPicked('new')}
            className={`flex-row items-center gap-3 rounded-2xl border p-4 ${selected === 'new' ? 'border-brand-500 bg-brand-50' : 'border-border bg-surface'}`}
          >
            <View
              className={`h-5 w-5 rounded-full border-2 ${selected === 'new' ? 'border-brand-500 bg-brand-500' : 'border-border'}`}
            />
            <Text className="flex-1 text-base font-semibold text-text-primary">{t('savedCards.newCard')}</Text>
          </Pressable>

          {selectedCard !== null && (
            <Input
              label={t('savedCards.cvc')}
              hint={t('savedCards.cvcHint')}
              value={cvc}
              onChangeText={(v) => setCvc(cleanCvc(v))}
              keyboardType="number-pad"
              secureTextEntry
              maxLength={4}
              editable={!busy}
            />
          )}

          {selected === 'new' && (
            <Checkbox
              checked={saveNew}
              onChange={setSaveNew}
              label={t('savedCards.save')}
              description={t('savedCards.saveHint')}
              disabled={busy}
            />
          )}

          {error != null && <InlineError error={error} />}
        </View>
      )}
    </Sheet>
  );
}
