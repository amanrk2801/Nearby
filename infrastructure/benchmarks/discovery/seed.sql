-- Synthetic data for the discovery benchmark. Never load this outside a throwaway database.
SELECT setseed(0.42);
INSERT INTO users(phone_e164,phone_hmac,birth_date,status)
 SELECT '+9190'||lpad(g::text,8,'0'), int4send(g), date '2008-01-01'-(random()*6500)::int,'active' FROM generate_series(1,100000) g;
CREATE TEMP TABLE u AS SELECT id, row_number() OVER () n FROM users;
INSERT INTO user_profiles(user_id,display_name,gender,verified_at) SELECT id,'Seed user',(CASE WHEN random()<.35 THEN 'woman' WHEN random()<.97 THEN 'man' ELSE 'nonbinary' END)::gender, CASE WHEN random()<.5 THEN now() END FROM u;
INSERT INTO user_preferences(user_id,intents,interested_in,age_max) SELECT id,'{friendship}',CASE WHEN random()<.4 THEN '{woman,man,nonbinary}'::gender[] WHEN random()<.6 THEN '{woman}' ELSE '{man}' END,30 FROM u;
-- 10,000 live sessions: 60% in 6 hotspots (sd ~700 m), the rest spread over the city; snapped to ~250 m cells
WITH h(i,la,lo) AS (VALUES (0,18.5362,73.8940),(1,18.5236,73.8410),(2,18.5679,73.9143),(3,18.5590,73.7868),(4,18.5089,73.9260),(5,18.5074,73.8077)),
 p AS (SELECT id,n,CASE WHEN random()<.6 THEN 1 END hot,sqrt(-2*ln(1-random()))*.0063 r,random()*2*pi() a,random() x,random() y FROM u WHERE n<=10000),
 q AS (SELECT id,CASE WHEN hot=1 THEN la+r*sin(a) ELSE 18.44+x*.18 END la,CASE WHEN hot=1 THEN lo+r*cos(a) ELSE 73.74+y*.24 END lo FROM p JOIN h ON h.i=n%6),
 s AS (SELECT id,(floor(la/.00224832)+.5)*.00224832 la,lo FROM q)
INSERT INTO active_sessions(user_id,cell_center,radius_m,intents,expires_at)
 SELECT id,ST_SetSRID(ST_MakePoint((floor(lo/(.00224832/cos(radians(la))))+.5)*(.00224832/cos(radians(la))),la),4326)::geography,(ARRAY[250,500,1000,1000,1000])[1+floor(random()*5)::int],
 (ARRAY['{dating}','{friendship}','{conversation}','{dating,friendship}','{friendship,conversation}'])[1+floor(random()*5)::int]::intent[],now()+interval '2 hours' FROM s;
INSERT INTO swipes(swiper_id,target_id,direction) SELECT a.id,b.id,(CASE WHEN random()<.3 THEN 'like' ELSE 'pass' END)::swipe_direction
 FROM generate_series(1,600000) g CROSS JOIN LATERAL (SELECT 1+floor(random()*10000)::int x,1+floor(random()*10000)::int y OFFSET g*0) r JOIN u a ON a.n=r.x JOIN u b ON b.n=r.y WHERE r.x<>r.y ON CONFLICT DO NOTHING;
INSERT INTO blocks SELECT a.id,b.id FROM generate_series(1,20000) g CROSS JOIN LATERAL (SELECT 1+floor(random()*10000)::int x,1+floor(random()*10000)::int y OFFSET g*0) r JOIN u a ON a.n=r.x JOIN u b ON b.n=r.y WHERE r.x<>r.y ON CONFLICT DO NOTHING;
-- Every mutual like becomes a match, plus 200,000 older matches that discovery must exclude or skip.
INSERT INTO matches(user_a,user_b,shared_intents) SELECT s.swiper_id,s.target_id,'{friendship}' FROM swipes s JOIN swipes t ON t.swiper_id=s.target_id AND t.target_id=s.swiper_id
 WHERE s.direction='like' AND t.direction='like' AND s.swiper_id<s.target_id ON CONFLICT DO NOTHING;
INSERT INTO matches(user_a,user_b,shared_intents) SELECT LEAST(a.id,b.id),GREATEST(a.id,b.id),'{friendship}'
 FROM generate_series(1,200000) g CROSS JOIN LATERAL (SELECT 1+floor(random()*100000)::int x,1+floor(random()*100000)::int y OFFSET g*0) r JOIN u a ON a.n=r.x JOIN u b ON b.n=r.y WHERE r.x<>r.y ON CONFLICT DO NOTHING;
CREATE TABLE bench_ids AS SELECT row_number() OVER ()::int n,user_id FROM active_sessions;
ALTER TABLE bench_ids ADD PRIMARY KEY(n);
