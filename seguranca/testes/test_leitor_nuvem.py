"""Leitor de e-mail na nuvem: outra porta para as análises, com as mesmas travas, convivendo com o painel do escritório."""
from __future__ import annotations

import json

import pytest
from conftest import TOKEN_EMAIL, TOKEN_NUVEM
from test_analises import REF, enviar, item

T = "2026-12-0%dT%02d:00:00-03:00"


def nuvem(s, *itens, token=TOKEN_NUVEM):
    return s.um("select public.receber_emails(%s, %s::jsonb)", (token, json.dumps(list(itens))))


def recusa(s, *itens, token=TOKEN_NUVEM):
    return s.erro("select public.receber_emails(%s, %s::jsonb)", (token, json.dumps(list(itens))))


def lido(**k):
    b = {"cliente": "Ana Souza", "corretor": "Bruno Montenegro", "cca": "JM Processos", "etapa": "aprovado", "etapa_em": T % (3, 9),
         "enviado_em": T % (1, 10), "cca_em": T % (3, 9), "nosso_em": T % (1, 10), "datas": [T % (1, 10), T % (2, 9), T % (3, 9)]}
    return {**b, **k}


def linha(s):
    return s.todos("select cliente_nome, situacao, analista, thread_id, renda::float from public.analises where cliente_nome ilike 'ana%%souza' and origem = 'painel'")


class TestPorta:
    @pytest.mark.parametrize("token", ["errada", "", None, TOKEN_EMAIL])
    def test_so_entra_com_a_propria_chave(self, como, token):
        with como("anon") as s:
            assert "Chave inválida" in recusa(s, lido(), token=token)

    def test_a_chave_da_nuvem_nao_abre_a_porta_do_painel(self, como):
        with como("anon") as s:
            assert "Chave inválida" in s.erro("select public.receber_analises(%s, '[]'::jsonb)", (TOKEN_NUVEM,))

    @pytest.mark.parametrize("troca", [
        {"cpf": "1"}, {"texto": "x"}, {"cliente": "Ana 123"}, {"cliente": "a@b.c"}, {"cca": "<b>"}, {"etapa": "vendido"}, {"etapa": "x"}, {"etapa_em": None},
        {"enviado_em": None}, {"cca_em": "2099-01-01T00:00:00Z"}, {"datas": ["2026-12-01T10:00:00Z"] * 61}, {"datas": "x"}])
    def test_fora_do_combinado_e_recusado(self, como, troca):
        with como("anon") as s:
            assert recusa(s, lido(**troca))

    def test_lote_vazio_e_sinal_de_vida(self, como):
        with como("postgres") as s:
            assert nuvem(s) == {"novas": 0, "atualizadas": 0, "sem_acesso": 0}
            assert s.um("select nuvem_em = ultimo_envio and nuvem_em is not null from public.analises_envio")


class TestConvivencia:
    def test_computador_desligado_a_nuvem_atualiza_a_mesma_linha(self, como):
        with como("postgres") as s:
            enviar(s, item())
            assert nuvem(s, lido()) == {"novas": 0, "atualizadas": 1, "sem_acesso": 0}
            assert linha(s) == [("Ana Souza", "aprovado", "JM Processos", REF, 3200.5)]
            assert nuvem(s, lido())["atualizadas"] == 0   # reler não mexe

    def test_painel_atrasado_nao_desfaz_e_painel_em_dia_manda(self, como):
        with como("postgres") as s:
            enviar(s, item()); nuvem(s, lido()); enviar(s, item())
            assert linha(s)[0][1] == "aprovado"
            enviar(s, item(etapa="condicionado", cca_em=T % (3, 9)))
            assert linha(s)[0][1] == "condicionado"
            nuvem(s, lido())   # mesma mensagem que o painel já leu: vale o painel
            assert linha(s)[0][1] == "condicionado"

    def test_nova_pela_nuvem_e_adotada_pelo_painel_mesmo_com_nome_mais_completo(self, como):
        with como("postgres") as s:
            assert nuvem(s, lido(cliente="Ana Souza"))["novas"] == 1
            assert enviar(s, item(cliente="Ana Lima", cca_em=T % (3, 9)))["novas"] == 0
            assert [l[3] for l in linha(s)] == [REF]

    def test_sem_etapa_clara_so_atualiza_o_contato(self, como):
        with como("postgres") as s:
            enviar(s, item()); nuvem(s, lido(etapa=None, etapa_em=None))
            assert linha(s)[0][1] == "pendente"
            assert s.um("select respondido_em = %s::timestamptz from public.analises where thread_id = %s", (T % (3, 9), REF))

    @pytest.mark.parametrize("antes,chega,fica", [("vendido", "credito", "vendido"), ("formularios", "credito", "formularios"), ("formularios", "reprovado", "reprovado")])
    def test_etapa_avancada_nao_volta(self, como, antes, chega, fica):
        with como("postgres") as s:
            enviar(s, item(etapa=antes)); nuvem(s, lido(etapa=chega))
            assert linha(s)[0][1] == fica

    def test_corretor_desconhecido_e_contado_e_nada_entra(self, como):
        with como("postgres") as s:
            assert nuvem(s, lido(corretor="Zeca Tal")) == {"novas": 0, "atualizadas": 0, "sem_acesso": 1}

    def test_homonimos_de_conversas_diferentes_nao_se_misturam(self, como):
        with como("postgres") as s:
            enviar(s, item(corretor="leo"))
            assert nuvem(s, lido(datas=[T % (5, 1)]))["novas"] == 1

    def test_willian_e_william_sao_o_mesmo_e_na_duvida_ninguem(self, como, ids):
        with como("postgres") as s:
            s.cur.execute("update public.perfis set nome = 'William Antonio' where id = %s", (ids["leo"],))
            assert str(s.um("select public._corretor_do_nome('Willian Albuquerque')")) == ids["leo"]
            s.cur.execute("update public.perfis set nome = 'Willian Outro' where id = %s", (ids["bruno"],))
            assert s.um("select public._corretor_do_nome('Willian Albuquerque')") is None
