import { hasRole, Role } from '@enigm/shared';
import { useMe } from '../lib/auth';

/** Placeholder for the 2000x2000 board engine (README §4). */
export function PlayerBoard() {
  const { data: user } = useMe();
  if (!user) return null;

  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <h1 className="text-lg font-semibold">
        Welcome, {user.globalName ?? user.username}
      </h1>

      <Panel title="Your board">
        Not built yet. This is where the 2000×2000 pan/zoom board goes — see README §4.
      </Panel>

      {hasRole(user.globalRole, Role.GAME_MASTER) && (
        <Panel title="Player view">
          You are a game master, and this is the player view you also get access to.
        </Panel>
      )}
    </div>
  );
}

export function Panel({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="rounded-lg border border-[var(--color-edge)] bg-[var(--color-panel)] p-5">
      <h2 className="text-sm font-medium text-neutral-300">{title}</h2>
      <p className="mt-2 text-sm text-neutral-400">{children}</p>
    </section>
  );
}
