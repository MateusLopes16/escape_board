import { Navigate, useSearchParams } from 'react-router-dom';
import { LOGIN_URL, useMe } from '../lib/auth';

const ERROR_MESSAGES: Record<string, string> = {
  state_mismatch: 'Login attempt could not be verified. Please try again.',
  missing_oauth_parameters: 'Discord did not send the expected parameters.',
  discord_auth_failed: 'Discord sign-in failed. Please try again.',
  access_denied: 'You cancelled the Discord authorization.',
};

export function Login() {
  const { data: user, isPending } = useMe();
  const [params] = useSearchParams();
  const error = params.get('error');

  if (isPending) return null;
  if (user) return <Navigate to="/" replace />;

  return (
    <div className="grid h-full place-items-center p-6">
      <div className="w-full max-w-sm rounded-lg border border-[var(--color-edge)] bg-[var(--color-panel)] p-8 text-center">
        <h1 className="text-xl font-semibold">Enigm Dashboard</h1>
        <p className="mt-2 text-sm text-neutral-400">
          Sign in with Discord to reach your board.
        </p>

        {error && (
          <p className="mt-4 rounded border border-red-500/40 bg-red-500/10 px-3 py-2 text-sm text-red-300">
            {ERROR_MESSAGES[error] ?? 'Sign-in failed. Please try again.'}
          </p>
        )}

        <a
          href={LOGIN_URL}
          className="mt-6 flex items-center justify-center gap-2 rounded bg-[var(--color-accent)] px-4 py-2.5 font-medium text-white hover:brightness-110"
        >
          Continue with Discord
        </a>
      </div>
    </div>
  );
}
