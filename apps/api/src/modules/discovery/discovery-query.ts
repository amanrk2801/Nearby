/**
 * Finds people for one viewer. $1 = viewer, $2 = people to leave out, $3 = shuffle seed.
 * infrastructure/benchmarks/discovery/query.sql is this same text, and a test keeps them equal.
 */
export const DISCOVERY_QUERY = `
WITH me AS MATERIALIZED (
  SELECT s.user_id, s.cell_center, s.radius_m, s.intents, p.gender, p.verified_at,
         pr.interested_in, pr.age_min, pr.age_max, pr.visible_to_verified_only,
         date_part('year', age((now() AT TIME ZONE 'Asia/Kolkata')::date, u.birth_date)) AS my_age
  FROM active_sessions s
  JOIN users u ON u.id = s.user_id AND u.status = 'active'
  JOIN user_profiles p ON p.user_id = s.user_id
  JOIN user_preferences pr ON pr.user_id = s.user_id
  WHERE s.user_id = $1 AND s.expires_at > now()
)
SELECT c.user_id,
       ARRAY(SELECT unnest(c.intents) INTERSECT SELECT unnest(me.intents))::text[] AS shared_intents,
       CASE WHEN d.m <= 250 THEN 0 WHEN d.m <= 500 THEN 1 ELSE 2 END AS distance_band
FROM me
JOIN active_sessions c ON ST_DWithin(c.cell_center, me.cell_center, me.radius_m + 1)
CROSS JOIN LATERAL (SELECT ST_Distance(c.cell_center, me.cell_center) AS m) d
JOIN users u             ON u.id = c.user_id AND u.status = 'active'
JOIN user_profiles p     ON p.user_id = c.user_id
JOIN user_preferences pr ON pr.user_id = c.user_id
WHERE c.user_id <> me.user_id
  AND d.m <= c.radius_m + 1
  AND c.expires_at > now()
  AND c.intents && me.intents
  AND p.gender = ANY (me.interested_in)  AND me.gender = ANY (pr.interested_in)
  AND date_part('year', age((now() AT TIME ZONE 'Asia/Kolkata')::date, u.birth_date)) BETWEEN me.age_min AND me.age_max
  AND me.my_age BETWEEN pr.age_min AND pr.age_max
  AND (NOT pr.visible_to_verified_only OR me.verified_at IS NOT NULL)
  AND (NOT me.visible_to_verified_only OR p.verified_at IS NOT NULL)
  AND NOT EXISTS (SELECT 1 FROM blocks b WHERE (b.blocker_id = me.user_id AND b.blocked_id = c.user_id)
                                           OR (b.blocker_id = c.user_id AND b.blocked_id = me.user_id))
  AND NOT EXISTS (SELECT 1 FROM swipes s WHERE s.swiper_id = me.user_id AND s.target_id = c.user_id)
  AND NOT EXISTS (SELECT 1 FROM matches m WHERE m.user_a = LEAST(me.user_id, c.user_id)
                                            AND m.user_b = GREATEST(me.user_id, c.user_id))
  AND c.user_id <> ALL ($2::uuid[])
ORDER BY distance_band, hashtextextended(c.user_id::text, $3)
LIMIT 20
`;
