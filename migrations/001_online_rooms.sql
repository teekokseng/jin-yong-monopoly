create table if not exists online_rooms (
  room_id text primary key,
  seq integer not null,
  state jsonb not null,
  updated_at timestamptz not null default now()
);
