import { useQuery } from '@tanstack/react-query';

import * as locationsApi from '@/lib/api/endpoints/locations';

const STALE_MS = 5 * 60_000;

/** The cities an address can be in. Fails quietly: the form then takes typed text. */
export function useCities(country: string, enabled = true) {
  return useQuery({
    queryKey: ['locations', 'cities', country],
    queryFn: () => locationsApi.getCities(country),
    staleTime: STALE_MS,
    retry: false,
    enabled,
  });
}

export function useDistricts(cityId: number | undefined) {
  return useQuery({
    queryKey: ['locations', 'districts', cityId],
    queryFn: () => locationsApi.getDistricts(cityId!),
    staleTime: STALE_MS,
    retry: false,
    enabled: cityId !== undefined,
  });
}
