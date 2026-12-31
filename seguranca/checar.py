"""Verificador de segurança do repositório (meta-análise). Roda no GitHub a cada mudança.

Lê o código sem executar nada e reprova a mudança se ela reabrir uma porta já fechada:
  * banco  : tabela sem regra de linha, função com poder sem caminho fixo, visitante liberado,
             banco.sql diferente do reforço, regra "using (true)", RLS desligada;
  * telas  : texto do banco entrando no HTML sem esc(), cor sem corOk(), situação sem sit(),
             eval/new Function/document.write, link que abre outra aba sem rel="noopener";
  * página : CSP presente e estreita, anti-moldura, noindex;
  * chaves : nenhuma chave secreta no repositório (só a pública do Supabase);
  * GitHub : ações de terceiros travadas pelo código exato (SHA) e permissões mínimas.

Uso:  python seguranca/checar.py          (sai com código 1 se achar algo)
      python seguranca/checar.py --json   (resultado para outras ferramentas)
"""
from __future__ import annotations

import base64
import json
import re
import sys
from pathlib import Path

RAIZ = Path(__file__).resolve().parent.parent
SIS = RAIZ / "sistema"
EXCECOES = json.loads((Path(__file__).parent / "excecoes_html.json").read_text(encoding="utf-8"))
MARCA = "-- >>>>> REFORÇO DE SEGURANÇA"
ENDPOINTS_PUBLICOS = {"receber_botconversa", "receber_analises", "receber_emails"}
# concessões antigas a visitantes que o reforço (fim do banco.sql) revoga
ANON_ANTIGOS = {"tem_gestor", "criar_primeiro_gestor"}
VENDOR = {"supabase.js", "ler-planilha.js", "logo.js"}

achados: list[dict] = []


def achar(grav: str, onde: str, msg: str) -> None:
    achados.append({"gravidade": grav, "onde": onde, "problema": msg})


def ler(p: Path) -> str:
    return p.read_text(encoding="utf-8")


# ---------------------------------------------------------------- banco
def checar_banco() -> None:
    banco = ler(SIS / "banco.sql")
    seg = ler(SIS / "seguranca.sql")
    if MARCA not in banco or not banco.endswith(seg):
        achar("alta", "sistema/banco.sql", "O fim do banco.sql não é igual ao seguranca.sql. Rode ferramentas/juntar_seguranca.py.")
    sql = re.sub(r"--[^\n]*", "", banco)
    baixo = sql.lower()

    tabelas = set(re.findall(r"create table (?:if not exists )?public\.(\w+)", baixo))
    for t in sorted(tabelas):
        if f"alter table public.{t} enable row level security" not in baixo:
            achar("crítica", "sistema/banco.sql", f"Tabela {t} sem regra de linha (RLS): qualquer usuário logado leria tudo.")
    if "disable row level security" in baixo or "no force row level security" in baixo:
        achar("crítica", "sistema/banco.sql", "Algum comando desliga a regra de linha (RLS).")
    for m in re.finditer(r"create policy (\w+)[^;]*?(using|with check)\s*\(\s*true\s*\)", baixo):
        achar("alta", "sistema/banco.sql", f"Regra {m.group(1)} libera tudo (using/with check true).")

    # cada função "security definer": a última definição precisa ter search_path
    defs: dict[str, str] = {}
    for m in re.finditer(r"create or replace function public\.(\w+)\s*\((.*?)\$\$", sql, re.S | re.I):
        defs[m.group(1)] = m.group(2)
    for nome, cab in defs.items():
        c = cab.lower()
        if "security definer" in c and "search_path" not in c:
            achar("alta", "sistema/banco.sql", f"Função {nome} roda com poder total e sem search_path fixo.")
    # o reforço precisa fixar search_path e revogar visitantes em tudo
    if "revoke execute on function %s from public, anon" not in seg or "pg_temp" not in seg:
        achar("alta", "sistema/seguranca.sql", "O laço que fecha as funções para visitantes sumiu.")

    antes, _, depois = banco.partition(MARCA)
    for parte, permitidos in [(antes, ENDPOINTS_PUBLICOS | ANON_ANTIGOS), (depois, ENDPOINTS_PUBLICOS)]:
        p = re.sub(r"--[^\n]*", "", parte).lower()
        for m in re.finditer(r"grant\s+execute\s+on\s+function\s+(.+?)\s+to\s+([^;]+);", p, re.S):
            if "anon" not in m.group(2):
                continue
            for n in set(re.findall(r"public\.(\w+)\s*\(", m.group(1))) - permitidos:
                achar("crítica", "sistema/banco.sql", f"Função {n} liberada para visitantes (anon).")
    for m in re.finditer(r"grant\s+[^;]*\s+on\s+(?:table\s+)?public\.(\w+)[^;]*\bto\b[^;]*\banon\b", baixo):
        achar("crítica", "sistema/banco.sql", f"Tabela {m.group(1)} liberada para visitantes (anon).")


# ---------------------------------------------------------------- telas
CAMPOS = r"\.(nome|texto|titulo|descricao|telefone|empreendimento|origem|observacao|resposta|analista|motivo|usuario|foto|tipo|situacao|etiquetas|cliente_nome|quem_nome|ip|navegador|registro)\b"
SEGUROS = ("esc(", "encodeURIComponent(", "corOk(", "sit(", "fmtTel(", "audVal(", "audResumo(", "audOque(")


def _chave(contexto: str, trecho: str) -> str:
    """Identifica o trecho pelo que vem antes dele na linha: um uso novo nunca herda a exceção de outro."""
    return re.sub(r"\s+", " ", (contexto[-45:] + "⟪" + trecho.strip() + "⟫"))


def checar_telas() -> None:
    js = ler(SIS / "app.js")
    usados: set[str] = set()
    for m in re.finditer(r"\+\s*([^'+\n]{1,160}?)\s*\+\s*'", js):
        e = m.group(1)
        if re.search(CAMPOS, e) and not any(s in e for s in SEGUROS):
            k = _chave(js[max(0, m.start() - 200):m.start()].split("\n")[-1], e)
            if k in EXCECOES:
                usados.add(k)
                continue
            ln = js.count("\n", 0, m.start()) + 1
            achar("alta", f"sistema/app.js:{ln}", f"Texto do banco entra no HTML sem esc(): {k[:90]}")
    for k in EXCECOES:
        if k not in usados:
            achar("baixa", "seguranca/excecoes_html.json", f"Exceção que não existe mais no código (pode apagar): {k[:80]}")
    if re.search(r"' \+ [\w.]*\.cor \+ '", js):
        achar("alta", "sistema/app.js", "Cor vinda do banco entra no HTML sem corOk().")
    if re.search(r"SIT\[[a-z]\w*\.situacao\]", js):
        achar("média", "sistema/app.js", "SIT[...] direto: situação desconhecida derruba a tela. Use sit().")
    for p in sorted(SIS.glob("*.js")):
        if p.name in VENDOR:
            continue
        t = ler(p)
        for padrao, msg in [(r"\beval\s*\(", "eval()"), (r"new Function\s*\(", "new Function()"),
                            (r"document\.write\s*\(", "document.write()"), (r"setTimeout\s*\(\s*['\"]", "setTimeout com texto"),
                            (r"\.outerHTML\s*=", "outerHTML ="), (r"insertAdjacentHTML\s*\(", "insertAdjacentHTML()")]:
            if re.search(padrao, t):
                achar("alta", f"sistema/{p.name}", f"Uso perigoso: {msg}")
        for m in re.finditer(r"target=\"_blank\"(?![^>]{0,120}rel=\"noopener)", t):
            ln = t.count("\n", 0, m.start()) + 1
            achar("média", f"sistema/{p.name}:{ln}", 'Link abre outra aba sem rel="noopener".')
    if "senhaFraca(" not in js:
        achar("média", "sistema/app.js", "A checagem de senha forte (senhaFraca) sumiu.")


# ---------------------------------------------------------------- página
def checar_pagina() -> None:
    html = ler(SIS / "index.html")
    m = re.search(r'http-equiv="Content-Security-Policy" content="([^"]+)"', html)
    if not m:
        achar("alta", "sistema/index.html", "Sem política de segurança de conteúdo (CSP).")
    else:
        csp = m.group(1)
        diret = {p.split()[0]: p for p in (x.strip() for x in csp.split(";")) if p}
        script = diret.get("script-src", "")
        if "'unsafe-inline'" in script or "'unsafe-eval'" in script or "*" in script:
            achar("alta", "sistema/index.html", "CSP permite script embutido ou de qualquer lugar.")
        if "*" in diret.get("connect-src", ""):
            achar("média", "sistema/index.html", "CSP deixa a página mandar dados para qualquer projeto Supabase (*.supabase.co).")
        for d in ["object-src 'none'", "base-uri 'self'", "form-action 'self'"]:
            if d not in csp:
                achar("média", "sistema/index.html", f"CSP sem {d}.")
    if 'name="robots" content="noindex' not in html:
        achar("baixa", "sistema/index.html", "Página do sistema sem noindex (pode aparecer no Google).")
    if "window.top!==window.self" not in ler(SIS / "tema.js").replace(" ", ""):
        achar("média", "sistema/tema.js", "Proteção contra abrir dentro de outro site (moldura) sumiu.")


# ---------------------------------------------------------------- chaves
PADROES_SEGREDO = [
    (r"sb_secret_[A-Za-z0-9_-]{10,}", "chave secreta do Supabase"),
    (r"-----BEGIN [A-Z ]*PRIVATE KEY-----", "chave privada"),
    (r"\bgh[pousr]_[A-Za-z0-9]{30,}", "token do GitHub"),
    (r"github_pat_[A-Za-z0-9_]{40,}", "token do GitHub"),
    (r"AKIA[0-9A-Z]{16}", "chave da AWS"),
    (r"AIza[0-9A-Za-z_-]{35}", "chave do Google"),
    (r"xox[baprs]-[A-Za-z0-9-]{10,}", "token do Slack"),
    (r"postgres(?:ql)?://[^:\s]+:[^@\s]{6,}@", "senha do banco numa URL"),
]


def _jwt_role(tok: str) -> str:
    try:
        corpo = tok.split(".")[1]
        return json.loads(base64.urlsafe_b64decode(corpo + "=" * (-len(corpo) % 4))).get("role", "")
    except Exception:  # noqa: BLE001
        return ""


def checar_chaves() -> None:
    cfg = ler(SIS / "config.js")
    if not re.search(r"chave:\s*'(sb_publishable_[A-Za-z0-9_-]+|eyJ[^']+)'", cfg):
        achar("alta", "sistema/config.js", "Chave do Supabase em formato desconhecido.")
    for tok in re.findall(r"eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+", cfg):
        if _jwt_role(tok) != "anon":
            achar("crítica", "sistema/config.js", "A chave no site NÃO é a pública (anon). Troque já no Supabase.")
    for p in RAIZ.rglob("*"):
        if not p.is_file() or ".git" in p.parts or p.suffix.lower() in {".jpg", ".jpeg", ".png", ".webp", ".pdf", ".woff2", ".ttf", ".gif", ".ico"}:
            continue
        if p.name in VENDOR or "checar.py" == p.name or p.stat().st_size > 3_000_000:
            continue
        try:
            t = p.read_text(encoding="utf-8")
        except UnicodeDecodeError:
            continue
        for padrao, nome in PADROES_SEGREDO:
            if re.search(padrao, t):
                achar("crítica", str(p.relative_to(RAIZ)), f"Parece ter {nome} no arquivo.")
        for tok in re.findall(r"eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}", t):
            if _jwt_role(tok) == "service_role":
                achar("crítica", str(p.relative_to(RAIZ)), "Chave service_role do Supabase (acesso total) no arquivo.")


# ---------------------------------------------------------------- GitHub Actions
def checar_workflows() -> None:
    for p in sorted((RAIZ / ".github" / "workflows").glob("*.y*ml")):
        t = ler(p)
        nome = f".github/workflows/{p.name}"
        if not re.search(r"^permissions:", t, re.M):
            achar("média", nome, "Sem 'permissions:' no topo (o token do GitHub nasce com poder demais).")
        for m in re.finditer(r"uses:\s*([\w.-]+/[\w./-]+)@([\w.-]+)", t):
            if not re.fullmatch(r"[0-9a-f]{40}", m.group(2)):
                achar("média", nome, f"Ação {m.group(1)} presa por etiqueta ({m.group(2)}), não pelo código exato (SHA).")
        if "pull_request_target" in t:
            achar("alta", nome, "pull_request_target roda código de fora com permissão do repositório.")


def main() -> int:
    for f in (checar_banco, checar_telas, checar_pagina, checar_chaves, checar_workflows):
        f()
    if "--json" in sys.argv:
        print(json.dumps(achados, ensure_ascii=False, indent=2))
    elif achados:
        print(f"{len(achados)} problema(s) de segurança:")
        for a in achados:
            print(f"  [{a['gravidade']}] {a['onde']}: {a['problema']}")
    else:
        print("Verificação de segurança: nada encontrado.")
    graves = [a for a in achados if a["gravidade"] != "baixa"]
    return 1 if graves else 0


if __name__ == "__main__":
    sys.exit(main())
