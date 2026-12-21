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

-- Conta mestre e poderes de cada gestor
do $$
begin
  if not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'perfis' and column_name = 'permissoes') then
    alter table public.perfis add column permissoes text[] not null default '{}';
    alter table public.perfis add column mestre boolean not null default false;
    -- na primeira vez, os gestores que já existem ficam com todos os poderes
    update public.perfis set permissoes = array['painel','clientes','distribuir','analises','agenda','etapas','acessos','pontos','integracao','corretor'] where papel = 'gestor';
  end if;
end $$;
update public.perfis set mestre = true
  where id = (select id from public.perfis where papel = 'gestor' and ativo order by criado_em limit 1)
    and not exists (select 1 from public.perfis where mestre);

create or replace function public.eh_mestre() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.perfis where id = auth.uid() and mestre and ativo);
$$;
create or replace function public.pode(p text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.perfis where id = auth.uid() and ativo and papel = 'gestor' and (mestre or p = any(permissoes)));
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
create policy etapas_gestor on public.etapas for all to authenticated using (public.pode('etapas')) with check (public.pode('etapas'));

drop policy if exists clientes_ler on public.clientes;
create policy clientes_ler on public.clientes for select to authenticated
  using (public.eh_ativo() and (corretor_id = auth.uid() or public.pode('clientes') or public.pode('distribuir')));
drop policy if exists clientes_inserir on public.clientes;
create policy clientes_inserir on public.clientes for insert to authenticated
  with check (public.eh_ativo() and (corretor_id = auth.uid() or public.pode('clientes') or public.pode('distribuir')));
drop policy if exists clientes_alterar on public.clientes;
create policy clientes_alterar on public.clientes for update to authenticated
  using (public.eh_ativo() and (corretor_id = auth.uid() or public.pode('clientes')))
  with check (corretor_id = auth.uid() or public.pode('clientes'));
drop policy if exists clientes_apagar on public.clientes;
create policy clientes_apagar on public.clientes for delete to authenticated using (public.pode('clientes'));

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
      using (public.eh_ativo() and (corretor_id = auth.uid() or public.pode(%2$L)))
      with check (public.eh_ativo() and (corretor_id = auth.uid() or public.pode(%2$L)))', t, case t when 'analises' then 'analises' else 'painel' end);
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
  if not public.pode('acessos') then raise exception 'Você não tem permissão para criar acessos.'; end if;
  if p_papel = 'gestor' and not public.eh_mestre() then raise exception 'Só a conta mestre pode criar gestores.'; end if;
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
  update public.perfis set trocar_senha = false, mestre = true where id = v;
  return v;
end $$;

create or replace function public.redefinir_senha(p_id uuid, p_senha text)
returns void language plpgsql security definer set search_path = public, extensions as $$
begin
  if not public.pode('acessos') then raise exception 'Você não tem permissão para gerar senha nova.'; end if;
  if exists (select 1 from public.perfis where id = p_id and (mestre or papel = 'gestor')) and not public.eh_mestre() then raise exception 'Só a conta mestre pode mexer no acesso de um gestor.'; end if;
  if exists (select 1 from public.perfis where id = p_id and mestre) and p_id <> auth.uid() then raise exception 'A conta mestre não pode ser alterada por outra pessoa.'; end if;
  if length(coalesce(p_senha,'')) < 8 then raise exception 'A senha precisa ter pelo menos 8 caracteres.'; end if;
  update auth.users set encrypted_password = crypt(p_senha, gen_salt('bf')), updated_at = now() where id = p_id;
  update public.perfis set trocar_senha = true where id = p_id;
end $$;

create or replace function public.definir_ativo(p_id uuid, p_ativo boolean)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.pode('acessos') then raise exception 'Você não tem permissão para bloquear ou liberar.'; end if;
  if exists (select 1 from public.perfis where id = p_id and (mestre or papel = 'gestor')) and not public.eh_mestre() then raise exception 'Só a conta mestre pode mexer no acesso de um gestor.'; end if;
  if exists (select 1 from public.perfis where id = p_id and mestre) and p_id <> auth.uid() then raise exception 'A conta mestre não pode ser alterada por outra pessoa.'; end if;
  if p_id = auth.uid() and not p_ativo then raise exception 'Você não pode bloquear o seu próprio acesso.'; end if;
  update public.perfis set ativo = p_ativo where id = p_id;
  update auth.users set banned_until = case when p_ativo then null else 'infinity'::timestamptz end where id = p_id;
end $$;

create or replace function public.ajustar_corretor(p_id uuid, p_recebe boolean, p_limite int)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not (public.pode('distribuir') or (p_id = auth.uid() and public.eh_ativo())) then raise exception 'Sem permissão.'; end if;
  if p_id = auth.uid() and not public.pode('distribuir') then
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
  if not (public.pode('acessos') or (p_id = auth.uid() and public.eh_ativo())) then raise exception 'Sem permissão.'; end if;
  if p_foto is not null and (p_foto !~ '^data:image/(jpeg|png|webp);base64,' or length(p_foto) > 200000) then raise exception 'Foto inválida ou grande demais.'; end if;
  update public.perfis set foto = p_foto where id = p_id;
end $$;
revoke all on function public.definir_foto(uuid,text) from public, anon;
grant execute on function public.definir_foto(uuid,text) to authenticated;

-- Excluir acesso (gestor)
create or replace function public.excluir_acesso(p_id uuid)
returns void language plpgsql security definer set search_path = public, auth as $$
begin
  if not public.pode('acessos') then raise exception 'Você não tem permissão para excluir acessos.'; end if;
  if p_id = auth.uid() then raise exception 'Você não pode excluir o seu próprio acesso.'; end if;
  if exists (select 1 from public.perfis where id = p_id and (mestre or papel = 'gestor')) and not public.eh_mestre() then raise exception 'Só a conta mestre pode mexer no acesso de um gestor.'; end if;
  if exists (select 1 from public.perfis where id = p_id and mestre) and p_id <> auth.uid() then raise exception 'A conta mestre não pode ser alterada por outra pessoa.'; end if;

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
  using (dono = auth.uid() and public.pode('distribuir'))
  with check (dono = auth.uid() and public.pode('distribuir'));
grant select, insert, update, delete on public.lote_pendente to authenticated;

-- Pontuação: o corretor comunica o que fez, o gestor aprova; o ranking soma só o que foi aprovado
create table if not exists public.pontos (
  id bigserial primary key,
  corretor_id uuid not null references public.perfis(id) on delete cascade,
  tipo text not null,
  pontos int not null check (pontos between -1000 and 1000),
  descricao text,
  cliente_id bigint references public.clientes(id) on delete set null,
  status text not null default 'pendente' check (status in ('pendente','aprovado','recusado')),
  motivo text,
  criado_em timestamptz not null default now(),
  criado_por uuid default auth.uid(),
  decidido_por uuid,
  decidido_em timestamptz
);
create index if not exists pontos_corretor on public.pontos(corretor_id, criado_em);
alter table public.pontos enable row level security;
drop policy if exists pontos_ler on public.pontos;
create policy pontos_ler on public.pontos for select to authenticated
  using (public.eh_ativo() and (corretor_id = auth.uid() or public.pode('pontos')));
drop policy if exists pontos_comunicar on public.pontos;
create policy pontos_comunicar on public.pontos for insert to authenticated
  with check (public.eh_ativo() and ((corretor_id = auth.uid() and status = 'pendente') or public.pode('pontos')));
drop policy if exists pontos_decidir on public.pontos;
create policy pontos_decidir on public.pontos for update to authenticated
  using (public.pode('pontos')) with check (public.pode('pontos'));
drop policy if exists pontos_apagar on public.pontos;
create policy pontos_apagar on public.pontos for delete to authenticated
  using (public.pode('pontos') or (corretor_id = auth.uid() and status = 'pendente'));
grant select, insert, update, delete on public.pontos to authenticated;
grant usage, select on sequence public.pontos_id_seq to authenticated;
create or replace function public.pontos_regras() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.status <> 'pendente' then
    if new.corretor_id = auth.uid() and not public.eh_mestre() then raise exception 'Você não pode aprovar ou dar pontos para você mesmo.'; end if;
    if tg_op = 'INSERT' or old.status is distinct from new.status then new.decidido_por := auth.uid(); new.decidido_em := now(); end if;
  end if;
  return new;
end $$;
drop trigger if exists pontos_regras on public.pontos;
create trigger pontos_regras before insert or update on public.pontos for each row execute function public.pontos_regras();

create or replace function public.ranking_equipe(p_ini date, p_fim date)
returns table(id uuid, nome text, foto text, pts int)
language sql stable security definer set search_path = public as $$
  select p.id, p.nome, p.foto,
    coalesce((select sum(x.pontos) from public.pontos x where x.corretor_id = p.id and x.status = 'aprovado'
      and (x.criado_em at time zone 'America/Maceio')::date between p_ini and p_fim), 0)::int as pts
  from public.perfis p
  where p.ativo and public.eh_ativo()
  order by pts desc, p.nome;
$$;
revoke all on function public.ranking_equipe(date, date) from public, anon;
grant execute on function public.ranking_equipe(date, date) to authenticated;

-- A conta mestre escolhe os poderes de cada gestor
create or replace function public.definir_permissoes(p_id uuid, p_perms text[])
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.eh_mestre() then raise exception 'Só a conta mestre define os poderes dos gestores.'; end if;
  if exists (select 1 from public.perfis where id = p_id and mestre) then raise exception 'A conta mestre já tem todos os poderes.'; end if;
  if exists (select 1 from unnest(coalesce(p_perms, '{}')) x where x not in ('painel','clientes','distribuir','analises','agenda','etapas','acessos','pontos','integracao','corretor')) then raise exception 'Poder desconhecido.'; end if;
  update public.perfis set permissoes = coalesce(p_perms, '{}') where id = p_id and papel = 'gestor';
end $$;
create or replace function public.definir_papel(p_id uuid, p_papel text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.eh_mestre() then raise exception 'Só a conta mestre muda o perfil de alguém.'; end if;
  if p_papel not in ('gestor','corretor') then raise exception 'Perfil inválido.'; end if;
  if exists (select 1 from public.perfis where id = p_id and mestre) then raise exception 'A conta mestre continua gestora.'; end if;
  update public.perfis set papel = p_papel, permissoes = case when p_papel = 'gestor' then array['painel','clientes','agenda','corretor'] else '{}' end where id = p_id;
end $$;
revoke all on function public.definir_permissoes(uuid, text[]), public.definir_papel(uuid, text) from public, anon;
grant execute on function public.definir_permissoes(uuid, text[]), public.definir_papel(uuid, text) to authenticated;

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
  if not public.pode('integracao') then raise exception 'Você não tem permissão para ver a integração.'; end if;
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
  using (public.eh_ativo() and (corretor_id = auth.uid() or geral or public.pode('agenda')));
create policy compromissos_mudar on public.compromissos for all to authenticated
  using (public.eh_ativo() and ((corretor_id = auth.uid() and not geral) or public.pode('agenda')))
  with check (public.eh_ativo() and ((corretor_id = auth.uid() and not geral) or public.pode('agenda')));

-- Metas da equipe (usadas nos cartões do painel)
create table if not exists public.config_eleva (
  id int primary key default 1 check (id = 1),
  meta_docs_semana int not null default 12 check (meta_docs_semana between 0 and 10000),
  meta_visitas_semana int not null default 4 check (meta_visitas_semana between 0 and 10000)
);
insert into public.config_eleva(id) values (1) on conflict (id) do nothing;
alter table public.config_eleva enable row level security;
drop policy if exists config_ler on public.config_eleva;
create policy config_ler on public.config_eleva for select to authenticated using (public.eh_ativo());
drop policy if exists config_mudar on public.config_eleva;
create policy config_mudar on public.config_eleva for update to authenticated using (public.pode('painel')) with check (public.pode('painel'));
grant select, update on public.config_eleva to authenticated;

-- Atualização em tempo real (funil, pontos e agenda mudam na tela de todos na hora)
do $$
declare t text;
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    foreach t in array array['clientes','pontos','compromissos'] loop
      if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t) then
        execute format('alter publication supabase_realtime add table public.%I', t);
      end if;
    end loop;
  end if;
end $$;

-- Fila de leads: roleta ao longo do dia e banco de leads represados (o corretor puxa)
alter table public.config_eleva add column if not exists max_puxar_dia int not null default 10 check (max_puxar_dia between 0 and 1000);
create table if not exists public.leads_fila (
  id bigserial primary key,
  nome text not null,
  telefone text,
  empreendimento text,
  data_contato date,
  origem text,
  destino text not null check (destino in ('roleta','banco')),
  liberar_em timestamptz,
  status text not null default 'aguardando' check (status in ('aguardando','entregue')),
  corretor_id uuid references public.perfis(id) on delete set null,
  cliente_id bigint references public.clientes(id) on delete set null,
  entregue_em timestamptz,
  criado_em timestamptz not null default now(),
  criado_por uuid default auth.uid()
);
create index if not exists leads_fila_pend on public.leads_fila(status, destino, liberar_em);
alter table public.leads_fila enable row level security;
drop policy if exists leads_fila_gestor on public.leads_fila;
create policy leads_fila_gestor on public.leads_fila for all to authenticated using (public.pode('distribuir')) with check (public.pode('distribuir'));
grant select, insert, update, delete on public.leads_fila to authenticated;
grant usage, select on sequence public.leads_fila_id_seq to authenticated;

-- sem leads duplicados (pelos últimos 8 dígitos do telefone)
create or replace function public.tel8(t text) returns text language sql immutable as $$ select right(regexp_replace(coalesce(t, ''), '\D', '', 'g'), 8) $$;
create index if not exists clientes_tel8 on public.clientes (public.tel8(telefone));
create index if not exists leads_fila_tel8 on public.leads_fila (public.tel8(telefone)) where status = 'aguardando';
alter table public.leads_fila drop constraint if exists leads_fila_status_check;
alter table public.leads_fila add constraint leads_fila_status_check check (status in ('aguardando','entregue','duplicado'));
create or replace function public.leads_fila_sem_duplicado() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if length(public.tel8(new.telefone)) = 8 and (
       exists (select 1 from public.clientes c where public.tel8(c.telefone) = public.tel8(new.telefone))
    or exists (select 1 from public.leads_fila f where f.status = 'aguardando' and public.tel8(f.telefone) = public.tel8(new.telefone))) then
    return null; -- já é cliente ou já está na lista: não entra de novo
  end if;
  return new;
end $$;
drop trigger if exists leads_fila_sem_duplicado on public.leads_fila;
create trigger leads_fila_sem_duplicado before insert on public.leads_fila for each row execute function public.leads_fila_sem_duplicado();
-- limpeza: tira da lista quem já é cliente e repetidos dentro da própria lista
update public.leads_fila f set status = 'duplicado', entregue_em = now()
  where f.status = 'aguardando' and length(public.tel8(f.telefone)) = 8
    and exists (select 1 from public.clientes c where public.tel8(c.telefone) = public.tel8(f.telefone));
update public.leads_fila f set status = 'duplicado', entregue_em = now()
  where f.status = 'aguardando' and length(public.tel8(f.telefone)) = 8
    and exists (select 1 from public.leads_fila g where g.status = 'aguardando' and g.id < f.id and public.tel8(g.telefone) = public.tel8(f.telefone));

-- entrega um lead da fila a um corretor (cria o cliente e a anotação)
create or replace function public._entregar_lead(p_lead public.leads_fila, p_cor uuid, p_texto text)
returns bigint language plpgsql security definer set search_path = public as $$
declare v_etapa bigint; v_id bigint; v_ja bigint;
begin
  -- nunca duplica: se o telefone já é cliente de alguém, o lead sai da lista sem criar outro cliente
  if length(public.tel8(p_lead.telefone)) = 8 then
    select id into v_ja from public.clientes where public.tel8(telefone) = public.tel8(p_lead.telefone) limit 1;
    if v_ja is not null then
      update public.leads_fila set status = 'duplicado', cliente_id = v_ja, entregue_em = now() where id = p_lead.id;
      return null;
    end if;
  end if;
  select id into v_etapa from public.etapas where tipo = 'novo' order by ordem limit 1;
  insert into public.clientes(nome, telefone, origem, empreendimento, corretor_id, etapa_id, retorno_em, criado_por)
    values (p_lead.nome, p_lead.telefone, coalesce(p_lead.origem, 'Lista'), p_lead.empreendimento, p_cor, v_etapa, (now() at time zone 'America/Maceio')::date, p_cor)
    returning id into v_id;
  insert into public.notas(cliente_id, autor_id, texto, auto)
    values (v_id, p_cor, p_texto || case when p_lead.data_contato is not null then ' Data do contato na lista: ' || to_char(p_lead.data_contato, 'DD/MM/YYYY') || '.' else '' end, true);
  update public.leads_fila set status = 'entregue', corretor_id = p_cor, cliente_id = v_id, entregue_em = now() where id = p_lead.id;
  return v_id;
end $$;
revoke all on function public._entregar_lead(public.leads_fila, uuid, text) from public, anon, authenticated;

-- solta os leads programados cuja hora já chegou, pela roleta (quem recebeu menos hoje primeiro)
create or replace function public.liberar_fila()
returns int language plpgsql security definer set search_path = public as $$
declare r public.leads_fila; v_cor uuid; n int := 0; v_hoje date := (now() at time zone 'America/Maceio')::date;
begin
  -- só entrega em horário comercial (o que sobrar de um dia sai na manhã seguinte, não de madrugada)
  if extract(hour from now() at time zone 'America/Maceio') not between 7 and 20 then return 0; end if;
  for r in select * from public.leads_fila where status = 'aguardando' and destino = 'roleta' and liberar_em <= now() order by liberar_em, id limit 300 for update skip locked loop
    select p.id into v_cor from public.perfis p
      where p.ativo and p.recebe_contatos and p.papel in ('corretor','gestor')
        and (select count(*) from public.clientes c where c.corretor_id = p.id and (c.criado_em at time zone 'America/Maceio')::date = v_hoje) < p.limite_dia
      order by (select count(*) from public.clientes c where c.corretor_id = p.id and (c.criado_em at time zone 'America/Maceio')::date = v_hoje),
               (select max(c.criado_em) from public.clientes c where c.corretor_id = p.id) nulls first, p.nome
      limit 1;
    exit when v_cor is null;
    if public._entregar_lead(r, v_cor, 'Contato recebido pela roleta programada.') is not null then n := n + 1; end if;
  end loop;
  return n;
end $$;
revoke all on function public.liberar_fila() from public, anon;
grant execute on function public.liberar_fila() to authenticated;

-- banco de leads: o corretor vê nome, empreendimento e data (sem telefone) e puxa
drop function if exists public.listar_banco();
drop function if exists public.listar_banco(text);
create or replace function public.listar_banco(p_busca text default null, p_pagina int default 1)
returns table(id bigint, nome text, telefone text, empreendimento text, data_contato date, criado_em timestamptz, puxados_hoje int, limite int, total int)
language sql stable security definer set search_path = public as $$
  with base as (
    select f.* from public.leads_fila f
    where f.status = 'aguardando' and f.destino = 'banco' and public.eh_ativo()
      and (coalesce(p_busca, '') = '' or f.nome ilike '%' || p_busca || '%' or f.empreendimento ilike '%' || p_busca || '%' or regexp_replace(coalesce(f.telefone, ''), '\D', '', 'g') like '%' || regexp_replace(p_busca, '\D', '', 'g') || '%' and regexp_replace(p_busca, '\D', '', 'g') <> '')
  )
  select b.id, b.nome, b.telefone, b.empreendimento, null::date, b.criado_em,
    (select count(*)::int from public.leads_fila x where x.destino = 'banco' and x.corretor_id = auth.uid() and (x.entregue_em at time zone 'America/Maceio')::date = (now() at time zone 'America/Maceio')::date),
    (select max_puxar_dia from public.config_eleva where id = 1),
    (select count(*)::int from base)
  from base b
  -- misturado (recentes e antigos juntos), sem mostrar a data; a ordem muda a cada dia
  order by md5(b.id::text || to_char(now() at time zone 'America/Maceio', 'YYYYMMDD'))
  limit 50 offset (greatest(coalesce(p_pagina, 1), 1) - 1) * 50;
$$;
create or replace function public.puxar_lead(p_id bigint)
returns bigint language plpgsql security definer set search_path = public as $$
declare r public.leads_fila; v_max int; v_ja int;
begin
  if not public.eh_ativo() then raise exception 'Acesso bloqueado.'; end if;
  select max_puxar_dia into v_max from public.config_eleva where id = 1;
  select count(*) into v_ja from public.leads_fila where destino = 'banco' and corretor_id = auth.uid() and (entregue_em at time zone 'America/Maceio')::date = (now() at time zone 'America/Maceio')::date;
  if v_ja >= coalesce(v_max, 10) then raise exception 'Você já puxou % leads hoje, o máximo do dia.', v_ja; end if;
  select * into r from public.leads_fila where id = p_id and status = 'aguardando' and destino = 'banco' for update skip locked;
  if r.id is null then raise exception 'Esse lead já foi puxado por outra pessoa.'; end if;
  return public._entregar_lead(r, auth.uid(), 'Lead puxado do banco de leads.');
end $$;
revoke all on function public.listar_banco(text, int), public.puxar_lead(bigint) from public, anon;
grant execute on function public.listar_banco(text, int), public.puxar_lead(bigint) to authenticated;
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'leads_fila') then
    alter publication supabase_realtime add table public.leads_fila;
  end if;
end $$;

-- o gestor entrega leads do banco (roleta agora ou manual) e programa a roleta do dia
create or replace function public.distribuir_leads(p_itens jsonb, p_texto text)
returns int language plpgsql security definer set search_path = public as $$
declare it jsonb; r public.leads_fila; n int := 0;
begin
  if not public.pode('distribuir') then raise exception 'Você não tem permissão para distribuir.'; end if;
  for it in select * from jsonb_array_elements(p_itens) loop
    select * into r from public.leads_fila where id = (it->>'id')::bigint and status = 'aguardando' for update skip locked;
    continue when r.id is null;
    if public._entregar_lead(r, (it->>'cor')::uuid, coalesce(p_texto, 'Contato recebido pela roleta.')) is not null then n := n + 1; end if;
  end loop;
  return n;
end $$;
create or replace function public.programar_leads(p_ids bigint[], p_horas timestamptz[])
returns int language plpgsql security definer set search_path = public as $$
declare k int; n int := 0;
begin
  if not public.pode('distribuir') then raise exception 'Você não tem permissão para distribuir.'; end if;
  for k in 1 .. coalesce(array_length(p_ids, 1), 0) loop
    update public.leads_fila set destino = 'roleta', liberar_em = p_horas[k] where id = p_ids[k] and status = 'aguardando';
    if found then n := n + 1; end if;
  end loop;
  return n;
end $$;
revoke all on function public.distribuir_leads(jsonb, text), public.programar_leads(bigint[], timestamptz[]) from public, anon;
grant execute on function public.distribuir_leads(jsonb, text), public.programar_leads(bigint[], timestamptz[]) to authenticated;

-- Reset do sistema (só a conta mestre): zera a operação mantendo a equipe, ou zera tudo
create or replace function public.resetar_sistema(p_modo text, p_confirmacao text)
returns text language plpgsql security definer set search_path = public as $$
begin
  if not public.eh_mestre() then raise exception 'Só a conta mestre pode resetar o sistema.'; end if;
  if p_confirmacao is distinct from 'RESETAR' then raise exception 'Digite RESETAR para confirmar.'; end if;
  if p_modo not in ('operacao', 'tudo') then raise exception 'Modo inválido.'; end if;
  delete from public.leads_fila where true;
  delete from public.pontos where true;
  delete from public.notas where true;
  delete from public.clientes where true;
  delete from public.compromissos where true;
  delete from public.tarefas where true;
  delete from public.registros where true;
  delete from public.analises where true;
  delete from public.lote_pendente where true;
  if p_modo = 'tudo' then
    delete from auth.users where id in (select id from public.perfis where not mestre);
    delete from public.etapas where true;
    insert into public.etapas (nome, cor, ordem, prazo_dias, tipo) values
      ('Novo', '#8791A5', 0, 0, 'novo'), ('1ª tentativa', '#4A86C5', 1, 1, 'normal'), ('Em conversa', '#2FA39A', 2, 1, 'normal'),
      ('Documentação enviada', '#D9A32B', 3, 3, 'normal'), ('Aprovado', '#6AAE3F', 4, 1, 'normal'), ('Visita agendada', '#E27A3B', 5, 0, 'normal'),
      ('Concluído', '#1F8A52', 90, null, 'concluido'), ('Encerrado', '#C0574B', 99, null, 'encerrado');
    update public.config_eleva set meta_docs_semana = 12, meta_visitas_semana = 4, max_puxar_dia = 10 where id = 1;
    return 'Sistema zerado. Ficou só a conta mestre.';
  end if;
  return 'Operação zerada. A equipe e os acessos foram mantidos.';
end $$;
revoke all on function public.resetar_sistema(text, text) from public, anon;
grant execute on function public.resetar_sistema(text, text) to authenticated;

-- relógio do servidor: a cada 5 minutos solta os leads programados (se o Supabase permitir o agendador)
do $$
begin
  begin
    create extension if not exists pg_cron;
  exception when others then null;
  end;
  if exists (select 1 from pg_namespace where nspname = 'cron') then
    begin
      perform cron.unschedule('eleva-fila') where exists (select 1 from cron.job where jobname = 'eleva-fila');
      perform cron.schedule('eleva-fila', '*/5 * * * *', 'select public.liberar_fila()');
    exception when others then null;
    end;
  end if;
end $$;

select 'Banco do sistema Eleva pronto' as resultado;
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
