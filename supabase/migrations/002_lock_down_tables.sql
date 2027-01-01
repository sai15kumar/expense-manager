-- Block direct access to the tables with the public (anon) key.
-- The expense-api function uses the service role key, so it keeps working.
-- Safe to run more than once. No data is changed.

alter table public.allowed_users   enable row level security;
alter table public.category_master enable row level security;
alter table public.transactions    enable row level security;

revoke all on public.allowed_users   from anon, authenticated;
revoke all on public.category_master from anon, authenticated;
revoke all on public.transactions    from anon, authenticated;
