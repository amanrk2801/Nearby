import { cleanup, configure, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { App } from './app';
import { due } from './words';

configure({ asyncUtilTimeout: 10_000 });

const ID = '0198c5a0-0000-7000-8000-000000000001';
const AT = '2026-01-01T10:00:00.000Z';
const summary = {
  id: ID,
  reason: 'threat_or_violence',
  status: 'open',
  urgent: true,
  createdAt: AT,
  dueAt: null,
  reportedName: 'Ravi',
  reportsAgainst: 2,
  onHold: true,
};
const account = {
  id: ID,
  status: 'active',
  onHold: true,
  displayName: 'Ravi',
  age: 29,
  bio: null,
  verified: false,
  joinedAt: AT,
  photos: [{ id: ID, url: 'https://photos.test/3.jpg', approved: true }],
  history: [],
  signals: [{ kind: 'duplicate_photo', count: 1, lastAt: AT }],
};
let role: string;
let sent: { path: string; body: unknown }[];
let valid: boolean;

beforeEach(() => {
  [role, sent, valid] = ['moderator', [], true];
  sessionStorage.clear();
  location.hash = '';
  const answers: Record<string, () => unknown> = {
    me: () => ({ email: 'staff@nearby.test', role }),
    'reports?skip=0': () => ({ items: sent.length ? [] : [summary], waiting: sent.length ? 0 : 1 }),
    [`reports/${ID}`]: () => ({
      ...summary,
      details: 'He threatened me',
      account,
      evidence: {
        displayName: 'Ravi',
        gender: 'man',
        bio: null,
        occupation: null,
        photos: ['https://photos.test/1.jpg'],
        messages: [{ seq: 1, fromReporter: false, body: 'I will find you', sentAt: AT }],
        frequentReporter: false,
      },
    }),
    photos: () => ({
      items: [
        {
          id: ID,
          userId: ID,
          url: 'https://photos.test/2.jpg',
          displayName: 'Ravi',
          age: 29,
          sentAt: AT,
          alsoUsedBy: ['0198c5a0-0000-7000-8000-000000000002'],
        },
      ],
      waiting: 1,
    }),
    [`accounts/${ID}`]: () => account,
  };
  vi.stubGlobal('fetch', (url: string, init: RequestInit) => {
    const path = url.replace('/v1/admin/', '');
    if (!valid) {
      const error = { code: 'UNAUTHENTICATED', message: 'Sign in', requestId: 'r' };
      return Promise.resolve(Response.json({ error }, { status: 401 }));
    }
    if (init.method === 'POST') {
      sent.push({ path, body: JSON.parse(init.body as string) });
      return Promise.resolve(new Response(null, { status: 204 }));
    }
    return Promise.resolve(Response.json(answers[path]?.()));
  });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const user = userEvent.setup();
async function signIn(hash = '') {
  location.hash = hash;
  render(<App />);
  await user.type(screen.getByLabelText('Staff token'), 'token');
  await user.click(screen.getByRole('button', { name: 'Sign in' }));
}

it('shows a report with its evidence, and needs a reason to decide', async () => {
  await signIn();
  await user.click(await screen.findByRole('link', { name: 'Threat or violence' }));
  expect(await screen.findByText('He threatened me')).toBeTruthy();
  expect(screen.getByText(/I will find you/)).toBeTruthy();
  expect(screen.getByText(/Duplicate photo: 1 time/)).toBeTruthy();
  // Pictures stay covered until asked for.
  expect(document.querySelector('img')).toBeNull();
  await user.click(screen.getByRole('button', { name: 'Show reported photo 1' }));
  expect(document.querySelector('img')?.src).toBe('https://photos.test/1.jpg');

  await user.click(screen.getByRole('radio', { name: /^Suspend/ }));
  const confirm = screen.getByRole<HTMLButtonElement>('button', { name: 'Confirm: suspend' });
  expect(confirm.disabled).toBe(true);
  await user.type(screen.getByLabelText(/^Why/), 'A clear threat');
  await user.click(confirm);
  expect(await screen.findByText('Nothing is waiting.')).toBeTruthy();
  expect(sent).toEqual([
    { path: `reports/${ID}/decision`, body: { action: 'suspend', note: 'A clear threat' } },
  ]);
});

it.each([
  ['moderator', true],
  ['admin', false],
])('as %s, banning is disabled: %s', async (who, disabled) => {
  role = who;
  await signIn(`#/accounts/${ID}`);
  const ban = await screen.findByRole<HTMLInputElement>('radio', { name: /^Ban/ });
  expect(ban.disabled).toBe(disabled);
  expect(screen.getByRole('radio', { name: /^End the hold/ })).toBeTruthy();
});

it('takes down an approved photo, after asking', async () => {
  const ask = vi.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValueOnce(true);
  await signIn(`#/accounts/${ID}`);
  const button = await screen.findByRole('button', { name: 'Take down current photo 1' });
  await user.click(button);
  expect(sent).toEqual([]);
  await user.click(button);
  await waitFor(() => {
    expect(sent).toEqual([{ path: `photos/${ID}/decision`, body: { decision: 'reject' } }]);
  });
  expect(ask).toHaveBeenCalledTimes(2);
});

it('points out copied photos, and sends the decision', async () => {
  await signIn('#/photos');
  expect(await screen.findByText(/Looks the same as/)).toBeTruthy();
  await user.click(screen.getByRole('button', { name: 'Reject the photo of Ravi' }));
  await waitFor(() => {
    expect(sent).toEqual([{ path: `photos/${ID}/decision`, body: { decision: 'reject' } }]);
  });
});

it('signs out when the token is not accepted', async () => {
  valid = false;
  await signIn();
  expect(await screen.findByText(/not valid/)).toBeTruthy();
  expect(sessionStorage.length).toBe(0);
});

it.each([
  [null, 'No deadline set', false],
  ['2026-01-01T10:30:00.000Z', '30 min left', false],
  ['2026-01-01T07:00:00.000Z', '3 h late', true],
])('describes the deadline %s', (at, text, late) => {
  expect(due(at, Date.parse(AT))).toEqual({ text, late });
});
