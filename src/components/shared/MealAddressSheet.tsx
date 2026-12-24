import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { toast } from 'sonner-native';

import { InlineError, Sheet } from '@/components/ui';
import type { Subscription } from '@/lib/api/types/subscription';
import { isApiError } from '@/lib/api/types/common';
import { useAddresses, useChangeMealAddress } from '@/lib/query/hooks';

import { AddressFormSheet } from './AddressFormSheet';
import { AddressPicker } from './AddressPicker';

interface Props {
  subscription: Subscription;
  /** The meal to move, or 'all'; null = closed. */
  target: number | 'all' | null;
  onClose: () => void;
}

/**
 * Sends one meal of a running subscription, or all of them, somewhere else.
 *
 * Takes effect from the next meal the kitchen has not started on; the ones it
 * could not move are counted in the message.
 */
export function MealAddressSheet({ subscription, target, onClose }: Props) {
  const { t } = useTranslation();
  const { data: addresses } = useAddresses();
  const change = useChangeMealAddress(subscription.id);
  /** The target a new address is being written for, kept while this sheet is closed. */
  const [adding, setAdding] = useState<number | 'all' | null>(null);

  const slot = subscription.slots.find((s) => s.id === target);
  const current = slot ? slot.address_id : subscription.address_id;

  const close = () => {
    change.reset();
    onClose();
  };

  const move = (addressId: number, where: number | 'all') => {
    if (change.isPending) return;
    change.mutate(
      { address_id: addressId, ...(where === 'all' ? {} : { slot_id: where }) },
      {
        onSuccess: ({ change: result }) => {
          toast.success(
            result.kept > 0
              ? t('account.mealAddress.savedSome', { count: result.kept })
              : t('account.mealAddress.saved'),
          );
          close();
        },
        onError: (error) =>
          toast.error(isApiError(error) ? error.message : t('account.mealAddress.failed')),
      },
    );
  };

  return (
    <>
      <Sheet
        open={target !== null}
        onClose={close}
        title={
          slot
            ? t('builder.checkout.mealAddressTitle', { meal: slot.name })
            : t('account.mealAddress.allTitle')
        }
        description={t('account.mealAddress.hint')}
      >
        <View className="gap-3 pb-2">
          {change.isError ? <InlineError error={change.error} /> : null}
          <AddressPicker
            addresses={addresses ?? []}
            value={(change.isPending ? change.variables.address_id : current) ?? null}
            onChange={(id) => target !== null && move(id, target)}
            onAdd={() => {
              setAdding(target);
              close();
            }}
          />
        </View>
      </Sheet>
      <AddressFormSheet
        open={adding !== null}
        onClose={() => setAdding(null)}
        onSaved={(saved) => adding !== null && move(saved.id, adding)}
      />
    </>
  );
}
