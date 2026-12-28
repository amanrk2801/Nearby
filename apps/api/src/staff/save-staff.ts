import { staffRoleSchema } from '@nearby/contracts';
import { Pool } from 'pg';
import { z } from 'zod';

/** Adds a staff member or changes their role. Needs the schema owner: the API cannot do this. */
export async function saveStaff(ownerUrl: string, email: string, role: string): Promise<string> {
  const input = z
    .object({ email: z.email().toLowerCase(), role: staffRoleSchema })
    .parse({ email, role });
  const pool = new Pool({ connectionString: ownerUrl, max: 1 });
  try {
    const { rows } = await pool.query<{ id: string }>(
      `INSERT INTO staff_users (email, role) VALUES ($1, $2)
       ON CONFLICT (email) DO UPDATE SET role = excluded.role, is_active = true RETURNING id`,
      [input.email, input.role],
    );
    const [staff] = rows;
    if (!staff) throw new Error('The staff member was not saved');
    return staff.id;
  } finally {
    await pool.end();
  }
}
