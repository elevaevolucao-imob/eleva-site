"""Testes das regras de acesso do banco (Supabase), pessoa por pessoa.

Cada classe é um tipo de pessoa tentando o que não deveria. Rodar:
    pip install -r seguranca/requisitos.txt
    pytest seguranca/testes -q
"""
from __future__ import annotations

import pytest

from conftest import TOKEN_BOT, TOKEN_EMAIL, ESTRANHO

TABELAS = ["perfis", "etapas", "clientes", "notas", "compromissos", "tarefas", "registros", "analises",
           "lote_pendente", "pontos", "pontos_valores", "cafe_curtidas", "mensagens_padrao", "integracoes", "integracao_email", "analises_envio", "config_eleva", "leads_fila", "auditoria",
           "_restricoes_puladas", "ig_conta", "ig_dias", "ig_posts", "ig_leituras"]
ENDPOINTS_PUBLICOS = {"receber_botconversa", "receber_analises", "receber_emails"}


# =====================================================================
# Estrutura (meta-análise): o banco inteiro segue as regras da casa
# =====================================================================
class TestEstrutura:
    def test_toda_tabela_tem_regra_de_linha(self, como):
        with como("postgres") as s:
            sem = s.todos("select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace "
                          "where n.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity")
        assert sem == [], f"Tabelas sem RLS: {sem}"

    def test_nenhuma_tabela_nova_fora_da_lista(self, como):
        """Tabela nova precisa entrar nos testes (e ganhar regras) antes de ir para o ar."""
        with como("postgres") as s:
            todas = {r[0] for r in s.todos("select tablename from pg_tables where schemaname = 'public'")}
        assert todas - set(TABELAS) == set(), "Tabela nova sem teste: inclua em TABELAS e escreva os testes"

    def test_funcoes_com_poder_tem_caminho_fixo(self, como):
        with como("postgres") as s:
            ruins = s.todos("""select p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                where n.nspname = 'public' and p.prosecdef
                  and not exists (select 1 from unnest(coalesce(p.proconfig, '{}')) c where c like 'search_path=%pg_temp%')""")
        assert ruins == [], f"Funções SECURITY DEFINER sem search_path fixo: {ruins}"

    def test_nenhuma_funcao_aberta_para_todos(self, como):
        with como("postgres") as s:
            abertas = s.todos("""select p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                where n.nspname = 'public' and has_function_privilege('public', p.oid, 'execute')""")
        assert abertas == [], f"Funções executáveis por PUBLIC: {abertas}"

    def test_visitante_so_executa_as_integracoes(self, como):
        with como("postgres") as s:
            abertas = {r[0] for r in s.todos("""select p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                where n.nspname = 'public' and has_function_privilege('anon', p.oid, 'execute')""")}
        assert abertas == ENDPOINTS_PUBLICOS

    def test_funcoes_internas_fechadas_para_usuarios(self, como):
        with como("postgres") as s:
            abertas = s.todos("""select p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                where n.nspname = 'public' and (left(p.proname, 1) = '_' or p.proname = 'criar_primeiro_gestor')
                  and has_function_privilege('authenticated', p.oid, 'execute')""")
        assert abertas == []

    def test_tabelas_de_chave_trancadas(self, como):
        with como("postgres") as s:
            for t in ["integracoes", "integracao_email"]:
                for papel in ["anon", "authenticated"]:
                    assert not s.um("select has_table_privilege(%s, %s, 'select')", (papel, "public." + t)), (papel, t)

    def test_auditoria_so_acrescenta(self, como):
        with como("postgres") as s:
            for priv in ["insert", "update", "delete", "truncate"]:
                assert not s.um("select has_table_privilege('authenticated', 'public.auditoria', %s)", (priv,)), priv


# =====================================================================
# Visitante (qualquer pessoa na internet com a chave pública do site)
# =====================================================================
class TestVisitante:
    @pytest.mark.parametrize("tabela", TABELAS)
    def test_nao_le_nenhuma_tabela(self, como, tabela):
        with como("anon") as s:
            msg = s.erro(f"select * from public.{tabela} limit 1")
        assert "permission denied" in msg

    @pytest.mark.parametrize("tabela", ["clientes", "perfis", "leads_fila", "auditoria"])
    def test_nao_grava_nenhuma_tabela(self, como, tabela):
        with como("anon") as s:
            assert "permission denied" in s.erro(f"delete from public.{tabela}")

    @pytest.mark.parametrize("chamada", [
        "select public.tem_gestor()",
        "select public.criar_primeiro_gestor('Invasor', 'invasor', 'SenhaForte#123')",
        "select public.criar_acesso('Invasor', 'invasor', 'SenhaForte#123', 'gestor')",
        "select public.resetar_sistema('tudo', 'RESETAR')",
        "select public.listar_banco(null, 1)",
        "select public.liberar_fila()",
        "select public.chave_botconversa()",
        "select public.eh_mestre()",
    ])
    def test_nao_executa_funcoes(self, como, chamada):
        with como("anon") as s:
            assert "permission denied" in s.erro(chamada)

    def test_botconversa_sem_chave_certa_e_barrado(self, como):
        with como("anon") as s:
            msg = s.erro("select public.receber_botconversa('chave-errada', 'X', '82911112222', 'bruno')")
        assert "Chave inválida" in msg

    def test_botconversa_com_chave_certa_funciona(self, como):
        with como("anon") as s:
            assert s.um("select public.receber_botconversa(%s, 'Novo', '82911112222', 'bruno')", (TOKEN_BOT,)) == "criado"

    def test_chave_da_integracao_nao_serve_para_outra(self, como):
        with como("anon") as s:
            assert "Chave inválida" in s.erro("select public.receber_botconversa(%s, 'X', '82911112222', 'bruno')", (TOKEN_EMAIL,))


# =====================================================================
# Conta estranha (alguém que conseguiu criar um login sem perfil na Eleva)
# =====================================================================
class TestContaEstranha:
    @pytest.mark.parametrize("tabela", ["perfis", "clientes", "notas", "analises", "pontos", "etapas", "leads_fila", "auditoria"])
    def test_nao_ve_nada(self, como, tabela):
        with como("estranho") as s:
            assert s.um(f"select count(*) from public.{tabela}") == 0

    def test_nao_solta_a_roleta(self, como):
        with como("postgres") as s:
            s.cur.execute("insert into public.leads_fila (nome, telefone, destino, liberar_em) values ('Lead roleta', '82977776666', 'roleta', now() - interval '1 hour')")
            s.cur.execute("set local role authenticated")
            s.cur.execute("select set_config('request.jwt.claim.sub', %s, true)", (ESTRANHO,))
            assert s.um("select public.liberar_fila()") == 0
            s.cur.execute("reset role")
            assert s.um("select status from public.leads_fila where nome = 'Lead roleta'") == "aguardando"

    def test_nao_puxa_lead(self, como):
        with como("estranho") as s:
            assert "bloqueado" in s.erro("select public.puxar_lead((select 1::bigint))")

    def test_banco_de_leads_vazio(self, como):
        with como("estranho") as s:
            assert s.todos("select * from public.listar_banco(null, 1)") == []

    def test_nao_cria_primeiro_gestor(self, como):
        with como("estranho") as s:
            assert "permission denied" in s.erro("select public.criar_primeiro_gestor('X', 'xx_invasor', 'SenhaForte#123')")


# =====================================================================
# Corretor (Bruno) tentando ir além do que é dele
# =====================================================================
class TestCorretor:
    def test_so_ve_os_proprios_clientes(self, como, ids):
        with como("bruno") as s:
            donos = {r[0] for r in s.todos("select corretor_id::text from public.clientes")}
        assert donos == {ids["bruno"]}

    def test_nao_ve_notas_dos_outros(self, como, ids):
        with como("bruno") as s:
            assert s.um("select count(*) from public.notas where cliente_id = %s", (ids["cliente_leo"],)) == 0

    def test_nao_altera_cliente_do_colega(self, como, ids):
        with como("bruno") as s:
            assert s.linhas("update public.clientes set nome = 'invadido' where id = %s", (ids["cliente_leo"],)) == 0

    def test_nao_passa_cliente_para_outro(self, como, ids):
        with como("bruno") as s:
            assert "row-level security" in s.erro("update public.clientes set corretor_id = %s where id = %s", (ids["leo"], ids["cliente_bruno"]))

    def test_nao_cria_cliente_em_nome_de_outro(self, como, ids):
        with como("bruno") as s:
            assert "row-level security" in s.erro("insert into public.clientes (nome, corretor_id) values ('x', %s)", (ids["leo"],))

    def test_nao_apaga_cliente(self, como, ids):
        with como("bruno") as s:
            assert s.linhas("delete from public.clientes where id = %s", (ids["cliente_bruno"],)) == 0

    def test_nao_muda_data_de_criacao(self, como, ids):
        with como("bruno") as s:
            antes = s.um("select criado_em from public.clientes where id = %s", (ids["cliente_bruno"],))
            s.cur.execute("update public.clientes set criado_em = '2020-01-01', criado_por = %s where id = %s", (ids["leo"], ids["cliente_bruno"]))
            assert s.um("select criado_em from public.clientes where id = %s", (ids["cliente_bruno"],)) == antes

    def test_encerra_sem_tentativas_so_com_motivo(self, como, ids):
        enc = "etapa_id = (select id from public.etapas where tipo = 'encerrado' limit 1)"
        cid = (ids["cliente_bruno"],)
        with como("bruno") as s:
            assert "motivo" in s.erro(f"update public.clientes set {enc}, encerrado_motivo = '   ' where id = %s", cid)
            assert s.linhas(f"update public.clientes set {enc}, encerrado_motivo = 'Cliente desistiu' where id = %s", cid) == 1
            s.cur.execute("update public.clientes set encerrado_motivo = 'outra coisa' where id = %s", cid)
            assert s.um("select encerrado_motivo from public.clientes where id = %s", cid) == "Cliente desistiu"
            s.cur.execute("update public.clientes set etapa_id = (select id from public.etapas where tipo = 'novo' limit 1) where id = %s", cid)
            assert s.um("select encerrado_motivo from public.clientes where id = %s", cid) is None

    def test_curtida_so_a_propria_e_todos_veem(self, como, ids):
        with como("bruno") as s:
            s.cur.execute("insert into public.cafe_curtidas (post) values ('m48')")
            assert s.um("select corretor_id::text from public.cafe_curtidas where post = 'm48'") == ids["bruno"]
            assert s.erro("insert into public.cafe_curtidas (post) values ('m48')"), "curtiu duas vezes"
            assert s.erro("insert into public.cafe_curtidas (post, corretor_id) values ('m47', %s)", (ids["leo"],)), "curtiu por outro"
        with como("postgres") as s:
            s.cur.execute("insert into public.cafe_curtidas (post, corretor_id) values ('m48', %s)", (ids["leo"],))
            s.cur.execute("set local role authenticated")
            s.cur.execute("select set_config('request.jwt.claims', %s, true)", ('{"sub":"%s","role":"authenticated"}' % ids["bruno"],))
            s.cur.execute("select set_config('request.jwt.claim.sub', %s, true)", (ids["bruno"],))
            assert len(s.todos("select 1 from public.cafe_curtidas")) == 1, "não viu a curtida do colega"
            assert s.linhas("delete from public.cafe_curtidas where post = 'm48'") == 0, "tirou a curtida do colega"

    def test_bloqueado_nao_ve_curtidas(self, como):
        with como("bia") as s:
            assert s.erro("insert into public.cafe_curtidas (post) values ('m48')")

    def test_primeira_etapa_se_chama_em_tentativa(self, como):
        with como("bruno") as s:
            nomes = [r[0] for r in s.todos("select nome from public.etapas")]
        assert "Em tentativa" in nomes and "1ª tentativa" not in nomes

    def test_nao_encerra_sem_tentar_whatsapp_e_ligacao(self, como, ids):
        with como("bruno") as s:
            msg = s.erro("update public.clientes set etapa_id = (select id from public.etapas where tipo = 'encerrado' limit 1) where id = %s", (ids["cliente_bruno"],))
        assert "informe o motivo" in msg

    @pytest.mark.parametrize("campo", ["papel = 'gestor'", "mestre = true", "ativo = true", "permissoes = array['acessos']", "limite_dia = 500"])
    def test_nao_se_promove(self, como, ids, campo):
        with como("bruno") as s:
            assert s.linhas(f"update public.perfis set {campo} where id = %s", (ids["bruno"],)) == 0

    def test_nao_cria_perfil(self, como):
        with como("bruno") as s:
            assert "row-level security" in s.erro("insert into public.perfis (id, nome, usuario) values (gen_random_uuid(), 'x', 'xx')")

    @pytest.mark.parametrize("chamada", [
        "select public.criar_acesso('Fake', 'fake.um', 'SenhaForte#123', 'corretor')",
        "select public.redefinir_senha(%(leo)s, 'SenhaForte#123')",
        "select public.definir_ativo(%(leo)s, false)",
        "select public.excluir_acesso(%(leo)s)",
        "select public.definir_permissoes(%(bruno)s, array['acessos'])",
        "select public.definir_papel(%(bruno)s, 'gestor')",
        "select public.resetar_sistema('tudo', 'RESETAR')",
        "select public.chave_botconversa()",
        "select public.trocar_chave('botconversa')",
        "select public.distribuir_leads('[]'::jsonb, 'x')",
        "select public.programar_leads(array[1]::bigint[], array[now()])",
        "select public.definir_foto(%(leo)s, null)",
        "select public.ajustar_corretor(%(leo)s, false, 0)",
    ])
    def test_funcoes_de_gestor_barradas(self, como, ids, chamada):
        with como("bruno") as s:
            msg = s.erro(chamada, ids)
        assert msg  # barrado com mensagem

    def test_ajusta_so_a_propria_roleta_e_nao_o_limite(self, como, ids):
        with como("bruno") as s:
            s.cur.execute("select public.ajustar_corretor(%s, false, 500)", (ids["bruno"],))
            assert s.todos("select recebe_contatos, limite_dia from public.perfis where id = %s", (ids["bruno"],)) == [(False, 10)]

    @pytest.mark.parametrize("tabela", ["integracoes", "integracao_email"])
    def test_nao_le_chaves(self, como, tabela):
        with como("bruno") as s:
            assert "permission denied" in s.erro(f"select token from public.{tabela}")

    def test_nao_le_nem_apaga_auditoria(self, como):
        with como("bruno") as s:
            assert s.um("select count(*) from public.auditoria") == 0
            assert "permission denied" in s.erro("delete from public.auditoria")
            assert "permission denied" in s.erro("insert into public.auditoria (acao) values ('falso')")

    def test_pontos_so_pendente_e_nao_se_aprova(self, como, ids):
        with como("bruno") as s:
            s.cur.execute("insert into public.pontos (corretor_id, tipo, pontos) values (%s, 'visita', 5)", (ids["bruno"],))
            msg = s.erro("insert into public.pontos (corretor_id, tipo, pontos, status) values (%s, 'venda', 1000, 'aprovado')", (ids["bruno"],))
            assert "row-level security" in msg or "você mesmo" in msg
            assert s.linhas("update public.pontos set status = 'aprovado' where corretor_id = %s", (ids["bruno"],)) == 0

    def test_banco_de_leads_com_telefone_mascarado(self, como):
        with como("bruno") as s:
            tels = [r[0] for r in s.todos("select telefone from public.listar_banco(null, 1)")]
        assert tels and all(t.startswith("•") and not any(c.isdigit() for c in t) for t in tels), tels

    def test_banco_de_leads_nao_deixa_adivinhar_numero(self, como):
        with como("bruno") as s:
            for pedaco in ["8298888", "88887777", "98888777", "7777"]:
                assert s.todos("select * from public.listar_banco(%s, 1)", (pedaco,)) == [], pedaco  # pedaço: nada
            assert len(s.todos("select * from public.listar_banco('82988887777', 1)")) == 1  # número inteiro: acha

    def test_nao_le_fila_de_leads_direto(self, como):
        with como("bruno") as s:
            assert s.um("select count(*) from public.leads_fila") == 0

    def test_analise_com_situacao_inventada_barrada(self, como):
        with como("bruno") as s:
            assert "analises_situacao_valida" in s.erro("insert into public.analises (cliente_nome, situacao) values ('x', '<b>x</b>')")
            s.cur.execute("insert into public.analises (cliente_nome, situacao) values ('ok', 'pendente')")

    def test_nao_ve_tarefas_nem_analises_do_colega(self, como):
        with como("bruno") as s:
            assert s.um("select count(*) from public.tarefas where titulo = 'Tarefa do Leo'") == 0
            assert s.um("select count(*) from public.analises where cliente_nome = 'Análise do Leo'") == 0

    def test_foto_precisa_ser_imagem(self, como, ids):
        with como("bruno") as s:
            assert "Foto inválida" in s.erro("select public.definir_foto(%s, 'javascript:alert(1)')", (ids["bruno"],))

    @pytest.mark.parametrize("sql", [
        "insert into public.clientes (nome, corretor_id) values (repeat('A', 100000), %(bruno)s)",
        "insert into public.tarefas (titulo) values (repeat('A', 100000))",
        "insert into public.compromissos (titulo, quando) values (repeat('A', 100000), now())",
        "insert into public.registros (ligacoes) values (999999)",
    ])
    def test_nao_lota_o_banco(self, como, ids, sql):
        with como("bruno") as s:
            assert "check constraint" in s.erro(sql, ids)

    def test_nota_com_autor_falso_barrada(self, como, ids):
        with como("bruno") as s:
            assert "row-level security" in s.erro("insert into public.notas (cliente_id, autor_id, texto) values (%s, %s, 'x')", (ids["cliente_bruno"], ids["leo"]))


class TestCorretorBloqueado:
    @pytest.mark.parametrize("tabela", ["perfis", "clientes", "etapas", "analises", "pontos"])
    def test_nao_ve_nada(self, como, tabela):
        with como("bia") as s:
            assert s.um(f"select count(*) from public.{tabela}") == 0

    def test_nao_puxa_lead_nem_lista_banco(self, como):
        with como("bia") as s:
            assert s.todos("select * from public.listar_banco(null, 1)") == []
            assert "bloqueado" in s.erro("select public.puxar_lead(1)")

    def test_nao_ve_ranking(self, como):
        with como("bia") as s:
            assert s.todos("select * from public.ranking_equipe(current_date - 30, current_date)") == []


# =====================================================================
# Gestor com poucos poderes (Lia: só o painel)
# =====================================================================
class TestGestorLimitado:
    def test_nao_ve_clientes_da_equipe(self, como):
        with como("limitada") as s:
            assert s.um("select count(*) from public.clientes") == 0

    def test_nao_cria_acesso(self, como):
        with como("limitada") as s:
            assert "permissão" in s.erro("select public.criar_acesso('X', 'x.lia', 'SenhaForte#123', 'corretor')")

    def test_nao_mexe_nas_etapas(self, como):
        with como("limitada") as s:
            assert s.linhas("update public.etapas set nome = 'x'") == 0

    def test_pode_mudar_metas(self, como):
        with como("limitada") as s:
            assert s.linhas("update public.config_eleva set meta_docs_semana = 20 where id = 1") == 1

    def test_nao_ve_banco_de_leads_completo(self, como):
        with como("limitada") as s:
            tels = [r[0] for r in s.todos("select telefone from public.listar_banco(null, 1)")]
        assert all(t.startswith("•") for t in tels)


# =====================================================================
# Gestor com todos os poderes, mas sem ser a conta mestre (Kell)
# =====================================================================
class TestGestor:
    def test_ve_clientes_de_todos(self, como):
        with como("gestor") as s:
            assert s.um("select count(*) from public.clientes") >= 2

    def test_ve_telefone_completo_no_banco(self, como):
        with como("gestor") as s:
            tels = {r[0] for r in s.todos("select telefone from public.listar_banco(null, 1)")}
        assert "82988887777" in tels

    def test_cria_corretor_mas_nao_gestor(self, como):
        with como("gestor") as s:
            s.cur.execute("select public.criar_acesso('Novo Corretor', 'novo.corretor', 'SenhaForte#123', 'corretor')")
            assert "conta mestre" in s.erro("select public.criar_acesso('Novo Gestor', 'novo.gestor', 'SenhaForte#123', 'gestor')")

    @pytest.mark.parametrize("chamada", [
        "select public.redefinir_senha(%(mestre)s, 'SenhaForte#123')",
        "select public.definir_ativo(%(mestre)s, false)",
        "select public.excluir_acesso(%(mestre)s)",
        "select public.definir_ativo(%(limitada)s, false)",
        "select public.redefinir_senha(%(limitada)s, 'SenhaForte#123')",
        "select public.definir_permissoes(%(gestor)s, array['acessos'])",
        "select public.resetar_sistema('operacao', 'RESETAR')",
    ])
    def test_nao_mexe_no_mestre_nem_em_outros_gestores(self, como, ids, chamada):
        with como("gestor") as s:
            assert s.erro(chamada, ids)

    def test_senha_curta_recusada(self, como, ids):
        with como("gestor") as s:
            assert "10 caracteres" in s.erro("select public.redefinir_senha(%s, 'curta123')", (ids["bruno"],))

    def test_nao_aprova_os_proprios_pontos(self, como, ids):
        with como("gestor") as s:
            assert "você mesmo" in s.erro("update public.pontos set status = 'aprovado' where corretor_id = %s", (ids["gestor"],))

    def test_nao_le_auditoria(self, como):
        with como("gestor") as s:
            s.cur.execute("delete from public.clientes where nome = 'Cliente do Leo'")
            assert s.um("select count(*) from public.auditoria") == 0

    def test_cor_da_etapa_so_em_formato_de_cor(self, como):
        with como("gestor") as s:
            assert "etapas_cor_formato" in s.erro("""update public.etapas set cor = 'red"><a href=//golpe.com>x' where tipo = 'novo'""")
            assert s.linhas("update public.etapas set cor = '#123ABC' where tipo = 'novo'") >= 1


# =====================================================================
# Conta mestre
# =====================================================================
class TestMestre:
    def test_le_auditoria(self, como):
        with como("mestre") as s:
            s.cur.execute("select public.registrar_acesso()")
            assert s.um("select count(*) from public.auditoria where acao = 'ENTROU'") == 1

    def test_reset_exige_confirmacao(self, como):
        with como("mestre") as s:
            assert "RESETAR" in s.erro("select public.resetar_sistema('tudo', 'sim')")

    def test_nem_o_mestre_apaga_a_auditoria(self, como):
        with como("mestre") as s:
            assert "permission denied" in s.erro("delete from public.auditoria")
            assert "permission denied" in s.erro("update public.auditoria set acao = 'x'")


# =====================================================================
# Registro de auditoria: o que precisa ficar gravado
# =====================================================================
def _aud(s, filtro="true"):
    s.cur.execute("reset role")
    return s.todos(f"select acao, tabela, quem_nome, antes, depois, ip, navegador from public.auditoria where {filtro} order by id")


class TestAuditoria:
    def test_cliente_apagado_fica_guardado_inteiro(self, como, ids):
        with como("gestor") as s:
            s.cur.execute("delete from public.clientes where id = %s", (ids["cliente_leo"],))
            linhas = _aud(s, "tabela = 'clientes'")
        acao, _, quem, antes, _, ip, nav = linhas[0]
        assert acao == "DELETE" and quem == "Kell Gestor"
        assert antes[0]["nome"] == "Cliente do Leo" and antes[0]["telefone"] == "82999990002"
        assert ip == "200.1.2.3" and nav == "Teste/1.0"

    def test_notas_do_cliente_apagado_tambem(self, como, ids):
        with como("gestor") as s:
            s.cur.execute("delete from public.clientes where id = %s", (ids["cliente_leo"],))
            assert any(n["texto"] == "Nota de leo" for r in _aud(s, "tabela = 'notas'") for n in r[3])

    def test_cliente_passado_para_outro(self, como, ids):
        with como("gestor") as s:
            s.cur.execute("update public.clientes set corretor_id = %s where id = %s", (ids["bruno"], ids["cliente_leo"]))
            r = _aud(s, "tabela = 'clientes' and acao = 'UPDATE'")[0]
        assert r[3]["corretor_id"] == ids["leo"] and r[4]["corretor_id"] == ids["bruno"]

    def test_senha_redefinida_e_bloqueio(self, como, ids):
        with como("gestor") as s:
            s.cur.execute("select public.redefinir_senha(%s, 'SenhaNova#2026')", (ids["bruno"],))
            s.cur.execute("select public.definir_ativo(%s, false)", (ids["leo"],))
            linhas = _aud(s, "tabela = 'perfis'")
        mudancas = [r[4] for r in linhas]
        assert {"trocar_senha": True} in mudancas and {"ativo": False} in mudancas

    def test_senha_nova_e_bloqueio_derrubam_sessoes_abertas(self, como, ids):
        with como("postgres") as s:
            for quem in ["bruno", "leo"]:
                s.cur.execute("insert into auth.sessions (id, user_id) values (gen_random_uuid(), %s)", (ids[quem],))
                s.cur.execute("insert into auth.refresh_tokens (token, user_id, session_id) select 'tok', %s, id from auth.sessions where user_id = %s", (ids[quem], ids[quem]))
            s.cur.execute("select set_config('request.jwt.claim.sub', %s, true)", (ids["gestor"],))
            s.cur.execute("set local role authenticated")
            s.cur.execute("select public.redefinir_senha(%s, 'SenhaNova#2026')", (ids["bruno"],))
            s.cur.execute("select public.definir_ativo(%s, false)", (ids["leo"],))
            s.cur.execute("reset role")
            assert s.um("select count(*) from auth.sessions") == 0
            assert s.um("select count(*) from auth.refresh_tokens") == 0

    def test_excluir_acesso_guarda_o_historico(self, como, ids):
        with como("gestor") as s:
            s.cur.execute("select public.excluir_acesso(%s)", (ids["leo"],))
            linhas = _aud(s)
        tabelas = {r[1] for r in linhas if r[0] == "DELETE"}
        assert {"perfis", "analises", "tarefas"} <= tabelas

    def test_esvaziar_banco_de_leads_vira_uma_linha(self, como):
        with como("gestor") as s:
            s.cur.execute("delete from public.leads_fila where status = 'aguardando' and destino = 'banco'")
            linhas = _aud(s, "tabela = 'leads_fila'")
        assert len(linhas) == 1 and len(linhas[0][3]) == 2

    def test_ver_e_trocar_chave(self, como):
        with como("gestor") as s:
            s.cur.execute("select public.chave_botconversa()")
            nova = s.um("select public.trocar_chave('botconversa')")
            linhas = _aud(s)
        acoes = [r[0] for r in linhas]
        assert "VIU CHAVE" in acoes and "TROCOU CHAVE" in acoes
        assert all(nova not in str(r) and TOKEN_BOT not in str(r) for r in linhas), "chave vazou para o registro"

    def test_chave_antiga_para_de_funcionar(self, como):
        with como("gestor") as s:
            s.cur.execute("select public.trocar_chave('botconversa')")
            s.cur.execute("set local role anon")
            assert "Chave inválida" in s.erro("select public.receber_botconversa(%s, 'X', '82911112222', 'bruno')", (TOKEN_BOT,))

    def test_entrada_registrada_no_maximo_a_cada_30_min(self, como):
        with como("bruno") as s:
            for _ in range(3):
                s.cur.execute("select public.registrar_acesso()")
            assert len(_aud(s, "acao = 'ENTROU'")) == 1

    def test_botconversa_trocando_corretor_fica_registrado(self, como):
        with como("anon") as s:
            assert s.um("select public.receber_botconversa(%s, 'Cliente', '82999990001', 'leo')", (TOKEN_BOT,)) == "reatribuido"
            r = _aud(s, "tabela = 'clientes'")[0]
        assert r[2] == "Sistema ou integração"

    def test_foto_nao_vai_para_o_registro(self, como, ids):
        with como("postgres") as s:
            s.cur.execute("update public.perfis set foto = 'data:image/png;base64,AAAA' where id = %s", (ids["leo"],))
            s.cur.execute("delete from auth.users where id = %s", (ids["leo"],))
            linhas = _aud(s, "tabela = 'perfis'")
            assert linhas and all("foto" not in x for r in linhas for x in (r[3] or []))

    def test_mudanca_de_poderes(self, como, ids):
        with como("mestre") as s:
            s.cur.execute("select public.definir_permissoes(%s, array['painel','clientes'])", (ids["limitada"],))
            r = _aud(s, "tabela = 'perfis'")[0]
        assert r[3]["permissoes"] == ["painel"] and r[4]["permissoes"] == ["painel", "clientes"]


# =====================================================================
# O sistema continua funcionando (o reforço não quebrou o dia a dia)
# =====================================================================
class TestDiaADia:
    def test_corretor_puxa_lead(self, como):
        with como("bruno") as s:
            lid = s.um("select id from public.listar_banco(null, 1) limit 1")
            s.cur.execute("select public.puxar_lead(%s)", (lid,))
            assert s.um("select count(*) from public.clientes") == 2

    def test_corretor_move_cliente_de_etapa(self, como, ids):
        with como("bruno") as s:
            assert s.linhas("update public.clientes set etapa_id = (select id from public.etapas where tipo = 'normal' order by ordem limit 1), tentou_whatsapp = true where id = %s", (ids["cliente_bruno"],)) == 1

    def test_corretor_cria_tarefa_compromisso_registro(self, como):
        with como("bruno") as s:
            s.cur.execute("insert into public.tarefas (titulo) values ('Ligar para cliente')")
            s.cur.execute("insert into public.compromissos (titulo, quando) values ('Visita', now() + interval '1 day')")
            s.cur.execute("insert into public.registros (ligacoes, whatsapp, instagram) values (3, 5, 1)")

    def test_gestor_distribui(self, como, ids):
        with como("gestor") as s:
            lid = s.um("select id from public.leads_fila where status = 'aguardando' limit 1")
            itens = '[{"id": %d, "cor": "%s"}]' % (lid, ids["leo"])
            assert s.um("select public.distribuir_leads(%s::jsonb, 'Teste')", (itens,)) == 1

    def test_gestor_aprova_pontos_do_corretor(self, como, ids):
        with como("gestor") as s:
            s.cur.execute("insert into public.pontos (corretor_id, tipo, pontos) values (%s, 'visita', 3)", (ids["bruno"],))
            assert s.linhas("update public.pontos set status = 'aprovado' where corretor_id = %s", (ids["bruno"],)) == 1

    def test_gestor_muda_o_valor_das_acoes_e_fica_registrado(self, como):
        with como("gestor") as s:
            s.cur.execute("insert into public.pontos_valores (id, pontos) values ('venda', 25), ('visita_agendada', 4) "
                          "on conflict (id) do update set pontos = excluded.pontos")
            assert s.um("select pontos from public.pontos_valores where id = 'venda'") == 25
        with como("bruno") as s:
            assert len(s.todos("select * from public.pontos_valores")) == 6

    def test_gestor_muda_o_texto_padrao_e_corretor_so_le(self, como):
        with como("gestor") as s:
            s.cur.execute("insert into public.mensagens_padrao (id, texto) values ('tentativa_1', 'Oi, {nome}!') "
                          "on conflict (id) do update set texto = excluded.texto")
            assert s.um("select texto from public.mensagens_padrao where id = 'tentativa_1'") == "Oi, {nome}!"
        with como("bruno") as s:
            s.todos("select * from public.mensagens_padrao")
            assert s.erro("insert into public.mensagens_padrao (id, texto) values ('tentativa_2', 'golpe')")

    @pytest.mark.parametrize("quem", ["bruno", "limitada"])
    def test_sem_o_poder_nao_muda_o_valor_das_acoes(self, como, quem):
        with como(quem) as s:
            assert s.linhas("update public.pontos_valores set pontos = 999 where id = 'venda'") == 0
            assert s.erro("insert into public.pontos_valores (id, pontos) values ('nova', 999)")

    def test_ranking_aparece(self, como):
        with como("bruno") as s:
            assert len(s.todos("select * from public.ranking_equipe(current_date - 30, current_date)")) >= 4

    def test_primeiro_acesso_troca_senha(self, como):
        with como("bruno") as s:
            s.cur.execute("select public.senha_trocada()")
            s.cur.execute("select public.registrar_acesso()")


# =====================================================================
# Equipe de marketing (filmmaker, gestor de tráfego): só a aba Marketing
# =====================================================================
@pytest.fixture
def social(banco, como):
    """Cria um acesso de marketing dentro da transação do teste e entra com ele."""
    import contextlib

    @contextlib.contextmanager
    def _entrar():
        with como("mestre") as s:
            uid = str(s.um("select public.criar_acesso('Fabio Filmmaker', 'fabio', 'Senha#Teste2026', 'marketing')"))
            s.um("select set_config('request.jwt.claim.sub', %s, true)", (uid,))
            yield s, uid
    return _entrar


class TestMarketing:
    @pytest.mark.parametrize("tabela", [t for t in TABELAS if t not in ("perfis", "integracoes", "integracao_email", "_restricoes_puladas")])
    def test_nao_ve_nada_do_resto(self, social, tabela):
        with social() as (s, _):
            assert s.todos(f"select * from public.{tabela}") == []

    def test_ve_so_o_proprio_perfil(self, social):
        with social() as (s, uid):
            assert [str(r[0]) for r in s.todos("select id from public.perfis")] == [uid]

    def test_funcoes_fechadas(self, social, ids):
        with social() as (s, uid):
            assert s.um("select public.ve_marketing()") is True
            assert s.um("select public.eh_ativo()") is False
            assert s.todos("select * from public.listar_banco()") == []
            assert s.todos("select * from public.ranking_equipe('2020-01-01', '2030-01-01')") == []
            s.erro("select public.puxar_lead(1)")
            s.erro("select public.criar_acesso('X Y', 'xy.novo', 'Senha#Teste2026', 'corretor')")
            s.erro("select public.definir_papel(%s, 'gestor')", (uid,))
            s.erro("select public.redefinir_senha(%s, 'Senha#Outra2026')", (ids["bruno"],))
            s.erro("insert into public.clientes (nome, corretor_id) values ('X', %s)", (uid,))
            s.erro("insert into public.tarefas (corretor_id, titulo) values (%s, 'X')", (uid,))
            assert s.linhas("update public.clientes set nome = 'X'") == 0

    def test_nao_entra_na_roleta_nem_no_ranking(self, social, ids):
        with social() as (s, uid):
            s.um("select set_config('request.jwt.claim.sub', %s, true)", (ids["mestre"],))
            assert s.um("select recebe_contatos from public.perfis where id = %s", (uid,)) is False
            assert uid not in [str(r[0]) for r in s.todos("select id from public.ranking_equipe('2020-01-01', '2030-01-01')")]

    def test_botconversa_nao_entrega_cliente_para_marketing(self, social):
        with social() as (s, _):
            assert "não encontrado" in s.erro("select public.receber_botconversa(%s, 'Z', '82977776666', 'fabio')", (TOKEN_BOT,))

    def test_gestor_nao_passa_cliente_para_marketing(self, social, ids):
        with social() as (s, uid):
            s.um("select set_config('request.jwt.claim.sub', %s, true)", (ids["mestre"],))
            assert "não recebe clientes" in s.erro("update public.clientes set corretor_id = %s where id = %s", (uid, ids["cliente_bruno"]))

    def test_corretor_com_cliente_nao_vira_marketing(self, como, ids):
        with como("mestre") as s:
            assert "ainda tem clientes" in s.erro("select public.definir_papel(%s, 'marketing')", (ids["bruno"],))

    @pytest.mark.parametrize("quem,ve", [("mestre", True), ("gestor", False), ("limitada", False), ("bruno", False), ("bia", False), ("estranho", False)])
    def test_quem_ve_a_aba(self, como, quem, ve):
        with como(quem) as s:
            assert s.um("select public.ve_marketing()") is ve

    def test_gestor_ganha_a_aba_com_o_poder(self, como, ids):
        with como("mestre") as s:
            s.um("select public.definir_permissoes(%s, array['painel','marketing'])", (ids["gestor"],))
            s.um("select set_config('request.jwt.claim.sub', %s, true)", (ids["gestor"],))
            assert s.um("select public.ve_marketing()") is True

    def test_bloqueado_perde_tudo(self, social, ids):
        with social() as (s, uid):
            s.um("select set_config('request.jwt.claim.sub', %s, true)", (ids["mestre"],))
            s.um("select public.definir_ativo(%s, false)", (uid,))
            s.um("select set_config('request.jwt.claim.sub', %s, true)", (uid,))
            assert s.um("select public.ve_marketing()") is False
            assert s.todos("select * from public.perfis") == []


# =====================================================================
# Instagram: só o servidor grava; a chave fica no cofre
# =====================================================================
IG = ["ig_conta", "ig_dias", "ig_posts", "ig_leituras"]
CHAVE_IG = "IGteste" + "x" * 60


def _ig_dados(s, ids):
    s.cur.execute("reset role")
    s.um("select public._ig_guardar_chave(%s)", (CHAVE_IG,))
    s.cur.execute("insert into public.ig_conta (usuario) values ('elevaevolucao')")
    s.cur.execute("insert into public.ig_dias (dia, seguidores) values ('2026-12-26', 10)")
    s.cur.execute("insert into public.ig_posts (id, formato, publicado_em) values ('12345678', 'reels', now())")
    s.cur.execute("insert into public.ig_leituras (post_id, marco) values ('12345678', '24h')")
    s.cur.execute("set local role authenticated")


class TestInstagram:
    @pytest.mark.parametrize("quem,n", [("mestre", 1), ("gestor", 0), ("limitada", 0), ("bruno", 0), ("bia", 0), ("estranho", 0)])
    def test_quem_le(self, como, ids, quem, n):
        with como(quem) as s:
            _ig_dados(s, ids)
            for t in IG:
                assert len(s.todos(f"select * from public.{t}")) == n, t

    def test_marketing_le_mas_nao_conecta(self, social, ids):
        with social() as (s, _):
            _ig_dados(s, ids)
            assert len(s.todos("select * from public.ig_posts")) == 1
            assert s.um("select public.ig_permissao()") == "ver"
            assert "permissão" in s.erro("select public.ig_desconectar()")

    @pytest.mark.parametrize("tabela", IG)
    def test_ninguem_grava_pela_tela(self, como, tabela):
        with como("mestre") as s:
            assert "permission denied" in s.erro(f"delete from public.{tabela}")
            assert "permission denied" in s.erro(f"insert into public.{tabela} default values")

    def test_chave_fica_fora_do_alcance(self, como, ids):
        with como("mestre") as s:
            _ig_dados(s, ids)
            for q in ["select public._ig_cofre('ig_chave')", "select public._ig_guardar_chave('x')", "select public._ig_rotina()", "select * from vault.decrypted_secrets"]:
                assert "permission denied" in s.erro(q)

    def test_servidor_usa_o_cofre(self, como, ids):
        with como("mestre") as s:
            _ig_dados(s, ids)
            s.cur.execute("set local role service_role")
            assert s.um("select public._ig_cofre('ig_chave')") == CHAVE_IG
            assert len(s.um("select public._ig_cofre('ig_rotina')")) == 64
            assert "desconhecido" in s.erro("select public._ig_cofre('outra')")

    def test_desconectar_apaga_a_chave_e_registra(self, como, ids):
        with como("mestre") as s:
            _ig_dados(s, ids)
            assert s.um("select public.ig_permissao()") == "gerir"
            s.um("select public.ig_desconectar()")
            assert s.todos("select * from public.ig_conta") == []
            assert len(s.todos("select * from public.ig_posts")) == 1
            assert s.um("select count(*) from public.auditoria where tabela = 'ig_conta' and acao = 'DELETE'") == 1
            s.cur.execute("reset role")
            assert s.um("select public._ig_cofre('ig_chave')") is None

    def test_link_so_do_instagram(self, como):
        with como("postgres") as s:
            assert "check constraint" in s.erro("insert into public.ig_posts (id, formato, publicado_em, link) values ('12345679', 'foto', now(), 'javascript:alert(1)')")
