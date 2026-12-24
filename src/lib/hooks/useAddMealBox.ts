import { useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner-native';

import type { FoodPackage } from '@/lib/api/types/package';
import { useInstantOrderStore } from '@/lib/store';

/** "Add" on a meal box card: one box into the basket, without leaving the page. */
export function useAddMealBox() {
  const { t } = useTranslation();
  const addPackage = useInstantOrderStore((s) => s.addPackage);

  return useCallback(
    (pkg: FoodPackage) => {
      if (pkg.coming_soon) return;
      addPackage({
        package_id: pkg.id,
        name: pkg.name,
        unit_price: pkg.price,
        image_url: pkg.image_url,
        item_count: pkg.items?.length ?? 0,
      });
      toast.success(t('catalog.package.addedToast', { name: pkg.name }));
    },
    [addPackage, t],
  );
}
