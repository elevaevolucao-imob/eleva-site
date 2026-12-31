"""Achados da revisão independente de 21/12/2026: cada um virou um teste para não voltar."""
from __future__ import annotations

import re
import time

from test_banco import _aud


def _entrar(s, uid):
    s.cur.execute("select set_config('request.jwt.claim.sub', %s, true)", (uid,))
    s.cur.execute("set local role authenticated")


class TestRevisao:
    def test_funcao_criada_no_futuro_nasce_fechada_para_visitante(self, como):
        with como("postgres") as s:
            s.cur.execute("create function public.nova_funcao_teste() returns int language sql "
                          "security definer set search_path = public, pg_temp as $$ select 1 $$")
            assert not s.um("select has_function_privilege('anon', 'public.nova_funcao_teste()', 'execute')")

    def test_dado_antigo_fora_do_limite_nao_trava_nada(self, como, ids):
        regra = "length(coalesce(telefone, '')) <= 40"
        with como("postgres") as s:
            s.cur.execute("alter table public.clientes drop constraint clientes_tam")
            s.cur.execute("update public.clientes set telefone = repeat('9', 50) where id = %s", (ids["cliente_bruno"],))
            s.cur.execute("select public._restricao('clientes', 'clientes_tam', %s)", (regra,))
            assert s.um("select count(*) from public._restricoes_puladas where nome = 'clientes_tam'") == 1
            _entrar(s, ids["bruno"])
            assert s.linhas("update public.clientes set tentou_whatsapp = true where id = %s", (ids["cliente_bruno"],)) == 1

    def test_regras_validas_quando_os_dados_cumprem(self, como):
        with como("postgres") as s:
            assert s.um("select count(*) from pg_constraint where connamespace = 'public'::regnamespace "
                        "and contype = 'c' and not convalidated") == 0
            assert s.um("select count(*) from public._restricoes_puladas") == 0

    def test_trocar_chave_pelo_sql_editor(self, como):
        with como("postgres") as s:
            assert len(s.um("select public.trocar_chave('email')")) == 48

    def test_edicao_de_nome_e_telefone_fica_registrada(self, como, ids):
        with como("bruno") as s:
            s.cur.execute("update public.clientes set nome = 'Apagado', telefone = '0' where id = %s", (ids["cliente_bruno"],))
            r = _aud(s, "tabela = 'clientes'")[0]
        assert r[3]["nome"] == "Cliente do Bruno" and r[4] == {"nome": "Apagado", "telefone": "0"}

    def test_conta_estranha_nao_enche_a_auditoria(self, como):
        with como("estranho") as s:
            s.cur.execute("select public.registrar_acesso()")
            assert _aud(s) == []

    def test_excluir_cliente_com_pontos_proprios_aprovados(self, como, ids):
        with como("postgres") as s:
            s.cur.execute("insert into public.pontos (corretor_id, tipo, pontos, status, cliente_id) "
                          "values (%s, 'venda', 10, 'aprovado', %s)", (ids["gestor"], ids["cliente_leo"]))
            _entrar(s, ids["gestor"])
            assert s.linhas("delete from public.clientes where id = %s", (ids["cliente_leo"],)) == 1

    def test_ip_falsificado_no_inicio_nao_vale(self, como, ids):
        with como("gestor") as s:
            s.cur.execute("select set_config('request.headers', %s, true)", ('{"x-forwarded-for": "1.1.1.1, 177.5.5.5"}',))
            s.cur.execute("delete from public.clientes where id = %s", (ids["cliente_leo"],))
            assert _aud(s, "tabela = 'clientes'")[0][5] == "177.5.5.5"

    def test_reset_com_muitos_dados_cabe_no_tempo_do_supabase(self, como):
        with como("postgres") as s:
            s.cur.execute("insert into public.clientes (nome, telefone) select 'C' || g, '829' || lpad(g::text, 8, '0') from generate_series(1, 5000) g")
            s.cur.execute("insert into public.notas (cliente_id, texto) select c.id, 'nota ' || k from public.clientes c, generate_series(1, 8) k")
            _entrar(s, s.um("select id::text from public.perfis where mestre"))
            t = time.time()
            s.cur.execute("select public.resetar_sistema('operacao', 'RESETAR')")
            gasto = time.time() - t
            s.cur.execute("reset role")
            assert s.um("select count(*) from public.clientes") == 0
            assert s.um("select count(*) from public.auditoria where tabela = 'clientes'") == 1
        assert gasto < 4, f"reset levou {gasto:.1f} s (o Supabase corta em 8 s)"


class TestVelocidade:
    def test_regras_calculadas_uma_vez_por_consulta(self, como):
        """auth.uid(), pode() e eh_ativo() soltos numa regra rodam a cada linha; dentro de (select ...) rodam uma vez."""
        with como("postgres") as s:
            regras = s.todos("select tablename || '.' || policyname, coalesce(qual, '') || ' ' || coalesce(with_check, '') "
                             "from pg_policies where schemaname = 'public'")
        assert regras
        soltas = [n for n, r in regras
                  if re.search(r"(?<!SELECT )(?:auth\.uid|\b(?:public\.)?(?:pode|eh_ativo|eh_mestre|eh_marketing|ve_marketing))\(", r)]
        assert soltas == []

    def test_banco_de_leads_grande_responde_rapido(self, como):
        with como("postgres") as s:
            s.cur.execute("alter table public.leads_fila disable trigger user")
            s.cur.execute("insert into public.leads_fila (nome, telefone, empreendimento, destino) "
                          "select 'Pessoa ' || g, '829' || lpad(g::text, 8, '0'), 'Lista', 'banco' from generate_series(1, 90000) g")
            _entrar(s, s.um("select id::text from public.perfis where mestre"))
            t = time.time()
            linhas = s.todos("select id, total from public.listar_banco(null, 1)")
            gasto = time.time() - t
        assert len(linhas) == 50 and linhas[0][1] == 90002
        assert gasto < 3, f"a lista levou {gasto:.1f} s"
