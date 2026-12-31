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

-- A etapa "1ª tentativa" passou a se chamar "Em tentativa"
update public.etapas set nome = 'Em tentativa' where tipo = 'normal' and nome ~* '^\s*1\s*[ªºa]?\s*tentativa\s*$';
-- Etapas iniciais (só se ainda não houver nenhuma)
insert into public.etapas (nome, cor, ordem, prazo_dias, tipo)
select * from (values
  ('Novo', '#8791A5', 0, 0, 'novo'),
  ('Em tentativa', '#4A86C5', 1, 1, 'normal'),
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
  -- quem é só do marketing não conta como equipe de vendas: todas as regras abaixo fecham para ele
  select exists (select 1 from public.perfis where id = auth.uid() and ativo and papel in ('gestor','corretor'));
$$;

-- Perfil "marketing" (filmmaker, gestor de tráfego): entra no sistema e vê só a aba Marketing
alter table public.perfis drop constraint if exists perfis_papel_check;
alter table public.perfis add constraint perfis_papel_check check (papel in ('gestor','corretor','marketing'));
create or replace function public.eh_marketing() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.perfis where id = auth.uid() and ativo and papel = 'marketing');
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
-- Quem vê a aba Marketing: a equipe de marketing, a conta mestre e o gestor com o poder "marketing"
create or replace function public.ve_marketing() returns boolean
language sql stable security definer set search_path = public as $$
  select public.eh_marketing() or public.pode('marketing');
$$;

-- Regra do funil: encerra depois de tentar WhatsApp e ligação, ou antes disso com o motivo escrito
alter table public.clientes add column if not exists encerrado_motivo text check (length(encerrado_motivo) <= 500);
create or replace function public.checar_encerramento() returns trigger
language plpgsql set search_path = public, pg_temp as $$
begin
  if new.etapa_id is distinct from old.etapa_id then
    new.etapa_desde := now();
    if not exists (select 1 from public.etapas where id = new.etapa_id and tipo = 'encerrado') then
      new.encerrado_motivo := null;  -- reabriu ou andou no funil: o motivo antigo fica só no histórico
    elsif not (new.tentou_whatsapp and new.tentou_ligacao) and length(trim(coalesce(new.encerrado_motivo, ''))) < 5 then
      raise exception 'Para encerrar sem tentar WhatsApp e ligação, informe o motivo.';
    end if;
  else
    new.encerrado_motivo := old.encerrado_motivo;  -- depois de encerrado, ninguém reescreve o motivo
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
create policy perfis_ler on public.perfis for select to authenticated
  using ((select public.eh_ativo()) or (id = (select auth.uid()) and (select public.eh_marketing())));

drop policy if exists etapas_ler on public.etapas;
create policy etapas_ler on public.etapas for select to authenticated using ((select public.eh_ativo()));
drop policy if exists etapas_gestor on public.etapas;
create policy etapas_gestor on public.etapas for all to authenticated using ((select public.pode('etapas'))) with check ((select public.pode('etapas')));

drop policy if exists clientes_ler on public.clientes;
create policy clientes_ler on public.clientes for select to authenticated
  using ((select public.eh_ativo()) and (corretor_id = (select auth.uid()) or (select public.pode('clientes')) or (select public.pode('distribuir'))));
drop policy if exists clientes_inserir on public.clientes;
create policy clientes_inserir on public.clientes for insert to authenticated
  with check ((select public.eh_ativo()) and (corretor_id = (select auth.uid()) or (select public.pode('clientes')) or (select public.pode('distribuir'))));
drop policy if exists clientes_alterar on public.clientes;
create policy clientes_alterar on public.clientes for update to authenticated
  using ((select public.eh_ativo()) and (corretor_id = (select auth.uid()) or (select public.pode('clientes'))))
  with check (corretor_id = (select auth.uid()) or (select public.pode('clientes')));
drop policy if exists clientes_apagar on public.clientes;
create policy clientes_apagar on public.clientes for delete to authenticated using ((select public.pode('clientes')));

drop policy if exists notas_ler on public.notas;
create policy notas_ler on public.notas for select to authenticated
  using (exists (select 1 from public.clientes c where c.id = cliente_id));
drop policy if exists notas_inserir on public.notas;
create policy notas_inserir on public.notas for insert to authenticated
  with check (autor_id = (select auth.uid()) and exists (select 1 from public.clientes c where c.id = cliente_id));

do $$
declare t text;
begin
  foreach t in array array['tarefas','registros','analises'] loop
    execute format('drop policy if exists %1$s_dono on public.%1$s', t);
    execute format('create policy %1$s_dono on public.%1$s for all to authenticated
      using ((select public.eh_ativo()) and (corretor_id = (select auth.uid()) or (select public.pode(%2$L))))
      with check ((select public.eh_ativo()) and (corretor_id = (select auth.uid()) or (select public.pode(%2$L))))', t, case t when 'analises' then 'analises' else 'painel' end);
  end loop;
end $$;

-- Cliente nunca fica no nome de alguém do marketing (essa pessoa não consegue atender)
create or replace function public._cliente_dono_valido() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from public.perfis where id = new.corretor_id and papel = 'marketing') then raise exception 'A equipe de marketing não recebe clientes.'; end if;
  return new;
end $$;
drop trigger if exists clientes_dono_valido on public.clientes;
create trigger clientes_dono_valido before insert or update of corretor_id on public.clientes for each row execute function public._cliente_dono_valido();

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
  if p_papel not in ('gestor','corretor','marketing') then raise exception 'Perfil inválido.'; end if;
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
  insert into public.perfis (id, nome, usuario, papel, trocar_senha, recebe_contatos) values (v_id, trim(p_nome), p_usuario, p_papel, true, p_papel <> 'marketing');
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
  if not (public.pode('acessos') or (p_id = auth.uid() and (public.eh_ativo() or public.eh_marketing()))) then raise exception 'Sem permissão.'; end if;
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
  using (dono = (select auth.uid()) and (select public.pode('distribuir')))
  with check (dono = (select auth.uid()) and (select public.pode('distribuir')));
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
  using ((select public.eh_ativo()) and (corretor_id = (select auth.uid()) or (select public.pode('pontos'))));
drop policy if exists pontos_comunicar on public.pontos;
create policy pontos_comunicar on public.pontos for insert to authenticated
  with check ((select public.eh_ativo()) and ((corretor_id = (select auth.uid()) and status = 'pendente') or (select public.pode('pontos'))));
drop policy if exists pontos_decidir on public.pontos;
create policy pontos_decidir on public.pontos for update to authenticated
  using ((select public.pode('pontos'))) with check ((select public.pode('pontos')));
drop policy if exists pontos_apagar on public.pontos;
create policy pontos_apagar on public.pontos for delete to authenticated
  using ((select public.pode('pontos')) or (corretor_id = (select auth.uid()) and status = 'pendente'));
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

-- Quanto vale cada ação do ranking (o gestor com o poder "pontos" muda na tela Pontuação)
create table if not exists public.pontos_valores (
  id text primary key check (length(id) between 1 and 60),
  pontos int not null check (pontos between 0 and 1000)
);
insert into public.pontos_valores (id, pontos) values
  ('visita_agendada', 3), ('visita_realizada', 5), ('analise', 2), ('documentos', 3), ('venda', 10), ('outro', 1)
  on conflict (id) do nothing;
alter table public.pontos_valores enable row level security;
revoke all on public.pontos_valores from anon, authenticated;
drop policy if exists pontos_valores_ler on public.pontos_valores;
create policy pontos_valores_ler on public.pontos_valores for select to authenticated using ((select public.eh_ativo()));
drop policy if exists pontos_valores_criar on public.pontos_valores;
create policy pontos_valores_criar on public.pontos_valores for insert to authenticated with check ((select public.pode('pontos')));
drop policy if exists pontos_valores_mudar on public.pontos_valores;
create policy pontos_valores_mudar on public.pontos_valores for update to authenticated using ((select public.pode('pontos'))) with check ((select public.pode('pontos')));
grant select, insert, update on public.pontos_valores to authenticated;

-- Curtidas do Café com Evolução: a equipe toda vê; cada um só põe e tira a própria
create table if not exists public.cafe_curtidas (
  id bigserial primary key,
  post text not null check (length(post) between 1 and 80),
  corretor_id uuid not null default auth.uid() references public.perfis(id) on delete cascade,
  criado_em timestamptz not null default now(),
  unique (post, corretor_id)
);
alter table public.cafe_curtidas enable row level security;
revoke all on public.cafe_curtidas from anon, authenticated;
drop policy if exists cafe_curtidas_ler on public.cafe_curtidas;
create policy cafe_curtidas_ler on public.cafe_curtidas for select to authenticated using ((select public.eh_ativo()));
drop policy if exists cafe_curtidas_curtir on public.cafe_curtidas;
create policy cafe_curtidas_curtir on public.cafe_curtidas for insert to authenticated with check ((select public.eh_ativo()) and corretor_id = (select auth.uid()));
drop policy if exists cafe_curtidas_tirar on public.cafe_curtidas;
create policy cafe_curtidas_tirar on public.cafe_curtidas for delete to authenticated using ((select public.eh_ativo()) and corretor_id = (select auth.uid()));
grant select, insert, delete on public.cafe_curtidas to authenticated;
grant usage, select on sequence public.cafe_curtidas_id_seq to authenticated;
do $$ begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'cafe_curtidas') then
    alter publication supabase_realtime add table public.cafe_curtidas;
  end if;
end $$;
-- fim das curtidas

-- Textos padrão do WhatsApp no funil (sem linha, a tela usa o texto original)
create table if not exists public.mensagens_padrao (
  id text primary key check (length(id) between 1 and 60),
  texto text not null check (length(texto) between 1 and 1500)
);
alter table public.mensagens_padrao enable row level security;
revoke all on public.mensagens_padrao from anon, authenticated;
drop policy if exists mensagens_padrao_ler on public.mensagens_padrao;
create policy mensagens_padrao_ler on public.mensagens_padrao for select to authenticated using ((select public.eh_ativo()));
drop policy if exists mensagens_padrao_criar on public.mensagens_padrao;
create policy mensagens_padrao_criar on public.mensagens_padrao for insert to authenticated with check ((select public.pode('etapas')));
drop policy if exists mensagens_padrao_mudar on public.mensagens_padrao;
create policy mensagens_padrao_mudar on public.mensagens_padrao for update to authenticated using ((select public.pode('etapas'))) with check ((select public.pode('etapas')));
grant select, insert, update on public.mensagens_padrao to authenticated;

create or replace function public.ranking_equipe(p_ini date, p_fim date)
returns table(id uuid, nome text, foto text, pts int)
language sql stable security definer set search_path = public as $$
  select p.id, p.nome, p.foto,
    coalesce((select sum(x.pontos) from public.pontos x where x.corretor_id = p.id and x.status = 'aprovado'
      and (x.criado_em at time zone 'America/Maceio')::date between p_ini and p_fim), 0)::int as pts
  from public.perfis p
  where p.ativo and p.papel <> 'marketing' and public.eh_ativo()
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
  if exists (select 1 from unnest(coalesce(p_perms, '{}')) x where x not in ('painel','clientes','distribuir','analises','agenda','etapas','acessos','pontos','integracao','corretor','marketing')) then raise exception 'Poder desconhecido.'; end if;
  update public.perfis set permissoes = coalesce(p_perms, '{}') where id = p_id and papel = 'gestor';
end $$;
create or replace function public.definir_papel(p_id uuid, p_papel text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.eh_mestre() then raise exception 'Só a conta mestre muda o perfil de alguém.'; end if;
  if p_papel not in ('gestor','corretor','marketing') then raise exception 'Perfil inválido.'; end if;
  if exists (select 1 from public.perfis where id = p_id and mestre) then raise exception 'A conta mestre continua gestora.'; end if;
  if p_papel = 'marketing' and exists (select 1 from public.clientes where corretor_id = p_id) then
    raise exception 'Essa pessoa ainda tem clientes. Passe os clientes para outro corretor antes de mudar para Marketing.';
  end if;
  update public.perfis set papel = p_papel, recebe_contatos = case when p_papel = 'marketing' then false else recebe_contatos end, permissoes = case when p_papel = 'gestor' then array['painel','clientes','agenda','corretor'] else '{}' end where id = p_id;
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
    where p.ativo and p.papel <> 'marketing' and (lower(p.usuario) = v_at or lower(p.nome) = v_at) limit 1;
  if v_cor is null then
    select count(*) into v_n from public.perfis p where p.ativo and p.papel <> 'marketing' and lower(split_part(p.nome, ' ', 1)) = split_part(v_at, ' ', 1);
    if v_n = 1 then
      select p.id, p.nome into v_cor, v_cor_nome from public.perfis p where p.ativo and p.papel <> 'marketing' and lower(split_part(p.nome, ' ', 1)) = split_part(v_at, ' ', 1);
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
  using ((select public.eh_ativo()) and (corretor_id = (select auth.uid()) or geral or (select public.pode('agenda'))));
create policy compromissos_mudar on public.compromissos for all to authenticated
  using ((select public.eh_ativo()) and ((corretor_id = (select auth.uid()) and not geral) or (select public.pode('agenda'))))
  with check ((select public.eh_ativo()) and ((corretor_id = (select auth.uid()) and not geral) or (select public.pode('agenda'))));

-- Metas da equipe (usadas nos cartões do painel)
create table if not exists public.config_eleva (
  id int primary key default 1 check (id = 1),
  meta_docs_semana int not null default 12 check (meta_docs_semana between 0 and 10000),
  meta_visitas_semana int not null default 4 check (meta_visitas_semana between 0 and 10000)
);
insert into public.config_eleva(id) values (1) on conflict (id) do nothing;
alter table public.config_eleva enable row level security;
drop policy if exists config_ler on public.config_eleva;
create policy config_ler on public.config_eleva for select to authenticated using ((select public.eh_ativo()));
drop policy if exists config_mudar on public.config_eleva;
create policy config_mudar on public.config_eleva for update to authenticated using ((select public.pode('painel'))) with check ((select public.pode('painel')));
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
create policy leads_fila_gestor on public.leads_fila for all to authenticated using ((select public.pode('distribuir'))) with check ((select public.pode('distribuir')));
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
      ('Novo', '#8791A5', 0, 0, 'novo'), ('Em tentativa', '#4A86C5', 1, 1, 'normal'), ('Em conversa', '#2FA39A', 2, 1, 'normal'),
      ('Documentação enviada', '#D9A32B', 3, 3, 'normal'), ('Aprovado', '#6AAE3F', 4, 1, 'normal'), ('Visita agendada', '#E27A3B', 5, 0, 'normal'),
      ('Concluído', '#1F8A52', 90, null, 'concluido'), ('Encerrado', '#C0574B', 99, null, 'encerrado');
    update public.config_eleva set meta_docs_semana = 12, meta_visitas_semana = 4, max_puxar_dia = 10 where id = 1;
    delete from public.mensagens_padrao where true;
    delete from public.pontos_valores where true;  -- sem linha, a tela usa o valor padrão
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
-- Análises de crédito vindas do painel da Eleva (computador do escritório -> aqui, mão única)
-- O sistema NÃO tem acesso ao e-mail, ao painel nem a documentos. O painel manda só: cliente (primeiro e
-- último nome), corretor, correspondente (CCA), etapa, renda e as datas do contato com o CCA.

alter table public.analises add column if not exists thread_id text;       -- código sorteado pelo painel (não é o e-mail)
alter table public.analises add column if not exists respondido_em timestamptz;  -- última mensagem do CCA
alter table public.analises add column if not exists resposta text;        -- não é mais usada: texto de e-mail não entra aqui
alter table public.analises add column if not exists origem text not null default 'manual';
alter table public.analises add column if not exists cobrado_em timestamptz;     -- última mensagem nossa ao CCA
alter table public.analises add column if not exists renda numeric(12,2);
alter table public.analises add column if not exists renda_tipo text;
alter table public.analises add column if not exists renda_manual boolean not null default false;  -- digitada aqui: o painel não troca
create unique index if not exists analises_thread_unico on public.analises(thread_id) where thread_id is not null;

-- Chave desta integração: o banco guarda só o resumo (SHA-256). A chave em si existe apenas no
-- computador do escritório; quem ler o banco não consegue usá-la.
create table if not exists public.integracao_email (
  id int primary key default 1 check (id = 1),
  token text,
  criado_em timestamptz not null default now()
);
alter table public.integracao_email alter column token drop not null;
alter table public.integracao_email add column if not exists token_hash text;
update public.integracao_email set token_hash = encode(sha256(convert_to(token, 'utf8')), 'hex'), token = null where token is not null;
-- Resumo da chave do leitor da nuvem do Google (a chave nasce e fica lá, na conta da Eleva)
alter table public.integracao_email add column if not exists nuvem_hash text;
alter table public.integracao_email enable row level security;
revoke all on public.integracao_email from anon, authenticated;

-- Quando o painel mandou dados pela última vez (a tela mostra; se parar, a equipe percebe)
create table if not exists public.analises_envio (
  id int primary key default 1 check (id = 1),
  ultimo_envio timestamptz not null default now(),
  total int not null default 0
);
alter table public.analises_envio add column if not exists nuvem_em timestamptz;    -- último sinal do leitor da nuvem
alter table public.analises_envio enable row level security;
drop policy if exists analises_envio_ver on public.analises_envio;
create policy analises_envio_ver on public.analises_envio for select to authenticated using ((select public.eh_ativo()));
revoke all on public.analises_envio from anon, authenticated;
grant select on public.analises_envio to authenticated;

-- Porta antiga (aceitava trecho do e-mail do analista) e tela da chave: removidas
drop function if exists public.receber_analise(text, text, text, text, text, timestamptz, text, text, timestamptz);
drop function if exists public.chave_email();

create or replace function public._nome_curto(p text) returns text language sql immutable set search_path = public, pg_temp as $$
  select split_part(n, ' ', 1) || ' ' || split_part(n, ' ', -1)
  from (select translate(lower(regexp_replace(trim(coalesce(p, '')), '\s+', ' ', 'g')), 'áàâãäéêëíïóôõöúüç', 'aaaaaeeeiioooouuc') as n) x
$$;

-- Data do e-mail do correspondente que definiu a etapa, quando quem leu foi a nuvem
alter table public.analises add column if not exists etapa_email_em timestamptz;

-- Nome do corretor como vem do e-mail -> acesso no sistema. Na dúvida (dois possíveis), nenhum.
-- "Willian" e "William" são o mesmo nome escrito de dois jeitos.
create or replace function public._corretor_do_nome(p text) returns uuid language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v_at text := lower(trim(coalesce(p, ''))); v_id uuid; v_n int;
begin
  if v_at = '' then return null; end if;
  select p2.id into v_id from public.perfis p2 where p2.ativo and p2.papel <> 'marketing' and (lower(p2.usuario) = v_at or lower(p2.nome) = v_at) limit 1;
  if v_id is not null then return v_id; end if;
  select count(*), min(p2.id::text)::uuid into v_n, v_id from public.perfis p2 where p2.ativo and p2.papel <> 'marketing'
    and regexp_replace(split_part(public._nome_curto(p2.nome), ' ', 1), 'm$', 'n') = regexp_replace(split_part(public._nome_curto(v_at), ' ', 1), 'm$', 'n');
  return case when v_n = 1 then v_id end;
end $$;

-- Recebe o lote do painel. Só grava: nunca devolve dado de cliente. Campo fora da lista é recusado,
-- então nem um erro no painel consegue trazer CPF, telefone, e-mail ou documento para cá.
create or replace function public.receber_analises(token text, lote jsonb)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_hash text; i jsonb; v_cor uuid; v_id bigint; v_sit text; v_nome text; v_ref text; v_renda numeric;
  v_env timestamptz; v_resp timestamptz; v_cob timestamptz; v_cca text; v_tipo text;
  n_novas int := 0; n_mud int := 0; n_sem int := 0;
begin
  select e.token_hash into v_hash from public.integracao_email e where e.id = 1;
  if v_hash is null or token is null or encode(sha256(convert_to(token, 'utf8')), 'hex') <> v_hash then raise exception 'Chave inválida.'; end if;
  if lote is null or jsonb_typeof(lote) <> 'array' or jsonb_array_length(lote) > 1000 then raise exception 'Lote inválido.'; end if;
  for i in select value from jsonb_array_elements(lote) loop
    if jsonb_typeof(i) <> 'object' then raise exception 'Lote inválido.'; end if;
    if exists (select 1 from jsonb_object_keys(i) k where k not in ('ref','cliente','corretor','cca','etapa','renda','renda_tipo','enviado_em','cca_em','nosso_em')) then
      raise exception 'Campo não permitido no lote.';
    end if;
    v_ref := i->>'ref'; v_nome := trim(coalesce(i->>'cliente', '')); v_sit := i->>'etapa'; v_cca := nullif(trim(coalesce(i->>'cca', '')), '');
    v_tipo := i->>'renda_tipo';
    if v_ref is null or v_ref !~ '^[0-9a-f]{32}$' then raise exception 'Código inválido.'; end if;
    if v_nome = '' or length(v_nome) > 120 or v_nome ~ '[0-9@<>/]' then raise exception 'Nome inválido.'; end if;
    if v_cca is not null and (length(v_cca) > 60 or v_cca ~ '[0-9@<>/]') then raise exception 'Correspondente inválido.'; end if;
    if v_sit is null or v_sit not in ('aguardando','pendente','credito','condicionado','aprovado','reprovado','formularios','medioprazo','vendido') then
      raise exception 'Etapa desconhecida.';
    end if;
    if v_tipo is not null and v_tipo not in ('formal','informal','mista') then raise exception 'Tipo de renda desconhecido.'; end if;
    v_renda := (i->>'renda')::numeric;
    if v_renda is not null and not (v_renda > 0 and v_renda <= 1000000) then raise exception 'Renda fora do limite.'; end if;
    v_env := (i->>'enviado_em')::timestamptz; v_resp := (i->>'cca_em')::timestamptz; v_cob := (i->>'nosso_em')::timestamptz;

    v_cor := public._corretor_do_nome(i->>'corretor');
    if v_cor is null then n_sem := n_sem + 1; continue; end if;

    v_id := null;
    select a.id into v_id from public.analises a where a.thread_id = v_ref;
    if v_id is null then   -- já lida pela nuvem: mesma pessoa e mesma mensagem (o horário bate)
      select a.id into v_id from public.analises a where a.thread_id is null and a.etapa_email_em is not null
        and split_part(public._nome_curto(a.cliente_nome), ' ', 1) = split_part(public._nome_curto(v_nome), ' ', 1)
        and (a.enviado_em = v_env or a.respondido_em = v_resp or a.cobrado_em = v_cob) order by a.enviado_em desc limit 1;
      if v_id is not null then update public.analises set thread_id = v_ref where id = v_id; end if;
    end if;
    if v_id is null then   -- já lançada à mão pelo corretor: aproveita a mesma linha, sem duplicar
      select a.id into v_id from public.analises a where a.thread_id is null and a.corretor_id = v_cor
        and public._nome_curto(a.cliente_nome) = public._nome_curto(v_nome) order by a.enviado_em desc limit 1;
      if v_id is not null then update public.analises set thread_id = v_ref, origem = 'painel' where id = v_id; end if;
    end if;
    if v_id is null then
      insert into public.analises(cliente_nome, corretor_id, analista, enviado_em, situacao, atualizado_em, thread_id, respondido_em, cobrado_em, renda, renda_tipo, origem)
      values (v_nome, v_cor, v_cca, coalesce(v_env, now()), v_sit, coalesce(greatest(v_env, v_resp, v_cob), now()), v_ref, v_resp, v_cob, v_renda, v_tipo, 'painel');
      n_novas := n_novas + 1;
    else
      -- computador que ficou desligado não desfaz o que a nuvem já leu depois
      select case when v_sit <> 'vendido' and least(a.etapa_email_em, a.respondido_em) > coalesce(v_resp, '-infinity') then a.situacao else v_sit end,
        greatest(a.respondido_em, v_resp), greatest(a.cobrado_em, v_cob) into v_sit, v_resp, v_cob from public.analises a where a.id = v_id;
      update public.analises a set corretor_id = v_cor, analista = coalesce(v_cca, a.analista), enviado_em = coalesce(v_env, a.enviado_em),
        atualizado_em = case when a.situacao <> v_sit then now() else a.atualizado_em end, situacao = v_sit,
        respondido_em = coalesce(v_resp, a.respondido_em), cobrado_em = coalesce(v_cob, a.cobrado_em), resposta = null,
        renda = case when a.renda_manual then a.renda else coalesce(v_renda, a.renda) end,
        renda_tipo = case when a.renda_manual then a.renda_tipo else coalesce(v_tipo, a.renda_tipo) end
      where a.id = v_id and (a.corretor_id, a.situacao) is distinct from (v_cor, v_sit)
         or a.id = v_id and (v_cca is not null and a.analista is distinct from v_cca or v_env is not null and a.enviado_em <> v_env
           or v_resp is not null and a.respondido_em is distinct from v_resp or v_cob is not null and a.cobrado_em is distinct from v_cob
           or a.resposta is not null
           or not a.renda_manual and (v_renda is not null and a.renda is distinct from v_renda or v_tipo is not null and a.renda_tipo is distinct from v_tipo));
      if found then n_mud := n_mud + 1; end if;
    end if;
  end loop;
  insert into public.analises_envio(id, ultimo_envio, total) values (1, now(), jsonb_array_length(lote))
    on conflict (id) do update set ultimo_envio = excluded.ultimo_envio, total = excluded.total;
  return jsonb_build_object('novas', n_novas, 'atualizadas', n_mud, 'sem_acesso', n_sem);
end $$;
revoke all on function public.receber_analises(text, jsonb) from public;
grant execute on function public.receber_analises(text, jsonb) to anon;

-- ---------- Leitor de e-mail na nuvem (Google, conta da Eleva; roda com os computadores desligados) ----------
-- Recebe só o que mudou no e-mail. Não troca nome, renda nem corretor de análise que já existe; etapa só muda com
-- mensagem do correspondente mais nova que a última conhecida. Lote vazio vale como sinal de que a leitura está viva.
create or replace function public.receber_emails(token text, lote jsonb)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_hash text; i jsonb; v_cor uuid; v_id bigint; v_sit text; v_nome text; v_cca text; v_datas timestamptz[];
  v_env timestamptz; v_resp timestamptz; v_cob timestamptz; v_etem timestamptz; v_lim timestamptz := now() + interval '10 minutes';
  n_novas int := 0; n_mud int := 0; n_sem int := 0;
begin
  select e.nuvem_hash into v_hash from public.integracao_email e where e.id = 1;
  if v_hash is null or token is null or encode(sha256(convert_to(token, 'utf8')), 'hex') <> v_hash then raise exception 'Chave inválida.'; end if;
  if lote is null or jsonb_typeof(lote) <> 'array' or jsonb_array_length(lote) > 200 then raise exception 'Lote inválido.'; end if;
  for i in select value from jsonb_array_elements(lote) loop
    if jsonb_typeof(i) <> 'object' then raise exception 'Lote inválido.'; end if;
    if exists (select 1 from jsonb_object_keys(i) k where k not in ('cliente','corretor','cca','etapa','etapa_em','enviado_em','cca_em','nosso_em','datas')) then
      raise exception 'Campo não permitido no lote.';
    end if;
    v_nome := trim(coalesce(i->>'cliente', '')); v_sit := i->>'etapa'; v_cca := nullif(trim(coalesce(i->>'cca', '')), '');
    if v_nome = '' or length(v_nome) > 120 or v_nome ~ '[0-9@<>/]' then raise exception 'Nome inválido.'; end if;
    if v_cca is not null and (length(v_cca) > 60 or v_cca ~ '[0-9@<>/]') then raise exception 'Correspondente inválido.'; end if;
    if v_sit is not null and v_sit not in ('aguardando','pendente','credito','condicionado','aprovado','reprovado','formularios','medioprazo') then
      raise exception 'Etapa desconhecida.';
    end if;
    if jsonb_typeof(coalesce(i->'datas', '[]')) <> 'array' or jsonb_array_length(coalesce(i->'datas', '[]')) > 60 then raise exception 'Datas inválidas.'; end if;
    v_env := (i->>'enviado_em')::timestamptz; v_resp := (i->>'cca_em')::timestamptz; v_cob := (i->>'nosso_em')::timestamptz; v_etem := (i->>'etapa_em')::timestamptz;
    select coalesce(array_agg(value::timestamptz), '{}') into v_datas from jsonb_array_elements_text(coalesce(i->'datas', '[]'));
    if v_env is null or (v_sit is not null and v_etem is null) or greatest(v_env, v_resp, v_cob, v_etem) > v_lim then raise exception 'Datas inválidas.'; end if;
    v_cor := public._corretor_do_nome(i->>'corretor');

    -- mesma pessoa e mesma mensagem (o horário bate); senão, mesmo corretor e mesmo nome
    select a.id into v_id from public.analises a
      where split_part(public._nome_curto(a.cliente_nome), ' ', 1) = split_part(public._nome_curto(v_nome), ' ', 1)
        and (a.enviado_em = any(v_datas) or a.respondido_em = any(v_datas) or a.cobrado_em = any(v_datas)) order by a.enviado_em desc limit 1;
    if v_id is null and v_cor is not null then
      select a.id into v_id from public.analises a where a.corretor_id = v_cor
        and public._nome_curto(a.cliente_nome) = public._nome_curto(v_nome) order by a.enviado_em desc limit 1;
    end if;
    if v_id is null and v_cor is null then n_sem := n_sem + 1; continue; end if;
    if v_id is null then
      insert into public.analises(cliente_nome, corretor_id, analista, enviado_em, situacao, atualizado_em, respondido_em, cobrado_em, etapa_email_em, origem)
      values (v_nome, v_cor, v_cca, v_env, coalesce(v_sit, 'aguardando'), greatest(v_env, v_resp, v_cob), v_resp, v_cob, coalesce(v_etem, v_env), 'painel');
      n_novas := n_novas + 1;
    else
      update public.analises a set
        situacao = n.sit, atualizado_em = case when a.situacao <> n.sit then now() else a.atualizado_em end,
        etapa_email_em = case when n.vale then v_etem else a.etapa_email_em end,
        analista = case when v_cca is not null and v_resp > coalesce(a.respondido_em, '-infinity') then v_cca else coalesce(a.analista, v_cca) end,
        respondido_em = greatest(a.respondido_em, v_resp), cobrado_em = greatest(a.cobrado_em, v_cob), origem = 'painel'
      from (select b.id, x.vale, case when x.vale and b.situacao <> 'vendido' and (b.situacao <> 'formularios' or v_sit = 'reprovado') then v_sit else b.situacao end as sit
            from public.analises b, lateral (select v_sit is not null and v_etem > coalesce(greatest(b.etapa_email_em, b.respondido_em), '-infinity') as vale) x
            where b.id = v_id) n
      where a.id = n.id and (n.vale or a.origem <> 'painel' or greatest(a.respondido_em, v_resp) is distinct from a.respondido_em
        or greatest(a.cobrado_em, v_cob) is distinct from a.cobrado_em);
      if found then n_mud := n_mud + 1; end if;
    end if;
  end loop;
  insert into public.analises_envio(id, ultimo_envio, nuvem_em) values (1, now(), now())
    on conflict (id) do update set ultimo_envio = excluded.ultimo_envio, nuvem_em = excluded.nuvem_em;
  return jsonb_build_object('novas', n_novas, 'atualizadas', n_mud, 'sem_acesso', n_sem);
end $$;
revoke all on function public.receber_emails(text, jsonb), public._corretor_do_nome(text) from public;
grant execute on function public.receber_emails(text, jsonb) to anon;

-- Atualização em tempo real na tela de análises
do $$ begin
  begin alter publication supabase_realtime add table public.analises; exception when others then null; end;
end $$;

-- ---------- Marketing: Instagram da Eleva (ferramenta oficial da Meta) ----------
-- Quem lê o Instagram é a função "instagram" do servidor (supabase/functions/instagram). Ela grava aqui; as telas só leem.
-- A chave do Instagram fica no cofre do Supabase (Vault): nenhuma pessoa logada consegue lê-la, nem a conta mestre.
create table if not exists public.ig_conta (
  id int primary key default 1 check (id = 1),
  usuario text not null check (length(usuario) <= 60),
  seguidores int,
  publicacoes int,
  conectado_em timestamptz not null default now(),
  chave_vence_em timestamptz,
  lido_em timestamptz,
  erro text check (length(erro) <= 300)
);
create table if not exists public.ig_dias (
  dia date primary key,
  seguidores int, alcance int, visualizacoes int, interacoes int
);
create table if not exists public.ig_posts (
  id text primary key check (id ~ '^[0-9]{5,40}$'),
  formato text not null check (formato in ('reels','carrossel','foto','video')),
  legenda text check (length(legenda) <= 2300),
  link text check (link ~ '^https://www\.instagram\.com/[A-Za-z0-9_./-]+$'),
  publicado_em timestamptz not null,
  alcance int, visualizacoes int, curtidas int, comentarios int, salvos int, envios int, tempo_medio_ms int,
  lido_em timestamptz
);
create index if not exists ig_posts_data on public.ig_posts (publicado_em desc);
-- fotografia dos números quando o post completa 24 horas e 7 dias
create table if not exists public.ig_leituras (
  post_id text not null references public.ig_posts(id) on delete cascade,
  marco text not null check (marco in ('24h','7d')),
  lida_em timestamptz not null default now(),
  alcance int, visualizacoes int, curtidas int, comentarios int, salvos int, envios int, tempo_medio_ms int,
  primary key (post_id, marco)
);
alter table public.ig_conta enable row level security;
alter table public.ig_dias enable row level security;
alter table public.ig_posts enable row level security;
alter table public.ig_leituras enable row level security;
do $$
declare t text;
begin
  foreach t in array array['ig_conta','ig_dias','ig_posts','ig_leituras'] loop
    execute format('drop policy if exists %1$s_ler on public.%1$s', t);
    execute format('create policy %1$s_ler on public.%1$s for select to authenticated using ((select public.ve_marketing()))', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select on public.%I to authenticated', t);
    execute format('grant select, insert, update, delete on public.%I to service_role', t);
  end loop;
end $$;

-- O que a pessoa logada pode fazer: 'gerir' (conectar e desconectar), 'ver' ou nada
create or replace function public.ig_permissao() returns text
language sql stable security definer set search_path = public, pg_temp as $$
  select case when public.pode('marketing') then 'gerir' when public.ve_marketing() then 'ver' end;
$$;

-- Cofre: só o servidor (service_role) chama estas funções
create or replace function public._ig_cofre(p_nome text) returns text
language plpgsql security definer set search_path = public, pg_temp as $$
declare v text;
begin
  if p_nome not in ('ig_chave','ig_rotina') then raise exception 'Nome desconhecido.'; end if;
  select decrypted_secret into v from vault.decrypted_secrets where name = p_nome;
  return v;
end $$;
create or replace function public._ig_guardar_chave(p_chave text) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_id uuid;
begin
  if p_chave is null or length(p_chave) not between 40 and 1000 then raise exception 'Chave inválida.'; end if;
  select id into v_id from vault.secrets where name = 'ig_chave';
  if v_id is null then perform vault.create_secret(p_chave, 'ig_chave', 'Instagram da Eleva');
  else perform vault.update_secret(v_id, p_chave); end if;
end $$;

create or replace function public.ig_desconectar() returns void
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if not public.pode('marketing') then raise exception 'Você não tem permissão para mexer na conexão do Instagram.'; end if;
  delete from vault.secrets where name = 'ig_chave';
  delete from public.ig_conta where id = 1;  -- os números já lidos continuam guardados
end $$;

-- De hora em hora o banco acorda a função do servidor (assim a leitura de 24 horas sai perto das 24 horas)
create or replace function public._ig_rotina() returns void
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if not exists (select 1 from public.ig_conta where id = 1) then return; end if;
  perform net.http_post(
    url := 'https://nidozcmbhmbqflqmvqjq.supabase.co/functions/v1/instagram',
    body := '{"acao":"rotina"}'::jsonb,
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-rotina', public._ig_cofre('ig_rotina')),
    timeout_milliseconds := 60000);
end $$;
do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_net') then
    create extension if not exists pg_net with schema extensions;
  end if;
  if exists (select 1 from pg_namespace where nspname = 'vault') and not exists (select 1 from vault.secrets where name = 'ig_rotina') then
    perform vault.create_secret(encode(sha256(convert_to(gen_random_uuid()::text || gen_random_uuid()::text, 'utf8')), 'hex'), 'ig_rotina', 'Senha da rotina do Instagram');
  end if;
  if exists (select 1 from pg_namespace where nspname = 'cron') then
    perform cron.unschedule('eleva-instagram') where exists (select 1 from cron.job where jobname = 'eleva-instagram');
    perform cron.schedule('eleva-instagram', '7 * * * *', 'select public._ig_rotina()');
  end if;
end $$;

-- >>>>> REFORÇO DE SEGURANÇA (cópia exata de sistema/seguranca.sql; mude lá e rode ferramentas/juntar_seguranca.py) <<<<<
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
create policy auditoria_ler on public.auditoria for select to authenticated using ((select public.eh_mestre()));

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

-- Instagram conectado ou desconectado (a leitura de hora em hora só atualiza a linha e fica de fora)
drop trigger if exists ig_conta_aud on public.ig_conta;
create trigger ig_conta_aud after insert or delete on public.ig_conta for each row execute function public._auditar_linha();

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
  if auth.uid() is null or not (public.eh_ativo() or public.eh_marketing()) then return; end if;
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
select public._restricao('analises', 'analises_situacao_valida', $r$situacao in ('enviado','aguardando','pendente','scr','condicionado','aprovado','reprovado','restricao','outro','forasistema','formularios','semretorno','credito','medioprazo','vendido')$r$);
select public._restricao('analises', 'analises_renda', $r$(renda is null or (renda > 0 and renda <= 1000000)) and (renda_tipo is null or renda_tipo in ('formal','informal','mista'))$r$);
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
  -- quem pergunta, o termo e o dia são calculados uma vez só (antes eram refeitos a cada linha: 6 s com 89 mil leads)
  with quem as materialized (select public.eh_ativo() as ativo, public.pode('distribuir') as gestor),
  termo as materialized (
    select coalesce(p_busca, '') as t, regexp_replace(coalesce(p_busca, ''), '\D', '', 'g') as d,
           to_char(now() at time zone 'America/Maceio', 'YYYYMMDD') as dia,
           date_trunc('day', now() at time zone 'America/Maceio') at time zone 'America/Maceio' as inicio),
  -- só o número do lead entra na ordenação; os textos são lidos apenas para os 50 da página
  achados as materialized (
    select f.id from public.leads_fila f
    where (select ativo from quem) and f.status = 'aguardando' and f.destino = 'banco'
      and ((select t from termo) = ''
           or f.nome ilike '%' || (select t from termo) || '%'
           or f.empreendimento ilike '%' || (select t from termo) || '%'
           -- busca por telefone: quem distribui busca por parte; o corretor só confere um número inteiro que já tem
           or ((select d <> '' from termo) and (select gestor from quem) and regexp_replace(coalesce(f.telefone, ''), '\D', '', 'g') like '%' || (select d from termo) || '%')
           or ((select length(d) >= 10 from termo) and not (select gestor from quem) and public.tel8(f.telefone) = (select right(d, 8) from termo)))
  ),
  pagina as materialized (
    select a.id, md5(a.id::text || (select dia from termo)) as ordem from achados a
    order by 2 limit 50 offset (greatest(coalesce(p_pagina, 1), 1) - 1) * 50
  )
  select b.id, b.nome,
    case when (select gestor from quem) then b.telefone
         when coalesce(b.telefone, '') <> '' then '•••• aparece ao puxar'
         else null end,
    b.empreendimento, null::date, b.criado_em,
    (select count(*)::int from public.leads_fila x where x.destino = 'banco' and x.corretor_id = auth.uid() and x.entregue_em >= (select inicio from termo)),
    (select max_puxar_dia from public.config_eleva where id = 1),
    (select count(*)::int from achados)
  from pagina p join public.leads_fila b on b.id = p.id
  order by p.ordem;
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

-- Gera uma chave nova (a antiga para de funcionar na hora). Use se suspeitar de vazamento.
-- p_qual: 'botconversa' ou 'email'. Depois, atualize a chave no BotConversa ou, a de 'email' (análises de crédito),
-- em credenciais/chave_corretores.txt do painel do escritório. Do 'email' o banco só guarda o resumo.
create or replace function public.trocar_chave(p_qual text)
returns text language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare t text := encode(gen_random_bytes(24), 'hex');
begin
  -- no SQL Editor do Supabase não há login (auth.uid() vazio): quem está ali é o dono do banco
  if auth.uid() is not null and not public.pode('integracao') then raise exception 'Você não tem permissão para mexer na integração.'; end if;
  if p_qual = 'botconversa' then
    insert into public.integracoes(id, token) values (1, t) on conflict (id) do update set token = excluded.token, criado_em = now();
  elsif p_qual = 'email' then
    insert into public.integracao_email(id, token_hash) values (1, encode(sha256(convert_to(t, 'utf8')), 'hex'))
      on conflict (id) do update set token_hash = excluded.token_hash, token = null, criado_em = now();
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
grant execute on function public.receber_analises(text, jsonb) to anon;
grant execute on function public.receber_emails(text, jsonb) to anon;
grant execute on function public._ig_cofre(text), public._ig_guardar_chave(text) to service_role;
revoke all on all tables in schema public from anon;
revoke all on all sequences in schema public from anon;
revoke all on public.integracoes, public.integracao_email from anon, authenticated;
revoke insert, update, delete, truncate on public.analises_envio from authenticated;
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

-- ---------- 9. Velocidade: índices das ligações entre tabelas ----------
-- (as regras de acesso usam "(select função())" para o Postgres calcular uma vez por consulta, não por linha)
create index if not exists analises_corretor on public.analises(corretor_id);
create index if not exists cafe_curtidas_corretor on public.cafe_curtidas(corretor_id);
create index if not exists clientes_etapa on public.clientes(etapa_id);
create index if not exists compromissos_corretor on public.compromissos(corretor_id);
create index if not exists leads_fila_cliente on public.leads_fila(cliente_id) where cliente_id is not null;
create index if not exists leads_fila_corretor on public.leads_fila(corretor_id, entregue_em) where corretor_id is not null;
create index if not exists pontos_cliente on public.pontos(cliente_id);
create index if not exists tarefas_corretor on public.tarefas(corretor_id);

select case when exists (select 1 from public._restricoes_puladas)
  then 'Reforço aplicado, MAS estas regras ficaram de fora por dados antigos: ' || (select string_agg(nome, ', ') from public._restricoes_puladas)
  else 'Reforço de segurança aplicado' end as resultado;
