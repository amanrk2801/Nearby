-- Runs after discovery/seed.sql. Gives the people with a live session photos, interests and chats.
INSERT INTO consents(user_id,purpose,notice_version)
 SELECT user_id,p,'load' FROM bench_ids CROSS JOIN unnest(ARRAY['core_service','location_discovery']) p;
INSERT INTO user_photos(user_id,storage_key,position,status,uploaded_at,processed_at)
 SELECT user_id,gen_random_uuid()::text,p,'approved',now(),now() FROM bench_ids CROSS JOIN generate_series(0,3) p;
INSERT INTO user_interests(user_id,interest_id)
 SELECT user_id,i.id FROM bench_ids b CROSS JOIN LATERAL (SELECT id FROM interests ORDER BY hashtextextended(b.user_id::text,id) LIMIT 5) i;
-- Chats of the 3,000 people who make requests, 40 messages each.
CREATE TEMP TABLE caller AS SELECT user_id FROM bench_ids WHERE n<=3000;
CREATE TEMP TABLE chat AS SELECT m.id match_id,gen_random_uuid() id,user_a,user_b FROM matches m
 WHERE user_a IN (SELECT user_id FROM caller) OR user_b IN (SELECT user_id FROM caller);
INSERT INTO conversations(id,match_id,last_seq,last_message_at) SELECT id,match_id,40,now() FROM chat;
INSERT INTO conversation_members(conversation_id,user_id) SELECT id,unnest(ARRAY[user_a,user_b]) FROM chat;
INSERT INTO messages(conversation_id,seq,sender_id,client_message_id,body)
 SELECT id,g,CASE WHEN g%2=0 THEN user_a ELSE user_b END,gen_random_uuid(),'An ordinary message of ordinary length '||g FROM chat CROSS JOIN generate_series(1,40) g;
