"""Testes que não precisam de banco: o verificador e as funções de proteção das telas."""
from __future__ import annotations

import json
import re
import shutil
import subprocess
import sys
from pathlib import Path

import pytest

RAIZ = Path(__file__).resolve().parents[2]
APP = (RAIZ / "sistema" / "app.js").read_text(encoding="utf-8")


def test_verificador_nao_acha_nada():
    r = subprocess.run([sys.executable, str(RAIZ / "seguranca" / "checar.py")], capture_output=True, text=True)
    assert r.returncode == 0, r.stdout + r.stderr


def test_banco_sql_termina_com_o_reforco():
    banco = (RAIZ / "sistema" / "banco.sql").read_text(encoding="utf-8")
    seg = (RAIZ / "sistema" / "seguranca.sql").read_text(encoding="utf-8")
    assert banco.endswith(seg), "rode: python ferramentas/juntar_seguranca.py"


def _funcao(nome: str) -> str:
    m = re.search(r"const " + nome + r" = .*?;\n", APP)
    assert m, f"função {nome} sumiu do app.js"
    return m.group(0)


def _node(codigo: str):
    if not shutil.which("node"):
        pytest.skip("node não instalado")
    r = subprocess.run(["node", "-e", codigo], capture_output=True, text=True, check=True)
    return json.loads(r.stdout)


def test_esc_neutraliza_html():
    saida = _node(_funcao("esc") + "console.log(JSON.stringify([esc('<img src=x onerror=1>'), esc('\"\\'&'), esc(null)]))")
    assert saida == ["&lt;img src=x onerror=1&gt;", "&quot;&#39;&amp;", ""]


def test_cor_so_aceita_hexadecimal():
    saida = _node(_funcao("corOk") + "console.log(JSON.stringify([corOk('#1F3A8A'), corOk('red\"><a>'), corOk(null), corOk('#12345')]))")
    assert saida == ["#1F3A8A", "#8791A5", "#8791A5", "#8791A5"]


def test_senha_fraca():
    saida = _node(_funcao("senhaFraca") + "console.log(JSON.stringify(['12345678','abcdefghij','abc1234567','Eleva2026!x'].map(senhaFraca)))")
    assert saida == [True, True, False, False]


def test_senha_gerada_tem_10_caracteres_aleatorios():
    saida = _node("const crypto=require('crypto').webcrypto;" + _funcao("gerarSenha") +
                  "const s=new Set();for(let i=0;i<2000;i++)s.add(gerarSenha());console.log(JSON.stringify([s.size,[...s][0].length]))")
    assert saida == [2000, 10]
