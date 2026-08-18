import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Role,
  ROLE_LABEL,
  type AssignableRole,
  type ListUsersResponse,
  type PublicUser,
} from '@enigm/shared';
import { api } from '../lib/api';
import { useMe } from '../lib/auth';

export function Admin() {
  const { data: me } = useMe();
  const [search, setSearch] = useState('');
  const queryClient = useQueryClient();

  const usersQuery = useQuery({
    queryKey: ['admin', 'users', search],
    queryFn: () =>
      api<ListUsersResponse>(
        `/admin/users${search ? `?search=${encodeURIComponent(search)}` : ''}`,
      ),
  });

  const setRole = useMutation({
    mutationFn: ({ id, role }: { id: string; role: AssignableRole }) =>
      api<PublicUser>(`/admin/users/${id}/role`, {
        method: 'PATCH',
        body: JSON.stringify({ role }),
      }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['admin', 'users'] }),
  });

  return (
    <div className="mx-auto max-w-4xl space-y-4">
      <div>
        <h1 className="text-lg font-semibold">Users</h1>
        <p className="text-sm text-neutral-400">
          Promote players to game master. The owner role is fixed by OWNER_DISCORD_ID.
        </p>
      </div>

      <input
        value={search}
        onChange={(e) => setSearch(e.target.value)}
        placeholder="Search by username or Discord ID"
        className="w-full rounded border border-[var(--color-edge)] bg-[var(--color-panel)] px-3 py-2 text-sm outline-none focus:border-[var(--color-accent)]"
      />

      {setRole.isError && (
        <p className="rounded border border-red-500/40 bg-red-500/10 px-3 py-2 text-sm text-red-300">
          {(setRole.error as Error).message}
        </p>
      )}

      <div className="overflow-hidden rounded-lg border border-[var(--color-edge)]">
        <table className="w-full text-left text-sm">
          <thead className="bg-[var(--color-panel)] text-neutral-400">
            <tr>
              <th className="px-4 py-2 font-medium">User</th>
              <th className="px-4 py-2 font-medium">Discord ID</th>
              <th className="px-4 py-2 font-medium">Role</th>
              <th className="px-4 py-2 font-medium">Action</th>
            </tr>
          </thead>
          <tbody>
            {usersQuery.isPending && (
              <tr>
                <td colSpan={4} className="px-4 py-6 text-center text-neutral-500">
                  Loading…
                </td>
              </tr>
            )}
            {usersQuery.data?.users.map((user) => {
              const isSelf = user.id === me?.id;
              const isOwner = user.globalRole === Role.OWNER;
              const nextRole: AssignableRole =
                user.globalRole === Role.GAME_MASTER ? Role.PLAYER : Role.GAME_MASTER;

              return (
                <tr key={user.id} className="border-t border-[var(--color-edge)]">
                  <td className="px-4 py-2">
                    <div className="flex items-center gap-2">
                      {user.avatarUrl && (
                        <img src={user.avatarUrl} alt="" className="size-6 rounded-full" />
                      )}
                      <span>{user.globalName ?? user.username}</span>
                    </div>
                  </td>
                  <td className="px-4 py-2 font-mono text-xs text-neutral-400">
                    {user.discordId}
                  </td>
                  <td className="px-4 py-2">{ROLE_LABEL[user.globalRole]}</td>
                  <td className="px-4 py-2">
                    {isOwner || isSelf ? (
                      <span className="text-xs text-neutral-500">—</span>
                    ) : (
                      <button
                        type="button"
                        disabled={setRole.isPending}
                        onClick={() => setRole.mutate({ id: user.id, role: nextRole })}
                        className="rounded border border-[var(--color-edge)] px-2.5 py-1 text-xs hover:bg-white/5 disabled:opacity-50"
                      >
                        {nextRole === Role.GAME_MASTER ? 'Make game master' : 'Demote to player'}
                      </button>
                    )}
                  </td>
                </tr>
              );
            })}
            {usersQuery.data?.users.length === 0 && (
              <tr>
                <td colSpan={4} className="px-4 py-6 text-center text-neutral-500">
                  No users found.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
