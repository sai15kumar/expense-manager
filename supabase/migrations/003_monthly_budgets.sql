-- Budgets by month and year. Safe to run more than once. Nothing existing is changed or removed.
-- A month without a row here uses category_master.budget_monthly, as the app did before.

create table if not exists public.monthly_budgets (
    category_id uuid not null references public.category_master (id) on delete cascade,
    year integer not null check (year between 2000 and 2100),
    month integer not null check (month between 1 and 12),
    amount numeric(12,2) not null default 0 check (amount >= 0),
    updated_at timestamptz not null default now(),
    primary key (category_id, year, month)
);

create index if not exists idx_monthly_budgets_year on public.monthly_budgets (year);

-- Same protection as the other tables: only the expense-api function can reach it.
alter table public.monthly_budgets enable row level security;
revoke all on public.monthly_budgets from anon, authenticated;
grant select, insert, update, delete on public.monthly_budgets to service_role;

-- Costs paid once or twice a year, such as insurance. Off for every category until someone turns it on.
alter table public.category_master add column if not exists paid_yearly boolean not null default false;

-- Keep the 2026 budget as it is today, whatever is planned for later years.
insert into public.monthly_budgets (category_id, year, month, amount)
select c.id, 2026, m.month, c.budget_monthly
from public.category_master c
cross join generate_series(1, 12) as m(month)
on conflict (category_id, year, month) do nothing;
