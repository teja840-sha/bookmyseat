-- Fictional catalogue for product review and seat-map browsing.
-- Every record is marked preview_only and the booking API refuses holds for it.
-- Never present these rows as organizer-authorized tickets or commercial inventory.
INSERT OR IGNORE INTO partner_channels(id,name,status) VALUES('bookmyseat','BookMySeat','active');
INSERT OR IGNORE INTO organizers(id,name,status) VALUES('bookmyseat-originals','BookMySeat Originals','active');

WITH catalog(id,slug,title,description,category,venue_name,city,starts_at,ends_at) AS (
VALUES
  ('seed-bengaluru-1', 'bengaluru-pulse-at-the-palace', 'Pulse at the Palace', 'A live set built for a big room: warm lights, a full band and a late finish.', 'Live music', 'Palace Quarter Hall', 'Bengaluru', unixepoch('2027-01-16 13:30:00'), unixepoch('2027-01-16 17:00:00')),
  ('seed-bengaluru-2', 'bengaluru-the-laugh-track', 'The Laugh Track', 'A sharp, fast-moving stand-up night with a rotating line-up.', 'Comedy', 'Indiranagar Laugh Room', 'Bengaluru', unixepoch('2027-01-30 14:00:00'), unixepoch('2027-01-30 17:00:00')),
  ('seed-bengaluru-3', 'bengaluru-studio-560', 'Studio 560', 'A widescreen score and live ensemble bring a cult favourite back to the room.', 'Cinema', 'Southside Screen Hall', 'Bengaluru', unixepoch('2027-02-13 13:30:00'), unixepoch('2027-02-13 17:00:00')),
  ('seed-bengaluru-4', 'bengaluru-orchestra-in-the-open', 'Orchestra in the Open', 'A close-up evening of strings, percussion and new Indian compositions.', 'Classical', 'Svara Music Room', 'Bengaluru', unixepoch('2027-02-27 13:30:00'), unixepoch('2027-02-27 17:00:00')),
  ('seed-bengaluru-5', 'bengaluru-good-evening-bengaluru', 'Good Evening, Bengaluru', 'A funny, tender new play about the city and the people who stay up in it.', 'Theatre', 'Whitefield Playhouse', 'Bengaluru', unixepoch('2027-03-13 13:30:00'), unixepoch('2027-03-13 17:00:00')),
  ('seed-chennai-6', 'chennai-marina-sessions', 'Marina Sessions', 'Independent artists, a live house band and one long Saturday night.', 'Live music', 'Marina Pavilion', 'Chennai', unixepoch('2027-01-17 13:30:00'), unixepoch('2027-01-17 17:00:00')),
  ('seed-chennai-7', 'chennai-second-act-chennai', 'Second Act Chennai', 'A new wave of Chennai comics takes the stage for one shared set.', 'Comedy', 'Egmore Comedy Room', 'Chennai', unixepoch('2027-01-31 14:00:00'), unixepoch('2027-01-31 17:00:00')),
  ('seed-chennai-8', 'chennai-blue-tide-cinema', 'Blue Tide Cinema', 'A film score performed live around a large-format screening.', 'Cinema', 'Velachery Screen House', 'Chennai', unixepoch('2027-02-14 13:30:00'), unixepoch('2027-02-14 17:00:00')),
  ('seed-chennai-9', 'chennai-raga-under-the-stars', 'Raga Under the Stars', 'An intimate concert pairing Carnatic traditions with a young ensemble.', 'Classical', 'Mylapore Music Room', 'Chennai', unixepoch('2027-02-28 13:30:00'), unixepoch('2027-02-28 17:00:00')),
  ('seed-chennai-10', 'chennai-the-madras-revue', 'The Madras Revue', 'Music, movement and stories from a city that never stands still.', 'Theatre', 'Coastline Amphitheatre', 'Chennai', unixepoch('2027-03-14 13:30:00'), unixepoch('2027-03-14 17:00:00')),
  ('seed-delhi-ncr-11', 'delhi-ncr-capital-frequency', 'Capital Frequency', 'A city-sized live show with a stacked bill and late-night energy.', 'Live music', 'Capital Open Grounds', 'Delhi NCR', unixepoch('2027-01-23 13:30:00'), unixepoch('2027-01-23 17:00:00')),
  ('seed-delhi-ncr-12', 'delhi-ncr-punchline-on-24', 'Punchline on 24', 'Five comics, one mic and a room that rewards the sharpest line.', 'Comedy', 'Safdarjung Laugh Room', 'Delhi NCR', unixepoch('2027-02-06 14:00:00'), unixepoch('2027-02-06 17:00:00')),
  ('seed-delhi-ncr-13', 'delhi-ncr-new-delhi-after-dark', 'New Delhi: After Dark', 'A live score transforms a Delhi-set classic for one night.', 'Cinema', 'Lodhi Arts Hall', 'Delhi NCR', unixepoch('2027-02-20 13:30:00'), unixepoch('2027-02-20 17:00:00')),
  ('seed-delhi-ncr-14', 'delhi-ncr-strings-at-the-garden', 'Strings at the Garden', 'A chamber orchestra plays modern Indian works in an intimate setting.', 'Classical', 'Central Chamber Hall', 'Delhi NCR', unixepoch('2027-03-06 13:30:00'), unixepoch('2027-03-06 17:00:00')),
  ('seed-delhi-ncr-15', 'delhi-ncr-the-third-bell', 'The Third Bell', 'A new ensemble piece about ambition, friendship and the city between them.', 'Theatre', 'Mandi House Playhouse', 'Delhi NCR', unixepoch('2027-03-20 13:30:00'), unixepoch('2027-03-20 17:00:00')),
  ('seed-hyderabad-16', 'hyderabad-deccan-electric', 'Deccan Electric', 'Big guitars, local openers and a production made for the open air.', 'Live music', 'Deccan Field', 'Hyderabad', unixepoch('2027-01-24 13:30:00'), unixepoch('2027-01-24 17:00:00')),
  ('seed-hyderabad-17', 'hyderabad-pearl-city-laughs', 'Pearl City Laughs', 'A full-length stand-up showcase from Hyderabad''s rising voices.', 'Comedy', 'Pearl Stage', 'Hyderabad', unixepoch('2027-02-07 14:00:00'), unixepoch('2027-02-07 17:00:00')),
  ('seed-hyderabad-18', 'hyderabad-projector-no-7', 'Projector No. 7', 'A beloved screen story returns with its score played live.', 'Cinema', 'Banjara Screen Room', 'Hyderabad', unixepoch('2027-02-21 13:30:00'), unixepoch('2027-02-21 17:00:00')),
  ('seed-hyderabad-19', 'hyderabad-raaga-in-the-courtyard', 'Raaga in the Courtyard', 'A concert of raga, rhythm and improvisation with a stellar ensemble.', 'Classical', 'Hussain Sagar Hall', 'Hyderabad', unixepoch('2027-03-07 13:30:00'), unixepoch('2027-03-07 17:00:00')),
  ('seed-hyderabad-20', 'hyderabad-the-last-monologue', 'The Last Monologue', 'One room, three lives and a story told in real time.', 'Theatre', 'Old City Studio', 'Hyderabad', unixepoch('2027-03-21 13:30:00'), unixepoch('2027-03-21 17:00:00')),
  ('seed-mumbai-21', 'mumbai-high-tide-sessions', 'High Tide Sessions', 'A packed line-up of new sounds from the city and beyond.', 'Live music', 'Western Exhibition Hall', 'Mumbai', unixepoch('2027-01-29 13:30:00'), unixepoch('2027-01-29 17:00:00')),
  ('seed-mumbai-22', 'mumbai-bandra-laugh-club', 'Bandra Laugh Club', 'A fast, fearless comedy night with guest sets and a headline closer.', 'Comedy', 'Bandra Laugh Room', 'Mumbai', unixepoch('2027-02-12 14:00:00'), unixepoch('2027-02-12 17:00:00')),
  ('seed-mumbai-23', 'mumbai-marine-drive-at-midnight', 'Marine Drive at Midnight', 'Mumbai on screen, accompanied by a live orchestra.', 'Cinema', 'Marine Arts Hall', 'Mumbai', unixepoch('2027-02-26 13:30:00'), unixepoch('2027-02-26 17:00:00')),
  ('seed-mumbai-24', 'mumbai-the-sound-of-mumbai', 'The Sound of Mumbai', 'A contemporary ensemble blends Indian classical instruments with strings.', 'Classical', 'Cuffe Parade Studio', 'Mumbai', unixepoch('2027-03-12 13:30:00'), unixepoch('2027-03-12 17:00:00')),
  ('seed-mumbai-25', 'mumbai-house-full', 'House Full', 'A backstage comedy about the show that almost never opens.', 'Theatre', 'Juhu Playhouse', 'Mumbai', unixepoch('2027-03-26 13:30:00'), unixepoch('2027-03-26 17:00:00')),
  ('seed-pune-26', 'pune-monsoon-electric', 'Monsoon Electric', 'An open-air concert with new bands, big choruses and room to move.', 'Live music', 'Pune Open Grounds', 'Pune', unixepoch('2027-01-30 13:30:00'), unixepoch('2027-01-30 17:00:00')),
  ('seed-pune-27', 'pune-pune-punchlines', 'Pune Punchlines', 'Local favourites and touring comics share one late show.', 'Comedy', 'Deccan Arts Room', 'Pune', unixepoch('2027-02-13 14:00:00'), unixepoch('2027-02-13 17:00:00')),
  ('seed-pune-28', 'pune-screen-two', 'Screen Two', 'A cult film, a live score and a one-night-only screening.', 'Cinema', 'Koregaon Screen Room', 'Pune', unixepoch('2027-02-27 13:30:00'), unixepoch('2027-02-27 17:00:00')),
  ('seed-pune-29', 'pune-strings-by-the-hills', 'Strings by the Hills', 'An evening of strings and Indian classical music in a warm, close room.', 'Classical', 'Hillview Concert Hall', 'Pune', unixepoch('2027-03-13 13:30:00'), unixepoch('2027-03-13 17:00:00')),
  ('seed-pune-30', 'pune-almost-sunday', 'Almost Sunday', 'A witty new play about the plans we make and the ones we cancel.', 'Theatre', 'Central Pune Stage', 'Pune', unixepoch('2027-03-27 13:30:00'), unixepoch('2027-03-27 17:00:00'))
)
INSERT INTO events(id,organizer_id,slug,title,description,category,venue_name,venue_address,city,starts_at,ends_at,cancellation_policy,currency,status,preview_only,inventory_mode,service_fee_bps,gst_bps,hold_seconds,queue_enabled,concurrent_checkout_limit)
SELECT id,'bookmyseat-originals',slug,title,description,category,venue_name,'',city,starts_at,ends_at,
  'If the event is cancelled or rescheduled, the organizer will contact ticket holders with next steps.',
  'INR','on_sale',1,'central',700,1800,300,0,500
FROM catalog
WHERE NOT EXISTS (SELECT 1 FROM events WHERE status IN ('on_sale','sold_out'));

INSERT OR IGNORE INTO inventory_pools(id,event_id,seat_map_version,authority,status)
SELECT 'seed-pool-'||e.id,e.id,1,'bookmyseat-central','active'
FROM events e WHERE e.organizer_id='bookmyseat-originals';
INSERT OR IGNORE INTO event_queue_settings(event_id,enabled,concurrent_limit,admission_seconds,poll_after_seconds)
SELECT e.id,0,500,300,5 FROM events e WHERE e.organizer_id='bookmyseat-originals';

WITH RECURSIVE rows(row_no) AS (
  SELECT 1 UNION ALL SELECT row_no+1 FROM rows WHERE row_no<25
), seat_numbers(seat_no) AS (
  SELECT 1 UNION ALL SELECT seat_no+1 FROM seat_numbers WHERE seat_no<20
), layout AS (
  SELECT e.id AS event_id,e.slug,r.row_no,s.seat_no
  FROM events e CROSS JOIN rows r CROSS JOIN seat_numbers s
  WHERE e.organizer_id='bookmyseat-originals'
)
INSERT OR IGNORE INTO seats(id,event_id,section_name,row_label,seat_number,price_minor,currency,x,y,z,accessible,seat_type)
SELECT slug||'-r'||printf('%02d',row_no)||'-s'||printf('%02d',seat_no),event_id,
  CASE WHEN row_no<=5 THEN 'Premium' WHEN row_no<=15 THEN 'Standard' ELSE 'Value' END,
  char(64+row_no),seat_no,
  CASE WHEN row_no<=5 THEN 150000 WHEN row_no<=15 THEN 100000 ELSE 65000 END,
  'INR',(seat_no-11.5+CASE WHEN seat_no>5 THEN 1 ELSE 0 END+CASE WHEN seat_no>15 THEN 1 ELSE 0 END)*(1+row_no*0.008),
  row_no*1.05+abs(seat_no-10.5)*abs(seat_no-10.5)*0.006,row_no*0.14,
  CASE WHEN seat_no=1 AND row_no IN (20,22) THEN 1 ELSE 0 END,
  CASE WHEN seat_no=1 AND row_no IN (20,22) THEN 'wheelchair' ELSE 'standard' END
FROM layout;

UPDATE seats
SET x=(seat_number-11.5+CASE WHEN seat_number>5 THEN 1 ELSE 0 END+CASE WHEN seat_number>15 THEN 1 ELSE 0 END)*(1+(unicode(row_label)-64)*0.008),
    y=(unicode(row_label)-64)*1.05+abs(seat_number-10.5)*abs(seat_number-10.5)*0.006,
    z=(unicode(row_label)-64)*0.14
WHERE event_id IN (SELECT id FROM events WHERE organizer_id='bookmyseat-originals');
