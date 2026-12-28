import { staffMeSchema, type StaffRole } from '@nearby/contracts';
import {
  QueryCache,
  QueryClient,
  QueryClientProvider,
  MutationCache,
  useQuery,
} from '@tanstack/react-query';
import { useState, useSyncExternalStore } from 'react';
import { Account, Flagged } from './accounts';
import { ApiError, get, token } from './api';
import { Loaded } from './parts';
import { Photos } from './photos';
import { Report, Reports } from './reports';

export function App() {
  const [signedIn, setSignedIn] = useState(() => token.read() !== null);
  const [expired, setExpired] = useState(false);
  const [queryClient] = useState(() => {
    const onError = (error: Error) => {
      if (!(error instanceof ApiError) || error.code !== 'UNAUTHENTICATED') return;
      token.clear();
      setExpired(true);
      setSignedIn(false);
    };
    return new QueryClient({
      queryCache: new QueryCache({ onError }),
      mutationCache: new MutationCache({ onError }),
      defaultOptions: { queries: { retry: false } },
    });
  });
  if (!signedIn) {
    return (
      <SignIn
        expired={expired}
        onToken={(value) => {
          queryClient.clear();
          token.write(value);
          setSignedIn(true);
        }}
      />
    );
  }
  return (
    <QueryClientProvider client={queryClient}>
      <Signed
        onSignOut={() => {
          token.clear();
          queryClient.clear();
          setExpired(false);
          setSignedIn(false);
        }}
      />
    </QueryClientProvider>
  );
}

/** Single sign-on goes here once an identity provider is chosen. The API already checks it. */
function SignIn({ expired, onToken }: { expired: boolean; onToken: (token: string) => void }) {
  const [value, setValue] = useState('');
  return (
    <main className="signin">
      <h1>Nearby staff</h1>
      {expired && <p role="alert">Your access has ended or is not valid. Sign in again.</p>}
      <form
        onSubmit={(event) => {
          event.preventDefault();
          onToken(value.trim());
        }}
      >
        <label>
          Staff token
          <input
            type="password"
            autoComplete="off"
            value={value}
            onChange={(event) => {
              setValue(event.target.value);
            }}
          />
        </label>
        <button type="submit" className="main" disabled={value.trim() === ''}>
          Sign in
        </button>
      </form>
    </main>
  );
}

const subscribe = (changed: () => void) => {
  window.addEventListener('hashchange', changed);
  return () => {
    window.removeEventListener('hashchange', changed);
  };
};
const PAGES = [
  ['reports', 'Reports'],
  ['photos', 'Photos'],
  ['flagged', 'Flagged accounts'],
] as const;

function Signed({ onSignOut }: { onSignOut: () => void }) {
  const [, page = 'reports', id = ''] = useSyncExternalStore(subscribe, () => location.hash).split(
    '/',
  );
  const me = useQuery({ queryKey: ['me'], queryFn: () => get('me', staffMeSchema) });
  return (
    <>
      <header>
        <strong>Nearby staff</strong>
        <nav>
          {PAGES.map(([path, label]) => (
            <a key={path} href={`#/${path}`} aria-current={page === path ? 'page' : undefined}>
              {label}
            </a>
          ))}
        </nav>
        {me.data && (
          <span>
            {me.data.email} ({me.data.role})
          </span>
        )}
        <button type="button" onClick={onSignOut}>
          Sign out
        </button>
      </header>
      <main>
        <Loaded query={me}>{({ role }) => <Page page={page} id={id} role={role} />}</Loaded>
      </main>
    </>
  );
}

function Page({ page, id, role }: { page: string; id: string; role: StaffRole }) {
  if (page === 'photos') return <Photos />;
  if (page === 'flagged') return <Flagged />;
  if (page === 'accounts' && id) return <Account key={id} id={id} role={role} />;
  if (page === 'reports' && id) return <Report key={id} id={id} role={role} />;
  return <Reports />;
}
