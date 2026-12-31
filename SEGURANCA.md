# Segurança do sistema dos corretores Eleva

Sistema interno da Eleva Evolução Imobiliária (uso da equipe, não é vendido). Este documento explica
como o sistema se protege, o que é testado automaticamente e o que fazer se algo der errado.

Última revisão completa: 21/12/2026.

## Como o sistema é montado

| Parte | Onde fica | Quem protege |
|---|---|---|
| Telas (HTML, CSS, JavaScript) | GitHub Pages, pasta `sistema/` | Política de conteúdo (CSP), `esc()` em todo texto, anti-moldura |
| Login | Supabase Auth | Usuário e senha criados só pelo gestor, senha própria no 1º acesso |
| Dados | Supabase (Postgres) | Regras de linha (RLS) em toda tabela e funções com checagem de poder |
| Integrações (BotConversa, análises de crédito) | Funções `receber_*` no Supabase | Chave secreta de 36+ caracteres, uma por integração, trocável |

A chave que aparece em `sistema/config.js` é a **pública** do Supabase: ela foi feita para ficar no
navegador. Quem protege os dados são as regras do banco, não o segredo dessa chave.

## Camadas de defesa

**1. Banco de dados (`sistema/banco.sql`, reforço em `sistema/seguranca.sql`)**
- Toda tabela tem regra de linha: o corretor só vê e mexe no que é dele; o gestor vê o que os poderes
  dele permitem; a conta mestre define os poderes de cada gestor.
- Instagram: a chave fica no cofre do Supabase (Vault) e só a função `instagram` do servidor a lê. Conecta quem tem o poder Marketing; a equipe de marketing só vê os números. A função não publica nada.
- Visitante (sem login) não lê nenhuma tabela e só executa as três portas de integração, que exigem chave.
- Funções com poder total têm caminho de busca fixo e checam o poder de quem chama.
- Formatos e tamanhos travados: cor de etapa só `#RRGGBB`, situação de análise só as da lista,
  textos com limite (ninguém lota o banco gratuito de 500 MB).
- Corretor não muda a data de criação do cliente (não fura o limite da roleta) e não vê o telefone
  do banco de leads antes de puxar (a busca por telefone só confere um número inteiro que ele já tem).
- Uma regra de tamanho só entra se os dados atuais já a cumprem: dado antigo fora do limite nunca
  trava o dia a dia; o resultado do `banco.sql` avisa qual regra ficou de fora.
- **Registro de auditoria**: o que é apagado (com os dados, dá para recuperar), cliente passado de um
  corretor para outro, nome ou telefone de cliente reescrito, acesso criado, bloqueado, excluído ou com
  senha nova, poderes mudados, etapas e
  metas alteradas, quem viu ou trocou a chave de uma integração e as entradas no sistema (com IP e
  navegador). Só a conta mestre lê; ninguém apaga nem edita pelo sistema, nem a conta mestre.

- **Leitor de e-mail na nuvem**: roda na conta Google da própria empresa, com permissão só de leitura, e envia
  apenas primeiro e último nome, corretor, correspondente, etapa e datas. O sistema não tem senha nem acesso ao e-mail.
- **Análises de crédito em mão única**: um programa interno envia só etapa, renda, correspondente e datas de
  contato (cliente com primeiro e último nome). O sistema não tem acesso a e-mail, documentos nem à origem dos
  dados. Campo fora da lista é recusado pelo banco, a resposta da porta traz só contagens e a chave fica
  guardada apenas como resumo (SHA-256). A renda segue a regra de linha: o corretor vê só a dos próprios clientes.

**2. Telas (`sistema/app.js`, `index.html`, `tema.js`)**
- Todo texto vindo do banco passa por `esc()` antes de virar HTML (nome de contato do WhatsApp, lista
  colada, nome de cliente vindo de fora podem conter código e não executam).
- CSP: só roda script do próprio site; a página só conversa com o projeto Supabase da Eleva.
- Não abre dentro de outro site (moldura), contra golpe de clique escondido.
- Senha nova com pelo menos 10 caracteres, letras e números.
- Aparelho esquecido logado: 14 dias sem uso e a sessão salva é apagada.

**3. Publicação**
- Ações do GitHub travadas pelo código exato (SHA) e com permissão mínima.
- A publicação do site roda o verificador antes; se ele reprovar, **nada é publicado**.
- `.sql` e `.md` da pasta `sistema/` não vão para o site.

## Testes automáticos (`seguranca/`)

Rodam no GitHub a cada mudança, em todo pedido de alteração e toda segunda de manhã
(`.github/workflows/seguranca.yml`). Falhou, o GitHub avisa por e-mail.

| Job | O que faz |
|---|---|
| Verificador da casa | `seguranca/checar.py` lê o código e barra tabela sem RLS, função aberta para visitante, texto sem `esc()`, CSP frouxa, chave secreta, ação do GitHub sem trava |
| Segredos vazados | Gitleaks no histórico inteiro do repositório |
| Regras do banco | 200 cenários × 2 bancos (instalação nova e atualização do banco antigo com dados), num Postgres que imita o Supabase: visitante, conta estranha, corretor, corretor bloqueado, gestor limitado, gestor, conta mestre, auditoria e o dia a dia |
| Telas no navegador | Chrome sem tela abre todas as páginas com dados envenenados e confere que nenhum código injetado aparece ou roda |
| Semgrep | Regras da casa (bloqueiam) + regras públicas (vão para a aba Security do GitHub) |
| CodeQL | Análise profunda de JavaScript, Python e dos fluxos do GitHub |

Rodar no computador:

```
pip install -r seguranca/requisitos.txt
python seguranca/checar.py
pytest seguranca/testes -q        # precisa de um Postgres (variáveis PGHOST, PGUSER, PGPASSWORD)
```

Os testes provam a si mesmos: rodados contra o banco anterior ao reforço, 55 dos 145 cenários da época
reprovam; contra o código de telas anterior, 7 telas reprovam. O reforço passou por uma revisão
independente; cada achado dela virou um teste (`seguranca/testes/test_revisao.py`).

## Configuração obrigatória no Supabase (painel, não dá para fazer por SQL)

- Authentication > Sign In / Providers: **desligar "Allow new users to sign up"** (só o gestor cria
  acessos) e deixar ligado só o login por Email.
- Authentication > Providers > Email > Password: mínimo **10** caracteres, exigir **letras e números**
  (a regra das telas sozinha pode ser contornada chamando o login direto).
- Authentication > Sessions (ou JWT Keys): validade do token de acesso em **900 segundos** (15 min).
  É o tempo máximo que um aparelho já logado continua lendo depois de uma senha nova.

## Regras para quem mexer no sistema

1. Tabela nova: `enable row level security` + regras + entrar na lista `TABELAS` dos testes. O teste
   `test_nenhuma_tabela_nova_fora_da_lista` reprova enquanto isso não for feito.
2. Função nova com `security definer`: checar o poder de quem chama na primeira linha. O reforço
   já fecha a função para visitantes e fixa o caminho de busca.
3. Mudou `sistema/seguranca.sql`: rode `python ferramentas/juntar_seguranca.py` para copiar para o
   fim do `banco.sql`.
4. Texto do banco no HTML: sempre `esc(...)`. Cor: `corOk(...)`. Situação: `sit(...)`.
5. Depois de mudar o banco: rodar o `banco.sql` inteiro no Supabase (SQL Editor > Run). Ele pode
   rodar de novo sem perder dados.

## Se algo der errado

| Situação | O que fazer |
|---|---|
| Corretor saiu da equipe | Configurações > Equipe: **Bloquear** (guarda o histórico). Excluir apaga as análises e pontos dele (ficam só no registro de auditoria). |
| Senha de alguém vazou ou celular perdido | Gestor: **Bloquear** corta o acesso na hora, em qualquer aparelho. **Nova senha** encerra as sessões abertas; quem já estava logado perde o acesso quando o token vence (até 15 min com a configuração acima). Na dúvida: bloquear, gerar senha nova, liberar. |
| Suspeita de chave de integração vazada | Supabase > SQL Editor: `select public.trocar_chave('botconversa');` (ou `'email'`, a das análises de crédito) e atualizar a chave no BotConversa ou no programa interno que envia as análises. |
| Suspeita de chave do Instagram vazada | Marketing > **Desconectar** apaga a chave do cofre. Depois, remover o acesso do aplicativo nas configurações do Instagram, gerar outra chave no site da Meta e conectar de novo. |
| Alguém apagou dados de má-fé | Configurações > Registro de auditoria (conta mestre) mostra quem, quando, de qual IP e os dados apagados. |
| Chave secreta do Supabase vazou | Supabase > Project Settings > API: gerar chaves novas; trocar a pública em `sistema/config.js`. |

## Instalação do zero (projeto Supabase novo)

Rodar o `banco.sql`. A tela de "primeiro gestor" fica fechada pelo reforço; crie a conta mestre no
SQL Editor:

```
select public._criar_usuario('Nome Completo', 'usuario', 'SenhaForteCom10', 'gestor') as id;
update public.perfis set mestre = true, trocar_senha = false where usuario = 'usuario';
```

## Para reportar um problema de segurança

Fale direto com a gestão da Eleva (não abra um aviso público no GitHub). Veja `.github/SECURITY.md`.
