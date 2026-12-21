"""Copia sistema/seguranca.sql para o fim de sistema/banco.sql (substitui a cópia anterior).

Assim o banco.sql continua sendo o único arquivo que precisa ser rodado no Supabase.
Uso: python ferramentas/juntar_seguranca.py
"""
from pathlib import Path

RAIZ = Path(__file__).resolve().parent.parent
MARCA = ("\n-- >>>>> REFORÇO DE SEGURANÇA (cópia exata de sistema/seguranca.sql; "
         "mude lá e rode ferramentas/juntar_seguranca.py) <<<<<\n")

banco = (RAIZ / "sistema" / "banco.sql").read_text(encoding="utf-8")
seg = (RAIZ / "sistema" / "seguranca.sql").read_text(encoding="utf-8")
base = banco.split(MARCA)[0].rstrip("\n") + "\n"
(RAIZ / "sistema" / "banco.sql").write_text(base + MARCA + seg, encoding="utf-8")
print("banco.sql atualizado com o reforço de segurança.")
