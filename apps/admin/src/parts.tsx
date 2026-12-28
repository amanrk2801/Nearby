import type { AdminAccount, StaffRole } from '@nearby/contracts';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { type ReactNode, useState } from 'react';
import { post } from './api';
import { plain, when } from './words';

/** Loading, a problem, or the content. */
export function Loaded<T>({
  query,
  children,
}: {
  query: { data: T | undefined; error: Error | null; refetch: () => unknown };
  children: (data: T) => ReactNode;
}) {
  const { data, error } = query;
  return (
    <>
      {error && (
        <p role="alert" className="problem">
          {error.message}{' '}
          <button
            type="button"
            onClick={() => {
              query.refetch();
            }}
          >
            Try again
          </button>
        </p>
      )}
      {data !== undefined ? children(data) : !error && <p>Loading…</p>}
    </>
  );
}

/** Covered until clicked: nobody should meet a picture like this by accident. */
export function Photo({
  url,
  label,
  open = false,
}: {
  url: string;
  label: string;
  open?: boolean;
}) {
  const [shown, setShown] = useState(open);
  return (
    <button
      type="button"
      className={shown ? 'photo' : 'photo covered'}
      aria-label={shown ? `Cover ${label}` : `Show ${label}`}
      onClick={() => {
        setShown(!shown);
      }}
    >
      {shown ? <img src={url} alt={label} /> : 'Show photo'}
    </button>
  );
}

export interface Choice<A extends string> {
  action: A;
  label: string;
  /** What it does to the person. */
  effect: string;
  adminOnly?: boolean;
}

/** Every decision needs a reason, and asks once more before anything happens. */
export function Decide<A extends string>({
  choices,
  role,
  busy,
  error,
  onDecide,
}: {
  choices: Choice<A>[];
  role: StaffRole;
  busy: boolean;
  error: Error | null;
  onDecide: (decision: { action: A; note: string }) => void;
}) {
  const [action, setAction] = useState<A | null>(null);
  const [note, setNote] = useState('');
  const chosen = choices.find((choice) => choice.action === action);
  return (
    <form
      className="card"
      onSubmit={(event) => {
        event.preventDefault();
        if (action) onDecide({ action, note });
      }}
    >
      <h2>Decide</h2>
      <fieldset disabled={busy}>
        {choices.map((choice) => {
          const blocked = choice.adminOnly === true && role !== 'admin';
          return (
            <label key={choice.action} className="choice">
              <input
                type="radio"
                name="action"
                checked={action === choice.action}
                disabled={blocked}
                onChange={() => {
                  setAction(choice.action);
                }}
              />
              <span>
                <strong>{choice.label}</strong>
                <br />
                {choice.effect}
                {blocked && ' Only an admin can do this.'}
              </span>
            </label>
          );
        })}
        <label>
          Why? Only staff see this.
          <textarea
            value={note}
            maxLength={500}
            rows={3}
            onChange={(event) => {
              setNote(event.target.value);
            }}
          />
        </label>
        {error && (
          <p role="alert" className="problem">
            {error.message}
          </p>
        )}
        <button type="submit" className="main" disabled={!chosen || note.trim().length < 3}>
          {chosen ? `Confirm: ${chosen.label.toLowerCase()}` : 'Choose what to do'}
        </button>
      </fieldset>
    </form>
  );
}

export function AccountCard({ account }: { account: AdminAccount }) {
  const queryClient = useQueryClient();
  const takeDown = useMutation({
    mutationFn: (id: string) => post(`photos/${id}/decision`, { decision: 'reject' }),
    onSettled: () => queryClient.invalidateQueries(),
  });
  return (
    <section className="card">
      <h2>The account now</h2>
      <p>
        <strong>
          {account.displayName ?? 'No profile'}
          {account.age !== null && `, ${account.age}`}
        </strong>{' '}
        <span className="tag">{plain(account.status)}</span>
        {account.onHold && <span className="tag urgent">Hidden, waiting for a decision</span>}
        {account.verified && <span className="tag">Verified</span>}
      </p>
      <p>Joined {when(account.joinedAt)}</p>
      {account.bio && <p>{account.bio}</p>}
      <div className="photos">
        {account.photos.map(({ id, url, approved }, i) => (
          <div key={id}>
            <Photo url={url} label={`current photo ${i + 1}`} />
            {approved ? (
              <button
                type="button"
                aria-label={`Take down current photo ${i + 1}`}
                disabled={takeDown.isPending}
                onClick={() => {
                  if (confirm('Take this photo down? This cannot be undone.')) takeDown.mutate(id);
                }}
              >
                Take down
              </button>
            ) : (
              <small>Not shown to others</small>
            )}
          </div>
        ))}
      </div>
      {takeDown.error && (
        <p role="alert" className="problem">
          {takeDown.error.message}
        </p>
      )}
      <h3>What automatic checks noticed in 90 days</h3>
      {account.signals.length === 0 && <p>Nothing.</p>}
      <ul>
        {account.signals.map(({ kind, count, lastAt }) => (
          <li key={kind}>
            {plain(kind)}: {count} {count === 1 ? 'time' : 'times'}, last {when(lastAt)}
          </li>
        ))}
      </ul>
      <h3>History</h3>
      {account.history.length === 0 && <p>No decisions yet.</p>}
      <ul>
        {account.history.map((item) => (
          <li key={`${item.at} ${item.action}`}>
            <strong>{plain(item.action)}</strong> by {item.by ?? 'an automatic check'},{' '}
            {when(item.at)}
            <br />
            {item.note}
          </li>
        ))}
      </ul>
    </section>
  );
}
