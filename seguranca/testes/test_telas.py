"""Abre o sistema num Chrome sem tela, com dados "envenenados", e confere que nada é injetado.

Os dados simulam o que um invasor conseguiria colocar no banco por fora (nome de contato
vindo do WhatsApp/BotConversa, lista colada, e-mail de analista): código HTML, cor de etapa
maliciosa, situação inventada. Nenhum desses textos pode virar elemento na página.
O banco de verdade não é tocado: o supabase.js é trocado por seguranca/testes/telas/supabase_falso.js.
"""
from __future__ import annotations

import functools
import http.server
import json
import shutil
import threading
from pathlib import Path

import pytest

pw = pytest.importorskip("playwright.sync_api")

RAIZ = Path(__file__).resolve().parents[2]
FALSO = (Path(__file__).parent / "telas" / "supabase_falso.js").read_text(encoding="utf-8")
VENENO = '<img src=x onerror="window.__xss=1"><a id="golpe" href="https://golpe.example">Clique</a>'
MESTRE, CORRETOR = "11111111-1111-1111-1111-111111111111", "22222222-2222-2222-2222-222222222222"


def _db(eu: str) -> dict:
    agora = "2026-12-21T12:00:00Z"
    perfis = [
        {"id": MESTRE, "nome": "Matheus Mestre", "usuario": "mestre", "papel": "gestor", "mestre": True, "ativo": True,
         "permissoes": [], "recebe_contatos": True, "limite_dia": 10, "trocar_senha": False, "foto": None},
        {"id": CORRETOR, "nome": "Bruno " + VENENO, "usuario": "bruno", "papel": "corretor", "mestre": False, "ativo": True,
         "permissoes": [], "recebe_contatos": True, "limite_dia": 10, "trocar_senha": False,
         "foto": 'data:image/png;base64,AAAA" onerror="window.__xss=2'},
    ]
    etapas = [
        {"id": 1, "nome": "Novo " + VENENO, "cor": 'red"><a id="golpe2" href="https://golpe.example">x</a><b x="', "ordem": 0, "prazo_dias": 0, "tipo": "novo"},
        {"id": 2, "nome": "Encerrado", "cor": "#C0574B", "ordem": 99, "prazo_dias": None, "tipo": "encerrado"},
    ]
    clientes = [{"id": 10, "nome": "Contato " + VENENO, "telefone": "82999990001", "origem": VENENO, "empreendimento": VENENO,
                 "corretor_id": CORRETOR, "etapa_id": 1, "etiquetas": [VENENO], "tentou_whatsapp": False, "tentou_ligacao": False,
                 "retorno_em": "2026-12-21", "etapa_desde": agora, "criado_em": agora, "criado_por": CORRETOR}]
    analises = [{"id": 5, "cliente_nome": VENENO, "corretor_id": CORRETOR, "analista": VENENO, "enviado_em": agora,
                 "situacao": "<inventada>", "observacao": VENENO, "atualizado_em": agora, "origem": "email",
                 "respondido_em": agora, "resposta": VENENO}]
    auditoria = [{"quando": agora, "quem_nome": VENENO, "acao": "DELETE", "tabela": "clientes", "registro": "10",
                  "antes": {"nome": VENENO}, "depois": None, "ip": VENENO, "navegador": VENENO}]
    return {
        "sessao": {"user": {"id": eu}, "access_token": "x"},
        "perfis": perfis, "etapas": etapas, "clientes": clientes, "analises": analises, "auditoria": auditoria,
        "compromissos": [{"id": 1, "corretor_id": CORRETOR, "quando": agora, "titulo": VENENO, "feito": False, "geral": False, "descricao": VENENO}],
        "tarefas": [{"id": 1, "corretor_id": CORRETOR, "titulo": VENENO, "dia": "2026-12-21", "feito": False}],
        "registros": [], "notas": [{"id": 1, "cliente_id": 10, "autor_id": CORRETOR, "texto": VENENO, "auto": False, "criado_em": agora}],
        "pontos": [{"id": 1, "corretor_id": CORRETOR, "tipo": "visita", "pontos": 3, "descricao": VENENO, "status": "pendente", "criado_em": agora}],
        "config_eleva": [{"id": 1, "meta_docs_semana": 12, "meta_visitas_semana": 4, "max_puxar_dia": 10}],
        "pontos_valores": [{"id": "visita_realizada", "pontos": 7}],
        "lote_pendente": [], "leads_fila": [],
        "rpc": {"tem_gestor": True, "ranking_equipe": [{"id": CORRETOR, "nome": VENENO, "foto": None, "pts": 3}],
                "listar_banco": [{"id": 1, "nome": VENENO, "telefone": "•••••-7777", "empreendimento": VENENO, "data_contato": None,
                                  "criado_em": agora, "puxados_hoje": 0, "limite": 10, "total": 1}]},
    }


@pytest.fixture(scope="module")
def servidor():
    trata = functools.partial(http.server.SimpleHTTPRequestHandler, directory=str(RAIZ))
    trata.log_message = lambda *a, **k: None
    srv = http.server.ThreadingHTTPServer(("127.0.0.1", 0), trata)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    yield f"http://127.0.0.1:{srv.server_address[1]}"
    srv.shutdown()


@pytest.fixture(scope="module")
def navegador():
    with pw.sync_playwright() as p:
        exe = shutil.which("google-chrome") or shutil.which("chromium")
        b = p.chromium.launch(executable_path=exe, args=["--no-sandbox"]) if exe else p.chromium.launch()
        yield b
        b.close()


def _abrir(navegador, servidor, eu, rota):
    ctx = navegador.new_context()
    pg = ctx.new_page()
    erros: list[str] = []
    pg.on("pageerror", lambda e: erros.append(str(e)))
    pg.add_init_script("window.__DB = " + json.dumps(_db(eu)) + ";")
    pg.route("**/sistema/supabase.js*", lambda r: r.fulfill(status=200, content_type="text/javascript", body=FALSO))
    pg.goto(f"{servidor}/sistema/index.html{rota}")
    pg.wait_for_selector("#app :is(h1, h2)", timeout=10000)
    pg.wait_for_timeout(300)
    return ctx, pg, erros


def _limpo(pg, erros):
    assert erros == [], f"A tela quebrou: {erros}"
    assert pg.evaluate("window.__xss") is None, "código injetado rodou"
    assert pg.locator("#golpe, #golpe2, a[href^='https://golpe.example'], img[src='x']").count() == 0, "elemento injetado apareceu"


ROTAS_MESTRE = ["#/painel", "#/funil", "#/analises", "#/agenda", "#/tarefas", "#/pontos", "#/equipe", "#/banco", "#/config"]
ROTAS_CORRETOR = ["#/inicio", "#/funil", "#/analises", "#/agenda", "#/tarefas", "#/pontos", "#/banco", "#/config"]


@pytest.mark.parametrize("rota", ROTAS_MESTRE)
def test_telas_do_mestre_nao_executam_codigo_injetado(navegador, servidor, rota):
    ctx, pg, erros = _abrir(navegador, servidor, MESTRE, rota)
    _limpo(pg, erros)
    ctx.close()


@pytest.mark.parametrize("rota", ROTAS_CORRETOR)
def test_telas_do_corretor_nao_executam_codigo_injetado(navegador, servidor, rota):
    ctx, pg, erros = _abrir(navegador, servidor, CORRETOR, rota)
    _limpo(pg, erros)
    ctx.close()


def test_cliente_aberto_e_sininho(navegador, servidor):
    ctx, pg, erros = _abrir(navegador, servidor, MESTRE, "#/funil")
    pg.locator("[data-a='abrirCliente']").first.click()
    pg.wait_for_selector("aside.painel")
    pg.wait_for_timeout(300)
    _limpo(pg, erros)
    ctx.close()
    ctx, pg, erros = _abrir(navegador, servidor, MESTRE, "#/painel")
    sino = pg.locator("[data-a='sino']")
    assert sino.count(), "sininho não apareceu"
    sino.first.click()
    pg.wait_for_timeout(300)
    _limpo(pg, erros)
    ctx.close()


def test_registro_de_auditoria_aparece_para_o_mestre(navegador, servidor):
    ctx, pg, erros = _abrir(navegador, servidor, MESTRE, "#/config")
    pg.locator("[data-a='verAuditoria']").click()
    pg.wait_for_selector("text=Registro de auditoria")
    pg.wait_for_timeout(300)
    assert pg.locator("table.t >> text=Apagou cliente").count() == 1
    _limpo(pg, erros)
    ctx.close()


def test_motivo_escolhido_calcula_os_pontos(navegador, servidor):
    ctx, pg, erros = _abrir(navegador, servidor, MESTRE, "#/pontos")
    gravou = lambda: pg.evaluate("window.__gravacoes.filter((g) => g[1] === 'pontos').map((g) => g[2])")
    pg.select_option("#aj-cor", CORRETOR)
    pg.select_option("#aj-tipo", "venda")
    assert pg.input_value("#aj-pts") == "10"
    pg.select_option("#aj-tipo", "visita_realizada")
    assert pg.input_value("#aj-pts") == "7", "não usou o valor configurado"
    pg.click("form[data-sub='ajustarPontos'] button[type='submit']")
    pg.wait_for_timeout(300)
    assert gravou()[-1] == {"corretor_id": CORRETOR, "tipo": "visita_realizada", "pontos": 7, "descricao": None, "status": "aprovado"}
    # "Outra ação" exige escrever o motivo; retirar grava negativo
    pg.select_option("#aj-op", "tirar")
    pg.select_option("#aj-tipo", "outro")
    pg.click("form[data-sub='ajustarPontos'] button[type='submit']")
    pg.wait_for_timeout(200)
    assert len(gravou()) == 1
    pg.fill("#aj-mot", "Faltou ao plantão")
    pg.click("form[data-sub='ajustarPontos'] button[type='submit']")
    pg.wait_for_timeout(300)
    assert gravou()[-1]["pontos"] == -1 and gravou()[-1]["descricao"] == "Faltou ao plantão"
    _limpo(pg, erros)
    ctx.close()


def test_gestor_configura_o_valor_dos_pontos(navegador, servidor):
    ctx, pg, erros = _abrir(navegador, servidor, MESTRE, "#/pontos")
    pg.click("[data-a='editarValores']")
    pg.fill("#vl-venda", "20")
    pg.click("form[data-sub='salvarValores'] button[type='submit']")
    pg.wait_for_timeout(300)
    assert {"id": "venda", "pontos": 20} in pg.evaluate("window.__gravacoes.filter((g) => g[1] === 'pontos_valores')[0][2]")
    pg.select_option("#aj-tipo", "venda")
    assert pg.input_value("#aj-pts") == "20"
    _limpo(pg, erros)
    ctx.close()


def test_corretor_nao_ve_auditoria(navegador, servidor):
    ctx, pg, erros = _abrir(navegador, servidor, CORRETOR, "#/config")
    assert pg.locator("text=Registro de auditoria").count() == 0
    _limpo(pg, erros)
    ctx.close()


def test_banco_de_leads_mostra_telefone_mascarado(navegador, servidor):
    ctx, pg, erros = _abrir(navegador, servidor, CORRETOR, "#/banco")
    assert pg.locator("text=•••••-7777").count() == 1
    _limpo(pg, erros)
    ctx.close()


def test_nao_abre_dentro_de_outro_site(navegador, servidor):
    ctx = navegador.new_context()
    pg = ctx.new_page()
    pg.route("**/sistema/supabase.js*", lambda r: r.fulfill(status=200, content_type="text/javascript", body=FALSO))
    pg.route("**/moldura.html", lambda r: r.fulfill(status=200, content_type="text/html",
                                                     body=f'<iframe src="{servidor}/sistema/index.html"></iframe>'))
    pg.goto(f"{servidor}/moldura.html")
    pg.wait_for_timeout(1500)
    assert pg.url.endswith("/sistema/index.html"), "o sistema aceitou ficar dentro de outro site"
    ctx.close()
