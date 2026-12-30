import { useTranslation } from 'react-i18next';
import { toast } from 'sonner-native';

import { AlertDialog } from '@/components/ui';
import type { Address } from '@/lib/api/types/catalog';
import { isApiError } from '@/lib/api/types/common';
import { composeAddress } from '@/lib/location/address';
import { useDeleteAddress } from '@/lib/query/hooks';

interface Props {
  /** The one to delete; null keeps the dialog closed. */
  address: Address | null;
  onClose: () => void;
}

/** Asks before deleting a saved address, and says what that does and does not change. */
export function DeleteAddressDialog({ address, onClose }: Props) {
  const { t } = useTranslation();
  const remove = useDeleteAddress();

  return (
    <AlertDialog
      open={address !== null}
      onClose={onClose}
      onConfirm={() => {
        if (!address) return;
        remove.mutate(address.id, {
          onSuccess: () => {
            onClose();
            toast.success(t('profile.toast.addressDeleted'));
          },
          onError: (e) => {
            onClose();
            toast.error(isApiError(e) ? e.message : t('profile.toast.addressDeleteFailed'));
          },
        });
      }}
      title={t('profile.addresses.deleteTitle')}
      description={
        address
          ? [
              [address.label, address.formatted || composeAddress(address)].filter(Boolean).join(' · '),
              address.used_by_plan ? t('profile.addresses.deletePlanKeeps') : null,
              t('profile.addresses.deleteOrdersKeep'),
            ]
              .filter(Boolean)
              .join('\n\n')
          : undefined
      }
      confirmLabel={t('common.actions.delete')}
      destructive
      loading={remove.isPending}
    />
  );
}
