-- Function Edit waitlist. Paste into Supabase: SQL Editor > New query > Run.

create table public.waitlist (
  id             uuid primary key default gen_random_uuid(),
  email          text not null,
  city           text,
  weddings_count text check (weddings_count in ('1', '2-3', '4+')),
  created_at     timestamptz not null default now(),
  constraint waitlist_email_format
    check (char_length(email) <= 254 and email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  constraint waitlist_city_length
    check (city is null or char_length(city) <= 100)
);

-- One sign-up per email, whatever the capitalisation.
create unique index waitlist_email_unique on public.waitlist (lower(email));

-- Row-level security: the public (anon key) may add a row and nothing else.
-- With RLS on and no select/update/delete policy, nobody using the anon key can read the list.
alter table public.waitlist enable row level security;

create policy "Anyone can join the waitlist"
  on public.waitlist
  for insert
  to anon
  with check (true);

-- Belt and braces: take away table privileges the public never needs.
revoke select, update, delete, truncate on public.waitlist from anon, authenticated;
grant insert on public.waitlist to anon;
