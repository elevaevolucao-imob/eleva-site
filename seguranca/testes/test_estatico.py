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


def test_fila_grande_vem_inteira_sem_repetir():
    """A lista de contatos é buscada em 6 trechos ao mesmo tempo: não pode faltar nem repetir ninguém."""
    m = re.search(r"  async function buscarFila\(\) \{.*?\n  \}\n", APP, re.S)
    assert m, "função buscarFila sumiu do app.js"
    saida = _node("""
      const S = {}, document = { getElementById: () => null }, msgErro = (e) => e.message, espera = () => Promise.resolve(), comPrazo = (q) => q;
      const ok = (r) => { if (r.error) throw r.error; return r.data; };
      let BANCO = [], falhas = 0, semFim = false;
      const sb = { from: () => { let l = BANCO.slice(), desc = false, lim = 1e9; const api = {
        select: () => api, eq: () => api, gt: (k, v) => { l = l.filter((r) => r.id > v); return api; }, lte: (k, v) => { l = l.filter((r) => r.id <= v); return api; },
        order: (k, o) => { desc = !o.ascending; return api; }, limit: (n) => { lim = n; return api; },
        then: (a, b) => { if ((desc && semFim) || (!desc && falhas-- > 0)) return Promise.resolve({ error: new Error('rede') }).then(a, b);
          return Promise.resolve({ data: l.sort((x, y) => desc ? y.id - x.id : x.id - y.id).slice(0, Math.min(lim, 1000)) }).then(a, b); } }; return api; } };
      """ + m.group(0) + """
      const faz = (n, salto) => Array.from({ length: n }, (_, i) => ({ id: 5000 + i * salto + (i > n / 2 ? 90000 : 0) }));
      (async () => { const r = [];
        for (const [n, salto, f, sf] of [[0, 1, 0, 0], [3, 1, 0, 0], [999, 1, 0, 0], [1000, 1, 0, 0], [1001, 1, 0, 0], [7000, 1, 2, 0], [23456, 3, 0, 0], [5000, 1, 0, 1]]) {
          BANCO = faz(n, salto); falhas = f; semFim = !!sf; const deu = await buscarFila();
          r.push(deu && S.fila.length === n && S.fila.every((x, i) => x.id === BANCO[i].id)); }
        BANCO = faz(2000, 1); falhas = 99; S.fila = [1]; r.push(await buscarFila() === false && S.fila.length === 1);
        console.log(JSON.stringify(r)); })();""")
    assert saida == [True] * 9


def test_agenda_entende_a_virada_do_ano():
    m = re.search(r"  function dataFalada\(.*?\n  \}\n", APP, re.S)
    assert m, "função dataFalada sumiu do app.js"
    saida = _node(m.group(0) + """
      const f = (a, m, d, dia, mes) => { const r = dataFalada(new Date(a, m - 1, d), dia, mes); return r && [r.getFullYear(), r.getMonth() + 1, r.getDate()].join('-'); };
      console.log(JSON.stringify([f(2026,12,31,5,1), f(2026,12,31,5,0), f(2026,12,31,31,0), f(2026,12,31,28,12), f(2027,1,31,30,0), f(2027,1,10,20,12), f(2027,3,10,15,3), f(2027,4,5,31,0), f(2026,12,31,30,2), f(2026,12,31,40,0)]));""")
    assert saida == ["2027-1-5", "2027-1-5", "2026-12-31", "2026-12-28", "2027-3-30", "2027-12-20", "2027-3-15", "2027-5-31", None, None]
