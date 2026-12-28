import {
  type ReportDecision,
  reportDetailSchema,
  REPORTS_SHOWN,
  reportQueueSchema,
  type StaffRole,
} from '@nearby/contracts';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { get, post } from './api';
import { AccountCard, type Choice, Decide, Loaded, Photo } from './parts';
import { due, plain, REASON, when } from './words';

export function Reports() {
  const [skip, setSkip] = useState(0);
  const query = useQuery({
    queryKey: ['reports', skip],
    queryFn: () => get(`reports?skip=${skip}`, reportQueueSchema),
    refetchInterval: 30_000,
  });
  return (
    <>
      <h1>Reports</h1>
      <Loaded query={query}>
        {({ items, waiting }) =>
          waiting === 0 ? (
            <p>Nothing is waiting.</p>
          ) : (
            <>
              <p>{waiting} waiting. Most pressing first.</p>
              <table>
                <thead>
                  <tr>
                    <th>Reason</th>
                    <th>About</th>
                    <th>Reports about them</th>
                    <th>Sent</th>
                    <th>Time</th>
                  </tr>
                </thead>
                <tbody>
                  {items.map((report) => {
                    const { text, late } = due(report.dueAt);
                    return (
                      <tr key={report.id}>
                        <td>
                          <a href={`#/reports/${report.id}`}>{REASON[report.reason]}</a>
                          {report.urgent && <span className="tag urgent">Urgent</span>}
                          {report.onHold && <span className="tag">Hidden</span>}
                          {report.status === 'in_review' && <span className="tag">Opened</span>}
                        </td>
                        <td>{report.reportedName ?? 'Erased account'}</td>
                        <td>{report.reportsAgainst}</td>
                        <td>{when(report.createdAt)}</td>
                        <td className={late ? 'late' : undefined}>{text}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              <p className="buttons">
                {skip > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      setSkip(Math.max(0, skip - REPORTS_SHOWN));
                    }}
                  >
                    Earlier in the list
                  </button>
                )}
                {skip + items.length < waiting && items.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      setSkip(skip + REPORTS_SHOWN);
                    }}
                  >
                    Further down the list
                  </button>
                )}
              </p>
            </>
          )
        }
      </Loaded>
    </>
  );
}

const CHOICES: Choice<ReportDecision['action']>[] = [
  { action: 'dismiss', label: 'Dismiss', effect: 'Nothing happens to them. A hold ends.' },
  { action: 'warn', label: 'Warn', effect: 'They get a warning and can go on.' },
  { action: 'suspend', label: 'Suspend', effect: 'They are hidden and cannot use Nearby.' },
  {
    action: 'ban',
    label: 'Ban',
    effect: 'As suspend, for good. The number cannot be used again.',
    adminOnly: true,
  },
];

export function Report({ id, role }: { id: string; role: StaffRole }) {
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: ['report', id],
    queryFn: () => get(`reports/${id}`, reportDetailSchema),
    // Each opening is recorded, so only when a person asks for it.
    staleTime: Infinity,
    refetchOnWindowFocus: false,
  });
  const decide = useMutation({
    mutationFn: (decision: ReportDecision) => post(`reports/${id}/decision`, decision),
    onSuccess: async () => {
      queryClient.removeQueries({ queryKey: ['report', id] });
      await queryClient.invalidateQueries({ queryKey: ['reports'] });
      location.hash = '#/reports';
    },
  });
  return (
    <>
      <p>
        <a href="#/reports">← All reports</a>
      </p>
      <Loaded query={query}>
        {(report) => {
          const { evidence } = report;
          const { text, late } = due(report.dueAt);
          const decided = report.status === 'actioned' || report.status === 'dismissed';
          return (
            <>
              <h1>
                {REASON[report.reason]}
                {report.urgent && <span className="tag urgent">Urgent</span>}
              </h1>
              <p>
                Sent {when(report.createdAt)}.{' '}
                {decided ? (
                  `Decided: ${plain(report.status)}`
                ) : (
                  <span className={late ? 'late' : undefined}>{text}</span>
                )}
                {evidence.frequentReporter && (
                  <span className="tag">Sent by somebody who reports often</span>
                )}
              </p>
              <div className="columns">
                <section className="card">
                  <h2>What was reported</h2>
                  {report.details ? (
                    <blockquote>{report.details}</blockquote>
                  ) : (
                    <p>No explanation was written.</p>
                  )}
                  <h3>Their profile at that moment</h3>
                  <p>
                    <strong>{evidence.displayName}</strong>, {plain(evidence.gender).toLowerCase()}
                    {evidence.occupation && `, ${evidence.occupation}`}
                  </p>
                  {evidence.bio && <p>{evidence.bio}</p>}
                  <div className="photos">
                    {evidence.photos.map((url, i) => (
                      <Photo key={url} url={url} label={`reported photo ${i + 1}`} />
                    ))}
                  </div>
                  <h3>Their last messages</h3>
                  {evidence.messages.length === 0 && <p>They had not written to each other.</p>}
                  <ol className="messages">
                    {evidence.messages.map((message) => (
                      <li key={message.seq} className={message.fromReporter ? undefined : 'theirs'}>
                        <small>
                          {message.fromReporter ? 'Reporter' : evidence.displayName},{' '}
                          {when(message.sentAt)}
                        </small>
                        <br />
                        {message.body}
                      </li>
                    ))}
                  </ol>
                </section>
                <div>
                  <AccountCard account={report.account} />
                  <p>
                    <a href={`#/accounts/${report.account.id}`}>Open the account</a>
                  </p>
                  {!decided && (
                    <Decide
                      choices={CHOICES}
                      role={role}
                      busy={decide.isPending}
                      error={decide.error}
                      onDecide={decide.mutate}
                    />
                  )}
                </div>
              </div>
            </>
          );
        }}
      </Loaded>
    </>
  );
}
