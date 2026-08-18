import { Navigate, Outlet, useLocation } from 'react-router-dom';
import { hasRole, Role } from '@enigm/shared';
import { useMe } from '../lib/auth';

/**
 * Route guard. This is UX only — the API enforces the same rule on every request
 * (README §6). Never treat a client-side check as authorization.
 */
export function RequireRole({ role = Role.PLAYER }: { role?: Role }) {
  const { data: user, isPending } = useMe();
  const location = useLocation();

  if (isPending) {
    return <div className="grid h-full place-items-center text-sm text-neutral-400">Loading…</div>;
  }
  if (!user) {
    return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  }
  if (!hasRole(user.globalRole, role)) {
    return <Navigate to="/" replace />;
  }
  return <Outlet />;
}
