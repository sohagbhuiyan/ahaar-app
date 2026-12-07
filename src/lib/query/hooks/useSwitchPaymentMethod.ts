import { useMutation, useQueryClient } from '@tanstack/react-query';

import { api } from '../../api/endpoints';
import type { Order } from '../../api/types/order';
import { cartLinesForOrder } from '../../payments';
import { useInstantOrderStore } from '../../store/useInstantOrderStore';
import { queryKeys } from '../keys';
import { CART_KEY } from './useCart';

/**
 * "Pay another way" for an unpaid card order. In this order, and only after
 * each step succeeds:
 *   1. the order is cancelled (POST /orders/{id}/cancel, idempotent);
 *   2. its lines replace the basket and the account cart (PUT /cart);
 *   3. the caller opens checkout to pick cash, bKash or Nagad.
 * A failed cancel throws before anything else happens, so nothing is cancelled
 * by halves and nothing is redirected.
 */
export function useSwitchPaymentMethod() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (order: Order) => {
      const lines = cartLinesForOrder(order);
      // Checked before cancelling: an order that cannot be carried over is left alone.
      if (lines.items.length + lines.packages.length === 0) {
        throw new Error('nothing-to-switch');
      }

      await api.orders.cancelOrder(order.id);

      // The order is cancelled by now: a failure here is reported as the cart step.
      let cart;
      try {
        cart = await api.cart.replaceCart({ items: lines.items, packages: lines.packages });
      } catch {
        throw new Error('cart-failed');
      }
      useInstantOrderStore.getState().adoptServerCart(cart);
      queryClient.setQueryData(CART_KEY, cart);
      void queryClient.invalidateQueries({ queryKey: queryKeys.orders.all() });

      return { skipped: lines.skipped };
    },
  });
}
