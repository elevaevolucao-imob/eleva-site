# Site da Eleva Evolução Imobiliária

- `imoveis/<Bairro>/<Empreendimento>/` — descricao.txt + fotos. **A fonte é a pasta `Área de Trabalho\SITE ELEVA\IMOVEIS` do computador da Eleva**; `pc/sincronizar.ps1` espelha essa pasta para cá a cada 5 minutos. Mudança feita só aqui é desfeita na próxima sincronização: altere na pasta do computador.
- `site/` — estilo.css, app.js, imagens, equipe e `config.json` (WhatsApp, CRECI, equipe).
- `ferramentas/gerar.py` — monta o site (página inicial, uma página por bairro e por empreendimento).
- `.github/workflows/publicar.yml` — a cada envio para o branch `conteudo`, gera o site e publica no branch `main` (GitHub Pages).
- `pc/` — scripts instalados no computador (`instalar.ps1` uma vez; tarefa agendada "Eleva - Publicar site").

Testar localmente: `python3 ferramentas/gerar.py /tmp/site`.
- `sistema/` — sistema dos corretores (login, funil, tarefas, agenda, análises, distribuição). É copiado como está para o site e fica em /eleva-site/sistema/. Os dados ficam no Supabase; `sistema/banco.sql` cria as tabelas e regras (não é publicado).

- `seguranca/` — testes e verificador de segurança (rodam no GitHub a cada mudança; `.github/workflows/seguranca.yml`). Como funciona e o que fazer em caso de problema: **SEGURANCA.md**. Mudou `sistema/seguranca.sql`? Rode `python ferramentas/juntar_seguranca.py`.
- `sistema/cafe.js` — publicações da aba **Café com Evolução** (feed de mercado). Publicação nova entra no topo da lista; o formato está explicado no começo do arquivo. É um arquivo público.
- O feed repete a ordem mercado (`cafe.js`), empreendimento (`cafe-imoveis.js`) e reflexão (`cafe-reflexoes.js`). Os empreendimentos do feed mudam a cada dia. Preço e disponibilidade vêm de `precos.js`, que o `gerar.py` escreve com a tabela do site: imóvel que sai do site some do feed.
- `cafe-imoveis-mais.js` traz outros ângulos de cada imóvel (detalhes, vizinhança e lazer). O feed tem só as abas Feed e Salvos.
