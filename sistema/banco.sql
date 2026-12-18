-- =====================================================================
-- Sistema dos corretores Eleva: banco de dados e regras de segurança
-- Rodar uma vez no Supabase (SQL Editor). Pode rodar de novo sem perder dados.
-- =====================================================================

create extension if not exists pgcrypto with schema extensions;

-- ---------- Tabelas ----------
create table if not exists public.perfis (
  id uuid primary key references auth.users(id) on delete cascade,
  nome text not null,
  usuario text not null unique,
  papel text not null default 'corretor' check (papel in ('gestor','corretor')),
  ativo boolean not null default true,
  recebe_contatos boolean not null default true,
  limite_dia int not null default 10 check (limite_dia between 0 and 500),
  trocar_senha boolean not null default true,
  ultimo_acesso timestamptz,
  criado_em timestamptz not null default now()
);

create table if not exists public.etapas (
  id bigserial primary key,
  nome text not null,
  cor text not null default '#8791A5',
  ordem int not null default 0,
  prazo_dias int,
  tipo text not null default 'normal' check (tipo in ('novo','normal','concluido','encerrado'))
);

create table if not exists public.clientes (
  id bigserial primary key,
  nome text not null,
  telefone text,
  origem text,
  empreendimento text,
  corretor_id uuid references public.perfis(id) on delete set null,
  etapa_id bigint references public.etapas(id),
  etiquetas text[] not null default '{}',
  tentou_whatsapp boolean not null default false,
  tentou_ligacao boolean not null default false,
  retorno_em date,
  etapa_desde timestamptz not null default now(),
  criado_em timestamptz not null default now(),
  criado_por uuid default auth.uid()
);
create index if not exists clientes_corretor on public.clientes(corretor_id);

create table if not exists public.notas (
  id bigserial primary key,
  cliente_id bigint not null references public.clientes(id) on delete cascade,
  autor_id uuid default auth.uid(),
  texto text not null,
  auto boolean not null default false,
  criado_em timestamptz not null default now()
);
create index if not exists notas_cliente on public.notas(cliente_id);

create table if not exists public.compromissos (
  id bigserial primary key,
  corretor_id uuid not null default auth.uid() references public.perfis(id) on delete cascade,
  quando timestamptz not null,
  titulo text not null,
  feito boolean not null default false,
  criado_em timestamptz not null default now()
);

create table if not exists public.tarefas (
  id bigserial primary key,
  corretor_id uuid not null default auth.uid() references public.perfis(id) on delete cascade,
  titulo text not null,
  dia date not null default (now() at time zone 'America/Maceio')::date,
  feito boolean not null default false,
  criado_em timestamptz not null default now()
);

create table if not exists public.registros (
  id bigserial primary key,
  corretor_id uuid not null default auth.uid() references public.perfis(id) on delete cascade,
  dia date not null default (now() at time zone 'America/Maceio')::date,
  ligacoes int not null default 0,
  whatsapp int not null default 0,
  instagram int not null default 0,
  unique (corretor_id, dia)
);

create table if not exists public.analises (
  id bigserial primary key,
  cliente_nome text not null,
  corretor_id uuid not null default auth.uid() references public.perfis(id) on delete cascade,
  analista text,
  enviado_em timestamptz not null default now(),
  situacao text not null default 'enviado',
  observacao text,
  atualizado_em timestamptz not null default now()
);

-- Etapas iniciais (só se ainda não houver nenhuma)
insert into public.etapas (nome, cor, ordem, prazo_dias, tipo)
select * from (values
  ('Novo', '#8791A5', 0, 0, 'novo'),
  ('1ª tentativa', '#4A86C5', 1, 1, 'normal'),
  ('Em conversa', '#2FA39A', 2, 1, 'normal'),
  ('Documentação enviada', '#D9A32B', 3, 3, 'normal'),
  ('Aprovado', '#6AAE3F', 4, 1, 'normal'),
  ('Visita agendada', '#E27A3B', 5, 0, 'normal'),
  ('Concluído', '#1F8A52', 90, null, 'concluido'),
  ('Encerrado', '#C0574B', 99, null, 'encerrado')
) as v(nome, cor, ordem, prazo_dias, tipo)
where not exists (select 1 from public.etapas);

-- Permissões básicas (as regras de cada linha, mais abaixo, continuam valendo)
grant usage on schema public to authenticated;
grant select, insert, update, delete on all tables in schema public to authenticated;
grant usage, select on all sequences in schema public to authenticated;

-- ---------- Funções de apoio ----------
create or replace function public.eh_gestor() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.perfis where id = auth.uid() and papel = 'gestor' and ativo);
$$;

create or replace function public.eh_ativo() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.perfis where id = auth.uid() and ativo);
$$;

-- Regra do funil: só encerra depois de tentar WhatsApp e ligação
create or replace function public.checar_encerramento() returns trigger
language plpgsql set search_path = public as $$
begin
  if new.etapa_id is distinct from old.etapa_id
     and exists (select 1 from public.etapas where id = new.etapa_id and tipo = 'encerrado')
     and not (new.tentou_whatsapp and new.tentou_ligacao) then
    raise exception 'Para encerrar, falta tentar WhatsApp e ligação.';
  end if;
  if new.etapa_id is distinct from old.etapa_id then
    new.etapa_desde := now();
  end if;
  return new;
end $$;
drop trigger if exists clientes_encerrar on public.clientes;
create trigger clientes_encerrar before update on public.clientes
for each row execute function public.checar_encerramento();

-- ---------- Regras de acesso (cada corretor vê só o que é dele) ----------
alter table public.perfis enable row level security;
alter table public.etapas enable row level security;
alter table public.clientes enable row level security;
alter table public.notas enable row level security;
alter table public.compromissos enable row level security;
alter table public.tarefas enable row level security;
alter table public.registros enable row level security;
alter table public.analises enable row level security;

drop policy if exists perfis_ler on public.perfis;
create policy perfis_ler on public.perfis for select to authenticated using (public.eh_ativo());

drop policy if exists etapas_ler on public.etapas;
create policy etapas_ler on public.etapas for select to authenticated using (public.eh_ativo());
drop policy if exists etapas_gestor on public.etapas;
create policy etapas_gestor on public.etapas for all to authenticated using (public.eh_gestor()) with check (public.eh_gestor());

drop policy if exists clientes_ler on public.clientes;
create policy clientes_ler on public.clientes for select to authenticated
  using (public.eh_ativo() and (corretor_id = auth.uid() or public.eh_gestor()));
drop policy if exists clientes_inserir on public.clientes;
create policy clientes_inserir on public.clientes for insert to authenticated
  with check (public.eh_ativo() and (corretor_id = auth.uid() or public.eh_gestor()));
drop policy if exists clientes_alterar on public.clientes;
create policy clientes_alterar on public.clientes for update to authenticated
  using (public.eh_ativo() and (corretor_id = auth.uid() or public.eh_gestor()))
  with check (corretor_id = auth.uid() or public.eh_gestor());
drop policy if exists clientes_apagar on public.clientes;
create policy clientes_apagar on public.clientes for delete to authenticated using (public.eh_gestor());

drop policy if exists notas_ler on public.notas;
create policy notas_ler on public.notas for select to authenticated
  using (exists (select 1 from public.clientes c where c.id = cliente_id));
drop policy if exists notas_inserir on public.notas;
create policy notas_inserir on public.notas for insert to authenticated
  with check (autor_id = auth.uid() and exists (select 1 from public.clientes c where c.id = cliente_id));

do $$
declare t text;
begin
  foreach t in array array['tarefas','registros','analises'] loop
    execute format('drop policy if exists %1$s_dono on public.%1$s', t);
    execute format('create policy %1$s_dono on public.%1$s for all to authenticated
      using (public.eh_ativo() and (corretor_id = auth.uid() or public.eh_gestor()))
      with check (public.eh_ativo() and (corretor_id = auth.uid() or public.eh_gestor()))', t);
  end loop;
end $$;

-- ---------- Acessos: o gestor cria usuário e senha ----------
create or replace function public._email_de(p_usuario text) returns text
language sql immutable as $$ select lower(p_usuario) || '@corretores.elevaevolucao.com.br' $$;

create or replace function public._criar_usuario(p_nome text, p_usuario text, p_senha text, p_papel text)
returns uuid language plpgsql security definer set search_path = public, extensions as $$
declare
  v_id uuid := gen_random_uuid();
  v_email text;
begin
  p_usuario := lower(trim(p_usuario));
  if p_usuario !~ '^[a-z0-9._-]{3,30}$' then raise exception 'Usuário inválido: use de 3 a 30 letras, números, ponto ou traço.'; end if;
  if length(coalesce(p_senha,'')) < 8 then raise exception 'A senha precisa ter pelo menos 8 caracteres.'; end if;
  if trim(coalesce(p_nome,'')) = '' then raise exception 'Escreva o nome.'; end if;
  if p_papel not in ('gestor','corretor') then raise exception 'Perfil inválido.'; end if;
  if exists (select 1 from public.perfis where usuario = p_usuario) then raise exception 'Já existe alguém com o usuário %.', p_usuario; end if;
  v_email := public._email_de(p_usuario);
  insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
    raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
    confirmation_token, recovery_token, email_change_token_new, email_change,
    email_change_token_current, phone_change, phone_change_token, reauthentication_token)
  values ('00000000-0000-0000-0000-000000000000', v_id, 'authenticated', 'authenticated', v_email,
    crypt(p_senha, gen_salt('bf')), now(),
    '{"provider":"email","providers":["email"]}'::jsonb, jsonb_build_object('nome', p_nome), now(), now(),
    '', '', '', '', '', '', '', '');
  insert into auth.identities (id, user_id, provider_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
  values (gen_random_uuid(), v_id, v_id::text,
    jsonb_build_object('sub', v_id::text, 'email', v_email, 'email_verified', true), 'email', now(), now(), now());
  insert into public.perfis (id, nome, usuario, papel, trocar_senha) values (v_id, trim(p_nome), p_usuario, p_papel, true);
  return v_id;
end $$;
revoke all on function public._criar_usuario(text,text,text,text) from public, anon, authenticated;

create or replace function public.criar_acesso(p_nome text, p_usuario text, p_senha text, p_papel text default 'corretor')
returns uuid language plpgsql security definer set search_path = public as $$
begin
  if not public.eh_gestor() then raise exception 'Só o gestor pode criar acessos.'; end if;
  return public._criar_usuario(p_nome, p_usuario, p_senha, p_papel);
end $$;

-- Usado uma única vez: cria o primeiro gestor quando ainda não existe nenhum
create or replace function public.tem_gestor() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.perfis where papel = 'gestor');
$$;
create or replace function public.criar_primeiro_gestor(p_nome text, p_usuario text, p_senha text)
returns uuid language plpgsql security definer set search_path = public as $$
declare v uuid;
begin
  lock table public.perfis in exclusive mode;
  if exists (select 1 from public.perfis where papel = 'gestor') then raise exception 'O gestor já foi criado.'; end if;
  v := public._criar_usuario(p_nome, p_usuario, p_senha, 'gestor');
  update public.perfis set trocar_senha = false where id = v;
  return v;
end $$;

create or replace function public.redefinir_senha(p_id uuid, p_senha text)
returns void language plpgsql security definer set search_path = public, extensions as $$
begin
  if not public.eh_gestor() then raise exception 'Só o gestor pode gerar senha nova.'; end if;
  if length(coalesce(p_senha,'')) < 8 then raise exception 'A senha precisa ter pelo menos 8 caracteres.'; end if;
  update auth.users set encrypted_password = crypt(p_senha, gen_salt('bf')), updated_at = now() where id = p_id;
  update public.perfis set trocar_senha = true where id = p_id;
end $$;

create or replace function public.definir_ativo(p_id uuid, p_ativo boolean)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.eh_gestor() then raise exception 'Só o gestor pode bloquear ou liberar.'; end if;
  if p_id = auth.uid() and not p_ativo then raise exception 'Você não pode bloquear o seu próprio acesso.'; end if;
  update public.perfis set ativo = p_ativo where id = p_id;
  update auth.users set banned_until = case when p_ativo then null else 'infinity'::timestamptz end where id = p_id;
end $$;

create or replace function public.ajustar_corretor(p_id uuid, p_recebe boolean, p_limite int)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not (public.eh_gestor() or (p_id = auth.uid() and public.eh_ativo())) then raise exception 'Sem permissão.'; end if;
  if p_id = auth.uid() and not public.eh_gestor() then
    update public.perfis set recebe_contatos = p_recebe where id = p_id;
  else
    update public.perfis set recebe_contatos = p_recebe, limite_dia = coalesce(p_limite, limite_dia) where id = p_id;
  end if;
end $$;

create or replace function public.senha_trocada() returns void
language sql security definer set search_path = public as $$
  update public.perfis set trocar_senha = false where id = auth.uid();
$$;

create or replace function public.registrar_acesso() returns void
language sql security definer set search_path = public as $$
  update public.perfis set ultimo_acesso = now() where id = auth.uid();
$$;

revoke all on function public.criar_acesso(text,text,text,text), public.redefinir_senha(uuid,text),
  public.definir_ativo(uuid,boolean), public.ajustar_corretor(uuid,boolean,int),
  public.senha_trocada(), public.registrar_acesso() from public, anon;
grant execute on function public.criar_acesso(text,text,text,text), public.redefinir_senha(uuid,text),
  public.definir_ativo(uuid,boolean), public.ajustar_corretor(uuid,boolean,int),
  public.senha_trocada(), public.registrar_acesso() to authenticated;
grant execute on function public.tem_gestor(), public.criar_primeiro_gestor(text,text,text) to anon, authenticated;

-- Foto de perfil
alter table public.perfis add column if not exists foto text;
create or replace function public.definir_foto(p_id uuid, p_foto text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not (public.eh_gestor() or (p_id = auth.uid() and public.eh_ativo())) then raise exception 'Sem permissão.'; end if;
  if p_foto is not null and (p_foto !~ '^data:image/(jpeg|png|webp);base64,' or length(p_foto) > 200000) then raise exception 'Foto inválida ou grande demais.'; end if;
  update public.perfis set foto = p_foto where id = p_id;
end $$;
revoke all on function public.definir_foto(uuid,text) from public, anon;
grant execute on function public.definir_foto(uuid,text) to authenticated;

-- Excluir acesso (gestor)
create or replace function public.excluir_acesso(p_id uuid)
returns void language plpgsql security definer set search_path = public, auth as $$
begin
  if not exists (select 1 from public.perfis where id = auth.uid() and papel = 'gestor' and ativo) then
    raise exception 'Apenas o gestor pode excluir acessos.';
  end if;
  if p_id = auth.uid() then raise exception 'Você não pode excluir o seu próprio acesso.'; end if;
  delete from auth.users where id = p_id;
end $$;
revoke all on function public.excluir_acesso(uuid) from public, anon;
grant execute on function public.excluir_acesso(uuid) to authenticated;

-- Lote de contatos em andamento (gestor), para continuar depois de sair
create table if not exists public.lote_pendente (
  dono uuid primary key default auth.uid() references auth.users(id) on delete cascade,
  total integer not null default 0,
  enviados integer not null default 0,
  texto text not null default '',
  atualizado_em timestamptz not null default now()
);
alter table public.lote_pendente enable row level security;
drop policy if exists lote_proprio on public.lote_pendente;
create policy lote_proprio on public.lote_pendente for all to authenticated
  using (dono = auth.uid() and exists (select 1 from public.perfis where id = auth.uid() and papel = 'gestor' and ativo))
  with check (dono = auth.uid() and exists (select 1 from public.perfis where id = auth.uid() and papel = 'gestor' and ativo));
grant select, insert, update, delete on public.lote_pendente to authenticated;

-- Ranking da equipe (pontos sem expor os clientes de ninguém)
create or replace function public.ranking_equipe(p_ini date, p_fim date)
returns table(id uuid, nome text, foto text, pts int)
language sql stable security definer set search_path = public as $$
  select p.id, p.nome, p.foto,
    (10 * (select count(*) from public.clientes c join public.etapas e on e.id = c.etapa_id
            where c.corretor_id = p.id and e.tipo = 'concluido'
              and (c.etapa_desde at time zone 'America/Maceio')::date between p_ini and p_fim)
     + 2 * (select count(*) from public.analises a
            where a.corretor_id = p.id and (a.enviado_em at time zone 'America/Maceio')::date between p_ini and p_fim)
     + 3 * (select count(*) from public.clientes c join public.etapas e on e.id = c.etapa_id
            where c.corretor_id = p.id and e.nome = 'Visita agendada'))::int as pts
  from public.perfis p
  where p.ativo and public.eh_ativo()
  order by pts desc, p.nome;
$$;
revoke all on function public.ranking_equipe(date, date) from public, anon;
grant execute on function public.ranking_equipe(date, date) to authenticated;

-- Integração com o BotConversa: cliente vinculado a um atendente aparece com o corretor certo
create table if not exists public.integracoes (
  id int primary key default 1 check (id = 1),
  token text not null,
  criado_em timestamptz not null default now()
);
alter table public.integracoes enable row level security;
revoke all on public.integracoes from anon, authenticated;

create or replace function public.chave_botconversa()
returns text language plpgsql security definer set search_path = public, extensions as $$
declare t text;
begin
  if not public.eh_gestor() then raise exception 'Somente o gestor vê a chave da integração.'; end if;
  select token into t from public.integracoes where id = 1;
  if t is null then
    t := encode(gen_random_bytes(18), 'hex');
    insert into public.integracoes(id, token) values (1, t);
  end if;
  return t;
end $$;
revoke all on function public.chave_botconversa() from public, anon;
grant execute on function public.chave_botconversa() to authenticated;

create or replace function public.receber_botconversa(token text, nome text, telefone text, atendente text, empreendimento text default null)
returns text language plpgsql security definer set search_path = public as $$
declare
  v_tok text; v_cor uuid; v_cor_nome text; v_dig text; v_cli record; v_etapa bigint; v_n int; v_id bigint; v_nome text; v_at text;
begin
  select i.token into v_tok from public.integracoes i where i.id = 1;
  if v_tok is null or token is null or token <> v_tok then raise exception 'Chave inválida.'; end if;
  v_at := lower(trim(coalesce(atendente, '')));
  v_nome := nullif(trim(coalesce(nome, '')), '');
  v_dig := regexp_replace(coalesce(telefone, ''), '\D', '', 'g');
  if length(v_dig) < 8 then raise exception 'Telefone ausente.'; end if;
  if v_at = '' then raise exception 'Atendente ausente.'; end if;
  -- acha o corretor: usuário, nome completo ou primeiro nome (se for único)
  select p.id, p.nome into v_cor, v_cor_nome from public.perfis p
    where p.ativo and (lower(p.usuario) = v_at or lower(p.nome) = v_at) limit 1;
  if v_cor is null then
    select count(*) into v_n from public.perfis p where p.ativo and lower(split_part(p.nome, ' ', 1)) = split_part(v_at, ' ', 1);
    if v_n = 1 then
      select p.id, p.nome into v_cor, v_cor_nome from public.perfis p where p.ativo and lower(split_part(p.nome, ' ', 1)) = split_part(v_at, ' ', 1);
    end if;
  end if;
  if v_cor is null then raise exception 'Atendente % não encontrado no sistema.', atendente; end if;
  -- mesmo cliente (últimos 8 dígitos do telefone)?
  select c.id, c.corretor_id into v_cli from public.clientes c
    where right(regexp_replace(coalesce(c.telefone, ''), '\D', '', 'g'), 8) = right(v_dig, 8)
    order by c.criado_em desc limit 1;
  if v_cli.id is not null then
    if v_cli.corretor_id is distinct from v_cor then
      update public.clientes set corretor_id = v_cor where id = v_cli.id;
      insert into public.notas(cliente_id, autor_id, texto, auto)
        values (v_cli.id, v_cor, 'BotConversa: atendimento passou para ' || v_cor_nome || '.', true);
      return 'reatribuido';
    end if;
    return 'ja_existia';
  end if;
  select e.id into v_etapa from public.etapas e where e.tipo = 'novo' order by e.ordem limit 1;
  insert into public.clientes(nome, telefone, origem, empreendimento, corretor_id, etapa_id, retorno_em, criado_por)
    values (coalesce(v_nome, 'Contato ' || right(v_dig, 4)), v_dig, 'BotConversa', nullif(trim(coalesce(empreendimento, '')), ''),
            v_cor, v_etapa, (now() at time zone 'America/Maceio')::date, v_cor)
    returning id into v_id;
  insert into public.notas(cliente_id, autor_id, texto, auto)
    values (v_id, v_cor, 'Cliente vinculado pelo BotConversa a ' || v_cor_nome || '.', true);
  return 'criado';
end $$;
revoke all on function public.receber_botconversa(text, text, text, text, text) from public;
grant execute on function public.receber_botconversa(text, text, text, text, text) to anon, authenticated;

-- Agenda: compromissos pessoais (cada um vê os seus) e gerais (o gestor cria, todos veem)
alter table public.compromissos add column if not exists geral boolean not null default false;
alter table public.compromissos add column if not exists descricao text;
drop policy if exists compromissos_dono on public.compromissos;
drop policy if exists compromissos_ver on public.compromissos;
drop policy if exists compromissos_mudar on public.compromissos;
create policy compromissos_ver on public.compromissos for select to authenticated
  using (public.eh_ativo() and (corretor_id = auth.uid() or geral or public.eh_gestor()));
create policy compromissos_mudar on public.compromissos for all to authenticated
  using (public.eh_ativo() and ((corretor_id = auth.uid() and not geral) or public.eh_gestor()))
  with check (public.eh_ativo() and ((corretor_id = auth.uid() and not geral) or public.eh_gestor()));

select 'Banco do sistema Eleva pronto' as resultado;
