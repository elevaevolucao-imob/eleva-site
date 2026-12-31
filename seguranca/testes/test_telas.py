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
import os
import shutil
import threading
from pathlib import Path

import pytest

pw = pytest.importorskip("playwright.sync_api")

RAIZ = Path(__file__).resolve().parents[2]
FALSO = (Path(__file__).parent / "telas" / "supabase_falso.js").read_text(encoding="utf-8")
VENENO = '<img src=x onerror="window.__xss=1"><a id="golpe" href="https://golpe.example">Clique</a>'
MESTRE, CORRETOR = "11111111-1111-1111-1111-111111111111", "22222222-2222-2222-2222-222222222222"
SOCIAL = "33333333-3333-3333-3333-333333333333"


def _db(eu: str) -> dict:
    agora = "2026-12-21T12:00:00Z"
    perfis = [
        {"id": MESTRE, "nome": "Matheus Mestre", "usuario": "mestre", "papel": "gestor", "mestre": True, "ativo": True,
         "permissoes": [], "recebe_contatos": True, "limite_dia": 10, "trocar_senha": False, "foto": None},
        {"id": CORRETOR, "nome": "Bruno " + VENENO, "usuario": "bruno", "papel": "corretor", "mestre": False, "ativo": True,
         "permissoes": [], "recebe_contatos": True, "limite_dia": 10, "trocar_senha": False,
         "foto": 'data:image/png;base64,AAAA" onerror="window.__xss=2'},
        {"id": SOCIAL, "nome": "Fabio Filmmaker", "usuario": "fabio", "papel": "marketing", "mestre": False, "ativo": True,
         "permissoes": [], "recebe_contatos": False, "limite_dia": 10, "trocar_senha": False, "foto": None},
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
        "mensagens_padrao": [{"id": "documentos", "texto": "Oi {nome} " + VENENO}],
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


ROTAS_MESTRE = ["#/painel", "#/funil", "#/analises", "#/agenda", "#/tarefas", "#/pontos", "#/equipe", "#/banco", "#/cafe", "#/config", "#/marketing"]
ROTAS_CORRETOR = ["#/inicio", "#/funil", "#/analises", "#/agenda", "#/tarefas", "#/pontos", "#/banco", "#/cafe", "#/config"]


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


def _funil(navegador, servidor, eu, etapas, notas, etapa_atual, nome="MARIA da Silva"):
    """Abre o funil com um cliente limpo, já com o painel dele aberto. As gravações voltam aplicadas."""
    db = _db(eu)
    db["etapas"] = [{"id": i + 1, "nome": n, "cor": "#4A86C5", "ordem": o, "prazo_dias": 1, "tipo": t} for i, (n, o, t) in enumerate(etapas)]
    db["clientes"][0].update(nome=nome, empreendimento="Ilha de Safira", etapa_id=etapa_atual, retorno_em="2099-01-01", tentou_whatsapp=bool(notas))
    db["notas"] = [{"id": i + 1, "cliente_id": 10, "autor_id": eu, "texto": "Tentativa por WhatsApp.", "auto": True,
                    "criado_em": "2026-12-01T12:00:00Z"} for i in range(notas)]
    db["mensagens_padrao"] = []
    ctx = navegador.new_context()
    ctx.route("https://wa.me/**", lambda r: r.fulfill(status=200, body="ok"))
    pg = ctx.new_page()
    erros: list[str] = []
    pg.on("pageerror", lambda e: erros.append(str(e)))
    pg.add_init_script("window.__DB = " + json.dumps(db) + ";")
    falso = FALSO.replace("update(x) {", "update(x) { if (tabela === 'clientes') linhas.forEach((l) => Object.assign(l, x));")
    falso = falso.replace("insert(x) {", "insert(x) { linhas = [Object.assign({ id: 900 + window.__gravacoes.length, criado_em: new Date().toISOString() }, x)];")
    pg.route("**/sistema/supabase.js*", lambda r: r.fulfill(status=200, content_type="text/javascript", body=falso))
    pg.goto(f"{servidor}/sistema/index.html#/funil")
    pg.locator("[data-a='abrirCliente']").first.click()
    pg.wait_for_selector("aside.painel")
    return ctx, pg, erros


TRES = [("Novo", 0, "novo"), ("Em tentativa", 1, "normal"), ("2ª tentativa", 2, "normal"), ("3ª tentativa", 3, "normal"),
        ("Em conversa", 4, "normal"), ("Encerrado", 99, "encerrado")]


def test_mensagem_ja_vem_com_o_nome_e_pode_ser_mudada(navegador, servidor):
    ctx, pg, erros = _funil(navegador, servidor, CORRETOR, TRES, 0, 1)
    pg.click("aside.painel [data-k='tentativa_1']")
    assert pg.input_value("#wa-txt").startswith("Olá, Maria! Aqui é Bruno") and "no Ilha de Safira" in pg.input_value("#wa-txt")
    pg.fill("#wa-txt", "Oi Maria & família?")
    with ctx.expect_page() as nova:
        pg.click("#wa-link")
    assert "5582999990001?text=Oi%20Maria%20%26%20fam%C3%ADlia%3F" in nova.value.url
    pg.wait_for_selector("text=1 de 3 por WhatsApp")
    ups = pg.evaluate("window.__gravacoes.filter((g) => g[0] === 'update' && g[1] === 'clientes').map((g) => g[2])")
    assert len(ups) == 1 and ups[0]["etapa_id"] == 2 and ups[0]["tentou_whatsapp"]
    # reenviar logo em seguida não conta outra tentativa
    pg.click("aside.painel [data-k='tentativa_2']")
    with ctx.expect_page():
        pg.click("#wa-link")
    pg.wait_for_timeout(300)
    assert pg.locator("text=1 de 3 por WhatsApp").count() == 1
    assert erros == []
    ctx.close()


def test_segunda_tentativa_avisa_para_mudar_de_etapa(navegador, servidor):
    ctx, pg, erros = _funil(navegador, servidor, CORRETOR, TRES, 1, 2)
    pg.click("aside.painel [data-k='tentativa_2']")
    with ctx.expect_page():
        pg.click("#wa-link")
    pg.wait_for_selector("text=2ª tentativa feita. Mude o cliente de etapa.")
    assert pg.locator(".card >> text=Mudar para 2ª tentativa").count() == 1
    pg.click("aside.painel .aviso [data-a='mover']")
    pg.wait_for_timeout(300)
    assert pg.evaluate("window.__gravacoes.filter((g) => g[0] === 'update' && g[1] === 'clientes').pop()[2].etapa_id") == 3
    assert pg.locator("text=Mude o cliente de etapa").count() == 0
    assert erros == []
    ctx.close()


def test_encerrar_antes_das_tentativas_pede_motivo(navegador, servidor):
    ctx, pg, erros = _funil(navegador, servidor, CORRETOR, TRES, 1, 2)
    ups = lambda: pg.evaluate("window.__gravacoes.filter((g) => g[0] === 'update' && g[1] === 'clientes').map((g) => g[2])")
    pg.click("aside.painel button:text-is('Encerrar')")
    pg.wait_for_selector("text=Ainda por fazer: 2 tentativas por WhatsApp e 1 ligação")
    pg.select_option("#en-mot", "Outro motivo")
    pg.click("form[data-sub='encerrar'] button[type='submit']")
    pg.wait_for_timeout(200)
    assert ups() == [], "encerrou sem explicar"
    pg.select_option("#en-mot", "Cliente desistiu")
    pg.fill("#en-det", "Vai esperar <b>2028</b>")
    pg.click("form[data-sub='encerrar'] button[type='submit']")
    pg.wait_for_timeout(300)
    assert ups()[-1]["etapa_id"] == 6 and ups()[-1]["encerrado_motivo"] == "Cliente desistiu: Vai esperar <b>2028</b>"
    assert pg.locator("aside.painel .aviso >> text=Motivo do encerramento: Cliente desistiu").count() == 1
    assert pg.locator("aside.painel .aviso b").count() == 0
    assert erros == []
    ctx.close()


def test_encerrar_pela_lista_e_cancelar_nao_muda_nada(navegador, servidor):
    ctx, pg, erros = _funil(navegador, servidor, CORRETOR, TRES, 0, 1)
    pg.select_option("#p-etapa", "6")
    pg.wait_for_selector("form[data-sub='encerrar']")
    pg.click("form[data-sub='encerrar'] [data-a='fecharModal']")
    assert pg.input_value("#p-etapa") == "1"
    assert pg.evaluate("window.__gravacoes.filter((g) => g[0] === 'update' && g[1] === 'clientes').length") == 0
    ctx.close()


def test_tentativas_esgotadas_e_cliente_que_respondeu(navegador, servidor):
    ctx, pg, erros = _funil(navegador, servidor, CORRETOR, TRES, 3, 4)
    assert pg.locator("text=As 3 tentativas foram feitas").count() == 1
    ctx.close()
    ctx, pg, erros = _funil(navegador, servidor, CORRETOR, TRES, 2, 5)
    assert pg.locator("aside.painel .aviso").count() == 0, "quem já respondeu não recebe aviso de tentativa"
    ctx.close()


def test_gestor_cria_as_etapas_de_tentativa_que_faltam(navegador, servidor):
    ctx, pg, erros = _funil(navegador, servidor, MESTRE, [TRES[0], TRES[1], ("Em conversa", 2, "normal"), TRES[5]], 2, 2)
    assert pg.locator("aside.painel [data-a='criarEtapasTent']").count() == 1
    pg.click("aside.painel [data-a='criarEtapasTent']")
    pg.wait_for_timeout(300)
    novas = pg.evaluate("window.__gravacoes.filter((g) => g[0] === 'insert' && g[1] === 'etapas').map((g) => g[2].nome)")
    assert novas == ["2ª tentativa", "3ª tentativa"]
    ctx.close()


def test_gestor_muda_os_textos_padrao(navegador, servidor):
    ctx, pg, erros = _abrir(navegador, servidor, MESTRE, "#/funil")
    pg.click("[data-a='abrirTextos']")
    _limpo(pg, erros)
    pg.fill("#mp-tentativa_1", "Bom dia, {nome}!")
    pg.click("form[data-sub='salvarMsgs'] button[type='submit']")
    pg.wait_for_timeout(300)
    assert {"id": "tentativa_1", "texto": "Bom dia, {nome}!"} in pg.evaluate("window.__gravacoes.filter((g) => g[1] === 'mensagens_padrao')[0][2]")
    ctx.close()
    ctx, pg, erros = _abrir(navegador, servidor, CORRETOR, "#/funil")
    assert pg.locator("[data-a='abrirTextos'], [data-a='criarEtapasTent']").count() == 0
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


def test_abertura_mostra_a_logo_pulsando(navegador, servidor):
    ctx = navegador.new_context()
    pg = ctx.new_page()
    erros: list[str] = []
    pg.on("pageerror", lambda e: erros.append(str(e)))
    # sem resposta do banco: a tela fica no carregamento
    pg.add_init_script("window.__DB = " + json.dumps(_db(MESTRE)) + ";")
    trava = FALSO.replace("maybeSingle() {", "maybeSingle() { return new Promise(() => {});")
    pg.route("**/sistema/supabase.js*", lambda r: r.fulfill(status=200, content_type="text/javascript", body=trava))
    pg.goto(f"{servidor}/sistema/index.html")
    pg.wait_for_timeout(600)
    assert pg.locator(".carregando .pulsa svg").count() == 1
    assert pg.locator("text=Carregando").count() == 0
    assert pg.evaluate("getComputedStyle(document.querySelector('.pulsa')).animationName") == "pulsa"
    assert erros == []
    ctx.close()


def test_acao_demorada_mostra_o_simbolo_e_depois_some(navegador, servidor):
    ctx, pg, erros = _abrir(navegador, servidor, MESTRE, "#/pontos")
    pg.locator("[data-a='atualizar']").click()   # resposta rápida: não pisca nada
    pg.wait_for_timeout(700)
    assert pg.locator("#ocupado").count() == 0
    ctx.close()
    ctx = navegador.new_context()
    pg = ctx.new_page()
    pg.add_init_script("window.__DB = " + json.dumps(_db(MESTRE)) + ";")
    lento = FALSO.replace("rpc: (nome) => Promise.resolve(", "rpc: (nome) => new Promise((r) => setTimeout(r, window.__lento || 0)).then(() => (").replace(
        "DB.rpc[nome], error: null })", "DB.rpc[nome], error: null }))")
    pg.route("**/sistema/supabase.js*", lambda r: r.fulfill(status=200, content_type="text/javascript", body=lento))
    pg.goto(f"{servidor}/sistema/index.html#/pontos")
    pg.wait_for_selector("h1")
    pg.evaluate("window.__lento = 900")
    pg.locator("[data-a='atualizar']").click()
    pg.wait_for_selector("#ocupado .pulsa svg", timeout=3000)
    pg.wait_for_selector("#ocupado", state="detached", timeout=8000)
    ctx.close()


def _classificacao(navegador, servidor, eu, pontos):
    db = _db(eu)
    db["rpc"]["ranking_equipe"] = [{"id": CORRETOR if i == 0 else f"p{i}", "nome": f"Pessoa {i} " + VENENO, "foto": None, "pts": p} for i, p in enumerate(pontos)]
    ctx = navegador.new_context()
    pg = ctx.new_page()
    erros: list[str] = []
    pg.on("pageerror", lambda e: erros.append(str(e)))
    pg.add_init_script("window.__DB = " + json.dumps(db) + ";")
    pg.route("**/sistema/supabase.js*", lambda r: r.fulfill(status=200, content_type="text/javascript", body=FALSO))
    pg.goto(f"{servidor}/sistema/index.html#/pontos")
    pg.wait_for_selector("table.classif")
    _limpo(pg, erros)
    zonas = {z: pg.locator(f"table.classif tr.z-{z}:not(.zona) .pos").all_inner_texts() for z in ("topo", "meio", "baixo")}
    return ctx, pg, zonas


@pytest.mark.parametrize("eu", [MESTRE, CORRETOR])
def test_classificacao_com_zonas_para_gestor_e_corretor(navegador, servidor, eu):
    ctx, pg, z = _classificacao(navegador, servidor, eu, [5, 30, 20, 12, 8, 1])
    assert z == {"topo": ["1º", "2º", "3º"], "meio": ["4º", "5º"], "baixo": ["6º"]}
    pg.select_option("#f-tab", "total")
    pg.wait_for_timeout(200)
    assert pg.input_value("#f-tab") == "total"
    ctx.close()


@pytest.mark.parametrize("pontos,esperado", [
    ([10, 0, 0, 0, 0], {"topo": ["1º"], "meio": [], "baixo": ["2º"] * 4}),          # empatados caem juntos
    ([0, 0, 0, 0], {"topo": [], "meio": ["1º"] * 4, "baixo": []}),                  # ninguém pontuou: sem zonas
    ([9, 9, 9, 9], {"topo": ["1º"] * 4, "meio": [], "baixo": []}),
    ([3, 2, 1], {"topo": ["1º", "2º", "3º"], "meio": [], "baixo": []}),             # equipe pequena: ninguém cai
])
def test_classificacao_empates_e_equipe_pequena(navegador, servidor, pontos, esperado):
    ctx, _, z = _classificacao(navegador, servidor, MESTRE, pontos)
    assert z == esperado
    ctx.close()


@pytest.mark.parametrize("eu", [MESTRE, CORRETOR])
def test_cafe_com_evolucao(navegador, servidor, eu):
    """Feed de mercado: fica antes de Configurações, passa os cartões, salva e guarda a posição ao recarregar os dados."""
    ctx, pg, erros = _abrir(navegador, servidor, eu, "#/pontos")
    menu = [x.split("\n")[0] for x in pg.locator(".lateral nav a").all_inner_texts()]
    assert menu[1].startswith("Café com Evolução") and menu[-1] == "Configurações"
    assert pg.locator(".lateral nav a[href='#/cafe'] .qtd").inner_text() == "1"
    pg.click(".lateral nav a[href='#/cafe']")
    pg.wait_for_selector(".cf-post")
    assert pg.locator(".lateral nav a[href='#/cafe'] .qtd").count() == 0, "aviso de novidade não sumiu"
    posts = pg.evaluate("window.ELEVA_CAFE")
    # ordem fixa do feed: mercado, empreendimento, reflexão, e recomeça
    tipos = pg.locator(".cf-post").evaluate_all("(l) => l.map((x) => x.dataset.tipo)")
    assert len(tipos) >= 3 * min(len(posts), 7) and tipos[:21] == ["mercado", "imovel", "reflexao"] * 7
    ids = pg.locator(".cf-post").evaluate_all("(l) => l.map((x) => x.dataset.cafe)")
    assert len(set(ids)) == len(ids), "publicação repetida no feed"
    um = pg.locator(".cf-post").first
    assert um.locator(".cf-seta.esq").is_hidden()
    for _ in range(len(posts[0]["cards"]) + 1):
        um.locator(".cf-seta.dir").click()
    assert um.locator(".cf-seta.dir").is_hidden() and um.locator(".cf-card.pratica:not([aria-hidden])").count() == 1
    um.locator("[data-a='cafeMais']").click()
    assert um.locator(".cf-leg p").count() == len(posts[0]["legenda"])
    assert um.locator(".cf-card.pratica:not([aria-hidden])").count() == 1, "voltou para a capa ao redesenhar"
    for k in range(3):
        pg.locator(".cf-post").nth(k).locator("[data-a='cafeSalvar']").click()
    pg.click("#cf-aba-salvas")
    assert pg.locator(".cf-post").count() == 3
    assert pg.locator(".cf-abas button").all_inner_texts() == ["Feed", "Salvos"]
    _limpo(pg, erros)
    ctx.close()


def test_cafe_conteudo_bem_formado(navegador, servidor):
    ctx, pg, _ = _abrir(navegador, servidor, CORRETOR, "#/cafe")
    for nome in ("ELEVA_CAFE", "ELEVA_CAFE_REFLEXOES"):
        posts = pg.evaluate("window." + nome)
        assert [p["id"] for p in posts] == sorted({p["id"] for p in posts}, reverse=True), nome
        for p in posts:
            assert 2 <= len(p["cards"]) <= 4 and 2 <= len(p["pratica"]) <= 4 and p["legenda"] and len(p["data"]) == 10, p["titulo"]
    im = pg.evaluate("window.ELEVA_CAFE_IMOVEIS")
    assert len({x["s"] for x in im}) == len(im)
    tudo = json.dumps([im, pg.evaluate("[window.ELEVA_CAFE, window.ELEVA_CAFE_REFLEXOES]")], ensure_ascii=False).lower()
    for proibido in ("420 meses", "kit de acabamento", "arquitet", "valor de anúncio", "arjona", "murilo"):
        assert proibido not in tudo, proibido
    for x in im:
        assert all(x[k] for k in ("n", "b", "q", "onde", "como", "quem", "lazer", "perg")), x["s"]
    ctx.close()


def test_cafe_empreendimentos_giram_e_seguem_o_site(navegador, servidor):
    """Em uma semana todos os empreendimentos passam pelo feed; o que saiu do site não aparece; o preço é o do site."""
    vistos, total = set(), 0
    for dia in range(1, 8):
        ctx = navegador.new_context()
        pg = ctx.new_page()
        pg.clock.set_fixed_time(f"2027-01-{dia:02d}T15:00:00Z")
        pg.add_init_script("window.__DB = " + json.dumps(_db(CORRETOR)) + ";")
        pg.route("**/sistema/supabase.js*", lambda r: r.fulfill(status=200, content_type="text/javascript", body=FALSO))
        pg.goto(f"{servidor}/sistema/index.html#/cafe")
        pg.wait_for_selector(".cf-post")
        vistos |= set(pg.locator(".cf-post[data-tipo=imovel]").evaluate_all("(l) => l.map((x) => x.dataset.cafe)"))
        total = pg.evaluate("window.ELEVA_CAFE_IMOVEIS.length")
        ctx.close()
    assert len({v[:-2] if v.endswith(("-1", "-2")) else v for v in vistos}) == total
    assert {v[-2:] for v in vistos} >= {"-1", "-2"}, "os outros ângulos não apareceram"
    ctx = navegador.new_context()
    pg = ctx.new_page()
    pg.add_init_script("window.__DB = " + json.dumps(_db(CORRETOR)) + ";")
    pg.route("**/sistema/supabase.js*", lambda r: r.fulfill(status=200, content_type="text/javascript", body=FALSO))
    pg.route("**/sistema/precos.js*", lambda r: r.fulfill(status=200, content_type="text/javascript", body='window.ELEVA_PRECOS = {"grand-via": 273990, "pharos": 0};'))
    pg.goto(f"{servidor}/sistema/index.html#/cafe")
    pg.wait_for_selector(".cf-post")
    ids = pg.locator(".cf-post[data-tipo=imovel]").evaluate_all("(l) => l.map((x) => x.dataset.cafe)")
    assert ids and all(i.startswith(("i-grand-via", "i-pharos")) for i in ids), ids
    txt = pg.locator(".cf").text_content()
    assert "A partir de R$ 273.990. Pode mudar conforme unidade, andar e data." in txt and "Valor sob consulta" in txt
    ctx.close()


def test_cafe_textos_cabem_nos_cartoes(navegador, servidor):
    ctx, pg, erros = _abrir(navegador, servidor, CORRETOR, "#/cafe")
    nomes = pg.evaluate("Object.keys(window.ELEVA_CAFE_MAIS)")
    assert sorted(nomes) == sorted(pg.evaluate("window.ELEVA_CAFE_IMOVEIS.map((x) => x.s)")), "imóvel sem os outros ângulos"
    # salva todas as versões de todos os imóveis, para medir cartão por cartão
    ids = pg.evaluate("window.ELEVA_CAFE_IMOVEIS.flatMap((x) => ['i-' + x.s, 'i-' + x.s + '-1', 'i-' + x.s + '-2'])")
    ids += pg.evaluate("window.ELEVA_CAFE.map((x) => 'm' + x.id).concat(window.ELEVA_CAFE_REFLEXOES.map((x) => 'r' + x.id))")
    chave = pg.evaluate("Object.keys(localStorage).find((k) => k.startsWith('eleva-cafe-visto-')).replace('visto', 'salvas')")
    pg.evaluate("([k, v]) => localStorage.setItem(k, v)", [chave, ",".join(ids)])
    for aba in ("todas", "salvas"):
        pg.click(f"#cf-aba-{aba}")
        if aba == "salvas":
            assert pg.locator(".cf-post").count() >= len(ids) - 6
        for largura in (320, 390, 1280):
            pg.set_viewport_size({"width": largura, "height": 800})
            pg.wait_for_timeout(100)
            ruins = pg.evaluate("""[...document.querySelectorAll('.cf-card')].filter((c) => {
                const r = c.getBoundingClientRect(); const foto = c.querySelector('.cf-img');
                const teto = foto ? foto.getBoundingClientRect().bottom : c.querySelector('.cf-topo').getBoundingClientRect().bottom;
                return [...c.querySelectorAll('.cf-meio *, .cf-pe')].some((e) => { const q = e.getBoundingClientRect();
                  return q.bottom > r.bottom - 8 || q.top < teto + 4 || q.right > r.right || e.scrollWidth > e.clientWidth + 1; }); }).map((c) => c.innerText)""")
            assert ruins == [], f"texto estourou em {largura}px: {ruins[:4]}"
            assert pg.evaluate("document.documentElement.scrollWidth <= innerWidth"), f"a página rola de lado em {largura}px"
    assert erros == []
    ctx.close()


@pytest.mark.parametrize("eu", [MESTRE, CORRETOR])
def test_cafe_fica_logo_abaixo_do_inicio(navegador, servidor, eu):
    ctx, pg, _ = _abrir(navegador, servidor, eu, "#/funil")
    itens = pg.locator("#menu-lateral nav a").evaluate_all("(l) => l.map((a) => a.getAttribute('href'))")
    assert itens[1] == "#/cafe" and itens.count("#/cafe") == 1
    ctx.close()


# ---------- Distribuir contatos: a planilha entra, fica guardada e nunca some ----------
# banco de mentira que guarda de verdade a fila de leads; __falha e __demora simulam a internet
VIVO=FALSO.replace("function consulta(tabela) {","""function fila() {
    let f = [], modo = 'sel', dado = null, lim = 1e9;
    const api = { select() { return api; }, order() { return api; }, limit(n) { lim = n; return api; },
      eq(k, v) { f.push((r) => r[k] === v); return api; }, gt(k, v) { f.push((r) => r[k] > v); return api; }, in(k, v) { f.push((r) => v.includes(r[k])); return api; },
      insert(x) { modo = 'ins'; dado = [].concat(x); return api; }, delete() { modo = 'del'; return api; }, update(x) { modo = 'upd'; dado = x; return api; },
      then(a, b) { return new Promise((ok) => setTimeout(ok, window.__demora || 0)).then(() => {
        if (window.__falha && window.__falha(modo, dado)) return { data: null, error: window.__falha(modo, dado) };
        const T = DB.leads_fila;
        if (modo === 'ins') { const novos = dado.filter((d) => !T.some((r) => r.telefone && r.telefone === d.telefone)).map((d) => Object.assign({ id: (DB.seq = (DB.seq || 100) + 1) }, d)); T.push(...novos); return { data: novos, error: null }; }
        const alvo = T.filter((r) => f.every((g) => g(r)));
        if (modo === 'del') { DB.leads_fila = T.filter((r) => !alvo.includes(r)); return { data: [], error: null }; }
        if (modo === 'upd') { alvo.forEach((r) => Object.assign(r, dado)); return { data: alvo, error: null }; }
        return { data: alvo.slice(0, lim).map((r) => Object.assign({}, r)), error: null }; }).then(a, b); } };
    return api;
  }
  function consulta(tabela) { if (tabela === 'leads_fila') return fila();""")


def _lead(i):
    return {"id": i, "nome": f"Lead {i}", "telefone": f"8299999{i:04d}", "destino": "banco", "status": "aguardando"}


def _csv(ids, cab="nome;telefone\n"):
    return {"name": "lista.csv", "mimeType": "text/csv", "buffer": (cab + "\n".join(f"Lead {i};8299999{i:04d}" for i in ids)).encode()}


def _distribuir(navegador, servidor, banco, extra="", ctx=None, eu=MESTRE):
    db = _db(eu)
    db["leads_fila"] = banco
    db["clientes"] = []
    ctx = ctx or navegador.new_context()
    pg = ctx.new_page()
    pg.erros = []
    pg.on("pageerror", lambda e: pg.erros.append(str(e)))
    pg.add_init_script("window.__DB = " + json.dumps(db) + ";" + extra)
    pg.route("**/sistema/supabase.js*", lambda r: r.fulfill(status=200, content_type="text/javascript", body=VIVO))
    pg.goto(f"{servidor}/sistema/index.html#/distribuir")
    pg.wait_for_selector("#d-solte")
    return ctx, pg


def _guardados(pg):
    return pg.evaluate("window.__DB.leads_fila.map((r) => r.nome)")


def _carregar(pg, arquivo, trocar=False):
    with pg.expect_file_chooser() as fc:
        pg.click("[data-a='escolherPlanilha'][data-k='trocar']" if trocar else "[data-a='escolherPlanilha']:not([data-k])")
    fc.value.set_files(arquivo)


def test_planilha_entra_no_banco_e_diz_o_total(navegador, servidor):
    ctx, pg = _distribuir(navegador, servidor, [_lead(1)])
    pg.wait_for_timeout(200)
    _carregar(pg, _csv(range(1, 601)))
    pg.wait_for_selector("text=599 contato(s) novos guardados")
    assert len(_guardados(pg)) == 600 and pg.locator("text=1 já estavam na lista").count() == 1
    assert pg.evaluate("localStorage.getItem('eleva-envio')") is None and pg.erros == []
    ctx.close()


def test_planilha_escolhida_enquanto_a_tela_ainda_busca(navegador, servidor):
    ctx, pg = _distribuir(navegador, servidor, [], "window.__demora = 1200;")
    with pg.expect_file_chooser() as fc:
        pg.click("[data-a='escolherPlanilha']")
    pg.wait_for_timeout(1800)   # a tela é redesenhada com a janela de arquivo aberta
    fc.value.set_files(_csv(range(1, 4)))
    pg.wait_for_selector("text=3 contato(s) novos guardados", timeout=15000)
    ctx.close()


def test_substituir_pela_mesma_lista_nao_apaga(navegador, servidor):
    ctx, pg = _distribuir(navegador, servidor, [_lead(i) for i in range(1, 6)])
    pg.wait_for_selector("[data-k='trocar']")
    _carregar(pg, _csv([2, 3, 4, 5, 6]), trocar=True)
    pg.wait_for_selector("text=Substituir a lista do banco?")
    assert len(_guardados(pg)) == 5, "mexeu antes de confirmar"
    pg.click("[data-a='confirmarTroca']")
    pg.wait_for_selector("text=Lista substituída")
    assert sorted(_guardados(pg)) == [f"Lead {i}" for i in range(2, 7)]
    ctx.close()


def test_substituir_com_arquivo_ruim_nao_contamina_a_proxima_carga(navegador, servidor):
    ctx, pg = _distribuir(navegador, servidor, [_lead(i) for i in range(1, 6)])
    pg.wait_for_selector("[data-k='trocar']")
    _carregar(pg, {"name": "x.csv", "mimeType": "text/csv", "buffer": b"\n"}, trocar=True)
    pg.wait_for_selector("#d-envio .erro")
    _carregar(pg, _csv([50]))
    pg.wait_for_selector("text=1 contato(s) novos guardados")
    assert len(_guardados(pg)) == 6
    ctx.close()


def test_troca_que_falha_no_meio_nao_perde_a_lista_antiga(navegador, servidor):
    ctx, pg = _distribuir(navegador, servidor, [_lead(1), _lead(2)])
    pg.wait_for_selector("[data-k='trocar']")
    pg.evaluate("window.__falha = (m) => (m === 'ins' ? { message: 'Failed to fetch' } : null)")
    _carregar(pg, _csv([7, 8]), trocar=True)
    pg.click("[data-a='confirmarTroca']")
    pg.wait_for_selector("text=O envio parou em 0 de 2", timeout=15000)
    assert _guardados(pg) == ["Lead 1", "Lead 2"]
    pg.evaluate("window.__falha = null")
    pg.click("[data-a='continuarEnvio']")
    pg.wait_for_selector("text=Lista substituída")
    assert _guardados(pg) == ["Lead 7", "Lead 8"]
    ctx.close()


def test_fechar_no_meio_continua_ao_abrir_de_novo(navegador, servidor):
    ctx, pg = _distribuir(navegador, servidor, [], "window.__falha = (m) => (m === 'ins' ? { message: 'Failed to fetch' } : null);")
    pg.wait_for_timeout(200)
    _carregar(pg, _csv(range(1, 11)))
    pg.wait_for_selector("text=O envio parou", timeout=15000)
    pg.close()
    ctx, pg = _distribuir(navegador, servidor, [], ctx=ctx)
    pg.wait_for_selector("text=10 contato(s) novos guardados")
    assert len(_guardados(pg)) == 10
    ctx.close()


def test_erro_de_conexao_nao_aparece_como_banco_vazio(navegador, servidor):
    ctx, pg = _distribuir(navegador, servidor, [_lead(1)], "window.__falha = () => ({ message: 'Failed to fetch' });")
    pg.wait_for_selector("text=Eles continuam guardados no servidor", timeout=15000)
    assert pg.locator("text=está vazio").count() == 0 and pg.locator("#d-intel .pulsa").count() == 0, "a logo ficou piscando"
    pg.evaluate("window.__falha = null")
    pg.click("[data-a='buscarFila']")
    pg.wait_for_selector("text=Guardados no banco: 1")
    ctx.close()


def test_linha_invalida_nao_derruba_a_planilha(navegador, servidor):
    ctx, pg = _distribuir(navegador, servidor, [], "window.__falha = (m, d) => (m === 'ins' && d.some((x) => x.nome === 'Lead 3') ? { code: '22008', message: 'x' } : null);")
    pg.wait_for_timeout(200)
    _carregar(pg, {"name": "l.csv", "mimeType": "text/csv", "buffer": ("Lista de dezembro\n\nNome completo;Número;Data\nAna;82988880001;31/02/2026\nLead 3;82988880003;01/12/2026\nBia;82988880004;02/12/2026").encode()})
    pg.wait_for_selector("text=1 linha(s) com dados inválidos")
    assert _guardados(pg) == ["Ana", "Bia"]
    assert pg.evaluate("window.__DB.leads_fila.map((r) => r.data_contato)") == [None, "2026-12-02"]
    ctx.close()


def test_colar_contatos_sobrevive_e_esvaziar_pede_confirmacao(navegador, servidor):
    ctx, pg = _distribuir(navegador, servidor, [_lead(1)])
    pg.wait_for_selector("[data-a='esvaziarBanco']")
    pg.click("#d-solte summary")
    pg.fill("#d-emp", "Ilha de Safira")
    pg.fill("#d-lista", "Caio; 82 97777-0001")
    pg.locator("[data-ch='sdDestino']").select_option("__dia")   # redesenha a tela
    assert pg.input_value("#d-lista") == "Caio; 82 97777-0001"
    pg.click("[data-a='addColados']")
    pg.wait_for_selector("text=1 contato(s) novos guardados")
    assert pg.evaluate("window.__DB.leads_fila[1].empreendimento") == "Ilha de Safira"
    pg.click("[data-a='esvaziarBanco']")
    pg.fill("#es-conf", "sim")
    pg.click("form[data-sub='esvaziar'] button[type='submit']")
    pg.wait_for_timeout(200)
    assert len(_guardados(pg)) == 2
    ctx.close()


@pytest.mark.parametrize("rota", ["#/painel", "#/funil", "#/distribuir", "#/agenda", "#/pontos", "#/equipe", "#/config", "#/cafe", "#/analises", "#/tarefas"])
def test_tudo_que_e_clicavel_mostra_a_maozinha(navegador, servidor, rota):
    ctx, pg, _ = _abrir(navegador, servidor, MESTRE, rota)
    ruins = pg.evaluate("""() => Array.from(document.querySelectorAll('a[href],button:not(:disabled),select,summary,[data-a],[role=switch],input[type=checkbox],input[type=radio],label.btn'))
        .filter((e) => e.offsetParent && e.getAttribute('aria-disabled') !== 'true' && getComputedStyle(e).cursor !== 'pointer').map((e) => e.outerHTML.slice(0, 100))""")
    assert ruins == []
    ctx.close()


def _analises(navegador, servidor, eu, tela=None, envio=None):
    from datetime import datetime, timedelta, timezone
    ag = datetime.now(timezone.utc)
    h = lambda n: (ag - timedelta(hours=n)).isoformat(timespec="seconds")
    base = {"corretor_id": CORRETOR, "observacao": None, "resposta": None, "atualizado_em": h(1), "origem": "painel", "renda_manual": False}
    db = _db(eu)
    db["perfis"][1]["nome"] = "Bruno Teste"
    db["analises"] = [
        {**base, "id": 1, "cliente_nome": "Ana Exemplo", "analista": "Cléo Correspondente", "enviado_em": h(30), "situacao": "aguardando",
         "renda": 3200.5, "renda_tipo": "formal", "respondido_em": None, "cobrado_em": h(5)},
        {**base, "id": 2, "cliente_nome": "Caio Exemplo", "analista": "JM Processos", "enviado_em": "2026-10-13T00:00:00", "situacao": "credito",
         "renda": None, "renda_tipo": None, "respondido_em": h(50), "cobrado_em": h(70)},
        {**base, "id": 3, "cliente_nome": "Lia Exemplo", "analista": None, "enviado_em": h(200), "situacao": "vendido",
         "renda": 8000, "renda_tipo": "mista", "respondido_em": None, "cobrado_em": None}]
    db["analises_envio"] = [{"id": 1, "ultimo_envio": h((envio or [0])[0]), "nuvem_em": h(envio[1]) if envio else None}]
    ctx = navegador.new_context(**({"viewport": tela} if tela else {}))
    pg = ctx.new_page()
    erros: list[str] = []
    pg.on("pageerror", lambda e: erros.append(str(e)))
    pg.add_init_script("window.__DB = " + json.dumps(db) + ";")
    pg.route("**/sistema/supabase.js*", lambda r: r.fulfill(status=200, content_type="text/javascript", body=FALSO))
    pg.goto(f"{servidor}/sistema/index.html#/analises")
    pg.wait_for_selector("table.t")
    pg.wait_for_timeout(300)
    return ctx, pg, erros


def test_analises_do_painel_mostram_etapa_renda_e_contato(navegador, servidor):
    ctx, pg, erros = _analises(navegador, servidor, MESTRE)
    t = pg.locator("table.t").inner_text()
    for parte in ["Ana Exemplo", "3.200,50", "Aguardando o CCA há 5 h", "CCA respondeu há 2 dias", "Pendência de crédito", "Não informada", "Vendido", "Sem registro de contato"]:
        assert parte in t, parte
    assert "13/10/2026 às" not in t
    assert pg.locator("text=Atualizado pelo painel da Eleva").count() == 1
    assert erros == []
    ctx.close()


@pytest.mark.parametrize("envio,texto", [((0, 0), "E-mail da Eleva conferido em"), ((2, 2), "O leitor de e-mail não responde desde")])
def test_aviso_do_leitor_da_nuvem(navegador, servidor, envio, texto):
    ctx, pg, erros = _analises(navegador, servidor, MESTRE, envio=envio)
    assert pg.locator(f"text={texto}").count() == 1 and pg.locator("text=computador do escritório").count() == 0
    assert erros == []
    ctx.close()


@pytest.mark.parametrize("digitado,gravado", [("3.200,00", 3200), ("R$ 1500", 1500), ("123.456.789-01", None), ("dois mil", None)])
def test_na_analise_do_painel_so_muda_renda_e_observacao(navegador, servidor, digitado, gravado):
    ctx, pg, erros = _analises(navegador, servidor, CORRETOR)
    pg.locator("tr[data-id='2']").click()
    assert pg.locator("#a-sit").is_disabled() and pg.locator("#a-nome").is_disabled()
    assert pg.locator("[data-a='apagarAnalise']").count() == 0
    pg.fill("#a-renda", digitado)
    pg.locator("form[data-sub='salvarAnalise'] button[type='submit']").click()
    pg.wait_for_timeout(300)
    grav = [g for g in pg.evaluate("window.__gravacoes") if g[1] == "analises"]
    if gravado is None:
        assert grav == []
    else:
        assert grav == [["update", "analises", {"observacao": None, "renda": gravado, "renda_tipo": None, "renda_manual": True}]]
    assert erros == []
    ctx.close()


def test_curtir_e_ver_quem_curtiu(navegador, servidor):
    db = _db(MESTRE)
    ctx = navegador.new_context()
    pg = ctx.new_page()
    erros: list[str] = []
    pg.on("pageerror", lambda e: erros.append(str(e)))
    pg.add_init_script("window.__DB = " + json.dumps(db) + ";")
    pg.route("**/sistema/supabase.js*", lambda r: r.fulfill(status=200, content_type="text/javascript", body=FALSO))
    pg.goto(f"{servidor}/sistema/index.html#/cafe")
    pg.wait_for_selector(".cf-post")
    um = pg.locator(".cf-post").first
    post = um.get_attribute("data-cafe")
    assert um.locator(".cf-curt").inner_text() == "Ninguém curtiu ainda"
    um.locator("[data-a='cafeCurtir']").click()
    assert um.locator(".cf-curt").inner_text() == "Curtido por você"
    assert pg.evaluate("window.__gravacoes.filter((g) => g[1] === 'cafe_curtidas')") == [["insert", "cafe_curtidas", {"post": post, "corretor_id": MESTRE}]]
    um.locator(".cf-curt").click()
    j = pg.locator(".janela")
    assert j.locator("h3").all_inner_texts() == ["Curtiram (1)", "Ainda não curtiram (1)"]
    assert "Matheus Mestre" in j.locator(".cf-quem").nth(0).inner_text() and "Bruno" in j.locator(".cf-quem").nth(1).inner_text()
    _limpo(pg, erros)
    j.locator("[data-a='fecharModal']").click()
    um.locator("[data-a='cafeCurtir']").click()
    assert um.locator(".cf-curt").inner_text() == "Ninguém curtiu ainda"
    ctx.close()


# ---------- Telefone ----------
ROTAS_CEL = ["painel", "cafe", "funil", "distribuir", "analises", "agenda", "tarefas", "banco", "pontos", "equipe", "config"]


def _celular(navegador, servidor, rota, larg=360, n=30, atraso=0):
    db = _db(MESTRE)
    db["rpc"]["ranking_equipe"] = [{"id": MESTRE, "nome": "Matheus", "foto": None, "pts": 3}]
    db["perfis"][1].update(nome="Bruno Montenegro", foto=None)
    db["etapas"] = [{"id": i + 1, "nome": x, "cor": "#4A86C5", "ordem": i, "prazo_dias": 1, "tipo": "novo" if i == 0 else "normal"}
                    for i, x in enumerate(["Novo", "Em tentativa", "2ª tentativa", "3ª tentativa", "Em conversa"])]
    db["clientes"] = [{**db["clientes"][0], "id": i + 1, "nome": f"Cliente {i + 1}", "etiquetas": [], "etapa_id": i % 5 + 1} for i in range(n)]
    ctx = navegador.new_context(viewport={"width": larg, "height": 780}, is_mobile=True, has_touch=True)
    pg = ctx.new_page()
    pg.erros = []
    pg.on("pageerror", lambda e: pg.erros.append(str(e)))
    pg.add_init_script("window.__DB = " + json.dumps(db) + ";")
    falso = FALSO.replace("update(x) {", "update(x) { if (tabela === 'clientes') { linhas = linhas.map((l) => Object.assign({}, l, x)); const eq0 = api.eq; }")
    if atraso:
        falso = falso.replace("Promise.resolve({ data", f"new Promise((r) => setTimeout(r, {atraso})).then(() => ({{ data").replace("error: null })", "error: null }))")
    pg.route("**/sistema/supabase.js*", lambda r: r.fulfill(status=200, content_type="text/javascript", body=falso))
    pg.goto(f"{servidor}/sistema/index.html#/{rota}")
    pg.wait_for_selector("#app :is(h1, h2)")
    pg.wait_for_timeout(300)
    return ctx, pg


def _dedo(ctx, pg, pontos, segurar=0):
    c = ctx.new_cdp_session(pg)
    x, y = pontos[0]
    c.send("Input.dispatchTouchEvent", {"type": "touchStart", "touchPoints": [{"x": x, "y": y}]})
    pg.wait_for_timeout(segurar)
    for a, b in zip(pontos, pontos[1:]):
        for k in range(1, 9):
            c.send("Input.dispatchTouchEvent", {"type": "touchMove", "touchPoints": [{"x": a[0] + (b[0] - a[0]) * k / 8, "y": a[1] + (b[1] - a[1]) * k / 8}]})
            pg.wait_for_timeout(16)
    c.send("Input.dispatchTouchEvent", {"type": "touchEnd", "touchPoints": []})
    pg.wait_for_timeout(500)


@pytest.mark.parametrize("rota", ROTAS_CEL)
def test_celular_nada_escapa_para_o_lado(navegador, servidor, rota):
    ctx, pg = _celular(navegador, servidor, rota)
    assert pg.evaluate("document.documentElement.scrollWidth - document.documentElement.clientWidth") == 0, "a página inteira anda para o lado"
    for a in ("tema", "sino", "atualizar", "menu"):
        r = pg.locator(f".barra [data-a='{a}']").bounding_box()
        assert r and r["x"] >= 0 and r["x"] + r["width"] <= 360, f"botão {a} fora da tela"
    assert pg.erros == []
    ctx.close()


def test_celular_modo_escuro_e_modo_corretor_alcancaveis(navegador, servidor):
    ctx, pg = _celular(navegador, servidor, "funil")
    pg.locator(".barra [data-a='tema']").tap()
    assert pg.evaluate("document.documentElement.dataset.theme") == "dark"
    pg.locator(".barra [data-a='menu']").tap()
    pg.wait_for_timeout(300)
    pg.locator("#menu-lateral [data-a='modo']").tap()
    pg.wait_for_selector("text=Início")
    ctx.close()


def test_celular_deslizar_sobre_cartao_rola_o_funil_e_nao_volta(navegador, servidor):
    ctx, pg = _celular(navegador, servidor, "funil")
    b = pg.locator(".card").first.bounding_box()
    y = b["y"] + b["height"] / 2
    _dedo(ctx, pg, [(300, y), (40, y)])
    x = pg.evaluate("document.getElementById('kanban').scrollLeft")
    assert x > 100, "deslizar em cima do cartão não rolou o funil"
    pg.evaluate("window.__marca = document.getElementById('kanban')")
    pg.locator(".coluna").nth(1).locator(".card").first.tap()
    pg.wait_for_selector("aside.painel")
    assert pg.evaluate("window.__marca.isConnected"), "a página foi refeita só para abrir o cliente"
    pg.locator("aside.painel [aria-label='Fechar detalhes']").tap()
    assert abs(pg.evaluate("document.getElementById('kanban').scrollLeft") - x) < 60, "o funil voltou para o começo"
    assert pg.erros == []
    ctx.close()


def test_celular_segurar_e_arrastar_muda_de_etapa(navegador, servidor):
    ctx, pg = _celular(navegador, servidor, "funil", larg=700)
    a = pg.locator(".coluna").nth(0).locator(".card").first.bounding_box()
    d = pg.locator(".coluna").nth(1).bounding_box()
    y = a["y"] + 20
    _dedo(ctx, pg, [(a["x"] + 60, y), (d["x"] + 80, y + 30)], segurar=450)
    ups = pg.evaluate("window.__gravacoes.filter((g) => g[0] === 'update' && g[1] === 'clientes').map((g) => g[2].etapa_id)")
    assert ups == [2] and pg.locator(".fantasma").count() == 0 and pg.locator("aside.painel").count() == 0
    ctx.close()


def test_celular_tabela_vira_ficha_e_campo_nao_da_zoom(navegador, servidor):
    ctx, pg = _celular(navegador, servidor, "equipe")
    t = pg.locator("table.ficha").first
    assert t.evaluate("(e) => e.scrollWidth <= e.clientWidth + 1") and t.locator("td[data-l='Usuário']").count() == 3
    assert pg.locator("#e-nome").evaluate("(e) => parseFloat(getComputedStyle(e).fontSize)") >= 16
    ctx.close()


def test_coluna_grande_mostra_aos_poucos(navegador, servidor):
    ctx, pg = _celular(navegador, servidor, "funil", n=600)
    c = pg.locator(".coluna").first
    assert c.locator(".card").count() == 40 and c.locator(".cab .n").inner_text() == "120"
    c.locator("[data-a='maisCol']").tap()
    assert c.locator(".card").count() == 120
    ctx.close()


def test_painel_documentacoes_visitas_e_contatos_vem_da_fonte_certa(navegador, servidor):
    db = _db(MESTRE)
    antigo = "2026-01-05T12:00:00Z"
    an = db["analises"][0]
    db["analises"] = [{**an, "id": 1}, {**an, "id": 2}, {**an, "id": 3, "enviado_em": antigo}]
    co = db["compromissos"][0]
    db["compromissos"] = [{**co, "id": 1, "titulo": "Visita com Ana", "geral": False, "corretor_id": CORRETOR},
                          {**co, "id": 2, "titulo": "Loja abre 9h", "geral": False, "corretor_id": CORRETOR},
                          {**co, "id": 3, "titulo": "Visitar obra", "geral": True, "corretor_id": MESTRE}]
    n = lambda i, texto, uid=CORRETOR: {"id": i, "cliente_id": 10, "autor_id": uid, "texto": texto, "auto": True, "__hoje": True}
    db["notas"] = [n(1, "Tentativa por WhatsApp. Etapa: Novo para 1ª tentativa."), n(2, "Tentativa por ligação."), n(3, "Mensagem enviada: Confirmar visita."),
                   n(4, "Etapa: Em conversa para Visita agendada.")]
    db["etapas"].append({"id": 77, "nome": "Visita agendada", "cor": "#4A86C5", "ordem": 5, "prazo_dias": 0, "tipo": "normal"})
    db["clientes"][0]["corretor_id"] = CORRETOR
    db["pontos"] = []
    db["registros"] = []
    ctx = navegador.new_context()
    pg = ctx.new_page()
    erros: list[str] = []
    pg.on("pageerror", lambda e: erros.append(str(e)))
    # datas "de agora", no fuso do navegador; o corretor anotou 5 WhatsApp à mão (maior que os 2 automáticos)
    pg.add_init_script("window.__DB = " + json.dumps(db) + """;
      const ag = new Date(), iso = ag.toISOString(), p2 = (x) => String(x).padStart(2, '0');
      const dia = ag.getFullYear() + '-' + p2(ag.getMonth() + 1) + '-' + p2(ag.getDate());
      __DB.notas.forEach((x) => { x.criado_em = iso; }); __DB.compromissos.forEach((x) => { x.criado_em = iso; x.quando = iso; });
      __DB.analises.slice(0, 2).forEach((x) => { x.enviado_em = iso; });
      __DB.registros = [{ id: 1, corretor_id: '""" + CORRETOR + """', dia, ligacoes: 0, whatsapp: 5, instagram: 1 }];""")
    pg.route("**/sistema/supabase.js*", lambda r: r.fulfill(status=200, content_type="text/javascript", body=FALSO))
    pg.goto(f"{servidor}/sistema/index.html#/painel")
    pg.wait_for_selector(".kmetas")
    val = {k.locator(".kl").inner_text(): k.locator(".kv").inner_text().split()[0] for k in pg.locator(".kcard").all()}
    assert val["Documentações no período"] == "2"
    assert val["Visitas agendadas"] == "1", "a mesma visita na agenda e no funil contou duas vezes"
    assert val["Contatos feitos"] == "7"   # 5 WhatsApp anotados + 1 ligação automática + 1 Instagram
    assert pg.locator(".kcard").nth(0).get_attribute("href") == "#/analises"
    assert erros == []
    ctx.close()


# ---------- entrada e troca de senha ----------
def _login(navegador, servidor, certo="jaaziel.santos"):
    ctx = navegador.new_context()
    pg = ctx.new_page()
    pg.add_init_script("window.__DB = " + json.dumps({**_db(CORRETOR), "sessao": None}) + ";")
    falso = FALSO + """
;(() => { const cria = window.supabase.createClient; window.supabase.createClient = (...a) => { const c = cria(...a);
  c.auth.signInWithPassword = async (d) => { window.__entrou = d; return d.email.split('@')[0] === '%s' ? { data: {}, error: null } : { data: null, error: { message: 'Invalid login credentials' } }; };
  return c; }; })();""" % certo
    pg.route("**/sistema/supabase.js*", lambda r: r.fulfill(status=200, content_type="text/javascript", body=falso))
    pg.goto(f"{servidor}/sistema/index.html")
    pg.wait_for_selector("#usuario", timeout=10000)
    return ctx, pg


def test_usuario_errado_nao_fica_guardado(navegador, servidor):
    ctx, pg = _login(navegador, servidor)
    pg.fill("#usuario", "jaziel.santos")
    pg.fill("#senha", "qualquer123")
    pg.click("#btn-entrar")
    pg.wait_for_selector("[role=alert]")
    assert pg.evaluate("localStorage.getItem('eleva-usuario')") is None
    pg.fill("#usuario", " Jaaziel.Santos@corretores.elevaevolucao.com.br ")
    pg.fill("#senha", "qualquer123")
    pg.click("#btn-entrar")
    pg.wait_for_function("localStorage.getItem('eleva-usuario') === 'jaaziel.santos'")
    assert pg.evaluate("window.__entrou.email").startswith("jaaziel.santos@")
    ctx.close()


def test_troca_de_senha_diz_de_qual_usuario_ela_e(navegador, servidor):
    ctx, pg, erros = _abrir(navegador, servidor, CORRETOR, "#/config")
    campo = pg.locator("form[data-sub='minhaSenha'] input[autocomplete='username']")
    assert campo.input_value() == "bruno" and not campo.is_editable()
    _limpo(pg, erros)
    ctx.close()
    ctx = navegador.new_context()
    pg = ctx.new_page()
    db = _db(CORRETOR)
    db["perfis"][1]["trocar_senha"] = True
    pg.add_init_script("window.__DB = " + json.dumps(db) + ";")
    pg.route("**/sistema/supabase.js*", lambda r: r.fulfill(status=200, content_type="text/javascript", body=FALSO))
    pg.goto(f"{servidor}/sistema/index.html")
    campo = pg.locator("form[data-sub='trocarSenha'] input[autocomplete='username']")
    campo.wait_for()
    assert campo.input_value() == "bruno"
    ctx.close()


# ---------- equipe de marketing ----------
@pytest.mark.parametrize("rota", ["", "#/marketing", "#/funil", "#/painel", "#/analises", "#/equipe", "#/banco"])
def test_marketing_so_ve_a_aba_dele(navegador, servidor, rota):
    ctx, pg, erros = _abrir(navegador, servidor, SOCIAL, rota)
    assert pg.locator("nav[aria-label='Menu principal'] a").all_inner_texts() == ["Marketing", "Configurações"]
    assert pg.locator("main h1").inner_text() == "Marketing"
    for aba in ["hoje", "gravacao", "datas", "posts"]:
        pg.locator(f"[data-a='mktAba'][data-k='{aba}']").click()
    _limpo(pg, erros)
    ctx.close()


def test_corretor_nao_ve_a_aba_marketing(navegador, servidor):
    ctx, pg, erros = _abrir(navegador, servidor, CORRETOR, "#/marketing")
    assert "Marketing" not in pg.locator("nav[aria-label='Menu principal']").inner_text()
    assert pg.locator("[data-a='mktAba']").count() == 0
    _limpo(pg, erros)
    ctx.close()


def test_datas_comemorativas_calculadas(navegador, servidor):
    ctx, pg, erros = _abrir(navegador, servidor, MESTRE, "#/marketing")
    nomes = pg.locator("table.t tbody th").all_inner_texts()
    assert len(nomes) == 12 and len(set(nomes)) == 12
    ctx.close()


# ---------- Instagram ----------
def _db_ig(eu: str) -> dict:
    from datetime import datetime, timedelta, timezone
    db = _db(eu)
    ag = datetime.now(timezone.utc)
    z = lambda d: (ag - timedelta(days=d)).isoformat()
    num = {"visualizacoes": 3000, "curtidas": 80, "comentarios": 9, "salvos": 38, "envios": 21, "tempo_medio_ms": 7400}
    legendas = ["O que olhar na visita ao decorado\nMais texto", VENENO, "Documentos para o primeiro imóvel", "Tour pelo Barro Duro", "Entrada parcelada no boleto"]
    db["ig_conta"] = [{"id": 1, "usuario": "elevaevolucao" + VENENO, "seguidores": 4210, "publicacoes": 5, "lido_em": z(0), "erro": VENENO, "chave_vence_em": z(-3)}]
    db["ig_posts"] = [{"id": str(1000000 + i), "formato": "reels", "legenda": t, "link": "https://www.instagram.com/reel/abc/" if i else "javascript:window.__xss=3",
                       "publicado_em": z(1 if i == 0 else 8 + i * 3), "alcance": 1000 + 400 * i, **num} for i, t in enumerate(legendas)]
    db["ig_dias"] = [{"dia": (datetime.now() - timedelta(days=d)).strftime("%Y-%m-%d"), "seguidores": 4210 - 5 * d, "alcance": 900, "visualizacoes": 1500, "interacoes": 70} for d in range(10)]
    db["ig_leituras"] = [{"post_id": str(1000000 + i), "marco": "24h", "lida_em": z(i * 4), "alcance": 900 + 100 * i, **num} for i in range(5)]
    return db


def _abrir_ig(navegador, servidor, eu, db, resposta=None, largura=1280):
    ctx = navegador.new_context(viewport={"width": largura, "height": 900})
    pg = ctx.new_page()
    erros: list[str] = []
    pg.on("pageerror", lambda e: erros.append(str(e)))
    pg.add_init_script("window.__DB = " + json.dumps(db) + "; window.__RESP = " + json.dumps(resposta or {"ok": True}) + ";")
    falso = FALSO.replace("from: consulta,", "from: consulta, functions: { invoke: (n, o) => { window.__chamada = [n, o.body]; return Promise.resolve({ data: window.__RESP, error: null }); } },")
    assert falso != FALSO
    pg.route("**/sistema/supabase.js*", lambda r: r.fulfill(status=200, content_type="text/javascript", body=falso))
    pg.goto(f"{servidor}/sistema/index.html#/marketing")
    pg.wait_for_selector("#mk-aba-hoje")
    return ctx, pg, erros


@pytest.mark.parametrize("largura", [1280, 390])
@pytest.mark.parametrize("eu", [MESTRE, SOCIAL])
def test_instagram_conectado(navegador, servidor, eu, largura):
    ctx, pg, erros = _abrir_ig(navegador, servidor, eu, _db_ig(eu), largura=largura)
    assert "4.210" in pg.locator("main .kpis").inner_text()
    assert "+35 em 7 dias" in pg.locator("main .kpis").inner_text()
    assert "24 horas" in pg.locator("main").inner_text()
    assert "vence em" in pg.locator("main").inner_text()
    assert pg.locator("[data-a='igDesconectar']").count() == (1 if eu == MESTRE else 0)
    foto = os.environ.get("FOTOS")
    if foto: pg.screenshot(path=f"{foto}/hoje-{largura}.png", full_page=True)
    pg.locator("#mk-aba-posts").click()
    assert pg.locator(".mk-post").count() == 5
    assert "ainda estão subindo" in pg.locator(".mk-det").inner_text()
    assert pg.locator(".mk-det a").count() == 0  # link estranho não vira botão
    pg.locator(".mk-post").nth(4).click()
    assert "a mais" in pg.locator(".mk-det").inner_text()
    assert pg.locator(".mk-det a").get_attribute("href") == "https://www.instagram.com/reel/abc/"
    assert pg.evaluate("document.documentElement.scrollWidth <= window.innerWidth")
    if foto: pg.screenshot(path=f"{foto}/posts-{largura}.png", full_page=True)
    _limpo(pg, erros)
    ctx.close()


def test_instagram_conectar(navegador, servidor):
    ctx, pg, erros = _abrir_ig(navegador, servidor, MESTRE, _db(MESTRE), {"ok": False, "erro": "Essa chave é de outra conta."})
    pg.locator("#mk-aba-hoje").click()
    foto = os.environ.get("FOTOS")
    if foto: pg.screenshot(path=f"{foto}/conectar.png")
    pg.locator("#ig-chave").fill("IGabc")
    pg.locator("form[data-sub='igConectar'] button").click()
    pg.wait_for_selector(".toast.erro")
    assert "outra conta" in pg.locator(".toast").inner_text()
    assert pg.evaluate("window.__chamada") == ["instagram", {"acao": "conectar", "chave": "IGabc"}]
    _limpo(pg, erros)
    ctx.close()


def test_instagram_equipe_nao_ve_o_campo_da_chave(navegador, servidor):
    ctx, pg, erros = _abrir_ig(navegador, servidor, SOCIAL, _db(SOCIAL))
    pg.locator("#mk-aba-hoje").click()
    assert pg.locator("#ig-chave").count() == 0
    assert "Quem conecta é o gestor" in pg.locator("main").inner_text()
    _limpo(pg, erros)
    ctx.close()
