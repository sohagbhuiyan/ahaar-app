import { apiClient, unwrap } from '../client';
import type { ApiEnvelope } from '../types/common';
import type { LocationCity, LocationDistrict } from '../types/locations';

/** GET /locations/cities */
export async function getCities(country: string): Promise<LocationCity[]> {
  const { data } = await apiClient.get<ApiEnvelope<LocationCity[]>>('/locations/cities', {
    params: { country },
  });
  return unwrap(data);
}

/** GET /locations/cities/{id}/districts */
export async function getDistricts(cityId: number): Promise<LocationDistrict[]> {
  const { data } = await apiClient.get<ApiEnvelope<LocationDistrict[]>>(
    `/locations/cities/${cityId}/districts`,
  );
  return unwrap(data);
}
