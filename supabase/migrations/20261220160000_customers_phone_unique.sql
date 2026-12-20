-- Один номер телефону — один акаунт клієнта.
-- Досі унікальним був лише ПІДТВЕРДЖЕНИЙ номер (customers_verified_phone_uniq), а з 2026-10-09 номери не підтверджуються,
-- тож той самий номер можна було вказати в кількох акаунтах.
--  1) тригер: вказати/змінити номер на той, що вже є в іншого акаунта, не можна (помилка 23505, текст phone_taken).
--     Наявні дублі (були до цієї міграції) тригер не чіпає — спрацьовує лише на новий запис або зміну номера.
--  2) customer_ensure: якщо номер із реєстрації вже зайнятий — профіль створюється БЕЗ номера
--     (інакше помилка тригера не дала б створити профіль узагалі); сайт одразу попросить вказати інший.
-- Застосовувати через session pooler: node scripts/apply_migration.mjs <файл> --commit

create or replace function public.customers_phone_unique()
returns trigger language plpgsql security definer set search_path = public as $$
declare n text := public.normalize_phone(new.phone);
begin
  if n is null then return new; end if;
  if tg_op = 'UPDATE' and n is not distinct from old.phone_norm then return new; end if;
  if exists (select 1 from public.customers c where c.phone_norm = n and c.id <> new.id) then
    raise exception 'phone_taken' using errcode = '23505';
  end if;
  return new;
end; $$;

drop trigger if exists customers_phone_unique on public.customers;
create trigger customers_phone_unique
  before insert or update of phone on public.customers
  for each row execute function public.customers_phone_unique();

create index if not exists customers_phone_norm_idx on public.customers (phone_norm);

create or replace function public.customer_ensure()
returns void language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then return; end if;
  insert into public.customers (id, email, name, phone)
  select u.id, u.email,
         left(nullif(trim(coalesce(u.raw_user_meta_data->>'full_name', u.raw_user_meta_data->>'name')), ''), 100),
         case when exists (
                select 1 from public.customers c
                where c.phone_norm = public.normalize_phone(left(nullif(trim(u.raw_user_meta_data->>'phone'), ''), 30)) and c.id <> u.id)
              then null
              else left(nullif(trim(u.raw_user_meta_data->>'phone'), ''), 30) end
  from auth.users u where u.id = auth.uid()
  on conflict (id) do nothing;
end; $$;

revoke all on function public.customer_ensure() from public;
grant execute on function public.customer_ensure() to authenticated;
