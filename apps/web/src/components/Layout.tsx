import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import { hasRole, Role, ROLE_LABEL } from '@enigm/shared';
import { useLogout, useMe } from '../lib/auth';

export function Layout() {
  const { data: user } = useMe();
  const logout = useLogout();
  const navigate = useNavigate();

  if (!user) return <Outlet />;

  const isGm = hasRole(user.globalRole, Role.GAME_MASTER);

  return (
    <div className="flex h-full flex-col">
      <header className="flex items-center gap-6 border-b border-[var(--color-edge)] bg-[var(--color-panel)] px-6 py-3">
        <span className="font-semibold tracking-tight">Enigm</span>

        <nav className="flex gap-1 text-sm">
          <Tab to="/">My board</Tab>
          {isGm && <Tab to="/gm">Game master</Tab>}
          {user.globalRole === Role.OWNER && <Tab to="/admin">Admin</Tab>}
        </nav>

        <div className="ml-auto flex items-center gap-3">
          <div className="text-right leading-tight">
            <div className="text-sm">{user.globalName ?? user.username}</div>
            <div className="text-xs text-neutral-400">{ROLE_LABEL[user.globalRole]}</div>
          </div>
          {user.avatarUrl && (
            <img src={user.avatarUrl} alt="" className="size-8 rounded-full" />
          )}
          <button
            type="button"
            className="rounded border border-[var(--color-edge)] px-3 py-1.5 text-sm hover:bg-white/5 disabled:opacity-50"
            disabled={logout.isPending}
            onClick={() => logout.mutate(undefined, { onSuccess: () => navigate('/login') })}
          >
            Sign out
          </button>
        </div>
      </header>

      <main className="min-h-0 flex-1 overflow-auto p-6">
        <Outlet />
      </main>
    </div>
  );
}

function Tab({ to, children }: { to: string; children: React.ReactNode }) {
  return (
    <NavLink
      to={to}
      end={to === '/'}
      className={({ isActive }) =>
        `rounded px-3 py-1.5 ${isActive ? 'bg-white/10 text-white' : 'text-neutral-400 hover:text-white'}`
      }
    >
      {children}
    </NavLink>
  );
}
