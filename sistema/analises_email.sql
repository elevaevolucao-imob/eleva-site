-- Análises de crédito atualizadas automaticamente pelo e-mail da Eleva
-- Rodar UMA vez no Supabase (SQL Editor > Run).

alter table public.analises add column if not exists thread_id text;
alter table public.analises add column if not exists respondido_em timestamptz;
alter table public.analises add column if not exists resposta text;
alter table public.analises add column if not exists origem text not null default 'manual';
create unique index if not exists analises_thread_unico on public.analises(thread_id) where thread_id is not null;

-- Chave própria desta integração (separada de qualquer outra)
create table if not exists public.integracao_email (
  id int primary key default 1 check (id = 1),
  token text not null,
  criado_em timestamptz not null default now()
);
alter table public.integracao_email enable row level security;
revoke all on public.integracao_email from anon, authenticated;

create or replace function public.chave_email()
returns text language plpgsql security definer set search_path = public, extensions as $$
declare t text;
begin
  if not public.pode('integracao') then raise exception 'Você não tem permissão para ver a integração.'; end if;
  select token into t from public.integracao_email where id = 1;
  if t is null then
    t := encode(gen_random_bytes(18), 'hex');
    insert into public.integracao_email(id, token) values (1, t);
  end if;
  return t;
end $$;
revoke all on function public.chave_email() from public, anon;
grant execute on function public.chave_email() to authenticated;

-- Recebe uma análise lida do e-mail (uma por conversa) e cria ou atualiza
create or replace function public.receber_analise(
  token text, p_thread text, p_cliente text, p_corretor text, p_analista text,
  p_enviado_em timestamptz, p_situacao text, p_resposta text default null, p_respondido_em timestamptz default null)
returns text language plpgsql security definer set search_path = public as $$
declare
  v_tok text; v_cor uuid; v_at text; v_n int; v_id bigint; v_sit text; v_resp text;
begin
  select i.token into v_tok from public.integracao_email i where i.id = 1;
  if v_tok is null or token is null or token <> v_tok then raise exception 'Chave inválida.'; end if;
  if coalesce(trim(p_thread), '') = '' then raise exception 'Conversa ausente.'; end if;
  if coalesce(trim(p_cliente), '') = '' then raise exception 'Cliente ausente.'; end if;
  v_sit := coalesce(nullif(trim(p_situacao), ''), 'enviado');
  if v_sit not in ('enviado','aguardando','pendente','scr','condicionado','aprovado','reprovado','restricao','outro','forasistema','formularios','semretorno') then
    raise exception 'Situação desconhecida: %', v_sit;
  end if;
  v_resp := left(nullif(trim(coalesce(p_resposta, '')), ''), 400);
  v_at := lower(trim(coalesce(p_corretor, '')));
  select p.id into v_cor from public.perfis p where p.ativo and (lower(p.usuario) = v_at or lower(p.nome) = v_at) limit 1;
  if v_cor is null then
    select count(*) into v_n from public.perfis p where p.ativo and lower(split_part(p.nome, ' ', 1)) = split_part(v_at, ' ', 1);
    if v_n = 1 then select p.id into v_cor from public.perfis p where p.ativo and lower(split_part(p.nome, ' ', 1)) = split_part(v_at, ' ', 1); end if;
  end if;
  if v_cor is null then raise exception 'Corretor % não encontrado no sistema.', p_corretor; end if;

  select a.id into v_id from public.analises a where a.thread_id = p_thread;
  if v_id is null then
    insert into public.analises(cliente_nome, corretor_id, analista, enviado_em, situacao, observacao, atualizado_em, thread_id, respondido_em, resposta, origem)
    values (trim(p_cliente), v_cor, nullif(trim(coalesce(p_analista, '')), ''), coalesce(p_enviado_em, now()), v_sit, null, now(), p_thread, p_respondido_em, v_resp, 'email');
    return 'criada';
  end if;
  update public.analises set analista = coalesce(nullif(trim(coalesce(p_analista, '')), ''), analista),
    situacao = v_sit, respondido_em = p_respondido_em, resposta = v_resp, atualizado_em = now()
  where id = v_id;
  return 'atualizada';
end $$;
revoke all on function public.receber_analise(text, text, text, text, text, timestamptz, text, text, timestamptz) from public;
grant execute on function public.receber_analise(text, text, text, text, text, timestamptz, text, text, timestamptz) to anon, authenticated;

-- Atualização em tempo real na tela de análises
do $$ begin
  begin alter publication supabase_realtime add table public.analises; exception when others then null; end;
end $$;
