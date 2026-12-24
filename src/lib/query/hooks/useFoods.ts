/**
 * Foods — the public menu-item catalogue, read whole and filtered on the phone.
 */
import { useMemo } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';

import * as foodsApi from '../../api/endpoints/foods';
import { isNotFound } from '../../api/types/common';
import { searchList } from '../../search';
import { useFilterStore } from '../../store/useFilterStore';
import { queryKeys } from '../keys';

const CATALOGUE_STALE_MS = 5 * 60 * 1000;

/**
 * The whole menu: search, categories and Home all read this one list, so they
 * agree and answer at once, also offline.
 */
export function useMenu() {
  return useQuery({
    queryKey: queryKeys.foods.menu(),
    queryFn: () => foodsApi.getAllFoods(),
    staleTime: CATALOGUE_STALE_MS,
  });
}

/** The Foods screen's list, driven by `useFilterStore`. */
export function useFilteredFoods() {
  const categorySlug = useFilterStore((s) => s.categorySlug);
  const addonsOnly = useFilterStore((s) => s.addonsOnly);
  const searchTerm = useFilterStore((s) => s.searchTerm);
  const query = useMenu();

  const { items, foundElsewhere } = useMemo(() => {
    const found = searchList(query.data ?? [], searchTerm, (item) => ({
      name: item.name,
      more: [item.category?.name, item.description],
    }));
    const shown = found.filter(
      (item) =>
        (!categorySlug || item.category?.slug === categorySlug) && (!addonsOnly || item.is_addon),
    );
    return { items: shown, foundElsewhere: shown.length === 0 ? found.length : 0 };
  }, [query.data, searchTerm, categorySlug, addonsOnly]);

  /** `foundElsewhere`: dishes the search finds outside the chosen category, when it has none. */
  return { ...query, items, foundElsewhere };
}

/**
 * Category chips for the Foods screen.
 *
 * There is no public categories endpoint — `GET /admin/categories` is behind
 * the admin role — so the options are derived from the catalogue itself.
 *
 * From the whole menu, never the filtered list: that would collapse the chip row
 * to the one selected category, with no way back to any other.
 */
export function useFoodCategories() {
  const { data } = useMenu();

  const categories = useMemo(() => {
    const byslug = new Map<string, { slug: string; name: string; sort_order?: number }>();
    for (const item of data ?? []) {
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
  const { data } = useMenu();

  return useMemo(() => {
    const tiles = new Map<string, CategoryTile>();

    for (const item of data ?? []) {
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
 * Add-on catalogue for the picker: every `is_addon` item. The backend models
 * neither the days one is offered on nor a free/paid flag, so the picker treats
 * all of these as paid extras.
 */
export function useAddonCatalogue() {
  return useQuery({
    queryKey: queryKeys.foods.addons(),
    queryFn: () => foodsApi.getAllAddons(),
    staleTime: CATALOGUE_STALE_MS,
  });
}
