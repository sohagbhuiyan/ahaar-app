/**
 * Foods — the public menu-item catalogue behind the Foods tab.
 *
 * There is no separate "foods" resource on the backend; the Foods tab browses
 * `GET /menu-items`, which is the same catalogue the swap and add-on flows
 * draw from. This endpoint IS paginated (50/page) and returns `{ data, meta }`.
 *
 * `category` filters by category **slug**, not id — the controller does
 * `whereHas('category', fn ($c) => $c->where('slug', …))`.
 */
import { apiClient } from '../client';
import { normalizeMenuItem, normalizePaginated } from '../normalize';
import type { Paginated } from '../types/common';
import type { MenuItem, MenuItemFilters } from '../types/catalog';

type Raw = Record<string, unknown>;
type PaginatedBody = { data?: Raw[]; meta?: Paginated<MenuItem>['meta'] };

/** GET /menu-items */
export async function getFoods(
  filters: MenuItemFilters = {},
): Promise<Paginated<MenuItem>> {
  const { data } = await apiClient.get<PaginatedBody>('/menu-items', {
    params: {
      category: filters.category || undefined,
      // Only send the flag when true; `addons_only=false` would still be
      // truthy to Laravel's `boolean()` helper on some inputs.
      addons_only: filters.addons_only ? 1 : undefined,
      page: filters.page,
    },
  });
  return normalizePaginated(data, normalizeMenuItem);
}

/** GET /menu-items/{id} — 404s when the item is inactive. */
export async function getFood(id: number | string): Promise<MenuItem> {
  const { data } = await apiClient.get<{ data: Raw }>(`/menu-items/${id}`);
  return normalizeMenuItem(data.data);
}

/** 40 pages x 50 rows — far past any real menu, and a hard stop. */
const MAX_PAGES = 40;

/**
 * Every dish that fits, across all pages. The API sends 50 at a time, and a list
 * that stops at the first page silently hides the rest: nobody can search for,
 * or pick, what was never loaded.
 */
export async function getAllFoods(
  filters: Omit<MenuItemFilters, 'page'> = {},
): Promise<MenuItem[]> {
  const first = await getFoods(filters);
  const last = Math.min(first.meta.last_page ?? 1, MAX_PAGES);
  const rest = await Promise.all(
    Array.from({ length: Math.max(0, last - 1) }, (_, i) => getFoods({ ...filters, page: i + 2 })),
  );
  return [first, ...rest].flatMap((page) => page.data);
}

/**
 * Every add-on in the catalogue, not only those offered on a particular day or
 * meal: the backend does not model that, nor a free/paid flag. See `./addons.ts`.
 */
export const getAllAddons = (): Promise<MenuItem[]> => getAllFoods({ addons_only: true });
