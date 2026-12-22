import { useMemo } from 'react';
import { useLocation } from 'react-router-dom';
import { getTenantMenu, getAdminMenu, isAdminPath, filterMenuByEndpoints } from '@/layouts/menuConfig';
import { useServiceCheck } from '@/api/core/serviceCheck';
import { useTranslation } from '@/core/i18n';

/** Menu of the current view (project or administrator), without the services missing in this region */
export function useNavMenu() {
  const location = useLocation();
  const { t } = useTranslation();
  const hasEndpoint = useServiceCheck();
  const isAdmin = isAdminPath(location.pathname);
  const menu = useMemo(
    () => filterMenuByEndpoints(isAdmin ? getAdminMenu(t) : getTenantMenu(t), hasEndpoint),
    [isAdmin, t, hasEndpoint]
  );
  return { menu, isAdmin, pathname: location.pathname };
}

export default useNavMenu;
