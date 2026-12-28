import {
  type AccountAction,
  type AdminAccount,
  adminAccountSchema,
  flaggedSchema,
  type StaffRole,
} from '@nearby/contracts';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { get, post } from './api';
import { AccountCard, type Choice, Decide, Loaded } from './parts';
import { plain, when } from './words';

export function Flagged() {
  const query = useQuery({
    queryKey: ['flagged'],
    queryFn: () => get('accounts/flagged', flaggedSchema),
  });
  return (
    <>
      <h1>Flagged accounts</h1>
      <p>Automatic checks noticed something. That is a reason to look, never proof.</p>
      <Loaded query={query}>
        {({ items }) =>
          items.length === 0 ? (
            <p>Nothing to look at.</p>
          ) : (
            <table>
              <thead>
                <tr>
                  <th>Who</th>
                  <th>Noticed</th>
                  <th>Last</th>
                </tr>
              </thead>
              <tbody>
                {items.map((item) => (
                  <tr key={item.userId}>
                    <td>
                      <a href={`#/accounts/${item.userId}`}>{item.displayName ?? 'No profile'}</a>
                      <span className="tag">{plain(item.status)}</span>
                    </td>
                    <td>{item.signals.map(plain).join(', ')}</td>
                    <td>{when(item.lastAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )
        }
      </Loaded>
    </>
  );
}

function choicesFor({ status, onHold }: AdminAccount): Choice<AccountAction['action']>[] {
  if (status === 'suspended') {
    return [
      {
        action: 'unsuspend',
        label: 'End the suspension',
        effect: 'They can use Nearby again.',
        adminOnly: true,
      },
      BAN,
    ];
  }
  if (status !== 'active' && status !== 'onboarding') return [];
  return [
    ...(onHold
      ? [
          {
            action: 'release' as const,
            label: 'End the hold',
            effect: 'They are shown again, with nothing held against them.',
          },
        ]
      : []),
    { action: 'warn', label: 'Warn', effect: 'They get a warning and can go on.' },
    { action: 'suspend', label: 'Suspend', effect: 'They are hidden and cannot use Nearby.' },
    BAN,
  ];
}
const BAN: Choice<'ban'> = {
  action: 'ban',
  label: 'Ban',
  effect: 'As suspend, for good. The number cannot be used again.',
  adminOnly: true,
};

export function Account({ id, role }: { id: string; role: StaffRole }) {
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: ['account', id],
    queryFn: () => get(`accounts/${id}`, adminAccountSchema),
    // Each opening is recorded, so only when a person asks for it.
    staleTime: Infinity,
    refetchOnWindowFocus: false,
  });
  const act = useMutation({
    mutationFn: (action: AccountAction) => post(`accounts/${id}/actions`, action),
    onSuccess: () => queryClient.invalidateQueries(),
  });
  return (
    <Loaded query={query}>
      {(account) => {
        const choices = choicesFor(account);
        return (
          <>
            <h1>{account.displayName ?? 'Account'}</h1>
            <div className="columns">
              <AccountCard account={account} />
              {choices.length > 0 && (
                <Decide
                  // Empty again after a decision.
                  key={account.history.length}
                  choices={choices}
                  role={role}
                  busy={act.isPending}
                  error={act.error}
                  onDecide={act.mutate}
                />
              )}
            </div>
          </>
        );
      }}
    </Loaded>
  );
}
