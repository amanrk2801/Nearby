import { Inject, Injectable } from '@nestjs/common';
import {
  type AccountAction,
  type AdminAccount,
  ageOn,
  type Flagged,
  type PhotoQueue,
  type ReportDecision,
  type ReportDetail,
  type ReportReason,
  type ReportSummary,
  REPORTS_SHOWN,
  todayInIndia,
  type UserStatus,
} from '@nearby/contracts';
import { type SQL, sql } from 'drizzle-orm';
import { AppError } from '../../common/http/app-error.js';
import { DB, type Database } from '../../database/database.module.js';
import type { Transaction } from '../../database/pair-lock.js';
import { StorageService } from '../../storage/storage.service.js';
import type { Staff } from '../auth/staff-auth.service.js';
import { SAME_PICTURE_BITS } from '../media/photo-fingerprint.js';
import { photoKeys } from '../media/photo-keys.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import { type Evidence, URGENT_REASONS } from '../safety/reports.service.js';
import { AccountConsequences } from './account-consequences.js';

const SHOWN = REPORTS_SHOWN;
const urgent = sql.raw(URGENT_REASONS.map((reason) => `'${reason}'`).join(', '));
const iso = (text: string) => new Date(text).toISOString();
const isoOrNull = (text: string | null) => (text === null ? null : iso(text));

type ReportRow = {
  id: string;
  reported_id: string;
  reporter_id: string;
  reason: ReportReason;
  status: ReportSummary['status'];
  urgent: boolean;
  created_at: string;
  due_at: string | null;
  name: string | null;
  against: number;
  on_hold: boolean;
  details: string | null;
  evidence: Evidence;
};

/** What staff can see and decide. Everything they open or do is added to moderation_actions. */
@Injectable()
export class ModerationService {
  constructor(
    @Inject(DB) private readonly db: Database,
    private readonly storage: StorageService,
    private readonly notifications: NotificationsService,
    private readonly consequences: AccountConsequences,
  ) {}

  /**
   * Reports waiting for a decision. Those without a confirmed deadline come first, because nobody
   * knows yet how long they may wait, and among them the urgent ones. Somebody who sends very many
   * comes last, so that they cannot bury the rest.
   */
  async queue(skip = 0): Promise<{ items: ReportSummary[]; waiting: number }> {
    const open = sql`r.status IN ('open', 'in_review')`;
    const rows = await this.reports(
      sql`${open}
        ORDER BY coalesce((r.evidence->>'frequentReporter')::boolean, false),
                 r.due_at NULLS FIRST, urgent DESC, r.created_at, r.id
        LIMIT ${SHOWN} OFFSET ${skip}`,
    );
    const { rows: all } = await this.db.execute<{ n: number }>(sql`
      SELECT count(*)::int AS n FROM reports r WHERE ${open}`);
    return { items: rows.map(summary), waiting: all[0]?.n ?? 0 };
  }

  /** Opens a report with its evidence. Looking is itself recorded. */
  async open(staff: Staff, reportId: string): Promise<ReportDetail> {
    await this.db.transaction(async (tx) => {
      const { rows } = await tx.execute<{ reported_id: string }>(sql`
        UPDATE reports SET acknowledged_at = coalesce(acknowledged_at, now()),
          status = CASE WHEN status = 'open' THEN 'in_review' ELSE status END
        WHERE id = ${reportId} RETURNING reported_id`);
      if (!rows[0]) throw new AppError('NOT_FOUND', 'There is no such report');
      await this.record(tx, staff, rows[0].reported_id, 'view_evidence', 'opened', reportId);
    });
    const [row] = await this.reports(sql`r.id = ${reportId}`);
    if (!row) throw new AppError('NOT_FOUND', 'There is no such report');
    const { profile, photos, messages, frequentReporter } = row.evidence;
    return {
      ...summary(row),
      details: row.details,
      evidence: {
        ...profile,
        photos: await Promise.all(photos.map((key) => this.storage.viewLink('photos', key))),
        messages,
        frequentReporter,
      },
      account: await this.account(row.reported_id),
    };
  }

  /** Closes a report. The same moment decides what happens to the account. */
  async decide(staff: Staff, reportId: string, { action, note }: ReportDecision): Promise<void> {
    requireRole(staff, action);
    const report = await this.db.transaction(async (tx) => {
      const { rows } = await tx.execute<{ reported_id: string; reporter_id: string }>(sql`
        UPDATE reports SET status = ${action === 'dismiss' ? 'dismissed' : 'actioned'},
          resolved_at = now(), acknowledged_at = coalesce(acknowledged_at, now())
        WHERE id = ${reportId} AND status IN ('open', 'in_review')
        RETURNING reported_id, reporter_id`);
      const [decided] = rows;
      if (!decided) {
        throw new AppError(
          'CONFLICT',
          'Somebody already decided this report, or it does not exist',
        );
      }
      await this.record(tx, staff, decided.reported_id, action, note, reportId);
      return {
        ...decided,
        accounts: await this.consequences.apply(tx, decided.reported_id, action),
      };
    });
    for (const id of report.accounts) await this.consequences.follow(id, action);
    await this.notifications.add(report.reporter_id, 'report_handled');
  }

  async viewAccount(staff: Staff, userId: string): Promise<AdminAccount> {
    const account = await this.account(userId);
    await this.db.transaction((tx) =>
      this.record(tx, staff, userId, 'view_account', 'opened', null),
    );
    return account;
  }

  async act(staff: Staff, userId: string, { action, note }: AccountAction): Promise<void> {
    requireRole(staff, action);
    const accounts = await this.db.transaction(async (tx) => {
      const { rows } = await tx.execute(sql`
        SELECT 1 FROM users WHERE id = ${userId} AND status <> 'deleted' FOR UPDATE`);
      if (rows.length === 0) throw noAccount();
      await this.record(tx, staff, userId, action, note, null);
      return this.consequences.apply(tx, userId, action);
    });
    for (const id of accounts) await this.consequences.follow(id, action);
  }

  async photos(): Promise<PhotoQueue> {
    const waiting = sql`p.status = 'pending' AND p.processed_at IS NOT NULL`;
    const { rows } = await this.db.execute<{
      id: string;
      user_id: string;
      storage_key: string;
      name: string | null;
      birth_date: string | null;
      sent_at: string;
      copies: string[];
    }>(sql`
      SELECT p.id, p.user_id, p.storage_key, f.display_name AS name,
             u.birth_date::text AS birth_date, p.uploaded_at::text AS sent_at,
             ARRAY(SELECT DISTINCT o.user_id FROM user_photos o
                   WHERE o.user_id <> p.user_id AND o.fingerprint IS NOT NULL
                     AND bit_count((o.fingerprint # p.fingerprint)::bit(64)) <= ${SAME_PICTURE_BITS}
                   LIMIT 10)::text[] AS copies
      FROM user_photos p
      JOIN users u ON u.id = p.user_id
      LEFT JOIN user_profiles f ON f.user_id = p.user_id
      WHERE ${waiting} ORDER BY p.processed_at LIMIT 50`);
    const { rows: all } = await this.db.execute<{ n: number }>(sql`
      SELECT count(*)::int AS n FROM user_photos p WHERE ${waiting}`);
    return {
      items: await Promise.all(
        rows.map(async (row) => ({
          id: row.id,
          userId: row.user_id,
          url: await this.storage.viewLink('photos', photoKeys(row.storage_key).large),
          displayName: row.name,
          age: row.birth_date === null ? null : ageOn(row.birth_date, todayInIndia()),
          sentAt: iso(row.sent_at),
          alsoUsedBy: row.copies,
        })),
      ),
      waiting: all[0]?.n ?? 0,
    };
  }

  /** Accounts that automatic checks noticed in the last week, unless staff acted since. */
  async flagged(): Promise<Flagged> {
    const { rows } = await this.db.execute<{
      user_id: string;
      name: string | null;
      status: UserStatus;
      signals: string[];
      last_at: string;
    }>(sql`
      SELECT s.user_id, p.display_name AS name, u.status,
             array_agg(DISTINCT s.kind) AS signals, max(s.created_at)::text AS last_at
      FROM risk_signals s JOIN users u ON u.id = s.user_id
      LEFT JOIN user_profiles p ON p.user_id = s.user_id
      WHERE s.created_at > now() - interval '7 days' AND u.status IN ('onboarding', 'active')
        AND NOT EXISTS (SELECT 1 FROM moderation_actions a WHERE a.subject_id = s.user_id
                        AND a.created_at > s.created_at AND a.action IN ('warn', 'release'))
      GROUP BY s.user_id, p.display_name, u.status
      HAVING count(*) >= 3 OR bool_or(s.kind IN
        ('scanning', 'edge_crossing', 'following', 'duplicate_photo', 'risky_messages',
         'repeated_message'))
      ORDER BY max(s.created_at) DESC LIMIT ${SHOWN}`);
    return {
      items: rows.map((row) => ({
        userId: row.user_id,
        displayName: row.name,
        status: row.status,
        signals: row.signals,
        lastAt: iso(row.last_at),
      })),
    };
  }

  private async account(userId: string): Promise<AdminAccount> {
    const [{ rows: users }, { rows: photos }, { rows: history }, { rows: signals }] =
      await Promise.all([
        this.db.execute<{
          id: string;
          status: UserStatus;
          on_hold: boolean;
          name: string | null;
          birth_date: string | null;
          bio: string | null;
          verified: boolean;
          created_at: string;
        }>(sql`
          SELECT u.id, u.status, u.review_hold_at IS NOT NULL AS on_hold, p.display_name AS name,
                 u.birth_date::text AS birth_date, p.bio, p.verified_at IS NOT NULL AS verified,
                 u.created_at::text AS created_at
          FROM users u LEFT JOIN user_profiles p ON p.user_id = u.id WHERE u.id = ${userId}`),
        this.db.execute<{ id: string; key: string; status: string }>(sql`
          SELECT id, storage_key AS key, status FROM user_photos
          WHERE user_id = ${userId} AND processed_at IS NOT NULL ORDER BY position`),
        this.db.execute<{ action: string; note: string; by: string | null; at: string }>(sql`
          SELECT a.action, a.reason AS note, s.email AS by, a.created_at::text AS at
          FROM moderation_actions a LEFT JOIN staff_users s ON s.id = a.staff_id
          WHERE a.subject_id = ${userId} AND a.action NOT IN ('view_evidence', 'view_account')
          ORDER BY a.created_at DESC LIMIT ${SHOWN}`),
        this.db.execute<{ kind: string; count: number; last_at: string }>(sql`
          SELECT kind, count(*)::int AS count, max(created_at)::text AS last_at
          FROM risk_signals WHERE user_id = ${userId} GROUP BY kind ORDER BY max(created_at) DESC`),
      ]);
    const [user] = users;
    if (!user) throw noAccount();
    return {
      id: user.id,
      status: user.status,
      onHold: user.on_hold,
      displayName: user.name,
      age: user.birth_date === null ? null : ageOn(user.birth_date, todayInIndia()),
      bio: user.bio,
      verified: user.verified,
      joinedAt: iso(user.created_at),
      photos: await Promise.all(
        photos.map(async ({ id, key, status }) => ({
          id,
          url: await this.storage.viewLink('photos', photoKeys(key).large),
          approved: status === 'approved',
        })),
      ),
      history: history.map((item) => ({ ...item, at: iso(item.at) })),
      signals: signals.map((s) => ({ kind: s.kind, count: s.count, lastAt: iso(s.last_at) })),
    };
  }

  private async reports(filter: SQL): Promise<ReportRow[]> {
    const { rows } = await this.db.execute<ReportRow>(sql`
      SELECT r.id, r.reported_id, r.reporter_id, r.reason, r.status, r.details, r.evidence,
             r.reason IN (${urgent}) AS urgent, r.created_at::text AS created_at,
             r.due_at::text AS due_at, p.display_name AS name,
             (SELECT count(*)::int FROM reports o WHERE o.reported_id = r.reported_id) AS against,
             u.review_hold_at IS NOT NULL AS on_hold
      FROM reports r JOIN users u ON u.id = r.reported_id
      LEFT JOIN user_profiles p ON p.user_id = r.reported_id
      WHERE ${filter}`);
    return rows;
  }

  private async record(
    tx: Transaction,
    staff: Staff,
    subjectId: string,
    action: string,
    note: string,
    reportId: string | null,
  ): Promise<void> {
    await tx.execute(sql`
      INSERT INTO moderation_actions (staff_id, subject_id, report_id, action, reason)
      VALUES (${staff.id}, ${subjectId}, ${reportId}, ${action}, ${note})`);
  }
}

const noAccount = () => new AppError('NOT_FOUND', 'There is no such account');

/** Closing an account for good, or opening one again, takes an admin. */
function requireRole(staff: Staff, action: string): void {
  if (staff.role !== 'admin' && (action === 'ban' || action === 'unsuspend')) {
    throw new AppError('FORBIDDEN', 'Only an admin can do this');
  }
}

const summary = (row: ReportRow): ReportSummary => ({
  id: row.id,
  reason: row.reason,
  status: row.status,
  urgent: row.urgent,
  createdAt: iso(row.created_at),
  dueAt: isoOrNull(row.due_at),
  reportedName: row.name,
  reportsAgainst: row.against,
  onHold: row.on_hold,
});
