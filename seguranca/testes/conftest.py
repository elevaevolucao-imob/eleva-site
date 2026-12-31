"""Monta dois bancos de teste que imitam o Supabase e enche de dados de exemplo.

* ``novo``        instalação do zero com o banco.sql de hoje;
* ``atualizado``  o banco como estava no ar em 21/12/2026, com dados, e o banco.sql
                  de hoje rodado por cima (é exatamente o que acontece no Supabase).

Todos os testes rodam nos dois. Cada teste roda dentro de uma transação que é
desfeita no fim, então um teste nunca atrapalha o outro.

Conexão: variáveis PGHOST, PGPORT, PGUSER, PGPASSWORD (padrão: 127.0.0.1, postgres/postgres).
"""
from __future__ import annotations

import contextlib
import json
import os
from pathlib import Path

import psycopg
import pytest

RAIZ = Path(__file__).resolve().parents[2]
BASE = Path(__file__).resolve().parent / "base"
SIMULADO = (BASE / "supabase_simulado.sql").read_text(encoding="utf-8")
BANCO_ANTIGO = (BASE / "banco_producao_2026-12-21.sql").read_text(encoding="utf-8")
BANCO = (RAIZ / "sistema" / "banco.sql").read_text(encoding="utf-8")

TOKEN_BOT = "tokenbot_teste_0123456789abcdef0123"
TOKEN_EMAIL = "tokenmail_teste_0123456789abcdef012"
ESTRANHO = "99999999-9999-9999-9999-999999999999"
TOKEN_NUVEM = "tokennuvem_teste_0123456789abcdef01"
CABECALHOS = json.dumps({"cf-connecting-ip": "200.1.2.3", "x-forwarded-for": "6.6.6.6, 200.1.2.3", "user-agent": "Teste/1.0"})


def _dsn(banco: str) -> str:
    return psycopg.conninfo.make_conninfo(
        host=os.environ.get("PGHOST", "127.0.0.1"), port=os.environ.get("PGPORT", "5432"),
        user=os.environ.get("PGUSER", "postgres"), password=os.environ.get("PGPASSWORD", "postgres"),
        dbname=banco)


def _dados(cx: psycopg.Connection) -> dict:
    ids = {}
    equipe = [("mestre", "Matheus Mestre", "gestor"), ("gestor", "Kell Gestor", "gestor"),
              ("limitada", "Lia Limitada", "gestor"), ("bruno", "Bruno Corretor", "corretor"),
              ("leo", "Leo Corretor", "corretor"), ("bia", "Bia Bloqueada", "corretor")]
    for usuario, nome, papel in equipe:
        ids[usuario] = str(cx.execute("select public._criar_usuario(%s, %s, %s, %s)",
                                      (nome, usuario, "Senha#Teste2026", papel)).fetchone()[0])
    cx.execute("update public.perfis set trocar_senha = false")
    cx.execute("update public.perfis set mestre = true where usuario = 'mestre'")
    cx.execute("update public.perfis set permissoes = array['painel','clientes','distribuir','analises','agenda',"
               "'etapas','acessos','pontos','integracao','corretor'] where usuario = 'gestor'")
    cx.execute("update public.perfis set permissoes = array['painel'] where usuario = 'limitada'")
    cx.execute("update public.perfis set ativo = false where usuario = 'bia'")
    cx.execute("insert into auth.users (id, email) values (%s, 'estranho@exemplo.com')", (ESTRANHO,))
    novo = cx.execute("select id from public.etapas where tipo = 'novo' order by ordem limit 1").fetchone()[0]
    for dono, nome, tel in [("bruno", "Cliente do Bruno", "82999990001"), ("leo", "Cliente do Leo", "82999990002")]:
        cid = cx.execute("insert into public.clientes (nome, telefone, corretor_id, etapa_id) values (%s, %s, %s, %s) returning id",
                         (nome, tel, ids[dono], novo)).fetchone()[0]
        cx.execute("insert into public.notas (cliente_id, autor_id, texto) values (%s, %s, %s)", (cid, ids[dono], "Nota de " + dono))
        ids["cliente_" + dono] = cid
    cx.execute("insert into public.leads_fila (nome, telefone, destino) values ('Lead Banco 1', '82988887777', 'banco'), "
               "('Lead Banco 2', '82988886666', 'banco')")
    cx.execute("insert into public.analises (cliente_nome, corretor_id, analista) values ('Análise do Leo', %s, 'Cleo')", (ids["leo"],))
    cx.execute("insert into public.tarefas (corretor_id, titulo) values (%s, 'Tarefa do Leo')", (ids["leo"],))
    cx.execute("insert into public.pontos (corretor_id, tipo, pontos, status) values (%s, 'visita', 3, 'pendente')", (ids["gestor"],))
    cx.execute("insert into public.integracoes (id, token) values (1, %s) on conflict (id) do update set token = excluded.token", (TOKEN_BOT,))
    if cx.execute("select 1 from information_schema.columns where table_name = 'integracao_email' and column_name = 'token_hash'").fetchone():
        cx.execute("insert into public.integracao_email (id, token_hash) values (1, encode(sha256(convert_to(%s, 'utf8')), 'hex'))", (TOKEN_EMAIL,))
    else:  # banco antigo guardava a chave aberta; o banco.sql de hoje precisa trocar pelo resumo
        cx.execute("insert into public.integracao_email (id, token) values (1, %s)", (TOKEN_EMAIL,))
    return ids


def _montar(nome: str, atualizacao: bool) -> dict:
    with psycopg.connect(_dsn("postgres"), autocommit=True) as adm:
        adm.execute(f'drop database if exists "{nome}" with (force)')
        adm.execute(f'create database "{nome}"')
    with psycopg.connect(_dsn(nome), autocommit=True) as cx:
        cx.execute(SIMULADO)
        if atualizacao:
            cx.execute(BANCO_ANTIGO)
            # os dados entram no banco antigo, como no Supabase de verdade
            ids = _dados(cx)
            cx.execute(BANCO)
            cx.execute(BANCO)  # rodar duas vezes não pode quebrar nada
        else:
            cx.execute(BANCO)
            ids = _dados(cx)
        cx.execute("update public.integracao_email set nuvem_hash = encode(sha256(convert_to(%s, 'utf8')), 'hex')", (TOKEN_NUVEM,))
        cx.execute("delete from public.auditoria")  # começa limpo para os testes
    return ids


@pytest.fixture(scope="session", params=["novo", "atualizado"])
def banco(request):
    nome = "eleva_teste_" + request.param
    ids = _montar(nome, atualizacao=request.param == "atualizado")
    cx = psycopg.connect(_dsn(nome))
    yield {"cx": cx, "ids": ids, "nome": request.param}
    cx.close()


class Sessao:
    """Uma pessoa usando o sistema: tudo o que ela roda passa pelas regras do banco."""

    def __init__(self, cur):
        self.cur = cur

    def um(self, sql, params=None):
        r = self.cur.execute(sql, params).fetchone()
        return None if r is None else r[0]

    def todos(self, sql, params=None):
        return self.cur.execute(sql, params).fetchall()

    def linhas(self, sql, params=None) -> int:
        """Quantas linhas o comando atingiu (0 = a regra barrou em silêncio)."""
        self.cur.execute(sql, params)
        return self.cur.rowcount

    def erro(self, sql, params=None) -> str:
        """Roda esperando ser barrado; devolve a mensagem. Falha o teste se passar."""
        self.cur.execute("savepoint s")
        try:
            self.cur.execute(sql, params)
        except psycopg.Error as e:
            self.cur.execute("rollback to savepoint s")
            return (e.diag.message_primary or str(e))
        self.cur.execute("release savepoint s")
        raise AssertionError(f"Deveria ter sido barrado e passou: {sql}")


@pytest.fixture
def como(banco):
    """Uso: ``with como('bruno') as s: ...`` (ou 'anon', 'estranho', 'postgres')."""
    cx = banco["cx"]
    ids = banco["ids"]

    @contextlib.contextmanager
    def _como(quem: str):
        cx.rollback()
        with cx.cursor() as cur:  # o psycopg abre a transação sozinho
            cur.execute("select set_config('request.headers', %s, true)", (CABECALHOS,))
            if quem == "anon":
                cur.execute("set local role anon")
            elif quem != "postgres":
                uid = ESTRANHO if quem == "estranho" else ids[quem]
                cur.execute("select set_config('request.jwt.claim.sub', %s, true)", (uid,))
                cur.execute("set local role authenticated")
            try:
                yield Sessao(cur)
            finally:
                cx.rollback()

    return _como


@pytest.fixture
def ids(banco):
    return banco["ids"]
