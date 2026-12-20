-- =====================================================================
--  Статус замовлення для клієнта: сайт (/order/<токен>) і Telegram-бот
--  1) Нові статуси: cooking («Готується»), ready («Готово») між confirmed і done
--  2) orders: ready_time (на котру буде готове), paid_at (позначка «Оплачено»),
--     track_token (секретне посилання для стеження), tg_chat_id (куди слати статус у Telegram)
--  3) telegram_clients: хто натиснув Start у боті (чат ↔ номер телефону ↔ тема в групі підтримки)
--  Застосовувати через SQL Editor / session pooler (db push у проєкті не використовується, див. STATUS.md).
-- =====================================================================

-- ---------- 1) Статуси ----------
-- старе обмеження створене inline (імʼя згенероване) — шукаємо за вмістом
do $$
declare c record;
begin
  for c in
    select conname from pg_constraint
    where conrelid = 'public.orders'::regclass and contype = 'c'
      and pg_get_constraintdef(oid) ilike '%status%' and pg_get_constraintdef(oid) ilike '%confirmed%'
  loop
    execute format('alter table public.orders drop constraint %I', c.conname);
  end loop;
end $$;

alter table public.orders
  add constraint orders_status_check
  check (status in ('new', 'confirmed', 'cooking', 'ready', 'done', 'canceled'));

-- ---------- 2) Поля замовлення ----------
alter table public.orders
  add column if not exists ready_time  time,
  add column if not exists paid_at     timestamptz,
  add column if not exists track_token uuid not null default gen_random_uuid(),
  add column if not exists tg_chat_id  bigint;

comment on column public.orders.ready_time  is 'На котру годину замовлення буде готове (вказує персонал). null — не вказано.';
comment on column public.orders.paid_at     is 'Коли персонал позначив замовлення оплаченим. null — не оплачено / невідомо.';
comment on column public.orders.track_token is 'Секретний токен посилання /order/<токен> і кнопки бота (t.me/<бот>?start=<токен>).';
comment on column public.orders.tg_chat_id  is 'Чат Telegram, куди бот шле статус цього замовлення. null — клієнт не підписаний.';

create unique index if not exists orders_track_token_uniq on public.orders (track_token);

-- ---------- 3) Клієнти бота ----------
create table if not exists public.telegram_clients (
  chat_id      bigint primary key,
  phone_norm   text,
  user_id      uuid references auth.users(id) on delete set null,
  username     text,
  full_name    text,
  topic_id     int,
  created_at   timestamptz not null default now(),
  last_seen_at timestamptz not null default now()
);

comment on table public.telegram_clients is 'Клієнти, що натиснули Start у боті: чат ↔ номер (з замовлення) ↔ тема в групі підтримки.';

create index if not exists telegram_clients_phone_idx on public.telegram_clients (phone_norm);
create index if not exists telegram_clients_topic_idx on public.telegram_clients (topic_id);

-- пише й читає лише сервер (service role): вебхук бота, /api/order
alter table public.telegram_clients enable row level security;
revoke all on public.telegram_clients from anon, authenticated;
grant all on public.telegram_clients to service_role;

notify pgrst, 'reload schema';
