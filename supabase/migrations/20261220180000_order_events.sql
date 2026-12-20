-- =====================================================================
--  Журнал змін замовлення: хто й коли змінив статус, час готовності, позначку оплати.
--  Пише тригер на orders — тож у журнал потрапляє будь-яка зміна, звідки б вона не прийшла:
--    сайт (дошка в адмінці)  — акаунт беремо з auth.uid();
--    Telegram (кнопки бота)  — сервер пише під service role, тому хто натиснув, передає в orders.last_actor
--                              у вигляді «tg|<нік чи імʼя>|<мітка часу>» (мітка — щоб значення щоразу було новим);
--    решта (скрипти, сервер) — «система».
-- =====================================================================

alter table public.orders add column if not exists last_actor text;
comment on column public.orders.last_actor is 'Службове: хто змінив замовлення кнопкою в Telegram («tg|<хто>|<мітка>»). Читає тригер журналу order_events.';

create table if not exists public.order_events (
  id         bigint generated always as identity primary key,
  order_id   uuid not null references public.orders(id) on delete cascade,
  at         timestamptz not null default now(),
  kind       text not null check (kind in ('status', 'ready_time', 'paid')),
  from_value text,
  to_value   text,
  source     text not null check (source in ('site', 'telegram', 'system')),
  actor      text
);
comment on table public.order_events is 'Журнал змін замовлення (статус, час готовності, оплата): хто, коли, звідки. Пише тригер orders_log_events.';
create index if not exists order_events_order_idx on public.order_events (order_id, at);

alter table public.order_events enable row level security;
drop policy if exists order_events_read on public.order_events;
create policy order_events_read on public.order_events for select using (public.is_staff());
-- вставляє лише тригер (security definer); політик на insert/update/delete немає — напряму писати не можна

create or replace function public.orders_log_events() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  uid uuid := auth.uid();
  src text := 'system';
  who text := null;
begin
  if uid is not null then
    src := 'site';
    select email into who from public.profiles where id = uid;
    if who is null then select email into who from auth.users where id = uid; end if;
  elsif new.last_actor is distinct from old.last_actor and new.last_actor like 'tg|%' then
    src := 'telegram';
    who := nullif(split_part(new.last_actor, '|', 2), '');
  end if;

  if new.status is distinct from old.status then
    insert into public.order_events (order_id, kind, from_value, to_value, source, actor)
    values (new.id, 'status', old.status, new.status, src, who);
  end if;
  if new.ready_time is distinct from old.ready_time then
    insert into public.order_events (order_id, kind, from_value, to_value, source, actor)
    values (new.id, 'ready_time', to_char(old.ready_time, 'HH24:MI'), to_char(new.ready_time, 'HH24:MI'), src, who);
  end if;
  if (new.paid_at is null) is distinct from (old.paid_at is null) then
    insert into public.order_events (order_id, kind, from_value, to_value, source, actor)
    values (new.id, 'paid', null, case when new.paid_at is null then 'no' else 'yes' end, src, who);
  end if;
  return null;
end $$;

drop trigger if exists orders_log_events on public.orders;
create trigger orders_log_events after update on public.orders
  for each row execute function public.orders_log_events();
