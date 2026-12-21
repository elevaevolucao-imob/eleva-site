"""Porta das análises de crédito (painel do escritório -> sistema): só entra o combinado, nada sai."""
from __future__ import annotations

import json

import pytest
from conftest import TOKEN_EMAIL

REF = "0123456789abcdef0123456789abcdef"


def item(**k):
    base = {"ref": REF, "cliente": "Ana Souza", "corretor": "bruno", "cca": "Cléo Correspondente", "etapa": "pendente",
            "renda": 3200.5, "renda_tipo": "formal", "enviado_em": "2026-12-01T10:00:00-03:00",
            "cca_em": "2026-12-02T09:00:00-03:00", "nosso_em": "2026-12-01T10:00:00-03:00"}
    return {**base, **k}


def enviar(s, *itens, token=TOKEN_EMAIL):
    return s.um("select public.receber_analises(%s, %s::jsonb)", (token, json.dumps(list(itens))))


def recusa(s, *itens, token=TOKEN_EMAIL):
    return s.erro("select public.receber_analises(%s, %s::jsonb)", (token, json.dumps(list(itens))))


def como_usuario(s, uid):
    s.cur.execute("reset role")
    s.cur.execute("select set_config('request.jwt.claim.sub', %s, true)", (uid,))
    s.cur.execute("set local role authenticated")


class TestPorta:
    @pytest.mark.parametrize("token", ["errada", "", None])
    def test_sem_chave_certa_nao_entra(self, como, token):
        with como("anon") as s:
            assert "Chave inválida" in recusa(s, item(), token=token)

    def test_o_resumo_guardado_no_banco_nao_serve_de_chave(self, como):
        with como("postgres") as s:
            resumo, claro = s.todos("select token_hash, token from public.integracao_email")[0]
            assert claro is None and TOKEN_EMAIL not in resumo
            assert "Chave inválida" in recusa(s, item(), token=resumo)

    def test_porta_antiga_nao_existe_mais(self, como):
        with como("postgres") as s:
            assert s.um("select count(*) from pg_proc where proname in ('receber_analise', 'chave_email')") == 0

    @pytest.mark.parametrize("extra", ["cpf", "email", "telefone", "documento", "resposta", "observacao", "status_relatorio"])
    def test_campo_fora_da_lista_e_recusado(self, como, extra):
        with como("anon") as s:
            assert "Campo não permitido" in recusa(s, item(**{extra: "x"}))

    @pytest.mark.parametrize("troca", [
        {"cliente": "Ana 123.456.789-01"}, {"cliente": "ana@exemplo.com"}, {"cliente": "<img src=x>"}, {"cliente": ""},
        {"cca": "cleo@exemplo.com"}, {"etapa": "<script>"}, {"etapa": None}, {"renda": -1}, {"renda": 99999999}, {"renda": "NaN"},
        {"renda_tipo": "CLT na empresa tal"}, {"ref": "thread-do-gmail"}, {"ref": None}])
    def test_valor_estranho_e_recusado(self, como, troca):
        with como("anon") as s:
            assert recusa(s, item(**troca))

    def test_lote_gigante_ou_torto_e_recusado(self, como):
        with como("anon") as s:
            assert "Lote inválido" in recusa(s, *[item()] * 1001)
        with como("anon") as s:
            assert "Lote inválido" in s.erro("select public.receber_analises(%s, '{}'::jsonb)", (TOKEN_EMAIL,))

    def test_resposta_so_traz_contagem(self, como):
        with como("anon") as s:
            assert enviar(s, item()) == {"novas": 1, "atualizadas": 0, "sem_acesso": 0}
            assert "permission denied" in s.erro("select * from public.analises")


class TestDados:
    def test_grava_atualiza_e_nao_mexe_a_toa(self, como):
        with como("anon") as s:
            enviar(s, item())
            assert enviar(s, item())["atualizadas"] == 0
            assert enviar(s, item(etapa="aprovado", renda=None, renda_tipo=None))["atualizadas"] == 1
            s.cur.execute("reset role")
            assert s.todos("select situacao, renda::float, renda_tipo, origem, resposta from public.analises where thread_id = %s", (REF,)) == \
                [("aprovado", 3200.5, "formal", "painel", None)]
            assert s.um("select total from public.analises_envio") == 1

    def test_corretor_sem_acesso_fica_de_fora_e_e_contado(self, como):
        with como("anon") as s:
            assert enviar(s, item(corretor="Willian Albuquerque"), item(ref="f" * 32, corretor=None))["sem_acesso"] == 2

    def test_lancada_a_mao_nao_duplica(self, como, ids):
        with como("postgres") as s:
            s.cur.execute("insert into public.analises (cliente_nome, corretor_id, observacao) values ('ANA  Maria Sousa', %s, 'x'), ('Ána Maria Souza', %s, 'minha nota')",
                          (ids["bruno"], ids["bruno"]))
            assert enviar(s, item())["novas"] == 0
            assert s.todos("select cliente_nome, observacao, situacao from public.analises where thread_id = %s", (REF,)) == [("Ána Maria Souza", "minha nota", "pendente")]

    def test_renda_digitada_no_sistema_nao_e_trocada(self, como):
        with como("postgres") as s:
            enviar(s, item())
            s.cur.execute("update public.analises set renda = 5000, renda_manual = true where thread_id = %s", (REF,))
            enviar(s, item(etapa="aprovado", renda=1000))
            assert float(s.um("select renda from public.analises where thread_id = %s", (REF,))) == 5000


class TestQuemVe:
    @pytest.mark.parametrize("quem,ve", [("bruno", 1), ("leo", 0), ("gestor", 1), ("mestre", 1), ("limitada", 0), ("bia", 0)])
    def test_renda_so_para_o_dono_e_quem_tem_o_poder(self, como, ids, quem, ve):
        with como("postgres") as s:
            enviar(s, item())
            como_usuario(s, ids[quem])
            assert s.um("select count(renda) from public.analises where thread_id = %s", (REF,)) == ve

    def test_ninguem_falsifica_a_hora_do_envio(self, como):
        with como("gestor") as s:
            assert "permission denied" in s.erro("update public.analises_envio set ultimo_envio = now()")
