/**
 * Foods — the public menu-item catalogue, paged for FlashList.
 *
 * The list is an infinite query rather than a plain one because the endpoint
 * pages at 50 and the catalogue grows without bound. Filters are part of the
 * query key, so each filter combination keeps its own cached pages and going
 * "back" to a previous filter is instant.
 */
import { useMemo } from 'react';
import { useInfiniteQuery, useQuery, useQueryClient } from '@tanstack/react-query';

import * as foodsApi from '../../api/endpoints/foods';
import type { MenuItem, MenuItemFilters } from '../../api/types/catalog';
import { isNotFound, type Paginated } from '../../api/types/common';
import { useFilterStore } from '../../store/useFilterStore';
import { queryKeys } from '../keys';

const CATALOGUE_STALE_MS = 5 * 60 * 1000;

/** `undefined` when there is no next page — TanStack stops paging on that. */
function nextPage(last: Paginated<MenuItem>): number | undefined {
  const { current_page, last_page } = last.meta;
  return current_page < last_page ? current_page + 1 : undefined;
}

/**
 * Paged catalogue.
 *
 * `select` flattens the pages into one array so screens hand a plain list to
 * FlashList and never touch `data.pages`.
 */
export function useFoods(filters: MenuItemFilters = {}) {
  return useInfiniteQuery({
    queryKey: queryKeys.foods.list(filters),
    queryFn: ({ pageParam }) => foodsApi.getFoods({ ...filters, page: pageParam }),
    initialPageParam: 1,
    getNextPageParam: nextPage,
    staleTime: CATALOGUE_STALE_MS,
    select: (data) => ({
      items: data.pages.flatMap((page) => page.data),
      total: data.pages[0]?.meta.total ?? 0,
    }),
  });
}

/**
 * The Foods screen's list, driven by `useFilterStore`.
 *
 * Search is applied client-side over the loaded pages: the API exposes no
 * `search` parameter (`MenuController@index` filters only on category and
 * `addons_only`), so sending one would be silently ignored and quietly return
 * unfiltered results. Filtering here is honest about that limit — but it only
 * searches what has been paged in, which is worth revisiting if the catalogue
 * grows past a few hundred items.
 */
export function useFilteredFoods() {
  const categorySlug = useFilterStore((s) => s.categorySlug);
  const addonsOnly = useFilterStore((s) => s.addonsOnly);
  const searchTerm = useFilterStore((s) => s.searchTerm);

  const query = useFoods({
    category: categorySlug ?? undefined,
    addons_only: addonsOnly || undefined,
  });

  const term = searchTerm.trim().toLowerCase();
  const items = query.data?.items ?? [];

  return {
    ...query,
    items: term
      ? items.filter(
          (item) =>
            item.name.toLowerCase().includes(term) ||
            (item.description?.toLowerCase().includes(term) ?? false),
        )
      : items,
    /** True when a search hid everything the current page held. */
    isSearchEmpty: term.length > 0 && items.length > 0,
  };
}

/**
 * Category chips for the Foods screen.
 *
 * There is no public categories endpoint — `GET /admin/categories` is behind
 * the admin role — so the options are derived from the catalogue itself.
 *
 * Crucially it reads the *unfiltered* query rather than whatever the screen is
 * currently showing. Deriving from the filtered list would collapse the chip
 * row to the one selected category the moment it was used, leaving no way back
 * to any other. That query is the same one the screen loads first, so this
 * costs nothing extra in the common case.
 */
export function useFoodCategories() {
  const { data } = useFoods();

  const categories = useMemo(() => {
    const byslug = new Map<string, { slug: string; name: string; sort_order?: number }>();
    for (const item of data?.items ?? []) {
      if (item.category && !byslug.has(item.category.slug)) {
        byslug.set(item.category.slug, {
          slug: item.category.slug,
          name: item.category.name,
          sort_order: item.category.sort_order,
        });
      }
    }
    return orderCategories([...byslug.values()]).map(({ slug, name }) => ({ slug, name }));
  }, [data]);

  return categories;
}

/** A category as the "Explore by category" tiles render it. */
export interface CategoryTile {
  slug: string;
  name: string;
  /** Dishes currently visible in this category. */
  itemCount: number;
  /** Borrowed from a dish — categories carry no image of their own. */
  imageUrl: string | null;
  /** The category's place on the menu (lower first), from the API. */
  sortOrder?: number;
}

/**
 * Categories in menu order: by the API's `sort_order` (fish, beef & mutton,
 * chicken & roast, egg, other mains, sides, drinks last), ties and an older
 * backend without it keeping the order the API listed the dishes in — never
 * alphabetical, which put "Drinks" before "Egg" and "Fish". The website orders
 * its categories the same way (`getMenuCategoriesServer` / `getCategoryTilesServer`).
 */
export function orderCategories<T extends { sort_order?: number }>(categories: Iterable<T>): T[];
export function orderCategories<T>(categories: Iterable<T>, sortOrderOf: (category: T) => number | undefined): T[];
export function orderCategories<T>(
  categories: Iterable<T>,
  sortOrderOf: (category: T) => number | undefined = (category) =>
    (category as { sort_order?: number }).sort_order,
): T[] {
  const rank = (category: T) => {
    const value = sortOrderOf(category);
    return typeof value === 'number' && Number.isFinite(value) ? value : Number.MAX_SAFE_INTEGER;
  };
  // Array.prototype.sort is stable, so equal ranks keep the API's order.
  return [...categories].sort((a, b) => rank(a) - rank(b));
}

/**
 * Categories with the two things a tile needs beyond a name: how many dishes
 * are in one, and a picture.
 *
 * Derived from the catalogue rather than fetched, for the same reason
 * `useFoodCategories` is: the API exposes no public `/categories` endpoint, so
 * the menu itself is the only source for the admin's taxonomy. Mirrors the
 * website's `getCategoryTilesServer` so both storefronts show the same tiles.
 */
export function useCategoryTiles(): CategoryTile[] {
  const { data } = useFoods();

  return useMemo(() => {
    const tiles = new Map<string, CategoryTile>();

    for (const item of data?.items ?? []) {
      if (!item.category) continue;
      const existing = tiles.get(item.category.slug);

      if (!existing) {
        tiles.set(item.category.slug, {
          slug: item.category.slug,
          name: item.category.name,
          sortOrder: item.category.sort_order,
          itemCount: 1,
          imageUrl: item.image_url ?? null,
        });
        continue;
      }

      existing.itemCount += 1;
      // First dish with a picture wins — later ones must not overwrite it.
      existing.imageUrl ??= item.image_url ?? null;
    }

    return orderCategories(tiles.values(), (tile) => tile.sortOrder);
  }, [data]);
}

/**
 * One dish. A 404 means it was taken off the menu, so every cached list that
 * may still show it — each filter's, and the add-on catalogue — is refreshed.
 * See `usePlan` for why the detail itself is not.
 */
export function useFood(id: string | number | undefined) {
  const queryClient = useQueryClient();

  return useQuery({
    queryKey: queryKeys.foods.detail(id ?? ''),
    queryFn: async () => {
      try {
        return await foodsApi.getFood(id!);
      } catch (error) {
        if (isNotFound(error)) {
          void queryClient.invalidateQueries({ queryKey: queryKeys.foods.lists() });
          void queryClient.invalidateQueries({ queryKey: queryKeys.foods.addons() });
        }
        throw error;
      }
    },
    enabled: id !== undefined && id !== '',
    staleTime: CATALOGUE_STALE_MS,
  });
}

/**
 * Add-on catalogue for the picker.
 *
 * Every `is_addon` item, not the ones offerable on a given weekday/slot — the
 * backend models neither that restriction nor a free/paid flag yet, so the
 * picker treats all of these as paid extras.
 *
 * Complete on purpose, like `useDeliveries`. This was an `useInfiniteQuery`
 * that nothing ever paged: `ExtraOrderSheet` reads `data` and `isLoading` and
 * has no "load more" affordance, so add-on 51 was unreachable — invisible to
 * the customer and indistinguishable from the kitchen not offering it. The
 * paging is resolved in `getAllAddons`, so this is a plain query again.
 */
export function useAddonCatalogue() {
  return useQuery({
    queryKey: queryKeys.foods.addons(),
    queryFn: () => foodsApi.getAllAddons(),
    staleTime: CATALOGUE_STALE_MS,
  });
}
