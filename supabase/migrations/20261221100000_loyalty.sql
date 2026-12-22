-- =====================================================================
--  Бонусна програма (v1, ручна видача)
--  Клієнт = номер телефону (orders.phone_norm). Прогрес рахується із замовлень «Видано» (сума товарів, без доставки).
--  1) loyalty_staff   — номери працівників: для них пороги рівнів на 50% вищі. Доступу в адмінку це НЕ дає.
--  2) loyalty_rewards — нагороди, про які клієнта вже сповістили (notified_at) і/або які видали (given_at).
--     Що клієнтові «положено», рахує код із замовлень; тут лише відмітки. key: «level:silver», «month:2026-12:3».
-- =====================================================================

create table if not exists public.loyalty_staff (
  id         uuid primary key default gen_random_uuid(),
  phone      text not null check (char_length(phone) <= 30),
  phone_norm text generated always as (public.normalize_phone(phone)) stored,
  name       text check (char_length(name) <= 100),
  added_by   text,
  created_at timestamptz not null default now()
);

create table if not exists public.loyalty_rewards (
  id          uuid primary key default gen_random_uuid(),
  phone_norm  text not null,
  key         text not null check (char_length(key) between 3 and 60),
  title       text,                     -- що саме видали (знімок на момент видачі)
  notified_at timestamptz,
  given_at    timestamptz,
  given_by    text,
  created_at  timestamptz not null default now(),
  unique (phone_norm, key)
);

create unique index if not exists loyalty_staff_phone_uniq on public.loyalty_staff (phone_norm);

alter table public.loyalty_staff   enable row level security;
alter table public.loyalty_rewards enable row level security;

drop policy if exists loyalty_staff_read  on public.loyalty_staff;
drop policy if exists loyalty_staff_write on public.loyalty_staff;
drop policy if exists loyalty_rewards_read  on public.loyalty_rewards;
drop policy if exists loyalty_rewards_write on public.loyalty_rewards;

-- список персоналу бачать усі співробітники адмінки, змінює лише адміністратор
create policy loyalty_staff_read on public.loyalty_staff
  for select to authenticated using ((select public.is_staff()));
create policy loyalty_staff_write on public.loyalty_staff
  for all to authenticated using ((select public.is_admin())) with check ((select public.is_admin()));

-- відмітки про видачу ставлять співробітники адмінки
create policy loyalty_rewards_read on public.loyalty_rewards
  for select to authenticated using ((select public.is_staff()));
create policy loyalty_rewards_write on public.loyalty_rewards
  for all to authenticated using ((select public.is_staff())) with check ((select public.is_staff()));

-- хто видав — із сесії, не з клієнта
create or replace function public.loyalty_rewards_stamp()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.given_at is not null and (tg_op = 'INSERT' or old.given_at is null) and auth.uid() is not null then
    new.given_by := (select p.email from public.profiles p where p.id = auth.uid());
  end if;
  return new;
end;
$$;
drop trigger if exists loyalty_rewards_stamp on public.loyalty_rewards;
create trigger loyalty_rewards_stamp before insert or update on public.loyalty_rewards
  for each row execute function public.loyalty_rewards_stamp();

create or replace function public.loyalty_staff_stamp()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is not null then new.added_by := (select p.email from public.profiles p where p.id = auth.uid()); end if;
  return new;
end;
$$;
drop trigger if exists loyalty_staff_stamp on public.loyalty_staff;
create trigger loyalty_staff_stamp before insert on public.loyalty_staff
  for each row execute function public.loyalty_staff_stamp();
