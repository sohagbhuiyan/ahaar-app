/**
 * The newest app version on Google Play, set by the admin once it is live
 * there (Admin → App update).
 *
 *   GET /app/update   public
 */
import { parseAppUpdate, type AppUpdateInfo } from '../../appUpdate';
import { apiClient } from '../client';

export async function getAppUpdate(): Promise<AppUpdateInfo> {
  // A stray 401 here says nothing about the customer's session: don't end it.
  const res = await apiClient.get<unknown>('/app/update', { skipUnauthorizedHandler: true });
  return parseAppUpdate(res.data);
}
