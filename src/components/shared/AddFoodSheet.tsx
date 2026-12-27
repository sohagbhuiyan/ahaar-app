import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Text, View } from 'react-native';

import { Button, Sheet } from '@/components/ui';
import type { MenuItem } from '@/lib/api/types/catalog';
import { orderingState } from '@/lib/api/endpoints/ordering';
import { useOrderingStatus } from '@/lib/query/hooks/useOrdering';
import { useInstantOrderStore } from '@/lib/store/useInstantOrderStore';
import { formatMoney } from '@/lib/utils';

import { FoodPicker } from './FoodPicker';
import { OrderingBanner } from './OrderingNotice';

/**
 * Add extra food to the basket from the checkout: what is picked here goes into
 * the same cart, and so the same order.
 */
export function AddFoodSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  // Mounted only while open, so "added" counts from when it was opened.
  return open ? <OpenSheet onClose={onClose} /> : null;
}

const valueOf = (lines: { unit_price: number; quantity: number }[]) =>
  lines.reduce((sum, l) => sum + l.unit_price * l.quantity, 0);

function OpenSheet({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation();
  const lines = useInstantOrderStore((s) => s.lines);
  const add = useInstantOrderStore((s) => s.add);
  const setQuantity = useInstantOrderStore((s) => s.setQuantity);
  const [before] = useState(() => valueOf(useInstantOrderStore.getState().lines));
  const { off } = orderingState(useOrderingStatus().data, { dishes: true, boxes: false });
  const added = valueOf(lines) - before;

  const quantities = Object.fromEntries(lines.map((l) => [l.menu_item_id, l.quantity]));
  const change = (item: MenuItem, next: number) => {
    if (quantities[item.id] !== undefined) return setQuantity(item.id, next);
    add(
      { menu_item_id: item.id, name: item.name, unit_price: item.base_price, image_url: item.image_url },
      next,
    );
  };

  return (
    <Sheet
      open
      onClose={onClose}
      title={t('ordering.extras.addFood')}
      description={t('ordering.extras.addFoodHint')}
      footer={
        <View className="gap-2">
          <Text testID="added-total" className="text-center text-sm font-bold text-text-primary">
            {t('ordering.extras.addedTotal', { amount: formatMoney(Math.max(0, added)) })}
          </Text>
          <Button label={t('ordering.extras.done')} size="lg" onPress={onClose} />
        </View>
      }
    >
      <View className="pb-2">
        <OrderingBanner kinds={{ dishes: true, boxes: false }} className="mb-3" />
        <FoodPicker quantities={quantities} onChange={change} disabled={off} />
      </View>
    </Sheet>
  );
}
