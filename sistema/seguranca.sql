-- =====================================================================
-- Sistema dos corretores Eleva: REFORÇO DE SEGURANÇA (versão 1, 21/12/2026)
-- Este bloco também está no fim do banco.sql. Para atualizar o Supabase basta
-- rodar o banco.sql inteiro (SQL Editor > Run). Pode rodar de novo sem perder dados.
-- O que ele faz (detalhes em SEGURANCA.md):
--   1. Registro de auditoria: quem fez o quê, quando, de qual IP. Só a conta
--      mestre lê; ninguém apaga nem edita pelo sistema.
--   2. Limites de tamanho e formato (nada de código na cor da etapa, nada de
--      situação inventada, nada de texto de 1 MB para lotar o banco).
--   3. Corretor não mexe na data de criação do cliente (não fura a roleta).
--   4. Banco de leads mostra o telefone mascarado para quem não distribui.
--   5. Funções internas fechadas para visitantes; caminho de busca protegido.
--   6. Ver ou trocar a chave das integrações fica registrado.
-- =====================================================================

-- ---------- 1. Registro de auditoria ----------
create table if not exists public.auditoria (
  id bigserial primary key,
  quando timestamptz not null default now(),
  quem uuid,
  quem_nome text,
  acao text not null,
  tabela text,
  registro text,
  antes jsonb,
  depois jsonb,
  ip text,
  navegador text
);
create index if not exists auditoria_quando on public.auditoria (quando desc);
alter table public.auditoria enable row level security;
revoke all on public.auditoria from public, anon, authenticated;
revoke all on sequence public.auditoria_id_seq from public, anon, authenticated;
grant select on public.auditoria to authenticated;
drop policy if exists auditoria_ler on public.auditoria;
create policy auditoria_ler on public.auditoria for select to authenticated using (public.eh_mestre());

create or replace function public._registrar(p_acao text, p_tabela text, p_registro text, p_antes jsonb, p_depois jsonb)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare h jsonb; v_nome text;
begin
  begin
    h := nullif(current_setting('request.headers', true), '')::jsonb;
  exception when others then h := null;
  end;
  select p.nome into v_nome from public.perfis p where p.id = auth.uid();
  insert into public.auditoria (quem, quem_nome, acao, tabela, registro, antes, depois, ip, navegador)
  values (auth.uid(),
          coalesce(v_nome, case when auth.uid() is null then 'Sistema ou integração' else 'Conta sem perfil' end),
          p_acao, p_tabela, left(p_registro, 200), p_antes, p_depois,
          -- IP indicativo: o do Cloudflare primeiro; o x-forwarded-for pode trazer itens inventados no começo
          nullif(left(trim(coalesce(h ->> 'cf-connecting-ip', h ->> 'x-real-ip',
                 (regexp_split_to_array(coalesce(h ->> 'x-forwarded-for', ''), '\s*,\s*'))[array_length(regexp_split_to_array(coalesce(h ->> 'x-forwarded-for', ''), '\s*,\s*'), 1)])), 60), ''),
          left(h ->> 'user-agent', 200));
end $$;

-- Uma linha mudou: guarda o antes e o depois (só as colunas que mudaram; foto e chaves ficam de fora)
create or replace function public._auditar_linha() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare a jsonb; d jsonb; a2 jsonb; d2 jsonb;
begin
  if tg_op in ('UPDATE', 'DELETE') then a := to_jsonb(old) - 'foto' - 'token' - 'texto_lote'; end if;
  if tg_op in ('INSERT', 'UPDATE') then d := to_jsonb(new) - 'foto' - 'token' - 'texto_lote'; end if;
  if tg_op = 'UPDATE' then
    select coalesce(jsonb_object_agg(n.key, n.value), '{}'::jsonb), coalesce(jsonb_object_agg(n.key, a -> n.key), '{}'::jsonb)
      into d2, a2 from jsonb_each(d) n where (a -> n.key) is distinct from n.value;
    if d2 = '{}'::jsonb then return null; end if;
    a := a2 || jsonb_build_object('id', a -> 'id');
    d := d2;
  end if;
  perform public._registrar(tg_op, tg_table_name, coalesce(d ->> 'id', a ->> 'id', d ->> 'dono', a ->> 'dono'), a, d);
  return null;
end $$;

-- Apagou várias linhas de uma vez (ex.: esvaziar o banco de leads): uma linha de registro com a lista
create or replace function public._auditar_lote() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare n int; amostra jsonb;
begin
  select count(*) into n from velhos;
  if n = 0 then return null; end if;
  select jsonb_agg(to_jsonb(v) - 'foto' - 'token') into amostra from velhos v;
  perform public._registrar('DELETE', tg_table_name, n || ' linha(s)', amostra, null);
  return null;
end $$;

revoke all on function public._registrar(text, text, text, jsonb, jsonb), public._auditar_linha(), public._auditar_lote()
  from public, anon, authenticated;

do $$
declare t text;
begin
  -- apagar qualquer uma destas fica registrado com as linhas inteiras (dá para recuperar).
  -- Um registro por comando: apagar 5 mil clientes de uma vez vira 1 linha, não 5 mil.
  foreach t in array array['clientes', 'notas', 'analises', 'compromissos', 'pontos', 'tarefas', 'registros', 'perfis', 'leads_fila'] loop
    if to_regclass('public.' || t) is not null then
      execute format('drop trigger if exists %1$s_aud_apagar on public.%1$s', t);
      execute format('create trigger %1$s_aud_apagar after delete on public.%1$s referencing old table as velhos for each statement execute function public._auditar_lote()', t);
    end if;
  end loop;
  -- tabelas de configuração: toda mudança fica registrada
  foreach t in array array['etapas', 'config_eleva', 'pontos_valores', 'mensagens_padrao', 'integracoes', 'integracao_email'] loop
    if to_regclass('public.' || t) is not null then
      execute format('drop trigger if exists %1$s_aud on public.%1$s', t);
      execute format('create trigger %1$s_aud after insert or update or delete on public.%1$s for each row execute function public._auditar_linha()', t);
    end if;
  end loop;
end $$;

-- cliente passou de um corretor para outro
drop trigger if exists clientes_aud_dono on public.clientes;
create trigger clientes_aud_dono after update on public.clientes for each row
  when (old.corretor_id is distinct from new.corretor_id) execute function public._auditar_linha();
-- nome ou telefone do cliente reescrito (sabotagem de quem está saindo)
drop trigger if exists clientes_aud_dados on public.clientes;
create trigger clientes_aud_dados after update on public.clientes for each row
  when (old.nome is distinct from new.nome or old.telefone is distinct from new.telefone) execute function public._auditar_linha();
-- análise mudada por uma pessoa (as atualizações automáticas do e-mail ficam de fora)
drop trigger if exists analises_aud_mudar on public.analises;
create trigger analises_aud_mudar after update on public.analises for each row
  when (auth.uid() is not null and (old.cliente_nome is distinct from new.cliente_nome or old.corretor_id is distinct from new.corretor_id or old.situacao is distinct from new.situacao))
  execute function public._auditar_linha();
-- acessos: criado, perfil/poderes/bloqueio/roleta mudados, senha redefinida pelo gestor
drop trigger if exists perfis_aud_novo on public.perfis;
create trigger perfis_aud_novo after insert on public.perfis for each row execute function public._auditar_linha();
drop trigger if exists perfis_aud_mudar on public.perfis;
create trigger perfis_aud_mudar after update on public.perfis for each row
  when (old.papel is distinct from new.papel or old.permissoes is distinct from new.permissoes
        or old.ativo is distinct from new.ativo or old.mestre is distinct from new.mestre
        or old.usuario is distinct from new.usuario or old.nome is distinct from new.nome
        or old.recebe_contatos is distinct from new.recebe_contatos or old.limite_dia is distinct from new.limite_dia
        or (not old.trocar_senha and new.trocar_senha))
  execute function public._auditar_linha();
-- pontuação: aprovar, recusar, mudar o valor
drop trigger if exists pontos_aud_mudar on public.pontos;
create trigger pontos_aud_mudar after update on public.pontos for each row
  when (old.status is distinct from new.status or old.pontos is distinct from new.pontos or old.corretor_id is distinct from new.corretor_id)
  execute function public._auditar_linha();

-- entradas no sistema (no máximo uma linha a cada 30 minutos por pessoa), com IP e navegador
create or replace function public.registrar_acesso() returns void
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if auth.uid() is null or not public.eh_ativo() then return; end if;
  update public.perfis set ultimo_acesso = now() where id = auth.uid();
  if not exists (select 1 from public.auditoria where quem = auth.uid() and acao = 'ENTROU' and quando > now() - interval '30 minutes') then
    perform public._registrar('ENTROU', 'perfis', auth.uid()::text, null, null);
  end if;
end $$;

-- ---------- 2. Formatos e tamanhos (restrições novas valem para o que entrar daqui em diante) ----------
-- A regra só entra se TODOS os dados atuais já a cumprem (assim nenhuma linha antiga fica travada).
-- Se algum dado antigo estiver fora, a regra fica de fora, nada é alterado e aparece no resultado final.
create table if not exists public._restricoes_puladas (nome text primary key, tabela text, quando timestamptz default now());
alter table public._restricoes_puladas enable row level security;
revoke all on public._restricoes_puladas from public, anon, authenticated;
create or replace function public._restricao(p_tabela text, p_nome text, p_regra text) returns void
language plpgsql set search_path = public, pg_temp as $$
begin
  if to_regclass('public.' || p_tabela) is null then return; end if;
  if exists (select 1 from pg_constraint where conname = p_nome and conrelid = ('public.' || p_tabela)::regclass) then
    execute format('alter table public.%I drop constraint %I', p_tabela, p_nome);
  end if;
  begin
    execute format('alter table public.%I add constraint %I check (%s)', p_tabela, p_nome, p_regra);
    delete from public._restricoes_puladas where nome = p_nome;
  exception when check_violation then
    insert into public._restricoes_puladas(nome, tabela) values (p_nome, p_tabela) on conflict (nome) do update set quando = now();
    raise warning 'Regra % ficou de fora: há dados antigos em % fora do limite. Corrija e rode de novo.', p_nome, p_tabela;
  end;
end $$;
revoke all on function public._restricao(text, text, text) from public, anon, authenticated;

select public._restricao('etapas', 'etapas_cor_formato', $r$cor ~ '^#[0-9A-Fa-f]{6}$'$r$);
select public._restricao('etapas', 'etapas_nome_tam', 'length(nome) between 1 and 60');
select public._restricao('analises', 'analises_situacao_valida', $r$situacao in ('enviado','aguardando','pendente','scr','condicionado','aprovado','reprovado','restricao','outro','forasistema','formularios','semretorno')$r$);
select public._restricao('analises', 'analises_tam', 'length(cliente_nome) <= 300 and length(coalesce(analista, '''')) <= 150 and length(coalesce(observacao, '''')) <= 5000 and length(coalesce(resposta, '''')) <= 1000 and length(coalesce(thread_id, '''')) <= 200');
select public._restricao('clientes', 'clientes_tam', 'length(nome) <= 300 and length(coalesce(telefone, '''')) <= 40 and length(coalesce(origem, '''')) <= 150 and length(coalesce(empreendimento, '''')) <= 300 and coalesce(array_length(etiquetas, 1), 0) <= 40');
select public._restricao('notas', 'notas_tam', 'length(texto) <= 10000');
select public._restricao('compromissos', 'compromissos_tam', 'length(titulo) <= 300 and length(coalesce(descricao, '''')) <= 5000');
select public._restricao('tarefas', 'tarefas_tam', 'length(titulo) <= 300');
select public._restricao('registros', 'registros_faixa', 'ligacoes between 0 and 5000 and whatsapp between 0 and 5000 and instagram between 0 and 5000');
select public._restricao('pontos', 'pontos_tam', 'length(tipo) <= 60 and length(coalesce(descricao, '''')) <= 2000 and length(coalesce(motivo, '''')) <= 1000');
select public._restricao('leads_fila', 'leads_fila_tam', 'length(nome) <= 300 and length(coalesce(telefone, '''')) <= 40 and length(coalesce(empreendimento, '''')) <= 300 and length(coalesce(origem, '''')) <= 150');
select public._restricao('lote_pendente', 'lote_pendente_tam', 'length(texto) <= 5000000');
select public._restricao('perfis', 'perfis_nome_tam', 'length(nome) between 1 and 150');

-- ---------- 3. Data de criação do cliente não é editável por corretor ----------
create or replace function public.clientes_protecao() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if auth.uid() is null or public.pode('clientes') then return new; end if;
  if tg_op = 'INSERT' then
    new.criado_em := now();
  else
    new.criado_em := old.criado_em;
    new.criado_por := old.criado_por;
  end if;
  return new;
end $$;
revoke all on function public.clientes_protecao() from public, anon, authenticated;
drop trigger if exists clientes_protecao on public.clientes;
create trigger clientes_protecao before insert or update on public.clientes for each row execute function public.clientes_protecao();

-- ---------- 4. Banco de leads: telefone mascarado para quem não distribui ----------
create or replace function public.listar_banco(p_busca text default null, p_pagina int default 1)
returns table(id bigint, nome text, telefone text, empreendimento text, data_contato date, criado_em timestamptz, puxados_hoje int, limite int, total int)
language sql stable security definer set search_path = public, pg_temp as $$
  with quem as (select public.eh_ativo() as ativo, public.pode('distribuir') as gestor),
  dig as (select regexp_replace(coalesce(p_busca, ''), '\D', '', 'g') as d),
  base as (
    select f.* from public.leads_fila f, quem, dig
    where f.status = 'aguardando' and f.destino = 'banco' and quem.ativo
      and (coalesce(p_busca, '') = ''
           or f.nome ilike '%' || p_busca || '%'
           or f.empreendimento ilike '%' || p_busca || '%'
           -- busca por telefone: quem distribui busca por parte; o corretor só confere um número inteiro que já tem
           or (dig.d <> '' and quem.gestor and regexp_replace(coalesce(f.telefone, ''), '\D', '', 'g') like '%' || dig.d || '%')
           or (not quem.gestor and length(dig.d) >= 10 and public.tel8(f.telefone) = right(dig.d, 8)))
  )
  select b.id, b.nome,
    case when (select gestor from quem) then b.telefone
         when coalesce(b.telefone, '') <> '' then '•••• aparece ao puxar'
         else null end,
    b.empreendimento, null::date, b.criado_em,
    (select count(*)::int from public.leads_fila x where x.destino = 'banco' and x.corretor_id = auth.uid() and (x.entregue_em at time zone 'America/Maceio')::date = (now() at time zone 'America/Maceio')::date),
    (select max_puxar_dia from public.config_eleva where id = 1),
    (select count(*)::int from base)
  from base b
  order by md5(b.id::text || to_char(now() at time zone 'America/Maceio', 'YYYYMMDD'))
  limit 50 offset (greatest(coalesce(p_pagina, 1), 1) - 1) * 50;
$$;

-- ---------- 5. Roleta: só quem está ativo (ou o relógio do servidor) solta a fila ----------
create or replace function public.liberar_fila()
returns int language plpgsql security definer set search_path = public, pg_temp as $$
declare r public.leads_fila; v_cor uuid; n int := 0; v_hoje date := (now() at time zone 'America/Maceio')::date;
begin
  if auth.uid() is not null and not public.eh_ativo() then return 0; end if;
  if extract(hour from now() at time zone 'America/Maceio') not between 7 and 20 then return 0; end if;
  for r in select * from public.leads_fila where status = 'aguardando' and destino = 'roleta' and liberar_em <= now() order by liberar_em, id limit 300 for update skip locked loop
    select p.id into v_cor from public.perfis p
      where p.ativo and p.recebe_contatos and p.papel in ('corretor', 'gestor')
        and (select count(*) from public.clientes c where c.corretor_id = p.id and (c.criado_em at time zone 'America/Maceio')::date = v_hoje) < p.limite_dia
      order by (select count(*) from public.clientes c where c.corretor_id = p.id and (c.criado_em at time zone 'America/Maceio')::date = v_hoje),
               (select max(c.criado_em) from public.clientes c where c.corretor_id = p.id) nulls first, p.nome
      limit 1;
    exit when v_cor is null;
    if public._entregar_lead(r, v_cor, 'Contato recebido pela roleta programada.') is not null then n := n + 1; end if;
  end loop;
  return n;
end $$;

-- ---------- 6. Chaves das integrações: ver e trocar fica registrado ----------
create or replace function public.chave_botconversa()
returns text language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare t text;
begin
  if not public.pode('integracao') then raise exception 'Você não tem permissão para ver a integração.'; end if;
  select token into t from public.integracoes where id = 1;
  if t is null then
    t := encode(gen_random_bytes(18), 'hex');
    insert into public.integracoes(id, token) values (1, t);
  end if;
  perform public._registrar('VIU CHAVE', 'integracoes', 'BotConversa', null, null);
  return t;
end $$;

create or replace function public.chave_email()
returns text language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare t text;
begin
  if not public.pode('integracao') then raise exception 'Você não tem permissão para ver a integração.'; end if;
  select token into t from public.integracao_email where id = 1;
  if t is null then
    t := encode(gen_random_bytes(18), 'hex');
    insert into public.integracao_email(id, token) values (1, t);
  end if;
  perform public._registrar('VIU CHAVE', 'integracao_email', 'E-mail', null, null);
  return t;
end $$;

-- Gera uma chave nova (a antiga para de funcionar na hora). Use se suspeitar de vazamento.
-- p_qual: 'botconversa' ou 'email'. Depois, atualize a chave no BotConversa ou na tarefa do e-mail.
create or replace function public.trocar_chave(p_qual text)
returns text language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare t text := encode(gen_random_bytes(24), 'hex');
begin
  -- no SQL Editor do Supabase não há login (auth.uid() vazio): quem está ali é o dono do banco
  if auth.uid() is not null and not public.pode('integracao') then raise exception 'Você não tem permissão para mexer na integração.'; end if;
  if p_qual = 'botconversa' then
    insert into public.integracoes(id, token) values (1, t) on conflict (id) do update set token = excluded.token, criado_em = now();
  elsif p_qual = 'email' then
    insert into public.integracao_email(id, token) values (1, t) on conflict (id) do update set token = excluded.token, criado_em = now();
  else
    raise exception 'Use botconversa ou email.';
  end if;
  perform public._registrar('TROCOU CHAVE', p_qual, p_qual, null, null);
  return t;
end $$;

-- Derruba todas as sessões abertas de uma pessoa (celular perdido, corretor que saiu, senha vazada)
create or replace function public._encerrar_sessoes(p_id uuid) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if to_regclass('auth.refresh_tokens') is not null then
    execute 'delete from auth.refresh_tokens where user_id = $1' using p_id::text;
  end if;
  if to_regclass('auth.sessions') is not null then
    execute 'delete from auth.sessions where user_id = $1' using p_id;
  end if;
exception when insufficient_privilege or undefined_table or undefined_column then
  -- se o Supabase não permitir, a troca de senha ou o bloqueio seguem valendo do mesmo jeito
  null;
end $$;
revoke all on function public._encerrar_sessoes(uuid) from public, anon, authenticated;

-- Bloquear também derruba quem estiver logado naquele acesso
create or replace function public.definir_ativo(p_id uuid, p_ativo boolean)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if not public.pode('acessos') then raise exception 'Você não tem permissão para bloquear ou liberar.'; end if;
  if exists (select 1 from public.perfis where id = p_id and (mestre or papel = 'gestor')) and not public.eh_mestre() then raise exception 'Só a conta mestre pode mexer no acesso de um gestor.'; end if;
  if exists (select 1 from public.perfis where id = p_id and mestre) and p_id <> auth.uid() then raise exception 'A conta mestre não pode ser alterada por outra pessoa.'; end if;
  if p_id = auth.uid() and not p_ativo then raise exception 'Você não pode bloquear o seu próprio acesso.'; end if;
  update public.perfis set ativo = p_ativo where id = p_id;
  update auth.users set banned_until = case when p_ativo then null else 'infinity'::timestamptz end where id = p_id;
  if not p_ativo then perform public._encerrar_sessoes(p_id); end if;
end $$;

create or replace function public.pontos_regras() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if new.status <> 'pendente' and (tg_op = 'INSERT' or old.status is distinct from new.status or old.pontos is distinct from new.pontos or old.corretor_id is distinct from new.corretor_id) then
    if new.corretor_id = auth.uid() and not public.eh_mestre() then raise exception 'Você não pode aprovar ou dar pontos para você mesmo.'; end if;
    if tg_op = 'INSERT' or old.status is distinct from new.status then new.decidido_por := auth.uid(); new.decidido_em := now(); end if;
  end if;
  return new;
end $$;

-- Senhas definidas pelo gestor: no mínimo 10 caracteres (as geradas pelo sistema já têm 10).
-- A senha nova derruba as sessões abertas com a senha antiga.
create or replace function public.redefinir_senha(p_id uuid, p_senha text)
returns void language plpgsql security definer set search_path = public, extensions, pg_temp as $$
begin
  if not public.pode('acessos') then raise exception 'Você não tem permissão para gerar senha nova.'; end if;
  if exists (select 1 from public.perfis where id = p_id and (mestre or papel = 'gestor')) and not public.eh_mestre() then raise exception 'Só a conta mestre pode mexer no acesso de um gestor.'; end if;
  if exists (select 1 from public.perfis where id = p_id and mestre) and p_id <> auth.uid() then raise exception 'A conta mestre não pode ser alterada por outra pessoa.'; end if;
  if length(coalesce(p_senha, '')) < 10 then raise exception 'A senha precisa ter pelo menos 10 caracteres.'; end if;
  update auth.users set encrypted_password = crypt(p_senha, gen_salt('bf')), updated_at = now() where id = p_id;
  update public.perfis set trocar_senha = true where id = p_id;
  perform public._encerrar_sessoes(p_id);
end $$;

-- E-mail com nome ou analista enorme é cortado em vez de travar a integração
create or replace function public.receber_analise(
  token text, p_thread text, p_cliente text, p_corretor text, p_analista text,
  p_enviado_em timestamptz, p_situacao text, p_resposta text default null, p_respondido_em timestamptz default null)
returns text language plpgsql security definer set search_path = public, pg_temp as $$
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
    values (left(trim(p_cliente), 300), v_cor, left(nullif(trim(coalesce(p_analista, '')), ''), 150), coalesce(p_enviado_em, now()), v_sit, null, now(), left(p_thread, 200), p_respondido_em, v_resp, 'email');
    return 'criada';
  end if;
  update public.analises set analista = coalesce(left(nullif(trim(coalesce(p_analista, '')), ''), 150), analista),
    situacao = v_sit, respondido_em = p_respondido_em, resposta = v_resp, atualizado_em = now()
  where id = v_id;
  return 'atualizada';
end $$;

-- ---------- 7. Portas fechadas: visitante não executa nada além das duas integrações ----------
do $$
declare f record;
begin
  for f in
    select p.oid::regprocedure as assinatura, p.proname, p.prosecdef
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.prokind = 'f'
      -- funções de extensões instaladas no esquema public não são nossas: ficam como estão
      and not exists (select 1 from pg_depend d where d.classid = 'pg_proc'::regclass and d.objid = p.oid and d.deptype = 'e')
  loop
    -- caminho de busca fixo (evita sequestro por objetos temporários)
    begin
      execute format('alter function %s set search_path = public, extensions, pg_temp', f.assinatura);
    exception when insufficient_privilege then null;
    end;
    execute format('revoke execute on function %s from public, anon', f.assinatura);
    if left(f.proname, 1) = '_' or f.proname in ('criar_primeiro_gestor', 'clientes_protecao') then
      execute format('revoke execute on function %s from authenticated', f.assinatura);
    else
      execute format('grant execute on function %s to authenticated', f.assinatura);
    end if;
  end loop;
end $$;
grant execute on function public.receber_botconversa(text, text, text, text, text) to anon;
grant execute on function public.receber_analise(text, text, text, text, text, timestamptz, text, text, timestamptz) to anon;
revoke all on all tables in schema public from anon;
revoke all on all sequences in schema public from anon;
revoke all on public.integracoes, public.integracao_email from anon, authenticated;
-- o que o dono do banco criar no futuro também nasce fechado para visitantes
alter default privileges for role postgres revoke execute on functions from public;
alter default privileges for role postgres in schema public revoke execute on functions from anon;
alter default privileges for role postgres in schema public revoke all on tables from anon;
alter default privileges for role postgres in schema public revoke all on sequences from anon;

-- ---------- 8. Limpeza automática do registro (guarda 13 meses) ----------
do $$
begin
  if exists (select 1 from pg_namespace where nspname = 'cron') then
    begin
      perform cron.unschedule('eleva-auditoria') where exists (select 1 from cron.job where jobname = 'eleva-auditoria');
      perform cron.schedule('eleva-auditoria', '41 4 * * *', $c$delete from public.auditoria where quando < now() - interval '400 days'$c$);
    exception when others then null;
    end;
  end if;
end $$;

select case when exists (select 1 from public._restricoes_puladas)
  then 'Reforço aplicado, MAS estas regras ficaram de fora por dados antigos: ' || (select string_agg(nome, ', ') from public._restricoes_puladas)
  else 'Reforço de segurança aplicado' end as resultado;
