/* Sistema dos corretores Eleva */
'use strict';
(function () {
  const CFG = window.ELEVA_CONFIG || {};
  const DOMINIO = '@corretores.elevaevolucao.com.br';
  const app = document.getElementById('app');
  const TELA_CARREGANDO = app.innerHTML;   // a logo pulsando que já vem no index.html
  if (!CFG.url || CFG.url.indexOf('http') !== 0) { app.innerHTML = '<div class="carregando">Sistema ainda não configurado.</div>'; return; }
  // "Manter conectado": marcado (padrão) guarda a sessão no aparelho; desmarcado, só até fechar a aba.
  const manterOn = () => { try { return localStorage.getItem('eleva-manter') !== '0'; } catch (e) { return true; } };
  const armaz = {
    getItem: (k) => { try { return localStorage.getItem(k) || sessionStorage.getItem(k); } catch (e) { return null; } },
    setItem: (k, v) => { try { if (manterOn()) { localStorage.setItem(k, v); sessionStorage.removeItem(k); } else { sessionStorage.setItem(k, v); localStorage.removeItem(k); } } catch (e) { /* sem armazenamento */ } },
    removeItem: (k) => { try { localStorage.removeItem(k); sessionStorage.removeItem(k); } catch (e) { /* sem armazenamento */ } }
  };
  // Aparelho esquecido logado: 14 dias sem usar o sistema e a sessão salva é apagada (pede a senha de novo)
  const INATIVO_MS = 14 * 86400000;
  const marcarUso = () => { try { localStorage.setItem('eleva-uso', String(Date.now())); } catch (e) { /* sem armazenamento */ } };
  try { const u = +localStorage.getItem('eleva-uso') || 0; if (u && Date.now() - u > INATIVO_MS) armaz.removeItem('eleva-sistema'); } catch (e) { /* sem armazenamento */ }
  marcarUso();
  let usoT = Date.now();
  ['click', 'keydown', 'touchstart'].forEach((ev) => document.addEventListener(ev, () => { if (Date.now() - usoT > 60000) { usoT = Date.now(); marcarUso(); } }, { passive: true }));
  const sb = window.supabase.createClient(CFG.url, CFG.chave, { auth: { persistSession: true, autoRefreshToken: true, storageKey: 'eleva-sistema', storage: armaz } });
  const usuarioSalvo = () => { try { return localStorage.getItem('eleva-usuario') || ''; } catch (e) { return ''; } };

  // ---------- utilidades ----------
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const two = (n) => String(n).padStart(2, '0');
  const isoDe = (d) => d.getFullYear() + '-' + two(d.getMonth() + 1) + '-' + two(d.getDate());
  const hoje = () => isoDe(new Date());
  const addDias = (iso, n) => { const [y, m, d] = iso.split('-').map(Number); const x = new Date(y, m - 1, d); x.setDate(x.getDate() + n); return isoDe(x); };
  const dataDe = (iso) => { const [y, m, d] = iso.slice(0, 10).split('-').map(Number); return new Date(y, m - 1, d); };
  const MES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
  const SEM = ['domingo', 'segunda-feira', 'terça-feira', 'quarta-feira', 'quinta-feira', 'sexta-feira', 'sábado'];
  const fmtD = (d) => two(d.getDate()) + '/' + two(d.getMonth() + 1) + '/' + d.getFullYear();
  const fmtH = (d) => two(d.getHours()) + ':' + two(d.getMinutes());
  const fmtDH = (s) => { const d = new Date(s); return fmtD(d) + ' às ' + fmtH(d); };
  const diasDesde = (s) => Math.floor((Date.now() - new Date(s).getTime()) / 86400000);
  const relDia = (iso) => { const n = Math.round((dataDe(hoje()) - dataDe(iso)) / 86400000); return n === 0 ? 'Hoje' : n === 1 ? 'Ontem' : n === -1 ? 'Amanhã' : n > 0 ? 'Há ' + n + ' dias' : 'Em ' + (-n) + ' dias'; };
  const iniciais = (n) => (n || '?').split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0].toUpperCase()).join('');
  const selo = () => '';
  const avatar = (p, tam) => { tam = tam || 38; const st = 'width:' + tam + 'px;height:' + tam + 'px;border-radius:' + (tam / 2) + 'px;flex-shrink:0'; return p && p.foto ? '<img src="' + esc(p.foto) + '" alt="" style="' + st + ';object-fit:cover;border:1px solid var(--line)">' : '<div class="avatar" style="' + st + ';font-size:' + Math.round(tam / 2.9) + 'px">' + esc(iniciais(p ? p.nome : '?')) + '</div>'; };
  const soDigitos = (s) => String(s || '').replace(/\D/g, '');
  const fone55 = (s) => { let d = soDigitos(s); if (d.length === 10 || d.length === 11) d = '55' + d; return d; };
  const semAcento = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  const sugUsuario = (n) => { const p = semAcento(n).toLowerCase().replace(/[^a-z\s]/g, '').trim().split(/\s+/).filter(Boolean); return p.length ? (p.length > 1 ? p[0] + '.' + p[p.length - 1] : p[0]) : ''; };
  // aceita o usuário com espaço, acento, maiúscula ou com o endereço completo colado
  const limparUsuario = (s) => semAcento(s).toLowerCase().replace(/\s+/g, '').replace(/@.*$/, '');
  // o celular só atualiza a senha guardada se o formulário disser de qual usuário ela é
  const campoUsuarioFixo = () => '<label class="campo">Seu usuário<input class="inp mono" name="username" autocomplete="username" readonly value="' + esc(S.eu.usuario) + '"></label>';
  const gerarSenha = () => { const A = 'ABCDEFGHJKMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789'; const r = new Uint32Array(10); let s = ''; while (!/\d/.test(s) || !/[A-Za-z]/.test(s)) { crypto.getRandomValues(r); s = Array.from(r, (x) => A[x % A.length]).join(''); } return s; };
  const senhaFraca = (s) => s.length < 10 || !/[A-Za-z]/.test(s) || !/\d/.test(s);
  const SENHA_REGRA = 'A senha precisa ter pelo menos 10 caracteres, com letras e números.';
  const msgErro = (e) => {
    const m = (e && (e.message || e.error_description)) || String(e || 'Erro');
    if (/Invalid login credentials/i.test(m)) return 'Usuário ou senha incorretos. Confira o usuário letra por letra e use a última senha que você criou, não a provisória.';
    if (/banned/i.test(m)) return 'Este acesso está bloqueado. Fale com o gestor.';
    if (/Failed to fetch|NetworkError|network/i.test(m)) return 'Sem conexão com a internet. Tente de novo.';
    if (/should be different/i.test(m)) return 'A senha nova precisa ser diferente da atual.';
    if (/Password should be at least|weak/i.test(m)) return 'A senha precisa ter pelo menos 10 caracteres, com letras e números.';
    if (/JWT|session|not authenticated/i.test(m)) return 'Sua sessão terminou. Entre de novo.';
    if (/check constraint/i.test(m)) return 'Algum campo está em formato inválido ou grande demais. Revise e tente de novo.';
    if (/row-level security|permission denied/i.test(m)) return 'Você não tem permissão para fazer isso.';
    return m;
  };

  const IC = {
    inicio: 'M3 11l9-7 9 7v9a1 1 0 01-1 1h-5v-6H9v6H4a1 1 0 01-1-1z',
    painel: 'M4 20V10M10 20V4M16 20v-7M22 20H2',
    funil: 'M4 4h4v16H4zM10 4h4v10h-4zM16 4h4v13h-4z',
    tarefas: 'M9 11l3 3 8-8M20 12v7a2 2 0 01-2 2H6a2 2 0 01-2-2V5a2 2 0 012-2h9',
    agenda: 'M4 6h16v14H4zM4 10h16M9 3v4M15 3v4',
    analise: 'M7 3h7l5 5v13H7zM14 3v5h5M10 13h6M10 17h6',
    distribuir: 'M16 3h5v5M4 20L21 3M21 16v5h-5M15 15l6 6M4 4l5 5',
    equipe: 'M9 11a4 4 0 100-8 4 4 0 000 8zM2 21c.8-4 3.6-6 7-6s6.2 2 7 6M17 11a3 3 0 100-6M22 20c-.5-2.5-2-4-4-4.6',
    config: 'M12 15a3 3 0 100-6 3 3 0 000 6zM19.4 15a1.7 1.7 0 00.3 1.8l.1.1a2 2 0 11-2.8 2.8l-.1-.1a1.7 1.7 0 00-1.8-.3 1.7 1.7 0 00-1 1.5V21a2 2 0 11-4 0v-.1a1.7 1.7 0 00-1.1-1.5 1.7 1.7 0 00-1.8.3l-.1.1a2 2 0 11-2.8-2.8l.1-.1a1.7 1.7 0 00.3-1.8 1.7 1.7 0 00-1.5-1H3a2 2 0 110-4h.1a1.7 1.7 0 001.5-1.1 1.7 1.7 0 00-.3-1.8l-.1-.1a2 2 0 112.8-2.8l.1.1a1.7 1.7 0 001.8.3H9a1.7 1.7 0 001-1.5V3a2 2 0 114 0v.1a1.7 1.7 0 001 1.5 1.7 1.7 0 001.8-.3l.1-.1a2 2 0 112.8 2.8l-.1.1a1.7 1.7 0 00-.3 1.8V9a1.7 1.7 0 001.5 1H21a2 2 0 110 4h-.1a1.7 1.7 0 00-1.5 1z',
    sair: 'M15 4h4a1 1 0 011 1v14a1 1 0 01-1 1h-4M10 17l-5-5 5-5M5 12h11',
    lua: 'M20 14.5A8 8 0 019.5 4 8 8 0 1020 14.5z',
    sol: 'M12 16a4 4 0 100-8 4 4 0 000 8zM12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4',
    menu: 'M4 7h16M4 12h16M4 17h16',
    recolher: 'M15 6l-6 6 6 6',
    usuario: 'M12 12a4 4 0 100-8 4 4 0 000 8zM4.5 20.5c1.2-4 4.2-5.8 7.5-5.8s6.3 1.8 7.5 5.8',
    cadeado: 'M5 10.5h14v10H5zM8 10.5V8a4 4 0 018 0v2.5',
    olho: 'M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12zM12 15a3 3 0 100-6 3 3 0 000 6z',
    atualizar: 'M20 11a8 8 0 10-2.3 5.7M20 4v7h-7',
    sino: 'M6 16.5V11a6 6 0 0112 0v5.5l1.5 2h-15zM10 20.5a2 2 0 004 0',
    banco: 'M4 7c0-1.7 3.6-3 8-3s8 1.3 8 3-3.6 3-8 3-8-1.3-8-3zM4 7v5c0 1.7 3.6 3 8 3s8-1.3 8-3V7M4 12v5c0 1.7 3.6 3 8 3s8-1.3 8-3v-5',
    coracao: 'M12 20.3S3.5 15.4 3.5 9.2A4.7 4.7 0 0112 6.6a4.7 4.7 0 018.5 2.6c0 6.2-8.5 11.1-8.5 11.1z',
    cafe: 'M4 9h13v6a5 5 0 01-5 5H9a5 5 0 01-5-5zM17 10.5h1.5a2.5 2.5 0 010 5H17M8 3v3M12.5 3v3',
    salvar: 'M6 3.5h12v17l-6-4.5-6 4.5z',
    copiar: 'M9 9h11v11H9zM15 9V4H4v11h5',
    esq: 'M15 5l-7 7 7 7',
    dir: 'M9 5l7 7-7 7',
    marketing: 'M4 10v4h3l9 5V5L7 10zM19 9.5a4 4 0 010 5M7 14l1.5 6H11l-1-5',
    pontos: 'M12 3l2.6 5.5 6 .8-4.4 4.2 1.1 6L12 16.6 6.7 19.5l1.1-6L3.4 9.3l6-.8z'
  };
  const ic = (k, s) => '<svg width="' + (s || 20) + '" height="' + (s || 20) + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="' + IC[k] + '"/></svg>';
  const L = window.ELEVA_LOGO;
  const logoParte = (k, h) => '<svg viewBox="0 0 ' + L[k].w + ' ' + L[k].h + '" height="' + h + '" fill="currentColor" aria-hidden="true" style="display:block;flex-shrink:0"><path fill-rule="evenodd" d="' + L[k].d + '"/></svg>';
  // logo na horizontal, igual à identidade: símbolo, "eleva" e "evolução imobiliária" ao lado
  const logoH = () => { const g = (k, x, y, h) => { const e = h / L[k].h; return '<path fill-rule="evenodd" transform="translate(' + x + ' ' + y + ') scale(' + e.toFixed(5) + ')" d="' + L[k].d + '"/>'; };
    return '<svg role="img" aria-label="Eleva Evolução Imobiliária" viewBox="0 0 1340 332" height="32" fill="currentColor" style="display:block;flex-shrink:0">' + g('symbol', 0, 0, 332) + g('word', 320, 63, 187) + g('tag', 1032, 128, 118) + '</svg>'; };
  // carregamento padrão do sistema: só o símbolo, acendendo e apagando
  const simboloCarregando = (h) => '<div class="pulsa" role="img" aria-label="Carregando" style="width:max-content;margin:8px auto;color:var(--ink)">' + logoParte('symbol', h) + '</div>';
  // ação que demora mais de meio segundo mostra o símbolo no meio da tela até terminar
  let ocupados = 0;
  const mostrarOcupado = () => {
    let el = document.getElementById('ocupado');
    if (!ocupados) { if (el) el.remove(); return; }
    if (el || document.querySelector('.carregando .pulsa')) return;
    el = document.createElement('div'); el.id = 'ocupado'; el.className = 'ocupado'; el.setAttribute('role', 'status'); el.innerHTML = simboloCarregando(56); document.body.appendChild(el);
  };
  const comEspera = (r) => {
    if (!r || typeof r.then !== 'function') return r;
    let contou = false, fim = false;
    const parar = () => { if (fim) return; fim = true; clearTimeout(t); clearTimeout(limite); if (contou) { ocupados--; mostrarOcupado(); } };
    const t = setTimeout(() => { contou = true; ocupados++; mostrarOcupado(); }, 500);
    const limite = setTimeout(parar, 45000);   // internet caiu: não deixa o símbolo preso na tela
    r.then(parar, parar);
    return r;
  };
  const logoV = () => '<div role="img" aria-label="Eleva Evolução Imobiliária" class="marca">' + logoParte('symbol', 70) + logoParte('word', 36) + logoParte('tag', 18) + '</div>';

  // ---------- tema ----------
  const lerTema = () => { try { return localStorage.getItem('eleva-tema') || 'light'; } catch (e) { return 'light'; } };
  const aplicarTema = (p) => { try { localStorage.setItem('eleva-tema', p); } catch (e) { /* sem armazenamento */ } const t = p === 'auto' ? (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light') : p; document.documentElement.setAttribute('data-theme', t); };
  const temaAtual = () => document.documentElement.getAttribute('data-theme') || 'light';

  // ---------- estado ----------
  const S = {
    sessao: null, eu: null, temGestor: true, perfis: [], etapas: [], clientes: [], compromissos: [], tarefas: [], registros: [], analises: [],
    notas: {}, sel: null, modal: null, menu: false, sino: false, modoCor: false, carregado: false,
    f: { busca: '', origem: '', etiqueta: '', corretor: '', per: '30d', anPer: 'todos', anSit: '', anCorretor: '', agCorretor: '' },
    reg: null, login: { erro: '', modo: 'entrar', esqueci: false, ver: false }, emitido: null, bloqueio: '', dist: null, nova: {}
  };
  const SIT = {
    enviado: ['Enviado para análise', '#E7E9EE', '#3A4252'], aguardando: ['Aguardando CCA ou agência', '#DCE9F7', '#17406F'],
    pendente: ['Pendente de documento', '#FBEBC8', '#6B4600'], scr: ['Aprova a prestação, mas tem SCR', '#FAD9C4', '#7A3510'],
    condicionado: ['Aprovado condicionado', '#D6EFEC', '#0F5A55'], aprovado: ['Aprovado', '#C9E8D5', '#0F5A31'],
    reprovado: ['Reprovado', '#F8E1DD', '#8A2A1F'], restricao: ['Restrição no CPF ou Receita', '#F8E1DD', '#8A2A1F'],
    outro: ['Avaliado em outro correspondente', '#E5DDF5', '#45307A'], forasistema: ['Sistema fora do ar', '#E8E2D8', '#4A463E'],
    formularios: ['Formulários, assinatura e conformidade', '#DDEFD3', '#2D5E17'], semretorno: ['Sem retorno', '#E8E2D8', '#4A463E'],
    credito: ['Pendência de crédito', '#FAD9C4', '#7A3510'], medioprazo: ['Médio prazo', '#E7E9EE', '#3A4252'], vendido: ['Vendido', '#C9E8D5', '#0F5A31']
  };
  const TAGC = { Quente: ['#FAD9C4', '#7A3510'], Frio: ['#DCE9F7', '#17406F'], Investidor: ['#E5DDF5', '#45307A'], 'Primeiro imóvel': ['#D6EFEC', '#0F5A55'], MCMV: ['#DDEFD3', '#2D5E17'], Urgente: ['#F8E1DD', '#8A2A1F'], 'Retornar à noite': ['#FBEBC8', '#6B4600'] };
  const tagCor = (t) => TAGC[t] || ['#E7E9EE', '#3A4252'];
  // cor só entra no HTML se for #RRGGBB (o banco também exige isso); qualquer outra coisa vira cinza
  const corOk = (c) => (/^#[0-9A-Fa-f]{6}$/.test(String(c || '')) ? c : '#8791A5');
  // situação desconhecida não derruba a tela: aparece como 'Enviado para análise'
  const sit = (k) => SIT[k] || SIT.enviado;
  const ORIGENS = ['BotConversa', 'Instagram', 'Tráfego pago', 'Indicação', 'Lista', 'Site', 'Placa', 'Outro'];
  const PAL = [['Cinza', '#8791A5'], ['Azul', '#4A86C5'], ['Verde-água', '#2FA39A'], ['Amarelo', '#D9A32B'], ['Verde-claro', '#6AAE3F'], ['Laranja', '#E27A3B'], ['Verde', '#1F8A52'], ['Vermelho', '#C0574B'], ['Roxo', '#7E5BC2'], ['Rosa', '#C2508A'], ['Azul-marinho', '#1F3A8A']];

  const celular = () => window.matchMedia('(max-width: 900px)').matches;
  const salvarRecolhido = () => { try { localStorage.setItem('eleva-menu-recolhido', S.recolhido ? '1' : '0'); } catch (e) { /* sem armazenamento */ } };
  try { S.recolhido = localStorage.getItem('eleva-menu-recolhido') === '1'; } catch (e) { S.recolhido = false; }
  const modoCorMem = () => { try { return localStorage.getItem('eleva-modo') === 'corretor'; } catch (e) { return false; } };
  S.modoCor = modoCorMem();
  const loteLer = () => { try { return JSON.parse(localStorage.getItem('eleva-lote') || 'null'); } catch (e) { return null; } };
  const loteGravar = (l) => {
    S.lote = l; try { if (l) localStorage.setItem('eleva-lote', JSON.stringify(l)); else localStorage.removeItem('eleva-lote'); } catch (e) { /* sem armazenamento */ }
    // Cópia no banco de dados: o lote continua lá depois de sair e vale em qualquer aparelho.
    if (!S.sessao) return;
    const id = S.sessao.user.id;
    try {
        const req = l ? sb.from('lote_pendente').upsert({ dono: id, total: l.total, enviados: l.enviados, texto: l.texto || '', atualizado_em: new Date().toISOString() }) : sb.from('lote_pendente').delete().eq('dono', id);
    Promise.resolve(req).then(() => {}, () => {});
    } catch (e) { /* sem banco: fica só no navegador */ }
  };
  const loteLimparLocal = () => { S.lote = null; S.nova.lista = ''; try { localStorage.removeItem('eleva-lote'); } catch (e) { /* sem armazenamento */ } };
  const pareceBinario = (t) => { const amostra = String(t || '').slice(0, 4000); if (!amostra) return false; const ruins = (amostra.match(/[\u0000-\u0008\u000E-\u001F\uFFFD]/g) || []).length; return ruins > amostra.length * 0.02; };
  let loteSalvaTimer = null; let intelTimer = null;
  const redesenharIntel = () => { const d = document.getElementById('d-intel'); if (d) d.innerHTML = intelHtml(); };
  const loteRascunho = () => {
    clearTimeout(loteSalvaTimer);
    loteSalvaTimer = setTimeout(() => {
      const t = S.nova.lista || ''; const n = lerLista(t).length; const env = S.lote && S.lote.texto ? S.lote.enviados : 0;
      if (n) { if (!S.lote || S.lote.texto !== t) loteGravar({ total: env + n, enviados: env, texto: t }); }
      else if (S.lote && S.lote.texto) loteGravar(S.lote.enviados ? { total: S.lote.enviados, enviados: S.lote.enviados, texto: '' } : null);
      if (rota() === 'distribuir') render();
    }, 1500);
  };
  S.lote = loteLer(); if (S.lote && S.lote.texto) S.nova.lista = S.lote.texto;
  if (S.lote && S.lote.texto && pareceBinario(S.lote.texto)) { S.lote = null; S.nova.lista = ''; try { localStorage.removeItem('eleva-lote'); } catch (e) { /* sem armazenamento */ } }
  const ehGestorReal = () => !!(S.eu && S.eu.papel === 'gestor');
  const ehGestor = () => ehGestorReal() && !S.modoCor;
  // equipe de marketing (filmmaker, gestor de tráfego): só vê a aba Marketing. O banco também barra o resto.
  const ehSocial = () => !!(S.eu && S.eu.papel === 'marketing');
  const ehMestre = () => !!(S.eu && S.eu.mestre);
  const podeModoCor = () => ehGestorReal() && !!(S.eu.mestre || (S.eu.permissoes || []).indexOf('corretor') >= 0);
  const pode = (k) => ehGestor() && !!(S.eu.mestre || (S.eu.permissoes || []).indexOf(k) >= 0);
  const PODERES = [['painel', 'Painel da equipe', 'Vê os números e a tabela da equipe na tela principal'], ['clientes', 'Clientes de todos', 'Vê e mexe nos clientes de todos os corretores, passa para outro, exclui'], ['distribuir', 'Distribuir contatos', 'Carrega listas e distribui pela roleta ou manualmente'], ['analises', 'Análises de todos', 'Vê as análises de crédito da equipe inteira'], ['agenda', 'Agenda da equipe', 'Vê a agenda de todos e cria compromissos gerais'], ['etapas', 'Etapas do funil', 'Cria, muda e apaga etapas'], ['pontos', 'Pontuação', 'Aprova comunicações e dá ou retira pontos do ranking'], ['acessos', 'Acessos dos corretores', 'Cria acessos, gera senha, bloqueia e exclui corretores'], ['integracao', 'Integração BotConversa', 'Vê a chave e os dados da integração'], ['corretor', 'Modo corretor', 'Pode alternar para a visão de corretor e atender os próprios clientes'], ['marketing', 'Marketing', 'Vê a aba Marketing: Instagram, gravação da semana e datas']];
  const TPT = { visita_agendada: ['Agendou visita', 3], visita_realizada: ['Realizou visita', 5], analise: ['Enviou análise de crédito', 2], documentos: ['Completou a documentação', 3], venda: ['Fechou venda', 10], outro: ['Outra ação', 1], ajuste: ['Ajuste do gestor', 0] };
  const ACOES_PT = Object.keys(TPT).filter((k) => k !== 'ajuste');
  const ptsDe = (k) => (S.ptVal && S.ptVal[k] != null ? S.ptVal[k] : TPT[k][1]);
  const atendeContatos = (p) => p.papel === 'corretor' || p.papel === 'gestor';
  const etapasOrd = () => S.etapas.slice().sort((a, b) => a.ordem - b.ordem || a.id - b.id);
  const etapa = (id) => S.etapas.find((e) => e.id === id) || null;
  const etapaTipo = (t) => etapasOrd().find((e) => e.tipo === t) || null;
  const aberto = (c) => { const e = etapa(c.etapa_id); return !e || (e.tipo !== 'concluido' && e.tipo !== 'encerrado'); };
  const perfil = (id) => S.perfis.find((p) => p.id === id) || null;
  const nomeDe = (id) => { const p = perfil(id); return p ? p.nome.split(' ')[0] : '—'; };
  const corretores = () => S.perfis.filter((p) => p.ativo && atendeContatos(p));

  // ---------- avisos rápidos ----------
  let toastT = null;
  const toast = (m, erro) => {
    let el = document.querySelector('.toast');
    if (!el) { el = document.createElement('div'); el.setAttribute('role', 'status'); document.body.appendChild(el); }
    el.className = 'toast' + (erro ? ' erro' : ''); el.textContent = m;
    clearTimeout(toastT); toastT = setTimeout(() => el.remove(), erro ? 6000 : 3000);
  };
  const ok = (r) => { if (r && r.error) throw r.error; return r ? r.data : null; };

  // ---------- dados ----------
  async function carregarTudo() {
    if (ehSocial()) {
      const eu = ok(await sb.from('perfis').select('*').eq('id', S.sessao.user.id).maybeSingle());
      if (eu) S.eu = eu;
      if (ehSocial()) { S.perfis = [S.eu]; S.etapas = []; S.clientes = []; S.compromissos = []; S.tarefas = []; S.registros = []; S.analises = []; S.pontos = []; S.banco = []; await carregarMkt(); S.carregado = true; return; }
    }
    const desde = addDias(hoje(), -120);
    const resto = Promise.all([
      (async () => { try { const rm = await sb.from('notas').select('cliente_id,texto,criado_em').eq('auto', true).like('texto', 'Etapa:%').gte('criado_em', addDias(hoje(), -200)).order('criado_em', { ascending: false }).limit(8000); S.movs = rm.error ? [] : (rm.data || []); } catch (e) { S.movs = []; } })(),
      (async () => { try { const rc = await sb.from('config_eleva').select('*').eq('id', 1).maybeSingle(); S.cfg = (rc && rc.data) || { meta_docs_semana: 12, meta_visitas_semana: 4 }; } catch (e) { S.cfg = { meta_docs_semana: 12, meta_visitas_semana: 4 }; } })(),
      (async () => { try { const ev = await sb.from('analises_envio').select('*').eq('id', 1).maybeSingle(); S.envioAn = ev && ev.data ? ev.data.ultimo_envio : null; S.envioNuvem = !!(ev && ev.data && ev.data.nuvem_em); } catch (e) { S.envioAn = null; } })(),
      (async () => { try { const rp = await sb.from('pontos').select('*').gte('criado_em', desde).order('criado_em', { ascending: false }).limit(3000); S.pontos = rp.error ? [] : (rp.data || []); } catch (e) { S.pontos = []; } })(),
      (async () => { try { const rt = await sb.from('mensagens_padrao').select('id,texto'); S.msgs = {}; if (!rt.error) (rt.data || []).forEach((x) => { S.msgs[x.id] = x.texto; }); } catch (e) { S.msgs = {}; } })(),
      (async () => { try { const rv = await sb.from('pontos_valores').select('id,pontos'); S.ptVal = {}; if (!rv.error) (rv.data || []).forEach((x) => { S.ptVal[x.id] = x.pontos; }); } catch (e) { S.ptVal = {}; } })(),
      carregarMkt(), carregarBanco(), carregarTentativas(), carregarCurtidas(), carregarRanking(),
      (async () => {
        try {
          const rl = await sb.from('lote_pendente').select('*').eq('dono', S.sessao.user.id).maybeSingle();
          if (!rl.error && rl.data && pareceBinario(rl.data.texto)) { loteGravar(null); S.nova.lista = ''; toast('A lista anterior estava com caracteres ilegíveis e foi limpa. Carregue a planilha de novo.', true); }
          else if (!rl.error && rl.data) { const primeira = !S.carregado || !S.lote; S.lote = { total: rl.data.total, enviados: rl.data.enviados, texto: rl.data.texto || '' }; if (primeira) S.nova.lista = S.lote.texto; try { localStorage.setItem('eleva-lote', JSON.stringify(S.lote)); } catch (e) { /* sem armazenamento */ } }
        } catch (e) { /* tabela ainda não criada: segue só com o navegador */ }
      })()
    ]);
    // solta os contatos programados sem segurar a abertura; se saiu algum, atualiza a tela
    Promise.resolve(sb.rpc('liberar_fila')).then((r) => { if (r && r.data > 0) agendarRecarga(); }, () => {});
    if (pode('distribuir') && rota() === 'distribuir') carregarFila().then(() => { if (rota() === 'distribuir' && !S.modal && !document.activeElement.matches('input,textarea,select')) render(); });
    const [pf, et, cl, co, ta, re, an] = await Promise.all([
      sb.from('perfis').select('*').order('nome'),
      sb.from('etapas').select('*'),
      sb.from('clientes').select('*').order('criado_em', { ascending: false }).limit(5000),
      sb.from('compromissos').select('*').gte('quando', desde).order('quando').limit(3000),
      sb.from('tarefas').select('*').or('feito.eq.false,dia.gte.' + addDias(hoje(), -14)).order('dia').limit(2000),
      sb.from('registros').select('*').gte('dia', desde).limit(5000),
      sb.from('analises').select('*').order('enviado_em', { ascending: false }).limit(3000)
    ]);
    // o servidor entrega no máximo mil por vez: se vier cheio, busca o resto
    if (cl.data && cl.data.length === 1000) {
      for (let v = 1; v < 10; v++) { const m = ok(await sb.from('clientes').select('*').order('criado_em', { ascending: false }).range(v * 1000, v * 1000 + 999)) || []; cl.data.push(...m); if (m.length < 1000) break; }
      const vi = new Set(); cl.data = cl.data.filter((c) => !vi.has(c.id) && vi.add(c.id));
    }
    S.perfis = ok(pf) || []; S.etapas = ok(et) || []; S.clientes = ok(cl) || []; S.compromissos = ok(co) || [];
    S.tarefas = ok(ta) || []; S.registros = ok(re) || []; S.analises = ok(an) || [];
    const eu = S.perfis.find((p) => p.id === S.sessao.user.id);
    if (eu) S.eu = eu;
    await resto;
    S.carregado = true;
  }
  // Quantas mensagens de tentativa cada cliente já recebeu (vem do histórico, em páginas de mil)
  // e todo contato feito pelo sistema (mensagem ou ligação), que alimenta o "Contatos feitos" do painel.
  async function notasDe(inicio) {
    const todas = []; let ult = 0;
    for (let pg = 0; pg < 30; pg++) {
      const l = ok(await sb.from('notas').select('id,cliente_id,autor_id,texto,criado_em').eq('auto', true).like('texto', inicio + '%').gt('id', ult).order('id').limit(1000)) || [];
      todas.push(...l); if (l.length < 1000) break; ult = l[l.length - 1].id;
    }
    return todas.filter((x) => String(x.texto || '').startsWith(inicio));
  }
  const contatoDe = (x) => ({ dia: isoDe(new Date(x.criado_em)), uid: x.autor_id, canal: /^Tentativa por liga/.test(x.texto) ? 'ligacoes' : 'whatsapp' });
  async function carregarTentativas() {
    try {
      const [tent, msgs] = await Promise.all([notasDe('Tentativa por '), notasDe('Mensagem enviada')]); const t = {};
      tent.forEach((x) => { if (!/^Tentativa por WhatsApp/.test(x.texto)) return; const y = t[x.cliente_id] = t[x.cliente_id] || { n: 0, em: '' }; y.n++; y.em = x.criado_em; });
      S.tent = t; S.contatos = tent.concat(msgs).map(contatoDe);
    } catch (e) { S.tent = S.tent || {}; S.contatos = S.contatos || []; }
  }
  async function carregarRanking() {
    const iv = intervalo(ehGestor() ? S.f.per : 'mes');
    try { const r = await sb.rpc('ranking_equipe', { p_ini: iv[0], p_fim: iv[1] }); if (r.error) throw r.error; S.ranking = (r.data || []).map((x) => ({ p: { nome: x.nome, foto: x.foto }, nome: x.nome, pts: x.pts, id: x.id })); }
    catch (e) { S.ranking = null; }
    if (rota() === 'pontos') await carregarTabela();
  }
  // ---------- classificação (aba Pontuação), no estilo tabela de campeonato ----------
  const PER_TAB = [['mes', 'Este mês'], ['ano', 'Este ano'], ['total', 'Desde o início']];
  async function carregarTabela() {
    const per = S.tabPer || 'mes'; const h = hoje();
    const ini = per === 'total' ? '2020-01-01' : per === 'ano' ? h.slice(0, 4) + '-01-01' : h.slice(0, 8) + '01';
    try { const l = ok(await sb.rpc('ranking_equipe', { p_ini: ini, p_fim: h })) || []; if ((S.tabPer || 'mes') === per) S.tab = l; }
    catch (e) { S.tab = S.tab || []; toast(msgErro(e), true); }
  }
  // Mesma pontuação = mesma posição e mesma zona. Quem tem zero não entra nos primeiros.
  function classificar(l) {
    const t = l.map((x) => ({ id: x.id, nome: x.nome, foto: x.foto, pts: +x.pts || 0 })).sort((a, b) => b.pts - a.pts || String(a.nome).localeCompare(String(b.nome), 'pt-BR'));
    const n = t.length; const cai = n < 4 ? 0 : n < 8 ? 1 : n < 12 ? 2 : 3;
    const corte = cai ? t[n - cai].pts : null; const alguem = t.some((x) => x.pts !== 0);
    t.forEach((x) => {
      x.pos = t.findIndex((y) => y.pts === x.pts) + 1;
      x.zona = !alguem ? 'meio' : x.pos <= 3 && x.pts > 0 ? 'topo' : cai && x.pts <= corte ? 'baixo' : 'meio';
    });
    return t;
  }
  function tabelaPontos() {
    const cab = '<div class="linha" style="padding:12px 16px;border-bottom:1px solid var(--line);gap:10px;flex-wrap:wrap"><h2 class="cresce">Classificação</h2>' + selectPeriodo('f-tab', S.tabPer || 'mes', PER_TAB, 'tabPer') + '</div>';
    if (!S.tab) return '<div class="cartao">' + cab + '<div class="pad">' + simboloCarregando(40) + '</div></div>';
    const t = classificar(S.tab); const lider = t.length ? t[0].pts : 0;
    const ZONAS = [['topo', 'Primeiros colocados'], ['meio', 'Zona intermediária'], ['baixo', 'Zona de rebaixamento']];
    const alguem = t.some((x) => x.pts !== 0);
    const linha = (x) => '<tr class="z-' + x.zona + (x.id === S.eu.id ? ' eu-linha' : '') + '"><td class="pos">' + x.pos + 'º</td><th scope="row"><span class="linha" style="gap:10px;flex-wrap:nowrap">' + avatar(x, 32) + '<span>' + esc(x.nome) + (x.id === S.eu.id ? ' <span class="small muted">(você)</span>' : '') + '</span></span></th><td class="num muted">' + (x.pts === lider ? '—' : '−' + (lider - x.pts)) + '</td><td class="num pts">' + x.pts + '</td></tr>';
    return '<div class="cartao">' + cab + (t.length ? '<div class="tab-wrap"><table class="t classif"><thead><tr><th scope="col">Pos.</th><th scope="col">Corretor</th><th scope="col" class="num">Para o líder</th><th scope="col" class="num">Pontos</th></tr></thead><tbody>' +
      (alguem ? ZONAS.map((z) => { const g = t.filter((x) => x.zona === z[0]); return g.length ? '<tr class="zona z-' + z[0] + '"><th colspan="4" scope="colgroup">' + z[1] + '</th></tr>' + g.map(linha).join('') : ''; }).join('') : t.map(linha).join('')) + '</tbody></table></div>' +
      '<div class="small muted" style="padding:10px 16px">' + (alguem ? 'Contam só os pontos aprovados pelo gestor. Quem empata fica na mesma posição.' : 'Ninguém pontuou neste período ainda. As zonas aparecem com os primeiros pontos.') + '</div>'
      : '<div class="vazio">Sem corretores ainda.</div>') + '</div>';
  }
  async function recarregar(silencioso) {
    try { await carregarTudo(); if (silencioso) renderLeve(); else render(); if (!silencioso) toast('Dados atualizados.'); } catch (e) { if (!silencioso) toast(msgErro(e), true); }
  }
  async function iniciarSessao(sessao) {
    S.sessao = sessao;
    if (!sessao) { try { ligarTempoReal(); } catch (e) { /* nada */ } S.eu = null; S.carregado = false; try { const r = await sb.rpc('tem_gestor'); S.temGestor = r.error ? true : !!r.data; } catch (e) { S.temGestor = true; } render(); return; }
    try {
      const r = await sb.from('perfis').select('*').eq('id', sessao.user.id).maybeSingle();
      const eu = ok(r);
      if (!eu || !eu.ativo) { await sb.auth.signOut(); S.login.erro = 'Este acesso está bloqueado ou não existe. Fale com o gestor.'; S.sessao = null; render(); return; }
      S.eu = eu;
      if (!podeModoCor()) S.modoCor = false;
      sb.rpc('registrar_acesso').then(() => {}, () => {});
      if (!eu.trocar_senha) { await carregarTudo(); ligarTempoReal(); setTimeout(retomarEnvio, 0); }
      if (!location.hash || location.hash === '#/') location.hash = ehSocial() ? '#/marketing' : ehGestor() ? '#/painel' : '#/inicio';
      render();
    } catch (e) { app.innerHTML = '<div class="carregando">' + esc(msgErro(e)) + '</div>'; }
  }

  // ---------- render com foco preservado ----------
  // A tela tem duas partes: a página e o que abre por cima (painel do cliente, janelas).
  // No redesenho leve, se a página não mudou, só a parte de cima é trocada: abre na hora e nada pula.
  const CAMADAS = '<!--camadas-->'; const LEVE = {}; let paginaHtml = '', paginaRota = '';
  const renderLeve = () => render(LEVE);
  function guardarRolagem() {
    const r = []; const g = (el, chave) => { if (el && (el.scrollLeft || el.scrollTop)) r.push([chave, el.scrollLeft, el.scrollTop]); };
    if (paginaRota === rota()) { g(document.getElementById('kanban'), '#kanban'); app.querySelectorAll('.conteudo .tab-wrap').forEach((el, i) => g(el, i)); }
    g(app.querySelector('.lateral nav'), '.lateral nav');
    ['.painel', '.janela'].forEach((c) => { const el = app.querySelector(c); if (el) g(el, c + '[data-rol="' + (el.dataset.rol || '') + '"]'); });
    return r;
  }
  function voltarRolagem(r) { r.forEach((x) => { const el = typeof x[0] === 'number' ? app.querySelectorAll('.conteudo .tab-wrap')[x[0]] : app.querySelector(x[0]); if (el) { el.scrollLeft = x[1]; el.scrollTop = x[2]; } }); }
  // cada janela só volta para a rolagem dela mesma
  function marcarJanelas() {
    const pn = app.querySelector('.painel'); if (pn) pn.dataset.rol = 'c' + S.sel;
    const jn = app.querySelector('.janela'); if (jn) jn.dataset.rol = String(jn.getAttribute('aria-label') || '').replace(/[^\wÀ-ÿ ]/g, '');
    app.querySelectorAll('.card.sel').forEach((c) => c.classList.remove('sel'));
    const cd = S.sel && app.querySelector('.card[data-cid="' + (+S.sel) + '"]'); if (cd) cd.classList.add('sel');
  }
  // no telefone, tabela larga vira ficha: cada célula leva o nome da coluna
  function fichas() {
    app.querySelectorAll('table.t:not(.classif)').forEach((t) => {
      const cab = Array.from(t.querySelectorAll('thead th')).map((x) => x.textContent.trim()); if (cab.length < 4) return;
      t.classList.add('ficha');
      t.querySelectorAll('tbody tr').forEach((l) => { if (l.children.length === cab.length) Array.from(l.children).forEach((c, i) => { c.dataset.l = cab[i]; }); });
    });
  }
  function render(modo) {
    try { document.body.classList.toggle('menu-travado', !!(S.menu && celular())); } catch (e) { /* nada */ }
    const at = document.activeElement; const fid = at && at.id; let s0 = null, s1 = null;
    try { if (fid && at.selectionStart != null) { s0 = at.selectionStart; s1 = at.selectionEnd; } } catch (e) { /* sem seleção */ }
    const y = window.scrollY;
    const nova = tela(); if (nova === TELA_CARREGANDO && app.querySelector('.pulsa')) return;   // já está na tela: não reinicia a animação
    const k = nova.indexOf(CAMADAS); const pagina = k < 0 ? nova : nova.slice(0, k); const cima = k < 0 ? '' : nova.slice(k + CAMADAS.length);
    const rol = guardarRolagem(); const lugar = document.getElementById('camadas');
    // no Café, a página só é refeita se algo mudou (senão as fotos piscam)
    if ((modo === LEVE || rota() === 'cafe') && k >= 0 && lugar && pagina === paginaHtml) { if (lugar.innerHTML || cima) lugar.innerHTML = cima; }
    else { app.innerHTML = pagina + '<div id="camadas">' + cima + '</div>'; paginaHtml = pagina; paginaRota = rota(); ligarArrasteToque(); if (window.innerWidth <= 700) fichas(); }
    marcarJanelas(); voltarRolagem(rol);
    if (fid) { const el = document.getElementById(fid); if (el && el !== document.activeElement) { el.focus({ preventScroll: true }); try { if (s0 != null) el.setSelectionRange(s0, s1); } catch (e) { /* tipo sem seleção */ } } }
    if (window.scrollY !== y) window.scrollTo(0, y);
    if (S.recorte) desenharRecorte();
  }
  const rota = () => (location.hash.replace(/^#\/?/, '').split('?')[0] || '');

  function tela() {
    if (!S.sessao) return S.temGestor ? telaLogin() : telaPrimeiro();
    if (!S.eu) return TELA_CARREGANDO;
    if (S.eu.trocar_senha) return telaTrocarSenha();
    if (!S.carregado) return TELA_CARREGANDO;
    const r = rota();
    if (ehSocial()) return r === 'config' ? casca('config', pgConfig()) : casca('marketing', pgMarketing());
    const PG = { banco: pgBanco, inicio: pgInicio, funil: pgFunil, tarefas: pgTarefas, agenda: pgAgenda, analises: pgAnalises, pontos: pgPontos, cafe: pgCafe, config: pgConfig };
    if (pode('painel')) PG.painel = pgPainel;
    if (pode('distribuir')) PG.distribuir = pgDistribuir;
    if (pode('acessos') || (ehGestor() && ehMestre())) PG.equipe = pgEquipe;
    if (pode('marketing')) PG.marketing = pgMarketing;
    const casa = PG.painel ? 'painel' : 'inicio';
    const rr = r in PG ? r : casa;
    return casca(rr, PG[rr]());
  }

  // ---------- login ----------
  const marcaDagua = () => { const v = '<path fill-rule="evenodd" d="' + L.symbol.d + '"/>'; return '<svg class="dagua d1" viewBox="0 0 ' + L.symbol.w + ' ' + L.symbol.h + '" fill="currentColor" aria-hidden="true">' + v + '</svg><svg class="dagua d2" viewBox="0 0 ' + L.symbol.w + ' ' + L.symbol.h + '" fill="currentColor" aria-hidden="true">' + v + '</svg>'; };
  const fundoLogin = () => '<svg class="fundo" viewBox="0 0 ' + L.symbol.w + ' ' + L.symbol.h + '" height="460" fill="currentColor" aria-hidden="true" style="left:-200px;top:-40px"><path fill-rule="evenodd" d="' + L.symbol.d + '"/></svg><svg class="fundo" viewBox="0 0 ' + L.symbol.w + ' ' + L.symbol.h + '" height="320" fill="currentColor" aria-hidden="true" style="right:-160px;bottom:-140px"><path fill-rule="evenodd" d="' + L.symbol.d + '"/></svg>';
  const botaoTema = () => '<button type="button" class="icone-btn" data-a="tema" aria-label="Alternar entre modo claro e modo escuro" title="Modo claro ou escuro">' + ic(temaAtual() === 'dark' ? 'sol' : 'lua') + '</button>';
  function telaLogin() {
    const l = S.login;
    return '<div class="login">' + fundoLogin() + '<div style="position:absolute;top:12px;right:12px">' + botaoTema() + '</div>' +
      '<form class="caixa" data-sub="entrar" autocomplete="on">' + logoV() +
      '<div class="tit"><h1>Acesso do corretor</h1><div class="muted">Entre com o usuário e a senha que você recebeu do gestor.</div></div>' +
      (l.erro ? '<div class="aviso erro" role="alert">' + esc(l.erro) + '</div>' : '') +
      '<label class="campo" for="usuario">Usuário<span class="cx-in">' + ic('usuario', 22) + '<input id="usuario" name="username" autocomplete="username" autocapitalize="none" spellcheck="false" placeholder="Ex.: matheus.esdras" value="' + esc(usuarioSalvo()) + '" required></span></label>' +
      '<label class="campo" for="senha">Senha<span class="cx-in">' + ic('cadeado', 22) + '<input id="senha" name="password" type="' + (l.ver ? 'text' : 'password') + '" autocomplete="current-password" autocapitalize="none" autocorrect="off" spellcheck="false" placeholder="Sua senha" required><button type="button" class="olho" data-a="verSenha" aria-label="' + (l.ver ? 'Ocultar senha' : 'Mostrar senha') + '">' + ic('olho', 22) + '</button></span></label>' +
      '<label class="manter"><input type="checkbox" id="manter"' + (manterOn() ? ' checked' : '') + '> Manter conectado neste aparelho</label>' +
      '<button type="submit" class="btn pri" id="btn-entrar">Entrar</button>' +
      '<button type="button" class="btn lnk" data-a="esqueci">Esqueci minha senha</button>' +
      (l.esqueci ? '<div class="aviso info" role="status">Fale com o gestor da Eleva. Ele gera uma senha nova e envia para você.</div>' : '') +
      '<div class="small muted" style="text-align:center;border-top:1px solid var(--line);padding-top:14px">Uso interno da equipe Eleva. O usuário e a senha são criados pelo gestor, são pessoais e não devem ser compartilhados.</div>' +
      '</form></div>';
  }
  function telaPrimeiro() {
    const l = S.login;
    return '<div class="login">' + fundoLogin() + '<form class="caixa" data-sub="primeiro">' + logoV() +
      '<div class="tit"><h1>Primeiro acesso</h1><div class="muted">Crie a conta do gestor. Esta tela só aparece uma vez. Depois, é o gestor quem cria o acesso de cada corretor.</div></div>' +
      (l.erro ? '<div class="aviso erro" role="alert">' + esc(l.erro) + '</div>' : '') +
      '<label class="campo">Seu nome completo<input class="inp" id="p-nome" required placeholder="Ex.: Kelljon Barbosa"></label>' +
      '<label class="campo">Usuário<input class="inp mono" id="p-usuario" required autocapitalize="none" spellcheck="false" placeholder="Ex.: kelljon"></label>' +
      '<label class="campo">Senha (mínimo 10, com letras e números)<input class="inp" id="p-senha" type="password" autocomplete="new-password" required minlength="10"></label>' +
      '<label class="campo">Repita a senha<input class="inp" id="p-senha2" type="password" autocomplete="new-password" required minlength="10"></label>' +
      '<button type="submit" class="btn pri">Criar conta do gestor</button></form></div>';
  }
  function telaTrocarSenha() {
    return '<div class="login">' + fundoLogin() + '<form class="caixa" data-sub="trocarSenha">' + logoV() +
      '<div class="tit"><h1>Crie a sua senha</h1><div class="muted">Olá, ' + esc(S.eu.nome.split(' ')[0]) + '! Você entrou com uma senha provisória. Agora crie uma senha só sua.</div></div>' +
      (S.login.erro ? '<div class="aviso erro" role="alert">' + esc(S.login.erro) + '</div>' : '') +
      campoUsuarioFixo() + '<label class="campo">Nova senha (mínimo 10, com letras e números)<input class="inp" id="n-senha" type="password" autocomplete="new-password" required minlength="10"></label>' +
      '<label class="campo">Repita a nova senha<input class="inp" id="n-senha2" type="password" autocomplete="new-password" required minlength="10"></label>' +
      '<button type="submit" class="btn pri">Salvar e entrar</button><button type="button" class="btn lnk" data-a="sair">Sair</button></form></div>';
  }

  // ---------- sininho de notificações ----------
  // Montadas a partir dos dados do sistema (atualizam sozinhas junto com a tela).
  function avisosSino() {
    const h = hoje(); const g = ehGestor(); const L = [];
    const meus = (c) => g || c.corretor_id === S.eu.id;
    const abertos = S.clientes.filter((c) => aberto(c) && meus(c));
    const novo = etapaTipo('novo');
    const novos = abertos.filter((c) => novo && c.etapa_id === novo.id).length;
    const atras = abertos.filter((c) => c.retorno_em && c.retorno_em < h).length;
    const retHoje = abertos.filter((c) => c.retorno_em === h).length;
    const parados = abertos.filter((c) => diasDesde(c.etapa_desde) >= 3).length;
    const comp = S.compromissos.filter((c) => (g || c.geral || c.corretor_id === S.eu.id) && !c.feito && isoDe(new Date(c.quando)) === h).length;
    const pend = S.analises.filter((a) => (g || a.corretor_id === S.eu.id) && (a.situacao === 'pendente' || a.situacao === 'scr'));
    const pl = (n, u, m) => n + ' ' + (n === 1 ? u : m);
    if (atras) L.push(['#D93A2B', pl(atras, 'retorno atrasado', 'retornos atrasados'), '#/tarefas']);
    if (novos) L.push(['#4A86C5', pl(novos, 'contato novo sem mensagem', 'contatos novos sem mensagem'), '#/funil']);
    if (retHoje) L.push(['#D9A32B', pl(retHoje, 'retorno marcado para hoje', 'retornos marcados para hoje'), '#/tarefas']);
    if (comp) L.push(['#2FA39A', pl(comp, 'compromisso hoje na agenda', 'compromissos hoje na agenda'), '#/agenda']);
    if (parados) L.push(['#E27A3B', pl(parados, 'cliente parado há 3 dias ou mais', 'clientes parados há 3 dias ou mais'), '#/funil']);
    pend.forEach((a) => L.push(['#D9A32B', a.cliente_nome + ': ' + sit(a.situacao)[0].toLowerCase(), '#/analises']));
    if (pode('pontos') && pendPontos()) L.unshift(['#C9A227', pl(pendPontos(), 'comunicação aguardando sua aprovação', 'comunicações aguardando sua aprovação'), '#/pontos']);
    return L;
  }
  function pendPontos() { return (S.pontos || []).filter((x) => x.status === 'pendente' && x.corretor_id !== S.eu.id).length; }
  function sinoHtml() {
    const L = avisosSino();
    return '<div class="sino-wrap"><button type="button" class="icone-btn" data-a="sino" aria-label="Notificações' + (L.length ? ' (' + L.length + ')' : '') + '" aria-expanded="' + (S.sino ? 'true' : 'false') + '" title="Notificações">' + ic('sino') + (L.length ? '<span class="sino-qtd">' + (L.length > 9 ? '9+' : L.length) + '</span>' : '') + '</button>' +
      (S.sino ? '<div class="sino-painel" role="region" aria-label="Notificações"><div class="sino-tit">Notificações</div>' +
        (L.length ? L.map((n) => '<a class="sino-item" href="' + n[2] + '" data-a="fecharSino"><span class="sino-bola" style="background:' + n[0] + '"></span><span>' + esc(n[1]) + '</span></a>').join('') : '<div class="sino-vazio">Tudo em dia. Nenhum aviso agora.</div>') + '</div>' : '') + '</div>';
  }

  // ---------- casca ----------
  function casca(atual, corpo) {
    const atrasados = S.clientes.filter((c) => aberto(c) && c.retorno_em && c.retorno_em < hoje() && (ehGestor() ? true : c.corretor_id === S.eu.id)).length;
    const nav = ehSocial() ? [['marketing', 'Marketing', 'marketing'], ['config', 'Configurações', 'config']] : ehGestor()
      ? [pode('painel') ? ['painel', 'Painel', 'painel'] : ['inicio', 'Início', 'inicio'], ['cafe', 'Café com Evolução', 'cafe'], ['funil', 'Funil de clientes', 'funil']].concat(pode('distribuir') ? [['distribuir', 'Distribuir contatos', 'distribuir']] : [], [['analises', 'Análises de crédito', 'analise'], ['agenda', pode('agenda') ? 'Agenda da equipe' : 'Agenda', 'agenda'], ['tarefas', 'Minhas tarefas', 'tarefas'], ['banco', 'Banco de leads', 'banco'], ['pontos', 'Pontuação', 'pontos']], pode('marketing') ? [['marketing', 'Marketing', 'marketing']] : [], (pode('acessos') || ehMestre()) ? [['equipe', 'Acessos da equipe', 'equipe']] : [], [['config', 'Configurações', 'config']])
      : [['inicio', 'Início', 'inicio'], ['cafe', 'Café com Evolução', 'cafe'], ['tarefas', 'Tarefas do dia', 'tarefas'], ['funil', 'Funil de clientes', 'funil'], ['agenda', 'Agenda', 'agenda'], ['analises', 'Análises de crédito', 'analise'], ['banco', 'Banco de leads', 'banco'], ['pontos', 'Pontuação', 'pontos'], ['config', 'Configurações', 'config']];
    const TIT = { marketing: 'Marketing', cafe: 'Café com Evolução', banco: 'Banco de leads', pontos: 'Pontuação', painel: 'Painel', funil: 'Funil de clientes', distribuir: 'Distribuir contatos', analises: 'Análises de crédito', agenda: ehGestor() ? 'Agenda da equipe' : 'Agenda', tarefas: ehGestor() ? 'Minhas tarefas' : 'Tarefas do dia', equipe: 'Acessos da equipe', config: 'Configurações', inicio: 'Início' };
    return '<div class="app' + (S.menu ? ' menu-aberto' : '') + (S.recolhido ? ' recolhido' : '') + '">' + '<div class="veu-menu" data-a="esconderMenu" aria-hidden="true"></div>' +
      '<aside class="lateral" id="menu-lateral"><div class="topo">' + logoH() + '<button type="button" class="icone-btn" data-a="esconderMenu" aria-label="Esconder o menu" title="Esconder o menu" style="margin-left:auto">' + ic('recolher') + '</button></div><nav aria-label="Menu principal">' +
      nav.map((n) => '<a href="#/' + n[0] + '" class="' + (n[0] === atual ? 'ativo' : '') + '"' + (n[0] === atual ? ' aria-current="page"' : '') + ' data-a="fecharMenu">' + ic(n[2]) + n[1] + (n[0] === 'banco' && (S.banco || []).length ? '<span class="qtd" style="background:var(--accent)">' + ((S.banco[0].total || S.banco.length) > 99 ? '99+' : (S.banco[0].total || S.banco.length)) + '</span>' : '') + (n[0] === 'pontos' && pode('pontos') && pendPontos() ? '<span class="qtd">' + pendPontos() + '</span>' : '') + (n[0] === 'cafe' && cafeNovas() ? '<span class="qtd" style="background:var(--accent);color:var(--onAccent)" title="Publicações novas">' + cafeNovas() + '</span>' : '') + (n[0] === 'tarefas' && atrasados && !ehGestor() ? '<span class="qtd">' + atrasados + '</span>' : '') + '</a>').join('') +
      '</nav>' + (podeModoCor() ? '<div class="so-cel" style="padding:0 12px 12px"><button type="button" class="btn" style="width:100%" data-a="modo">' + (S.modoCor ? 'Voltar ao modo gestor' : 'Modo corretor') + '</button></div>' : '') + '<div class="eu">' + avatar(S.eu, 38) + '<div style="flex:1;min-width:0"><div style="font-size:14px;font-weight:650;display:flex;align-items:center;min-width:0"><span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">' + esc(S.eu.nome) + '</span>' + selo() + '</div><div class="small muted">' + (ehMestre() && ehGestor() ? 'Gestor · conta mestre' : ehGestor() ? 'Gestor' : ehSocial() ? 'Equipe de marketing' : 'Corretor') + '</div></div><button type="button" class="icone-btn" data-a="sair" aria-label="Sair" title="Sair">' + ic('sair') + '</button></div></aside>' +
      '<div class="principal">' + marcaDagua() + '<header class="barra"><button type="button" class="icone-btn menu" data-a="menu" aria-label="Mostrar o menu" aria-controls="menu-lateral" aria-expanded="' + (celular() ? S.menu : !S.recolhido) + '">' + ic('menu') + '</button><div class="tit-barra">' + esc(TIT[atual] || '') + '</div><div class="cresce"></div>' +
      (podeModoCor() ? '<button type="button" class="btn peq so-pc" data-a="modo" title="Alternar entre gestor e corretor">' + (S.modoCor ? 'Voltar ao modo gestor' : 'Modo corretor') + '</button>' : '') +
      '<button type="button" class="icone-btn" data-a="atualizar" aria-label="Atualizar dados" title="Atualizar">' + ic('atualizar') + '</button>' + sinoHtml() + botaoTema() + '</header>' +
      '<main class="conteudo">' + corpo + '</main></div></div>' + CAMADAS + camadas();
  }
  function camadas() {
    let h = '';
    if (S.sel) h += painelCliente();
    if (S.modal) h += '<div class="veu" data-a="fecharModal"></div>' + S.modal();
    return h;
  }

  // ---------- CAFÉ COM EVOLUÇÃO ----------
  // O feed repete sempre a mesma ordem: 1) mercado (cafe.js)  2) empreendimento (cafe-imoveis.js)  3) reflexão (cafe-reflexoes.js).
  // Mercado e reflexão vão do mais novo ao mais antigo. Os empreendimentos mudam a cada dia, até todos passarem.
  const cafeNorm = (l, tipo, pre) => (l || []).slice().sort((a, b) => b.id - a.id).map((p) => Object.assign({}, p, { tipo, id: pre + p.id, num: p.id }));
  const CAFE = cafeNorm(window.ELEVA_CAFE, 'mercado', 'm');
  const REFLEXOES = cafeNorm(window.ELEVA_CAFE_REFLEXOES, 'reflexao', 'r');
  const PRECOS = window.ELEVA_PRECOS;
  const IMOVEIS = (() => {
    const l = (window.ELEVA_CAFE_IMOVEIS || []).filter((x) => !PRECOS || x.s in PRECOS).map((x) => Object.assign({ tipo: 'imovel', id: 'i-' + x.s, titulo: x.n, preco: (PRECOS || {})[x.s] || 0 }, x));
    // espalha os bairros, para não virem três empreendimentos seguidos do mesmo lugar
    const qt = {}, pos = {}; l.forEach((x) => { qt[x.b] = (qt[x.b] || 0) + 1; });
    l.forEach((x) => { pos[x.b] = (pos[x.b] || 0) + 1; x.peso = (pos[x.b] - 0.5) / qt[x.b]; });
    return l.sort((a, b) => a.peso - b.peso || a.b.localeCompare(b.b, 'pt-BR'));
  })();
  // Cada imóvel volta ao feed com um assunto diferente: ficha (0), detalhes (1), vizinhança e lazer (2)
  const MAIS = window.ELEVA_CAFE_MAIS || {};
  const POSTS_IMOVEL = (() => {
    const out = [];
    for (let volta = 0; volta < 3; volta++) IMOVEIS.forEach((x, i) => {
      const ang = (volta + i) % 3; const m = MAIS[x.s];
      if (!ang) out.push(x); else if (m) out.push(Object.assign({}, x, { ang, m, id: x.id + '-' + ang, titulo: x.n + (ang === 1 ? ': detalhes' : ': por perto') }));
    });
    return out;
  })();
  function cafeFeed() {
    const n = CAFE.length; const dia = Math.round(dataDe(hoje()).getTime() / 86400000); const q = Math.min(n, POSTS_IMOVEL.length); const out = [];
    for (let i = 0; i < n; i++) {
      out.push(CAFE[i]);
      if (i < q) out.push(POSTS_IMOVEL[(dia * q + i) % POSTS_IMOVEL.length]);
      // a mais nova fica no topo; as outras se revezam a cada dia, para nenhuma ficar de fora
      const r = !i || REFLEXOES.length <= n ? REFLEXOES[i] : REFLEXOES[1 + ((dia * (n - 1) + i - 1) % (REFLEXOES.length - 1))];
      if (r) out.push(r);
    }
    return out;
  }
  const cafeAchar = (id) => CAFE.concat(POSTS_IMOVEL, REFLEXOES).find((p) => p.id === id);
  const CF = { card: {}, aberto: {}, aba: 'todas', html: '' };
  const cafePreco = (p) => (p.preco ? 'A partir de ' + cafeReais(p.preco) + '. Pode mudar conforme unidade, andar e data.' : 'Valor sob consulta. Peça a tabela atual à construtora.');
  const cafeLer = (k) => { try { return localStorage.getItem('eleva-cafe-' + k + '-' + S.eu.id) || ''; } catch (e) { return ''; } };
  const cafeGravar = (k, v) => { try { localStorage.setItem('eleva-cafe-' + k + '-' + S.eu.id, v); } catch (e) { /* sem armazenamento */ } };
  const cafeSalvas = () => cafeLer('salvas').split(',').filter(Boolean).map((x) => (/^\d+$/.test(x) ? 'm' + x : x));   // os primeiros salvos eram só o número
  // quem nunca abriu a aba vê só a última publicação de mercado como nova
  const cafeNovas = () => { if (!CAFE.length) return 0; const v = +cafeLer('visto') || CAFE[0].num - 1; return CAFE.filter((p) => p.num > v).length; };
  const cafeData = (iso) => { const d = dataDe(iso); return d.getDate() + ' de ' + MES[d.getMonth()] + ' de ' + d.getFullYear(); };
  const cafeReais = (v) => 'R$ ' + Math.round(v).toLocaleString('pt-BR');
  const cafeFoto = (p, n) => '<img src="../imoveis/' + encodeURIComponent(p.s) + '/f/' + n + '-p.jpg" alt="" loading="lazy">';
  // cada cartão: [classe, conteúdo]
  function cafeLista(p) {
    const meio = (h) => '<div class="cf-meio">' + h + '</div>';
    const bloco = (t, x) => '<div class="cf-sub">' + esc(t) + '</div><div class="cf-txt">' + esc(x) + '</div>';
    const itens = (l) => '<ul>' + l.map((x) => '<li>' + esc(x) + '</li>').join('') + '</ul>';
    const capa = (foto, sub) => ['foto', '<div class="cf-img">' + cafeFoto(p, foto) + '</div>' + meio('<div class="cf-tema">' + esc(p.b) + (p.c ? ' · ' + esc(p.c) : '') + '</div><div class="cf-tit">' + esc(p.n) + '</div><div class="cf-q">' + esc(sub) + '</div>')];
    const fecho = (itensExtra) => ['pratica', meio('<div class="cf-sub">Para lembrar</div>' + itens(itensExtra.concat(cafePreco(p))) + '<div class="cf-perg"><b>Pergunte ao cliente</b>' + esc(p.perg) + '</div>')];
    if (p.tipo === 'imovel' && p.ang === 1) return [capa('03', 'Você sabia?'), ['', meio(bloco('Detalhe', p.m.d[0]))], ['', meio(bloco('Mais um detalhe', p.m.d[1]))], fecho([p.q + '.'])];
    if (p.tipo === 'imovel' && p.ang === 2) return [capa('04', 'Por perto'), ['', meio(bloco('Por perto', p.m.v))], ['', meio(bloco('No condomínio', p.m.l))], fecho([p.q + '.'])];
    if (p.tipo === 'imovel') return [
      ['foto', '<div class="cf-img">' + cafeFoto(p, '01') + '</div>' + meio('<div class="cf-tema">' + esc(p.b) + (p.c ? ' · ' + esc(p.c) : '') + '</div><div class="cf-tit">' + esc(p.n) + '</div><div class="cf-q">' + esc(p.q) + '</div>')],
      ['foto claro', '<div class="cf-img">' + cafeFoto(p, '02') + '</div>' + meio(bloco('Onde fica', p.onde))],
      ['', meio(bloco('Como é', p.como))],
      ['', meio(bloco('Para quem é', p.quem))],
      ['pratica', meio('<div class="cf-sub">Para lembrar</div>' + itens([p.lazer + '.', cafePreco(p)]) + '<div class="cf-perg"><b>Pergunte ao cliente</b>' + esc(p.perg) + '</div>')]
    ];
    const r = p.tipo === 'reflexao';
    return [['capa' + (r ? ' kraft' : ''), '<svg class="cf-marca" viewBox="0 0 ' + L.symbol.w + ' ' + L.symbol.h + '" fill="currentColor" aria-hidden="true"><path fill-rule="evenodd" d="' + L.symbol.d + '"/></svg>' + meio('<div class="cf-tema">' + (r ? 'Reflexão · ' : '') + esc(p.tema) + '</div><div class="cf-tit">' + esc(p.titulo) + '</div>') + '<div class="cf-pe">' + esc(cafeData(p.data)) + '</div>']]
      .concat(p.cards.map((c) => ['', meio(bloco(c.t, c.x))]), [[r ? 'pratica kraft' : 'pratica', meio('<div class="cf-sub">Na prática</div>' + itens(p.pratica))]]);
  }
  const cafeTotal = (p) => (p.tipo === 'imovel' ? (p.ang ? 4 : 5) : p.cards.length + 2);
  function cafeCards(p) {
    const n = cafeTotal(p); const at = CF.card[p.id] || 0;
    return cafeLista(p).map((c, i) => '<div class="cf-card ' + c[0] + '" role="group" aria-label="Cartão ' + (i + 1) + ' de ' + n + '"' + (i === at ? '' : ' aria-hidden="true"') + '><div class="cf-topo">' + logoParte('word', 18) + '<span>' + (i + 1) + '/' + n + '</span></div>' + c[1] + '</div>').join('');
  }
  const cafeLegenda = (p) => (p.ang === 1 ? [p.m.d[0], p.m.d[1]] : p.ang === 2 ? ['Por perto: ' + p.m.v, 'No condomínio: ' + p.m.l] : p.tipo === 'imovel' ? [p.quem, p.onde, p.como, 'Lazer e diferenciais: ' + p.lazer + '.'] : p.legenda);
  // ---------- curtidas: todos veem quem curtiu e quem ainda não curtiu ----------
  async function carregarCurtidas() {
    const m = {}; let ult = 0;
    try {
      for (let v = 0; v < 50; v++) {
        const l = ok(await sb.from('cafe_curtidas').select('id,post,corretor_id').gt('id', ult).order('id').limit(1000)) || [];
        l.forEach((x) => { (m[x.post] = m[x.post] || []).push(x.corretor_id); });
        if (l.length < 1000) break; ult = l[l.length - 1].id;
      }
      S.curt = m; S.curtOk = true;
    } catch (e) { S.curt = S.curt || {}; }
  }
  const curtiram = (id) => ((S.curt || {})[id] || []).map(perfil).filter((p) => p && p.ativo);
  const curtiEu = (id) => ((S.curt || {})[id] || []).includes(S.eu.id);
  function cafeCurtTxt(id) {
    const l = curtiram(id); if (!l.length) return 'Ninguém curtiu ainda';
    const n = (curtiEu(id) ? ['você'] : []).concat(l.filter((p) => p.id !== S.eu.id).map((p) => p.nome.split(' ')[0]));
    return 'Curtido por ' + (n.length <= 2 ? n.join(' e ') : n.slice(0, 2).join(', ') + ' e mais ' + (n.length - 2));
  }
  function janelaCurtidas(id) {
    return () => { const p = cafeAchar(id); if (!p) return ''; const sim = curtiram(id); const nao = S.perfis.filter((x) => x.ativo && atendeContatos(x) && !sim.includes(x)).sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));
      const lista = (t, l, vazio) => '<h3 style="margin:0;font-size:15px">' + t + ' (' + l.length + ')</h3>' + (l.length ? '<div class="lista cf-quem">' + l.map((x) => '<div class="item">' + avatar(x, 32) + '<span class="cresce">' + esc(x.nome) + (x.id === S.eu.id ? ' <span class="small muted">(você)</span>' : '') + '</span></div>').join('') + '</div>' : '<div class="small muted">' + vazio + '</div>');
      return '<div class="janela" role="dialog" aria-label="Quem curtiu"><div class="linha" style="align-items:flex-start;flex-wrap:nowrap"><h2 class="cresce">' + esc(p.titulo) + '</h2><button type="button" class="icone-btn" data-a="fecharModal" aria-label="Fechar" style="font-size:22px">×</button></div>' + lista('Curtiram', sim, 'Ninguém curtiu ainda.') + lista('Ainda não curtiram', nao, 'Toda a equipe curtiu.') + '</div>'; };
  }
  function cafePost(p) {
    const at = CF.card[p.id] || 0; const n = cafeTotal(p); const salva = cafeSalvas().includes(p.id); const ab = !!CF.aberto[p.id]; const leg = cafeLegenda(p);
    const bt = (a, rot, icone, extra) => '<button type="button" class="cf-bt" id="cf-' + a + '-' + p.id + '" data-a="' + a + '" data-id="' + p.id + '" aria-label="' + rot + '" title="' + rot + '"' + (extra || '') + '>' + ic(icone, 24) + '</button>';
    const sub = p.tipo === 'imovel' ? 'Empreendimento · ' + esc(p.b) : (p.tipo === 'reflexao' ? 'Reflexão' : 'Mercado') + ' · <time datetime="' + esc(p.data) + '">' + esc(cafeData(p.data)) + '</time>';
    const fim = p.tipo === 'imovel' ? '<p><a href="../imoveis/' + encodeURIComponent(p.s) + '/" target="_blank" rel="noopener">Ver fotos no site</a></p>'
      : p.tipo === 'reflexao' ? '<p class="muted">Inspirado em um vídeo do canal ' + esc(p.canal) + '. <a href="https://www.youtube.com/watch?v=' + encodeURIComponent(p.video) + '" target="_blank" rel="noopener">Assistir</a></p>' : '';
    return '<article class="cf-post" data-cafe="' + p.id + '" data-tipo="' + esc(p.tipo) + '" aria-label="' + esc(p.titulo) + '"><header class="cf-cab"><span class="cf-avatar">' + logoParte('symbol', 20) + '</span><div><h2>Café com Evolução</h2><div class="small muted">' + sub + '</div></div></header>' +
      '<div class="cf-janela"><div class="cf-trilho" style="transform:translateX(-' + at * 100 + '%)">' + cafeCards(p) + '</div>' +
      '<button type="button" class="cf-seta esq" id="cf-ant-' + p.id + '" data-a="cafeAnt" data-id="' + p.id + '" aria-label="Cartão anterior"' + (at === 0 ? ' hidden' : '') + '>' + ic('esq', 18) + '</button>' +
      '<button type="button" class="cf-seta dir" id="cf-prox-' + p.id + '" data-a="cafeProx" data-id="' + p.id + '" aria-label="Próximo cartão"' + (at === n - 1 ? ' hidden' : '') + '>' + ic('dir', 18) + '</button></div>' +
      '<div class="cf-acoes"><div class="linha" style="gap:0;flex-wrap:nowrap">' + bt('cafeCurtir', curtiEu(p.id) ? 'Tirar a curtida' : 'Curtir', 'coracao', ' aria-pressed="' + curtiEu(p.id) + '"') + bt('cafeCopiar', 'Copiar o texto', 'copiar') + '</div><div class="cf-pontos" aria-hidden="true">' + Array.from({ length: n }, (_, i) => '<i' + (i === at ? ' class="on"' : '') + '></i>').join('') + '</div>' + bt('cafeSalvar', salva ? 'Tirar dos salvos' : 'Salvar', 'salvar', ' aria-pressed="' + salva + '"') + '</div>' +
      '<button type="button" class="cf-curt" id="cf-quem-' + p.id + '" data-a="cafeQuem" data-id="' + p.id + '" title="Ver quem curtiu e quem não curtiu">' + esc(cafeCurtTxt(p.id)) + '</button>' +
      '<div class="cf-leg"><p' + (ab ? '' : ' class="curta"') + '><b>' + esc(p.titulo) + '</b> ' + esc(leg[0]) + '</p>' + (ab ? leg.slice(1).map((x) => '<p>' + esc(x) + '</p>').join('') + fim : '') +
      '<button type="button" class="cf-mais" id="cf-mais-' + p.id + '" data-a="cafeMais" data-id="' + p.id + '" aria-expanded="' + ab + '">' + (ab ? 'menos' : 'mais') + '</button></div></article>';
  }
  function pgCafe() {
    if (CAFE.length) cafeGravar('visto', String(CAFE[0].num));
    const salvas = cafeSalvas();
    const l = CF.aba === 'salvas' ? salvas.map(cafeAchar).filter(Boolean).reverse() : cafeFeed();
    const aba = (v, t) => '<button type="button" id="cf-aba-' + v + '" data-a="cafeAba" data-k="' + v + '" aria-pressed="' + (CF.aba === v) + '">' + t + '</button>';
    return '<div class="cf"><div class="cf-perfil"><span class="cf-avatar g">' + logoParte('symbol', 42) + '</span><div><h1>Café com Evolução</h1><div class="muted">Mercado, empreendimentos e reflexões para a equipe Eleva.</div></div></div>' +
      '<div class="cf-abas">' + aba('todas', 'Feed') + aba('salvas', 'Salvos') + '</div>' +
      (l.length ? l.map(cafePost).join('') : '<div class="vazio" style="text-align:center">' + (CF.aba === 'salvas' ? 'Nada salvo ainda. Toque no marcador de uma publicação para guardar aqui.' : 'Nenhuma publicação ainda.') + '</div>') + '</div>';
  }
  // ---------- Marketing: Instagram, gravação da semana e datas comemorativas ----------
  // Datas fixas: [mês, dia]. Datas que mudam: função que recebe o ano e devolve 'AAAA-MM-DD'.
  const mktIso = (a, m, d) => new Date(Date.UTC(a, m - 1, d)).toISOString().slice(0, 10);
  const mktPascoa = (a) => { const b = a % 19, c = Math.floor(a / 100), d = a % 100, e = Math.floor(c / 4), f = c % 4, g = Math.floor((c + 8) / 25), h = Math.floor((c - g + 1) / 3), i = (19 * b + c - e - h + 15) % 30, k = Math.floor(d / 4), l = d % 4, m = (32 + 2 * f + 2 * k - i - l) % 7, n = Math.floor((b + 11 * i + 22 * m) / 451), o = i + m - 7 * n + 114; return mktIso(a, Math.floor(o / 31), (o % 31) + 1); };
  const mktDomingo = (a, m, n) => { const s = new Date(Date.UTC(a, m - 1, 1)).getUTCDay(); return mktIso(a, m, 1 + ((7 - s) % 7) + (n - 1) * 7); };
  const MKT_DATAS = [
    ['Ano-novo', [1, 1], 'Este ano eu saio do aluguel?'],
    ['Carnaval', (a) => addDias(mktPascoa(a), -47), 'Quem folia e quem descansa: o imóvel de cada um'],
    ['Dia da Mulher', [3, 8], 'Cliente que comprou sozinha conta como foi'],
    ['Páscoa', mktPascoa, 'A primeira Páscoa na casa nova'],
    ['Dia das Mães', (a) => mktDomingo(a, 5, 2), 'Entrega de chaves com a mãe do cliente'],
    ['Dia dos Namorados', [6, 12], 'O primeiro apartamento a dois'],
    ['São João', [6, 24], 'Onde cabe a fogueira: a área comum dos condomínios'],
    ['Dia dos Pais', (a) => mktDomingo(a, 8, 2), 'O pai que realizou o sonho da casa'],
    ['Dia do Corretor de Imóveis', [8, 27], 'Um dia com cada corretor da Eleva'],
    ['Dia das Crianças', [10, 12], 'O quarto delas: o que olhar na planta'],
    ['Aniversário de Maceió', [12, 5], 'O bairro que cada um da equipe escolheria'],
    ['Natal', [12, 25], 'Mensagem assinada pela equipe, sem oferta de imóvel']
  ];
  function mktProximas() {
    const h = hoje(); const ano = +h.slice(0, 4); const l = [];
    [ano, ano + 1].forEach((a) => MKT_DATAS.forEach((x) => l.push({ nome: x[0], dia: typeof x[1] === 'function' ? x[1](a) : mktIso(a, x[1][0], x[1][1]), ideia: x[2] })));
    return l.filter((x) => x.dia >= h).sort((a, b) => a.dia.localeCompare(b.dia)).slice(0, MKT_DATAS.length)
      .map((x) => Object.assign(x, { faltam: Math.round((Date.parse(x.dia) - Date.parse(h)) / 864e5) }));
  }
  // números do Instagram: quem lê é o servidor (função "instagram"); a tela só mostra o que está no banco
  async function carregarMkt() {
    if (!ehSocial() && !pode('marketing')) { S.mkt = null; return; }
    try {
      const [c, p, d, l] = await Promise.all([sb.from('ig_conta').select('*').eq('id', 1).maybeSingle(), sb.from('ig_posts').select('*').order('publicado_em', { ascending: false }).limit(50),
        sb.from('ig_dias').select('*').order('dia', { ascending: false }).limit(60), sb.from('ig_leituras').select('*').order('lida_em', { ascending: false }).limit(200)]);
      S.mkt = { conta: ok(c), posts: ok(p) || [], dias: ok(d) || [], leituras: ok(l) || [] };
    } catch (e) { S.mkt = { conta: null, posts: [], dias: [], leituras: [], falhou: true }; }
  }
  const mktNum = (n) => (typeof n === 'number' ? n.toLocaleString('pt-BR') : '—');
  const mktTitulo = (p) => { const t = String((p && p.legenda) || '').split('\n').map((x) => x.trim()).filter(Boolean)[0] || 'Post sem legenda'; return t.length > 80 ? t.slice(0, 78).trim() + '…' : t; };
  const mktFormato = (p) => ({ reels: 'Reels', carrossel: 'Carrossel', foto: 'Foto', video: 'Vídeo' }[p.formato] || 'Post');
  const mktDia = (s) => { const d = new Date(s); return d.getDate() + ' de ' + MES[d.getMonth()]; };
  // diferença para a média dos outros; com menos de 3 para comparar, não inventa comparação
  const mktDif = (v, outros) => { const l = outros.filter((x) => typeof x === 'number'); if (typeof v !== 'number' || l.length < 3) return null; const m = l.reduce((a, b) => a + b, 0) / l.length; return m ? { media: Math.round(m), pct: Math.round((v / m - 1) * 100) } : null; };
  const mktPct = (d) => (d ? '<b style="white-space:nowrap;color:' + (d.pct >= 0 ? 'var(--ok)' : 'var(--red)') + '">' + (d.pct >= 0 ? '+' : '−') + Math.abs(d.pct) + '%</b>' : '');
  const mktMaduro = (p) => Date.now() - new Date(p.publicado_em).getTime() >= 7 * 864e5;
  async function igChamar(corpo) {
    const r = await sb.functions.invoke('instagram', { body: corpo });
    if (r.error) throw new Error(r.error.context && r.error.context.status === 403 ? 'Você não tem permissão para fazer isso.' : 'O servidor não respondeu. Tente de novo em alguns instantes.');
    if (!r.data || !r.data.ok) { await carregarMkt(); render(); throw new Error((r.data && r.data.erro) || 'Não deu para concluir. Tente de novo.'); }
    return r.data;
  }
  function mktConectar() {
    if (S.mkt && S.mkt.falhou) return '<div class="cartao pad"><h2>Não deu para carregar os números</h2><div class="muted" style="margin-top:6px">Atualize a página em alguns instantes.</div></div>';
    if (!pode('marketing')) return '<div class="cartao pad"><h2>O Instagram ainda não está conectado</h2><div class="muted" style="margin-top:6px;max-width:62ch">Quem conecta é o gestor. Depois disso, os números aparecem aqui sozinhos.</div></div>';
    return '<form class="cartao pad" style="display:flex;flex-direction:column;gap:12px;max-width:640px" data-sub="igConectar"><h2>Conectar o Instagram</h2><div class="muted">Cole a chave da conta @elevaevolucao gerada no site da Meta. Ela vai direto para o cofre do servidor e não aparece mais para ninguém. O sistema só lê os números: não publica, não responde e não vê a senha.</div>' +
      '<label class="campo">Chave do Instagram<input class="inp mono" type="password" id="ig-chave" autocomplete="off" spellcheck="false" required></label><button type="submit" class="btn pri" style="align-self:flex-start">Conectar</button></form>';
  }
  function mktBarra() {
    const c = S.mkt.conta;
    return '<div class="linha" style="justify-content:space-between;gap:10px"><div class="small muted">@' + esc(c.usuario) + ' · ' + (c.lido_em ? 'Atualizado em ' + fmtDH(c.lido_em) : 'Primeira leitura em andamento') + '</div><div class="linha" style="gap:6px"><button type="button" class="btn peq" data-a="igAtualizar">Atualizar agora</button>' +
      (pode('marketing') ? '<button type="button" class="btn peq" data-a="igDesconectar">Desconectar</button>' : '') + '</div></div>' +
      (c.chave_vence_em && new Date(c.chave_vence_em).getTime() - Date.now() < 10 * 864e5 ? '<div class="cartao pad" role="alert"><b>A chave do Instagram vence em ' + fmtD(new Date(c.chave_vence_em)) + '</b><div style="margin-top:4px">Para não parar de atualizar, gere outra no site da Meta. Depois clique em Desconectar e cole a nova.</div></div>' : '') +
      (c.erro ? '<div class="cartao pad" role="alert" style="border-color:var(--red)"><b style="color:var(--red)">A última leitura falhou</b><div style="margin-top:4px">' + esc(c.erro) + '</div></div>' : '');
  }
  function mktHoje() {
    const M = S.mkt; const c = M.conta; const h = hoje();
    const d7 = M.dias.filter((x) => x.dia <= addDias(h, -7) && typeof x.seguidores === 'number')[0];
    const ganho = d7 && typeof c.seguidores === 'number' ? c.seguidores - d7.seguidores : null;
    const on = M.dias.find((x) => x.dia === addDias(h, -1)) || {};
    const kpi = (l, v, s) => '<div class="kpi"><div class="l">' + l + '</div><div class="v">' + v + '</div><div class="small muted">' + s + '</div></div>';
    const prox = mktProximas()[0];
    const lei = M.leituras.filter((l) => Date.now() - new Date(l.lida_em).getTime() < 48 * 36e5).map((l) => {
      const p = M.posts.find((x) => x.id === l.post_id); if (!p) return '';
      const d = mktDif(l.alcance, M.leituras.filter((x) => x.marco === l.marco && x.post_id !== l.post_id).map((x) => x.alcance));
      return '<div style="border-top:1px solid var(--line);padding:14px 0"><div class="linha" style="justify-content:space-between;gap:16px;flex-wrap:nowrap"><b>' + esc(mktTitulo(p)) + '</b>' + mktPct(d) + '</div><div class="small muted">' + mktFormato(p) + ', ' + (l.marco === '24h' ? '24 horas' : '7 dias') + '. ' + mktNum(l.alcance) + ' pessoas alcançadas' + (d ? ', contra ' + mktNum(d.media) + ' de média' : '') + '. ' + mktNum(l.salvos) + ' salvos e ' + mktNum(l.envios) + ' envios.</div></div>';
    }).join('');
    return '<div class="kpis">' + kpi('Seguidores', mktNum(c.seguidores), ganho === null ? 'A variação aparece após 7 dias de leitura' : (ganho >= 0 ? '+' : '−') + mktNum(Math.abs(ganho)) + ' em 7 dias') + kpi('Alcance de ontem', mktNum(on.alcance), 'pessoas diferentes') + kpi('Visualizações de ontem', mktNum(on.visualizacoes), 'contando repetições') + kpi('Interações de ontem', mktNum(on.interacoes), 'curtidas, comentários, salvos e envios') + '</div>' +
      '<div class="cartao pad"><div class="small muted">Próxima data: ' + mktDia(prox.dia + 'T12:00:00') + (prox.faltam === 0 ? ', hoje' : prox.faltam === 1 ? ', amanhã' : ', em ' + prox.faltam + ' dias') + '</div><h2 style="margin-top:2px">' + esc(prox.nome) + '</h2><div style="margin-top:4px">' + esc(prox.ideia) + '</div></div>' +
      '<div class="cartao pad"><h2>Leituras de hoje</h2><div class="small muted" style="margin-bottom:12px">Posts que completaram 24 horas ou 7 dias nos últimos dois dias.</div>' + (lei || '<div class="muted">Nenhum post completou 24 horas ou 7 dias agora.</div>') + '</div>';
  }
  function mktPosts() {
    const l = S.mkt.posts; if (!l.length) return '<div class="cartao"><div class="vazio">Nenhuma publicação lida ainda.</div></div>';
    const maior = Math.max(1, ...l.map((p) => p.alcance || 0));
    const dif = (p) => (mktMaduro(p) ? mktDif(p.alcance, l.filter((x) => x.id !== p.id && mktMaduro(x)).map((x) => x.alcance)) : null);
    const sel = l.find((p) => p.id === S.mktPost) || l[0]; const ds = dif(sel);
    const n = (v, t) => '<div><b style="font-size:20px;color:var(--ink)">' + v + '</b><div class="small muted">' + t + '</div></div>';
    const marcos = ['24h', '7d'].map((k) => { const x = S.mkt.leituras.find((y) => y.post_id === sel.id && y.marco === k); return x ? '<div class="small muted">Com ' + (k === '24h' ? '24 horas' : '7 dias') + ': ' + mktNum(x.alcance) + ' pessoas alcançadas.</div>' : ''; }).join('');
    return '<div class="mk-posts"><div><div class="small muted" style="margin-bottom:10px">Pessoas alcançadas em cada post. Toque em um para ver os números.</div>' + l.map((p) => '<button type="button" class="mk-post" id="mk-p-' + esc(p.id) + '" data-a="mktPost" data-k="' + esc(p.id) + '" aria-pressed="' + (p.id === sel.id) + '"><span class="linha" style="justify-content:space-between;gap:14px;flex-wrap:nowrap"><b>' + esc(mktTitulo(p)) + '</b>' + mktPct(dif(p)) + '</span><span class="mk-barra"><i><i style="width:' + Math.round((p.alcance || 0) / maior * 100) + '%"></i></i><span>' + mktNum(p.alcance) + '</span></span><span class="small muted">' + mktFormato(p) + ', ' + mktDia(p.publicado_em) + (mktMaduro(p) ? '' : ', ainda contando') + '</span></button>').join('') + '</div>' +
      '<div class="cartao pad mk-det"><div class="small muted">' + mktFormato(sel) + ', ' + mktDia(sel.publicado_em) + '</div><h2 style="margin:2px 0 14px;overflow-wrap:anywhere">' + esc(mktTitulo(sel)) + '</h2><div class="mk-nums">' + n(mktNum(sel.alcance), 'alcance') + n(mktNum(sel.salvos), 'salvos') + n(mktNum(sel.envios), 'envios') + n(mktNum(sel.curtidas), 'curtidas') + n(mktNum(sel.comentarios), 'comentários') + n(mktNum(sel.visualizacoes), 'visualizações') + '</div>' +
      '<div style="margin-top:14px;display:flex;flex-direction:column;gap:6px">' + (ds ? '<div>' + (ds.pct >= 0 ? 'Alcançou ' + ds.pct + '% a mais' : 'Alcançou ' + (-ds.pct) + '% a menos') + ' que a média dos outros posts (' + mktNum(ds.media) + ' pessoas).</div>' : mktMaduro(sel) ? '' : '<div>Os números ainda estão subindo. A comparação aparece depois de 7 dias.</div>') + (sel.tempo_medio_ms ? '<div>Cada pessoa assistiu ' + (sel.tempo_medio_ms / 1000).toLocaleString('pt-BR', { maximumFractionDigits: 1 }) + ' segundos, em média.</div>' : '') + marcos + '</div>' +
      (/^https:\/\/www\.instagram\.com\//.test(sel.link || '') ? '<a class="btn" style="margin-top:14px" href="' + esc(sel.link) + '" target="_blank" rel="noopener">Abrir no Instagram</a>' : '') + '</div></div>';
  }
  function pgMarketing() {
    const lig = !!(S.mkt && S.mkt.conta); const at = S.mktAba || (lig ? 'hoje' : 'datas');
    const aba = (v, t) => '<button type="button" id="mk-aba-' + v + '" data-a="mktAba" data-k="' + v + '" aria-pressed="' + (at === v) + '">' + t + '</button>';
    const vazio = (t, d) => '<div class="cartao pad"><h2>' + t + '</h2><div class="muted" style="margin-top:6px;max-width:62ch">' + d + '</div></div>';
    const extenso = (d) => { const [a, m, dd] = d.split('-').map(Number); return new Date(a, m - 1, dd).toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' }).replace('-feira', ''); };
    const falta = (n) => (n === 0 ? 'É hoje' : n === 1 ? 'É amanhã' : 'Faltam ' + n + ' dias');
    let corpo;
    if (at === 'datas') {
      corpo = '<div class="cartao"><div class="tab-wrap"><table class="t"><thead><tr><th scope="col">Data</th><th scope="col">Dia</th><th scope="col">Ideia para a Eleva</th><th scope="col">Prazo</th></tr></thead><tbody>' +
        mktProximas().map((x) => '<tr><th scope="row">' + esc(x.nome) + '</th><td>' + extenso(x.dia) + '</td><td>' + esc(x.ideia) + '</td><td style="white-space:nowrap">' + (x.faltam <= 14 ? '<b style="color:var(--red)">' + falta(x.faltam) + '</b>' : falta(x.faltam)) + '</td></tr>').join('') + '</tbody></table></div></div>';
    } else if (at === 'gravacao') corpo = vazio('A pauta ainda não começou', 'Aqui vai aparecer a lista de vídeos do dia de gravação, com a primeira frase e as cenas de cada um.');
    else corpo = lig ? mktBarra() + (at === 'posts' ? mktPosts() : mktHoje()) : mktConectar();
    return '<h1>Marketing</h1><div class="cf-abas" role="group" aria-label="Partes do Marketing">' + aba('hoje', 'Hoje') + aba('gravacao', 'Gravação') + aba('datas', 'Datas') + aba('posts', 'Publicações') + '</div>' + corpo;
  }

  // passa o cartão sem redesenhar a tela, para a transição deslizar
  function cafeIr(id, passo) {
    const p = cafeAchar(id); const post = document.querySelector('[data-cafe="' + id + '"]'); if (!p || !post) return;
    const n = cafeTotal(p); const at = Math.max(0, Math.min(n - 1, (CF.card[id] || 0) + passo)); CF.card[id] = at;
    post.querySelector('.cf-trilho').style.transform = 'translateX(-' + at * 100 + '%)';
    post.querySelectorAll('.cf-card').forEach((c, i) => { if (i === at) c.removeAttribute('aria-hidden'); else c.setAttribute('aria-hidden', 'true'); });
    post.querySelectorAll('.cf-pontos i').forEach((c, i) => c.classList.toggle('on', i === at));
    const e = post.querySelector('.cf-seta.esq'); const d = post.querySelector('.cf-seta.dir');
    e.hidden = at === 0; d.hidden = at === n - 1; CF.html = tela();
    if (document.activeElement === document.body) { if (passo > 0 && d.hidden) e.focus({ preventScroll: true }); if (passo < 0 && e.hidden) d.focus({ preventScroll: true }); }
  }
  let cafeToque = null;
  document.addEventListener('touchstart', (ev) => { const j = ev.target.closest && ev.target.closest('.cf-janela'); cafeToque = j && ev.touches.length === 1 ? { id: j.closest('[data-cafe]').dataset.cafe, x: ev.touches[0].clientX, y: ev.touches[0].clientY } : null; }, { passive: true });
  document.addEventListener('touchmove', (ev) => {
    const t = cafeToque; if (!t || ev.touches.length !== 1) return; const dx = ev.touches[0].clientX - t.x, dy = ev.touches[0].clientY - t.y;
    if (!t.vai) { if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return; if (Math.abs(dy) > Math.abs(dx)) { cafeToque = null; return; } t.vai = true; t.el = document.querySelector('[data-cafe="' + t.id + '"] .cf-trilho'); if (t.el) t.el.style.transition = 'none'; }
    if (t.el) t.el.style.transform = 'translateX(calc(-' + (CF.card[t.id] || 0) * 100 + '% + ' + Math.round(dx) + 'px))';
  }, { passive: true });
  document.addEventListener('touchcancel', () => { const t = cafeToque; cafeToque = null; if (t && t.el) { t.el.style.transition = ''; cafeIr(t.id, 0); } }, { passive: true });
  document.addEventListener('touchend', (ev) => {
    const t = cafeToque; cafeToque = null; if (!t) return; if (t.el) { t.el.style.transition = ''; cafeIr(t.id, 0); }
    const dx = ev.changedTouches[0].clientX - t.x; const dy = ev.changedTouches[0].clientY - t.y;
    if (Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy) * 1.3) cafeIr(t.id, dx < 0 ? 1 : -1);
  }, { passive: true });

  // ---------- INÍCIO (corretor) ----------
  function meusAbertos() { return S.clientes.filter((c) => c.corretor_id === S.eu.id && aberto(c)); }
  function registroDe(uid, dia) { return S.registros.find((r) => r.corretor_id === uid && r.dia === dia) || null; }
  function pgInicio() {
    const h = hoje(); const d = new Date();
    const ab = meusAbertos();
    const novo = etapaTipo('novo');
    const novos = ab.filter((c) => novo && c.etapa_id === novo.id).length;
    const atras = ab.filter((c) => c.retorno_em && c.retorno_em < h);
    const retHoje = ab.filter((c) => c.retorno_em === h);
    const parados = ab.filter((c) => diasDesde(c.etapa_desde) >= 3);
    const comp = S.compromissos.filter((c) => c.corretor_id === S.eu.id && !c.feito && isoDe(new Date(c.quando)) === h);
    const pend = S.analises.filter((a) => a.corretor_id === S.eu.id && (a.situacao === 'pendente' || a.situacao === 'scr'));
    const avisos = [];
    if (atras.length) avisos.push(['#D93A2B', atras.length + (atras.length === 1 ? ' retorno atrasado' : ' retornos atrasados'), '#/tarefas']);
    if (novos) avisos.push(['#4A86C5', novos + (novos === 1 ? ' contato novo sem mensagem' : ' contatos novos sem mensagem'), '#/funil']);
    if (parados.length) avisos.push(['#E27A3B', parados.length + (parados.length === 1 ? ' cliente parado' : ' clientes parados') + ' há 3 dias ou mais', '#/funil']);
    pend.forEach((a) => avisos.push(['#D9A32B', a.cliente_nome + ': ' + sit(a.situacao)[0].toLowerCase(), '#/analises']));
    const saud = d.getHours() < 12 ? 'Bom dia' : d.getHours() < 18 ? 'Boa tarde' : 'Boa noite';
    const reg = S.reg || (() => { const r = registroDe(S.eu.id, h); return { ligacoes: r ? r.ligacoes : 0, whatsapp: r ? r.whatsapp : 0, instagram: r ? r.instagram : 0, salvo: !!r }; })();
    S.reg = reg;
    const contador = (k, l) => '<div class="cont"><span class="cresce">' + l + '</span><button type="button" class="redondo" data-a="regMenos" data-k="' + k + '" aria-label="Diminuir ' + l + '">−</button><b>' + reg[k] + '</b><button type="button" class="redondo" data-a="regMais" data-k="' + k + '" aria-label="Aumentar ' + l + '">+</button></div>';
    return '<div style="display:flex;flex-direction:column;gap:4px"><h1>' + saud + ', ' + esc(S.eu.nome.split(' ')[0]) + '!</h1><div class="muted">' + SEM[d.getDay()][0].toUpperCase() + SEM[d.getDay()].slice(1) + ', ' + d.getDate() + ' de ' + MES[d.getMonth()] + '</div></div>' +
      '<div class="cartao pad linha"><button type="button" class="switch" role="switch" aria-checked="' + !!S.eu.recebe_contatos + '" data-a="receber"><span class="trilho"></span><span><b>Receber novos contatos</b><br><span class="small muted">' + (S.eu.recebe_contatos ? 'Você está na roleta de distribuição.' : 'Você está fora da roleta. Não recebe contatos novos.') + '</span></span></button></div>' +
      '<div class="kpis">' + kpi('Contatos novos', novos, '#/funil') + kpi('Em andamento', ab.length, '#/funil') + kpi('Retornos para hoje', retHoje.length, '#/tarefas') + kpi('Retornos atrasados', atras.length, '#/tarefas', atras.length > 0) + kpi('Compromissos hoje', comp.length, '#/agenda') + '</div>' +
      '<div class="dupla">' + funilVendas(etapasOrd().map((e) => ({ e, n: S.clientes.filter((c) => c.corretor_id === S.eu.id && c.etapa_id === e.id).length })), 'Meu funil de vendas') + (S.ranking ? podio(S.ranking, Math.max(1, ...S.ranking.map((r) => r.pts)), 'Ranking do mês', S.eu.id) : '') + '</div>' +
      '<div class="dupla"><div class="cartao"><div class="pad" style="padding:16px 18px 6px"><h2>Avisos</h2></div><div class="lista">' + (avisos.length ? avisos.map((a) => '<a class="item" href="' + a[2] + '" style="color:var(--txt)"><span class="ponto" style="background:' + a[0] + '"></span><span class="cresce">' + esc(a[1]) + '</span><span class="muted">›</span></a>').join('') : '<div class="vazio">Nada pendente. Bom trabalho!</div>') + '</div></div>' +
      '<div class="cartao pad" style="display:flex;flex-direction:column;gap:4px"><h2>Registrar o dia</h2><div class="small muted" style="margin-bottom:6px">Quantos contatos você fez hoje?</div>' + contador('ligacoes', 'Ligações') + contador('whatsapp', 'WhatsApp') + contador('instagram', 'Instagram') +
      '<button type="button" class="btn pri" data-a="salvarReg" style="margin-top:12px">' + (reg.salvo ? 'Atualizar registro' : 'Salvar registro') + '</button></div></div>' +
      '<div class="cartao"><div class="pad" style="padding:16px 18px 6px" ><h2>Hoje na agenda</h2></div><div class="lista">' + (comp.length ? comp.map((c) => '<div class="item"><b style="width:52px;color:var(--ink)">' + fmtH(new Date(c.quando)) + '</b><span class="cresce">' + esc(c.titulo) + '</span></div>').join('') : '<div class="vazio">Nenhum compromisso para hoje. <a href="#/agenda">Anotar na agenda</a></div>') + '</div></div>';
  }
  const kpi = (l, v, href, alerta, sub) => '<a class="kpi' + (alerta ? ' alerta' : '') + '" href="' + (href || '#') + '" style="color:inherit"><span class="l">' + esc(l) + '</span><span class="v">' + esc(v) + '</span>' + (sub ? '<span class="small muted">' + esc(sub) + '</span>' : '') + '</a>';

  // ---------- PAINEL (gestor) ----------
  const PERIODOS = [['hoje', 'Hoje', 1], ['7d', 'Últimos 7 dias', 7], ['mes', 'Este mês', 0], ['30d', 'Últimos 30 dias', 30], ['90d', 'Últimos 90 dias', 90]];
  function intervalo(per) {
    const h = hoje();
    if (per === 'mes') return [h.slice(0, 8) + '01', h];
    const p = PERIODOS.find((x) => x[0] === per) || PERIODOS[3];
    return [addDias(h, -(p[2] - 1)), h];
  }
  const noIntervalo = (iso, iv) => { const d = isoDe(new Date(iso)); return d >= iv[0] && d <= iv[1]; };
  const selectPeriodo = (id, val, lista, acao) => '<label class="linha small muted" style="gap:8px">' + ic('agenda', 16) + '<span class="sr">Período</span><select class="inp" id="' + id + '" data-ch="' + acao + '" style="width:auto;min-width:180px;height:40px">' + lista.map((p) => '<option value="' + p[0] + '"' + (p[0] === val ? ' selected' : '') + '>' + p[1] + '</option>').join('') + '</select></label>';
  function pgPainel() {
    const iv = intervalo(S.f.per); const h = hoje();
    const conc = etapaTipo('concluido');
    const recebidos = S.clientes.filter((c) => noIntervalo(c.criado_em, iv));
    const ans = S.analises.filter((a) => noIntervalo(a.enviado_em, iv));
    const vendas = S.clientes.filter((c) => conc && c.etapa_id === conc.id && noIntervalo(c.etapa_desde, iv));
    const atras = S.clientes.filter((c) => aberto(c) && c.retorno_em && c.retorno_em < h);
    const parados = S.clientes.filter((c) => aberto(c) && diasDesde(c.etapa_desde) >= 3);
    const linhas = S.perfis.filter(atendeContatos).map((p) => {
      const cs = S.clientes.filter((c) => c.corretor_id === p.id);
      const rg = registroDe(p.id, h);
      return { p, rec: recebidos.filter((c) => c.corretor_id === p.id).length, ab: cs.filter(aberto).length, at: atras.filter((c) => c.corretor_id === p.id).length, pa: parados.filter((c) => c.corretor_id === p.id).length, an: ans.filter((a) => a.corretor_id === p.id).length, ve: vendas.filter((c) => c.corretor_id === p.id).length, rg };
    });
    const pts = (l) => l.ve * 10 + l.an * 2 + S.clientes.filter((c) => c.corretor_id === l.p.id && aberto(c) && (etapa(c.etapa_id) || {}).nome === 'Visita agendada').length * 3;
    const rank = S.ranking || linhas.filter((l) => l.p.ativo).map((l) => ({ p: l.p, nome: l.p.nome, pts: pts(l) })).sort((a, b) => b.pts - a.pts);
    const top = Math.max(1, ...rank.map((r) => r.pts));
    const funil = etapasOrd().map((e) => ({ e, n: S.clientes.filter((c) => c.etapa_id === e.id).length }));
    const fmax = Math.max(1, ...funil.map((x) => x.n));
    const ultimas = [];
    S.clientes.slice(0, 40).forEach((c) => ultimas.push([c.criado_em, '#4A86C5', 'Contato ' + c.nome + ' entregue a ' + nomeDe(c.corretor_id)]));
    S.analises.slice(0, 40).forEach((a) => ultimas.push([a.atualizado_em, '#D9A32B', 'Análise de ' + a.cliente_nome + ' (' + nomeDe(a.corretor_id) + '): ' + sit(a.situacao)[0].toLowerCase()]));
    ultimas.sort((a, b) => (a[0] < b[0] ? 1 : -1));
    const d = new Date();
    return '<div class="linha"><div style="display:flex;flex-direction:column;gap:4px" class="cresce"><h1>Olá, ' + esc(S.eu.nome.split(' ')[0]) + '!</h1><div class="muted">' + d.getDate() + ' de ' + MES[d.getMonth()] + ' de ' + d.getFullYear() + '. Resumo da equipe no período escolhido.</div></div>' + selectPeriodo('f-per', S.f.per, PERIODOS, 'per') + '</div>' +
      '<div class="kpis">' + kpi('Contatos recebidos', recebidos.length, '#/funil') + kpi('Análises enviadas', ans.length, '#/analises') + kpi('Vendas concluídas', vendas.length, '#/funil') + kpi('Retornos atrasados', atras.length, '#/funil', atras.length > 0, 'agora') + kpi('Parados há 3 dias ou mais', parados.length, '#/funil', parados.length > 0, 'agora') + '</div>' + kpisMetas(iv) +
      '<div class="cartao"><div class="pad" style="padding:16px 20px;border-bottom:1px solid var(--line)"><h2>Equipe</h2></div><div class="tab-wrap"><table class="t"><thead><tr><th scope="col">Corretor</th><th scope="col" class="num">Recebidos</th><th scope="col" class="num">Em andamento</th><th scope="col" class="num">Atrasados</th><th scope="col" class="num">Parados</th><th scope="col" class="num">Análises</th><th scope="col" class="num">Vendas</th><th scope="col">Registro de hoje</th><th scope="col">Roleta</th></tr></thead><tbody>' +
      (linhas.length ? linhas.map((l) => '<tr><th scope="row">' + esc(l.p.nome) + selo() + (l.p.ativo ? '' : ' <span class="chip" style="background:var(--redBg);color:var(--red)">Bloqueado</span>') + '</th><td class="num">' + l.rec + '</td><td class="num">' + l.ab + '</td><td class="num"' + (l.at ? ' style="color:var(--red);font-weight:700"' : '') + '>' + l.at + '</td><td class="num"' + (l.pa ? ' style="color:var(--red);font-weight:700"' : '') + '>' + l.pa + '</td><td class="num">' + l.an + '</td><td class="num">' + l.ve + '</td><td>' + (l.rg ? l.rg.ligacoes + ' lig. · ' + l.rg.whatsapp + ' WhatsApp · ' + l.rg.instagram + ' Insta' : '<span class="chip" style="background:var(--redBg);color:var(--red)">Sem registro</span>') + '</td><td>' + (l.p.recebe_contatos ? '<span class="chip" style="background:var(--okBg);color:var(--ok)">Recebendo</span>' : '<span class="chip" style="background:var(--soft);color:var(--muted)">Off</span>') + '</td></tr>').join('') : '<tr><td colspan="9" class="muted">Nenhum corretor cadastrado. Crie os acessos em <a href="#/equipe">Acessos da equipe</a>.</td></tr>') +
      '</tbody></table></div></div>' +
      '<div class="dupla">' + funilVendas(funil) +
      podio(rank, top) + '</div>' +
      '<div class="cartao"><div class="pad" style="padding:16px 20px 6px"><h2>Atividades recentes</h2></div><div class="lista">' + (ultimas.length ? ultimas.slice(0, 8).map((u) => '<div class="item"><span class="ponto" style="background:' + u[1] + '"></span><span class="cresce">' + esc(u[2]) + '</span><span class="small muted">' + relDia(isoDe(new Date(u[0]))) + '</span></div>').join('') : '<div class="vazio">Nenhuma atividade ainda.</div>') + '</div></div>';
  }

  const TROFEU = '<svg width="46" height="46" viewBox="0 0 24 24" aria-hidden="true"><path d="M7 3h10v5a5 5 0 01-10 0z" fill="#D9A92B" stroke="#8A6A12" stroke-width="1.2" stroke-linejoin="round"/><path d="M7 5H4v1.5A3.5 3.5 0 007.3 10M17 5h3v1.5A3.5 3.5 0 0116.7 10" fill="none" stroke="#8A6A12" stroke-width="1.4" stroke-linecap="round"/><path d="M12 13v4" stroke="#8A6A12" stroke-width="1.6"/><path d="M8 21h8l-1-4H9z" fill="#D9A92B" stroke="#8A6A12" stroke-width="1.2" stroke-linejoin="round"/></svg>';
  const medalha = (cor, borda) => '<svg width="38" height="38" viewBox="0 0 24 24" aria-hidden="true"><path d="M8 2l3 7M16 2l-3 7" stroke="#1F3A8A" stroke-width="2.2" stroke-linecap="round"/><circle cx="12" cy="15" r="6.5" fill="' + cor + '" stroke="' + borda + '" stroke-width="1.4"/><circle cx="12" cy="15" r="3.8" fill="none" stroke="' + borda + '" stroke-width="1"/></svg>';
  function podio(rankTodos, top, titulo, meuId) {
    if (!rankTodos.length) return '<div class="cartao pad"><h2>Ranking</h2><div class="muted" style="margin-top:8px">Sem corretores ainda.</div></div>';
    const rank = rankTodos.filter((r) => r.pts > 0).concat(rankTodos.filter((r) => r.pts <= 0));
    if (!rankTodos.some((r) => r.pts > 0)) return '<div class="cartao pad" style="display:flex;flex-direction:column;gap:10px"><div class="linha" style="justify-content:space-between"><h2>' + esc(titulo || 'Ranking da equipe') + '</h2><a class="small" href="#/pontos">Ver pontuação</a></div><div class="vazio" style="padding:18px 0">Ainda ninguém pontuou neste período. Os pontos entram quando o gestor aprova as ações comunicadas pelos corretores.</div></div>';
    const lugar = (r, pos) => {
      const cfg = { 1: ['1º', TROFEU, 120, 'linear-gradient(180deg,#F3E3B5,#E2C877)', '#6B4E00', 'Troféu'], 2: ['2º', medalha('#D9DDE4', '#7C8596'), 88, 'linear-gradient(180deg,#EEF0F4,#C9CED8)', '#3A4252', 'Medalha de prata'], 3: ['3º', medalha('#E3B48A', '#8A5226'), 64, 'linear-gradient(180deg,#F4DCC6,#D9A77E)', '#5E3315', 'Medalha de bronze'] }[pos];
      if (!r) return '<div style="flex:1;min-width:0;display:flex;flex-direction:column;align-items:center;gap:6px;text-align:center;opacity:.55"><span role="img" aria-label="' + cfg[5] + '">' + cfg[1] + '</span><span class="small muted">Vago</span><div style="width:100%;height:' + cfg[2] + 'px;border-radius:8px 8px 0 0;background:' + cfg[3] + ';color:' + cfg[4] + ';display:flex;align-items:flex-start;justify-content:center;padding-top:10px;font-weight:800;font-size:22px">' + cfg[0] + '</div></div>';
      return '<div style="flex:1;min-width:0;display:flex;flex-direction:column;align-items:center;gap:6px;text-align:center"><span role="img" aria-label="' + cfg[5] + '">' + cfg[1] + '</span>' + avatar(r.p, pos === 1 ? 60 : 50) + '<b style="font-size:14px;line-height:18px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:100%">' + esc(r.nome.split(' ')[0]) + selo() + '</b><span class="small muted">' + r.pts + ' pts · ' + cfg[5] + '</span><div style="width:100%;height:' + cfg[2] + 'px;border-radius:8px 8px 0 0;background:' + cfg[3] + ';color:' + cfg[4] + ';display:flex;align-items:flex-start;justify-content:center;padding-top:10px;font-weight:800;font-size:22px;border:1px solid rgba(0,0,0,.06)">' + cfg[0] + '</div></div>';
    };
    const resto = rank.slice(0).filter((r, k) => k >= 3 || r.pts <= 0);
    const vago = (r) => (r && r.pts > 0 ? r : null);
    return '<div class="cartao pad" style="display:flex;flex-direction:column;gap:14px"><div class="linha" style="justify-content:space-between"><h2>' + esc(titulo || 'Ranking da equipe') + '</h2><span class="small muted">Pontos aprovados pelo gestor</span></div>' +
      '<div style="display:flex;align-items:flex-end;gap:10px;padding:6px 4px 0;border-bottom:3px solid var(--line)">' + lugar(vago(rank[1]), 2) + lugar(vago(rank[0]), 1) + lugar(vago(rank[2]), 3) + '</div>' +
      (resto.length ? '<div class="lista">' + resto.map((r, i) => '<div class="linha" style="gap:10px;padding:8px 0"><b style="width:28px;text-align:center;color:var(--muted)">' + (i + 4) + 'º</b>' + avatar(r.p, 30) + '<span class="cresce">' + esc(r.nome) + selo() + '</span><b>' + r.pts + ' pts</b></div>').join('') + '</div>' : '') + '</div>';
  }

  const corTexto = (hex) => { const n = parseInt(hex.slice(1), 16); const r = n >> 16 & 255, g = n >> 8 & 255, b = n & 255; return (0.299 * r + 0.587 * g + 0.114 * b) > 150 ? '#1B2447' : '#FFFFFF'; };
  function funilVendas(funil, titulo) {
    const abertas = funil.filter((x) => x.e.tipo !== 'encerrado');
    const enc = funil.find((x) => x.e.tipo === 'encerrado');
    const n = abertas.length; const total = abertas.filter((x) => x.e.tipo !== 'concluido').reduce((a, x) => a + x.n, 0);
    // sequência lógica: do azul claro ao azul-petróleo, terminando no verde da venda concluída
    const RAMPA = ['#A9C3EC', '#7FA5E0', '#5A88D0', '#3D6FBC', '#2E62A0', '#246F8C', '#1E7A78', '#2A8562'];
    const abertasSemConc = abertas.filter((x) => x.e.tipo !== 'concluido').length;
    const tom = (x, i) => (x.e.tipo === 'concluido' ? '#2E8B57' : RAMPA[Math.round(i * (RAMPA.length - 2) / Math.max(1, abertasSemConc - 1))]);
    const faixas = abertas.map((x, i) => { const w = 100 - i * (55 / Math.max(1, n - 1)); const fundo = tom(x, i); const cor = corTexto(fundo);
      return '<div style="width:' + w.toFixed(1) + '%;margin:0 auto;height:38px;background:' + fundo + ';clip-path:polygon(0 0,100% 0,calc(100% - 14px) 100%,14px 100%);display:flex;align-items:center;justify-content:center;gap:8px;color:' + cor + ';font-size:13px;font-weight:650;white-space:nowrap;overflow:hidden;padding:0 18px"><span style="overflow:hidden;text-overflow:ellipsis">' + esc(x.e.nome) + '</span><b style="font-size:15px">' + x.n + '</b></div>'; }).join('');
    return '<div class="cartao pad" style="display:flex;flex-direction:column;gap:14px"><div class="linha" style="justify-content:space-between"><h2>' + esc(titulo || 'Funil de vendas') + '</h2><span class="small muted">' + total + ' cliente(s) em andamento agora</span></div>' +
      '<div role="img" aria-label="' + esc('Funil de vendas: ' + abertas.map((x) => x.e.nome + ' ' + x.n).join(', ')) + '" style="display:flex;flex-direction:column;gap:4px">' + faixas + '</div>' +
      (enc ? '<div class="small muted" style="text-align:center">Encerrados: ' + enc.n + '. Para mover os clientes, use o <a href="#/funil">Funil de clientes</a>.</div>' : '') + '</div>';
  }

  // ---------- cartões de metas (documentações, visitas, contatos, registro) ----------
  function kpisMetas(iv) {
    const dias = Math.round((dataDe(iv[1]) - dataDe(iv[0])) / 864e5) + 1;
    const ant = [addDias(iv[0], -dias), addDias(iv[0], -1)];
    const eVis = S.etapas.find((e) => /visita/i.test(e.nome) && /agend/i.test(e.nome)) || S.etapas.find((e) => /visita/i.test(e.nome));
    const alvo = (t) => { const k = t.lastIndexOf(' para '); return k >= 0 ? t.slice(k + 6).replace(/\.$/, '').trim() : ''; };
    const movsPara = (e) => (e ? (S.movs || []).filter((m) => alvo(m.texto) === e.nome || (numTent(e) && numNome(alvo(m.texto)) === numTent(e))) : []);
    const dDe = (iso) => isoDe(new Date(iso));
    const entre = (d, a, b) => d >= a && d <= b;
    // Documentações: as análises de crédito enviadas (aba Análises de crédito)
    const docsEm = (a, b) => S.analises.filter((x) => entre(dDe(x.enviado_em), a, b)).length;
    // Contatos: o que o sistema registrou sozinho ou o que o corretor anotou no dia, o que for maior (sem somar duas vezes)
    const dc = {}; const doDia = (dia, uid) => { const k = dia + '|' + uid; return (dc[k] = dc[k] || { dia, aut: { ligacoes: 0, whatsapp: 0 }, man: {} }); };
    (S.contatos || []).forEach((x) => { doDia(x.dia, x.uid).aut[x.canal]++; });
    S.registros.forEach((r) => { doDia(r.dia, r.corretor_id).man = r; });
    const ld = Object.values(dc).map((x) => [x.dia, Math.max(x.aut.ligacoes, x.man.ligacoes || 0) + Math.max(x.aut.whatsapp, x.man.whatsapp || 0) + (x.man.instagram || 0)]);
    const contEm = (a, b) => ld.reduce((t, x) => t + (entre(x[0], a, b) ? x[1] : 0), 0);
    // Visitas, pelo dia em que foram marcadas: agenda, etapa do funil ou ação aprovada. A mesma visita lançada em dois lugares no mesmo dia conta uma vez
    const dv = {}; const visita = (dia, uid, fonte) => { const k = dia + '|' + uid; const o = dv[k] = dv[k] || { dia, agenda: 0, funil: 0, pontos: 0 }; o[fonte]++; };
    S.compromissos.forEach((c) => { if (!c.geral && /\bvisit(a|as|ar)\b/i.test(c.titulo) && !/cancel/i.test(c.titulo)) visita(dDe(c.criado_em || c.quando), c.corretor_id, 'agenda'); });
    const jaMov = new Set(); movsPara(eVis).forEach((m) => { const d = dDe(m.criado_em); const k = d + '|' + m.cliente_id; if (jaMov.has(k)) return; jaMov.add(k); const c = S.clientes.find((x) => x.id === m.cliente_id); visita(d, c ? c.corretor_id : 'c' + m.cliente_id, 'funil'); });
    S.pontos.forEach((x) => { if (x.tipo === 'visita_agendada' && x.status === 'aprovado' && x.pontos > 0) visita(dDe(x.criado_em), x.corretor_id, 'pontos'); });
    const lv = Object.values(dv).map((o) => [o.dia, Math.max(o.agenda, o.funil, o.pontos)]);
    const visEm = (a, b) => lv.reduce((t, x) => t + (entre(x[0], a, b) ? x[1] : 0), 0);
    const passos = dias <= 31 ? 1 : 7; const pts = [];
    for (let d = iv[0]; d <= iv[1]; d = addDias(d, passos)) pts.push([d, addDias(d, passos - 1) > iv[1] ? iv[1] : addDias(d, passos - 1)]);
    const serie = (f) => pts.map((x) => f(x[0], x[1]));
    const cors = S.perfis.filter((p) => p.ativo && atendeContatos(p));
    const semRegEm = (d) => cors.filter((p) => !S.registros.some((r) => r.corretor_id === p.id && r.dia === d && (r.ligacoes || r.whatsapp || r.instagram))).length;
    const meta = (sem) => Math.max(dias > 0 && sem > 0 ? 1 : 0, Math.round((sem || 0) * dias / 7));
    const cfg = S.cfg || {};
    const delta = (cur, prev) => { if (!prev && !cur) return ['—', 'neutro']; if (!prev) return ['novo', 'sobe']; const v = Math.round((cur - prev) * 100 / prev); return [(v >= 0 ? '↑ ' : '↓ ') + Math.abs(v) + '%', v >= 0 ? 'sobe' : 'desce']; };
    const spark = (vals, cor) => { const n = vals.length; if (n < 2) return ''; const mx = Math.max(1, ...vals); const w = 110, h = 30;
      return '<svg width="' + w + '" height="' + h + '" viewBox="0 0 ' + w + ' ' + h + '" aria-hidden="true"><polyline fill="none" stroke="' + cor + '" stroke-width="2" stroke-linejoin="round" stroke-linecap="round" points="' + vals.map((v, i) => (2 + i * (w - 4) / (n - 1)).toFixed(1) + ',' + (h - 3 - v * (h - 6) / mx).toFixed(1)).join(' ') + '"/></svg>'; };
    const chip = (d) => '<span class="kchip ' + d[1] + '">' + d[0] + '</span>';
    const ICK = { doc: 'M7 3h7l4 4v14H7zM10 11h6M10 15h6', cal: 'M4 6h16v14H4zM4 10h16M8 3v5M16 3v5', pes: 'M12 12a4 4 0 100-8 4 4 0 000 8zM5 21a7 7 0 0114 0', ale: 'M12 3a9 9 0 110 18 9 9 0 010-18zM12 8v5M12 16.5v.5' };
    const card = (ic, bg, fg, rot, num, de, d, sp, href) => '<a class="kcard" href="' + href + '"><div class="linha" style="gap:12px;flex-wrap:nowrap"><span class="kic" style="background:' + bg + ';color:' + fg + '"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="' + ICK[ic] + '"/></svg></span><span class="kl">' + rot + '</span></div><div class="kv">' + num + (de != null ? ' <small>' + de + '</small>' : '') + '</div><div class="linha" style="justify-content:space-between;flex-wrap:nowrap">' + d + sp + '</div></a>';
    const docs = docsEm(iv[0], iv[1]), vis = visEm(iv[0], iv[1]), cont = contEm(iv[0], iv[1]); const sem = semRegEm(hoje());
    return '<div class="kmetas">' +
      card('doc', '#E3F0DF', '#3F7D3A', 'Documentações no período', docs, 'de ' + meta(cfg.meta_docs_semana), chip(delta(docs, docsEm(ant[0], ant[1]))), spark(serie(docsEm), '#3F8A45'), '#/analises') +
      card('cal', '#DFE9F6', '#2F5F9E', 'Visitas agendadas', vis, 'de ' + meta(cfg.meta_visitas_semana), chip(delta(vis, visEm(ant[0], ant[1]))), spark(serie(visEm), '#4A7FC1'), '#/agenda') +
      card('pes', '#F7E1D3', '#A5532A', 'Contatos feitos', cont, null, chip(delta(cont, contEm(ant[0], ant[1]))), spark(serie(contEm), '#D9773E'), '#/funil') +
      card('ale', '#F6DEDB', '#9B2C22', 'Sem registro hoje', sem, sem === 1 ? 'corretor' : 'corretores', '<span class="kchip ' + (sem ? 'alerta' : 'sobe') + '">' + (sem ? 'Atenção' : 'Tudo certo') + '</span>', spark(pts.length > 1 ? pts.map((x) => semRegEm(x[1] > hoje() ? hoje() : x[1])) : [], '#C0392B'), '#/painel') +
      '</div>' + (pode('painel') ? '<div class="small muted" style="margin-top:-6px">Metas por semana: ' + (cfg.meta_docs_semana || 0) + ' documentações e ' + (cfg.meta_visitas_semana || 0) + ' visitas. <button type="button" class="link-btn" data-a="editarMetas">Mudar metas</button></div>' : '');
  }
  function janelaMetas() {
    const c = S.cfg || {};
    return () => '<form class="janela" role="dialog" aria-label="Metas da equipe" data-sub="salvarMetas"><h2>Metas da equipe por semana</h2><div class="small muted">O painel ajusta a meta ao período escolhido (por exemplo, 30 dias = meta semanal × 4,3).</div>' +
      '<label class="campo">Documentações enviadas por semana<input class="inp" type="number" min="0" max="10000" id="mt-doc" value="' + (c.meta_docs_semana || 0) + '"></label>' +
      '<label class="campo">Visitas agendadas por semana<input class="inp" type="number" min="0" max="10000" id="mt-vis" value="' + (c.meta_visitas_semana || 0) + '"></label>' +
      '<div class="linha" style="justify-content:flex-end;gap:8px"><button type="button" class="btn" data-a="fecharModal">Cancelar</button><button type="submit" class="btn pri">Salvar</button></div></form>';
  }

  // ---------- FUNIL ----------
  function clientesVisiveis() {
    const q = semAcento(S.f.busca).toLowerCase().trim();
    return S.clientes.filter((c) => (!S.modoCor || c.corretor_id === S.eu.id) && (!S.f.origem || c.origem === S.f.origem) && (!S.f.etiqueta || (c.etiquetas || []).indexOf(S.f.etiqueta) >= 0) && (!S.f.corretor || c.corretor_id === S.f.corretor) &&
      (!q || semAcento([c.nome, c.telefone, c.empreendimento].join(' ')).toLowerCase().indexOf(q) >= 0));
  }
  function pgFunil() {
    const cs = clientesVisiveis(); const h = hoje();
    const todasEtq = Object.keys(TAGC).concat(...S.clientes.map((c) => (c.etiquetas || []).filter((t) => !TAGC[t]))).filter((v, i, a) => a.indexOf(v) === i);
    const filtro = !!(S.f.busca || S.f.origem || S.f.etiqueta || S.f.corretor);
    return '<div class="linha"><div class="cresce" style="display:flex;flex-direction:column;gap:4px"><h1>Funil de clientes</h1><div class="muted small"><span class="so-pc">Clique no cliente para ver os detalhes. Arraste o cartão para mudar de etapa.</span><span class="so-cel">Toque no cliente para ver os detalhes. Segure o cartão e arraste para mudar de etapa.</span></div></div><button type="button" class="btn pri" data-a="novoCliente">+ Novo cliente</button>' + (pode('etapas') ? '<button type="button" class="btn" data-a="etapas">Personalizar etapas</button><button type="button" class="btn" data-a="abrirTextos">Mensagens do WhatsApp</button>' + (faltamEtapasTent().length ? '<button type="button" class="btn" data-a="criarEtapasTent">Criar etapas de tentativa</button>' : '') : '') + '</div>' +
      '<div class="cartao linha" style="padding:10px 14px"><div style="flex:1 1 240px"><label class="sr" for="f-busca">Buscar cliente</label><input class="inp" id="f-busca" data-in="busca" value="' + esc(S.f.busca) + '" placeholder="Buscar por nome, telefone ou empreendimento"></div>' +
      '<label class="linha small muted" style="gap:8px">Origem<select class="inp" id="f-origem" data-ch="origem" style="width:auto;height:40px"><option value="">Todas</option>' + ORIGENS.map((o) => '<option' + (o === S.f.origem ? ' selected' : '') + '>' + o + '</option>').join('') + '</select></label>' +
      '<label class="linha small muted" style="gap:8px">Etiqueta<select class="inp" id="f-etq" data-ch="etiqueta" style="width:auto;height:40px"><option value="">Todas</option>' + todasEtq.map((o) => '<option' + (o === S.f.etiqueta ? ' selected' : '') + '>' + esc(o) + '</option>').join('') + '</select></label>' +
      (ehGestor() ? '<label class="linha small muted" style="gap:8px">Corretor<select class="inp" id="f-cor" data-ch="corretor" style="width:auto;height:40px"><option value="">Todos</option>' + S.perfis.filter(atendeContatos).map((p) => '<option value="' + p.id + '"' + (p.id === S.f.corretor ? ' selected' : '') + '>' + esc(p.nome) + '</option>').join('') + '</select></label>' : '') +
      (filtro ? '<button type="button" class="btn lnk" data-a="limparFiltros">Limpar filtros</button>' : '') + '</div>' +
      (S.bloqueio ? '<div class="aviso erro linha" role="alert"><span class="cresce">' + esc(S.bloqueio) + '</span><button type="button" class="btn lnk" data-a="fecharBloqueio" style="color:var(--red)">Fechar</button></div>' : '') +
      '<div class="kanban" id="kanban">' + etapasOrd().map((e) => {
        const lista = cs.filter((c) => c.etapa_id === e.id);
        return '<section class="coluna" data-eid="' + e.id + '" aria-label="' + esc(e.nome) + '"><div class="faixa" style="background:' + corOk(e.cor) + '"></div><div class="cab"><span>' + esc(e.nome) + '</span><span class="n">' + lista.length + '</span></div><div class="cards">' +
          (lista.length ? lista.slice(0, limiteCol(e.id)).map((c) => cardCliente(c, e, h)).join('') + (lista.length > limiteCol(e.id) ? '<button type="button" class="btn peq" data-a="maisCol" data-id="' + e.id + '">Mostrar mais (' + (lista.length - limiteCol(e.id)) + ')</button>' : '') : '<div class="solte">Solte um cartão aqui</div>') + '</div></section>';
      }).join('') + '</div>' +
      '<div class="linha small muted"><span class="atraso" style="margin:0"></span>Retorno atrasado</div>';
  }
  // coluna com centenas de cartões deixava o celular lento: mostra 40 e o resto a pedido (a busca acha todos)
  const limiteCol = (id) => (S.maisCol && S.maisCol[id]) || 40;
  function cardCliente(c, e, h) {
    const t = (c.etiquetas || [])[0];
    const late = aberto(c) && c.retorno_em && c.retorno_em < h; const st = sinalTent(c);
    return '<button type="button" class="card" data-cid="' + c.id + '" data-a="abrirCliente" style="background:color-mix(in srgb,' + corOk(e.cor) + ' 11%,var(--card));border:1px solid color-mix(in srgb,' + corOk(e.cor) + ' 32%,var(--line));border-left:4px solid ' + corOk(e.cor) + '" aria-label="' + esc(c.nome + ', ' + e.nome + (late ? ', retorno atrasado' : '')) + '">' +
      '<span class="nome"><span style="flex:1;min-width:0">' + esc(c.nome) + '</span>' + (late ? '<span class="atraso" title="Retorno atrasado"></span>' : '') + '</span>' +
      (t ? '<span style="display:flex;flex-wrap:wrap;gap:4px">' + (c.etiquetas || []).slice(0, 4).map((x) => '<span class="etq" style="background:' + tagCor(x)[0] + ';color:' + tagCor(x)[1] + '">' + esc(x) + '</span>').join('') + ((c.etiquetas || []).length > 4 ? '<span class="etq" style="background:var(--soft);color:var(--muted)">+' + ((c.etiquetas || []).length - 4) + '</span>' : '') + '</span>' : '') +
      (st ? '<span class="etq" style="align-self:flex-start;' + (st.t === 'feita' ? 'background:var(--soft);color:var(--muted)' : 'background:var(--warnBg);color:var(--warn)') + '">' + esc(st.curto) + '</span>' : '') +
      (ehGestor() ? '<span class="sub">' + esc(nomeDe(c.corretor_id)) + '</span>' : '') + '</button>';
  }
  // ---------- mensagens prontas e sequência de tentativas ----------
  // O gestor muda os textos na tela; sem texto salvo, vale o padrão daqui.
  const MSG_PADRAO = {
    tentativa_1: 'Olá, {nome}! Aqui é {corretor}, da Eleva Evolução Imobiliária. Vi o seu interesse {imovel}. Posso te ajudar a encontrar o imóvel ideal?',
    tentativa_2: 'Oi, {nome}! Aqui é {corretor}, da Eleva. Te mandei uma mensagem sobre o seu interesse {imovel} e ainda não conseguimos conversar. Qual é o melhor horário para falar com você?',
    tentativa_3: 'Olá, {nome}! Aqui é {corretor}, da Eleva. Tentei falar com você algumas vezes e não quero incomodar. Você ainda está procurando imóvel? Me responde com um sim ou um não, que eu sigo daqui.',
    tentativa_4: 'Oi, {nome}! Aqui é {corretor}, da Eleva. Surgiram novas opções de imóveis e lembrei de você. Quer que eu te mande?',
    tentativa_5: 'Olá, {nome}! Aqui é {corretor}, da Eleva. Esta é a minha última mensagem por enquanto. Quando quiser retomar a busca pelo seu imóvel, é só me chamar aqui.',
    documentos: 'Olá, {nome}! Tudo bem? Para seguir com a sua análise de crédito, ainda faltam alguns documentos. Consegue me enviar hoje?',
    visita: 'Olá, {nome}! Passando para confirmar a nossa visita. Qual horário fica melhor para você?'
  };
  // "Em tentativa" é a primeira; "2ª tentativa", "3ª tentativa"... são as seguintes
  const numNome = (t) => { const m = /^\s*([1-5])\s*[ªºa]?\s*tentativa/i.exec(t || ''); return m ? +m[1] : /^\s*em tentativa/i.test(t || '') ? 1 : 0; };
  const numTent = (e) => (e && e.tipo === 'normal' ? numNome(e.nome) : 0);
  const etapaTent = (n) => etapasOrd().find((e) => numTent(e) === n) || null;
  const maxTent = () => Math.max(3, ...S.etapas.map(numTent));
  const faltamEtapasTent = () => [1, 2, 3].filter((n) => !etapaTent(n));
  const nomeMsg = (k) => (k === 'documentos' ? 'Cobrar documentos' : k === 'visita' ? 'Confirmar visita' : k.slice(-1) + 'ª tentativa');
  const tiposMsg = () => Array.from({ length: maxTent() }, (_, i) => 'tentativa_' + (i + 1)).concat(['documentos', 'visita']);
  const textoMsg = (k) => (S.msgs && S.msgs[k]) || MSG_PADRAO[k] || '';
  function montarMsg(k, c) {
    let n = String(c.nome || '').trim().split(/\s+/)[0] || '';
    if (!/^[A-Za-zÀ-ÿ]/.test(n)) n = '';   // contato salvo só com número ou emoji
    else if (n === n.toUpperCase() || n === n.toLowerCase()) n = n.charAt(0).toUpperCase() + n.slice(1).toLowerCase();
    const troca = { nome: n, corretor: S.eu.nome.split(' ')[0], imovel: c.empreendimento ? 'no ' + c.empreendimento : 'em um dos nossos imóveis' };
    return textoMsg(k).replace(/\{(nome|corretor|imovel)\}/g, (_, x) => troca[x]).replace(/,?\s+([!?.,])/g, '$1');
  }
  const linkWa = () => { const w = S.wa || {}; const c = S.clientes.find((x) => x.id === w.cid); return 'https://wa.me/' + (c ? fone55(c.telefone) : '') + '?text=' + encodeURIComponent(w.txt || ''); };
  const nTent = (c) => ((S.tent && S.tent[c.id]) || { n: c.tentou_whatsapp ? 1 : 0 }).n;
  // O que falta fazer com este contato na sequência; null quando ele já saiu das tentativas (respondeu, visita...)
  function sinalTent(c) {
    const e = etapa(c.etapa_id); const n = nTent(c), max = maxTent(), aqui = numTent(e);
    if (!e || !n || !(e.tipo === 'novo' || aqui)) return null;
    const alvo = etapaTent(Math.min(n, max));
    if (alvo && aqui < Math.min(n, max)) return { t: 'mover', alvo, curto: 'Mudar para ' + alvo.nome };
    if (n >= max) return { t: 'fim', curto: 'Tentativas esgotadas' };
    if (!alvo && n > aqui) return { t: 'criar', curto: n + 'ª tentativa feita' };
    if (c.retorno_em && c.retorno_em <= hoje()) return { t: 'fazer', curto: 'Fazer ' + (n + 1) + 'ª tentativa' };
    return { t: 'feita', curto: n + 'ª tentativa feita' };
  }
  function blocoTentativas(c, fone) {
    if (!fone) return '<div style="display:flex;flex-direction:column;gap:8px"><div class="rotulo">Tentativas de contato</div><span class="muted small">Sem telefone cadastrado.</span></div>';
    const n = nTent(c), max = maxTent(), prox = Math.min(n + 1, max); const s = sinalTent(c);
    const passos = Array.from({ length: max }, (_, i) => '<span class="chip" style="' + (i < n ? 'background:var(--okBg);color:var(--ok)' : 'background:var(--soft);color:var(--muted)') + '">' + (i < n ? '✓ ' : '') + (i + 1) + 'ª</span>').join('');
    let aviso = '';
    if (s && s.t === 'mover') aviso = '<div class="aviso info" role="status" style="display:flex;flex-direction:column;gap:8px"><span>' + n + 'ª tentativa feita. Mude o cliente de etapa.</span><button type="button" class="btn pri" data-a="mover" data-eid="' + s.alvo.id + '">Mudar para ' + esc(s.alvo.nome) + '</button></div>';
    else if (s && s.t === 'criar') aviso = '<div class="aviso info" role="status" style="display:flex;flex-direction:column;gap:8px"><span>' + n + 'ª tentativa feita, mas o funil ainda não tem essa etapa.</span>' + (pode('etapas') ? '<button type="button" class="btn pri" data-a="criarEtapasTent">Criar etapas de tentativa</button>' : '<span class="small">Peça ao gestor para criar.</span>') + '</div>';
    else if (s && s.t === 'fim') aviso = '<div class="aviso info" role="status">As ' + max + ' tentativas foram feitas. Se ele não responder, ' + (c.tentou_ligacao ? 'você já pode encerrar.' : 'tente uma ligação antes de encerrar.') + '</div>';
    else if (s && s.t === 'fazer') aviso = '<div class="aviso info" role="status">Sem resposta até agora? Está na hora da ' + (n + 1) + 'ª tentativa.</div>';
    return '<div style="display:flex;flex-direction:column;gap:8px"><div class="rotulo">Tentativas de contato</div><div class="linha" style="gap:6px">' + passos + '<span class="small muted">' + (n > max ? n + ' mensagens enviadas' : n + ' de ' + max + ' por WhatsApp') + '</span></div>' + aviso +
      '<div class="linha" style="gap:8px"><button type="button" class="btn cresce" data-a="abrirMsg" data-k="tentativa_' + prox + '">' + (n >= max ? 'Enviar outra mensagem' : 'Enviar ' + prox + 'ª tentativa') + '</button><a class="btn cresce" href="tel:+' + fone + '" data-a="tentar" data-k="ligacao" style="' + (c.tentou_ligacao ? 'background:var(--okBg);color:var(--ok);border-color:var(--okBg)' : '') + '">' + (c.tentou_ligacao ? '✓ Ligação' : 'Ligar') + '</a></div>' +
      '<div class="rotulo" style="margin-top:6px">Outras mensagens prontas</div>' + ['documentos', 'visita'].map((k) => '<button type="button" class="msg" style="background:none;text-align:left;font:inherit;cursor:pointer" data-a="abrirMsg" data-k="' + k + '"><b style="font-size:14px">' + nomeMsg(k) + '</b><span class="small muted">' + esc(montarMsg(k, c).slice(0, 90)) + '…</span></button>').join('') + '</div>';
  }
  function janelaMsg() {
    return () => { const w = S.wa || {}; const c = S.clientes.find((x) => x.id === w.cid); if (!c) return '';
      return '<div class="janela" role="dialog" aria-label="Mensagem para o WhatsApp"><h2>Mensagem para ' + esc(c.nome) + '</h2><label class="campo">Mensagem pronta<select class="inp" id="wa-tipo" data-ch="waTipo">' + tiposMsg().map((k) => '<option value="' + k + '"' + (k === w.tipo ? ' selected' : '') + '>' + nomeMsg(k) + '</option>').join('') + '</select></label>' +
        '<label class="campo">Texto que vai para o cliente<textarea class="inp" id="wa-txt" data-in="waTxt" rows="6" maxlength="1500" style="height:auto;padding:10px 12px;line-height:1.5;resize:vertical">' + esc(w.txt) + '</textarea></label><div class="small muted">O que você mudar aqui vale só para esta mensagem.</div>' +
        '<div class="linha" style="justify-content:flex-end;gap:8px;flex-wrap:wrap">' + (pode('etapas') ? '<button type="button" class="btn lnk" data-a="editarMsgs" style="margin-right:auto">Mudar textos padrão</button>' : '') + '<button type="button" class="btn" data-a="fecharModal">Cancelar</button><a class="btn pri" id="wa-link" href="' + esc(linkWa()) + '" target="_blank" rel="noopener" data-a="enviarWa">Abrir no WhatsApp</a></div></div>'; };
  }
  function janelaTextos() {
    return () => '<form class="janela larga" role="dialog" aria-label="Textos padrão do WhatsApp" data-sub="salvarMsgs"><h2>Textos padrão do WhatsApp</h2><div class="small muted">Valem para toda a equipe. O sistema troca {nome} pelo primeiro nome do cliente, {corretor} pelo nome de quem envia e {imovel} por "no" + empreendimento (ou "em um dos nossos imóveis").</div>' +
      tiposMsg().map((k) => '<label class="campo">' + nomeMsg(k) + '<textarea class="inp" id="mp-' + k + '" rows="3" maxlength="1500" required style="height:auto;padding:10px 12px;line-height:1.5;resize:vertical">' + esc(textoMsg(k)) + '</textarea></label>').join('') +
      '<div class="linha" style="justify-content:flex-end;gap:8px"><button type="button" class="btn" data-a="fecharModal">Cancelar</button><button type="submit" class="btn pri">Salvar textos</button></div></form>';
  }
  // O que ainda falta da sequência ('' quando já tentou tudo e pode encerrar sem explicar)
  function faltaTentar(c) {
    const n = Math.max(0, maxTent() - nTent(c)); const p = [];
    if (n) p.push(n + (n === 1 ? ' tentativa' : ' tentativas') + ' por WhatsApp');
    if (!c.tentou_ligacao) p.push('1 ligação');
    return p.join(' e ');
  }
  const MOTIVOS_ENC = ['Cliente desistiu', 'Comprou em outro lugar', 'Sem condições de compra agora', 'Pediu para não receber contato', 'Número errado ou não existe', 'Contato repetido', 'Outro motivo'];
  const encTxt = (m) => (m === 'Outro motivo' ? 'Qual foi o motivo?' : 'Detalhes (opcional)');
  function janelaEncerrar() {
    return () => { const w = S.enc || {}; const c = S.clientes.find((x) => x.id === w.cid); if (!c) return '';
      return '<form class="janela" role="dialog" aria-label="Encerrar cliente" data-sub="encerrar"><h2>Encerrar ' + esc(c.nome) + '</h2><div class="aviso info">Ainda por fazer: ' + faltaTentar(c) + '. Para encerrar agora, informe o motivo.</div>' +
        '<label class="campo">Motivo<select class="inp" id="en-mot" data-ch="encMudou" required><option value="">Selecione o motivo</option>' + MOTIVOS_ENC.map((m) => '<option' + (m === w.motivo ? ' selected' : '') + '>' + m + '</option>').join('') + '</select></label>' +
        '<label class="campo"><span id="en-det-txt">' + esc(encTxt(w.motivo)) + '</span><textarea class="inp" id="en-det" data-in="encMudou" rows="3" maxlength="400" style="height:auto;padding:10px 12px;line-height:1.5;resize:vertical">' + esc(w.det) + '</textarea></label>' +
        '<div class="small muted">O motivo fica no histórico do cliente.</div><div class="linha" style="justify-content:flex-end;gap:8px"><button type="button" class="btn" data-a="fecharModal">Cancelar</button><button type="submit" class="btn pri">Encerrar cliente</button></div></form>'; };
  }
  function encMudou() { if (!S.enc) return; S.enc.motivo = val('en-mot'); S.enc.det = val('en-det'); const t = document.getElementById('en-det-txt'); if (t) t.textContent = encTxt(S.enc.motivo); }
  function painelCliente() {
    const c = S.clientes.find((x) => x.id === S.sel); if (!c) return '';
    const e = etapa(c.etapa_id) || { nome: '—', cor: '#8791A5', tipo: 'normal' };
    const ord = etapasOrd(); const i = ord.findIndex((x) => x.id === c.etapa_id);
    const prox = ord.slice(i + 1).find((x) => x.tipo === 'normal' || x.tipo === 'concluido');
    const ant = ord.slice(0, Math.max(0, i)).reverse().find((x) => x.tipo !== 'encerrado');
    const enc = etapaTipo('encerrado');
    const fone = fone55(c.telefone);
    const notas = S.notas[c.id];
    const etqs = Object.keys(TAGC).concat((c.etiquetas || []).filter((t) => !TAGC[t]));
    const late = aberto(c) && c.retorno_em && c.retorno_em < hoje();
    return '<div class="veu" data-a="fecharCliente"></div><aside class="painel" role="dialog" aria-label="Detalhes do cliente">' +
      '<div class="linha" style="align-items:flex-start"><div class="cresce" style="display:flex;flex-direction:column;gap:8px"><div style="font-size:20px;font-weight:650;line-height:26px">' + esc(c.nome) + '</div><div class="linha" style="gap:6px"><span class="chip" style="background:color-mix(in srgb,' + corOk(e.cor) + ' 18%,var(--card));color:var(--txt);border-left:3px solid ' + corOk(e.cor) + '">' + esc(e.nome) + '</span>' +
      (aberto(c) ? '<span class="chip" style="background:var(--soft);color:var(--muted)">' + (diasDesde(c.etapa_desde) === 0 ? 'Entrou hoje na etapa' : 'Há ' + diasDesde(c.etapa_desde) + ' dia(s) na etapa') + '</span>' : '') +
      (late ? '<span class="chip" style="background:var(--redBg);color:var(--red)">Retorno atrasado</span>' : '') + '</div></div><button type="button" class="icone-btn" data-a="fecharCliente" aria-label="Fechar detalhes" style="font-size:22px">×</button></div>' +
      '<div class="dados"><div><span class="muted">Telefone</span><b>' + esc(c.telefone || '—') + '</b></div><div><span class="muted">Empreendimento</span><b style="text-align:right">' + esc(c.empreendimento || '—') + '</b></div><div><span class="muted">Origem</span><b>' + esc(c.origem || '—') + '</b></div><div><span class="muted">Corretor</span><b>' + (perfil(c.corretor_id) ? esc(perfil(c.corretor_id).nome) + selo() : '—') + '</b></div><div><span class="muted">Entrou em</span><b>' + fmtD(new Date(c.criado_em)) + '</b></div></div>' +
      (pode('clientes') ? '<label class="campo">Passar para outro corretor<select class="inp" id="p-cor" data-ch="trocarCorretor">' + S.perfis.filter((p) => atendeContatos(p) && p.ativo).map((p) => '<option value="' + p.id + '"' + (p.id === c.corretor_id ? ' selected' : '') + '>' + esc(p.nome) + '</option>').join('') + '</select></label>' : '') +
      blocoTentativas(c, fone) +
      '<div style="display:flex;flex-direction:column;gap:8px"><div class="rotulo">Etapa</div>' +
      (prox && aberto(c) ? '<button type="button" class="btn pri" data-a="mover" data-eid="' + prox.id + '">Mover para ' + esc(prox.nome) + '</button>' : '') +
      '<label class="campo"><span class="small muted" style="font-weight:400">Ou escolha a etapa</span><select class="inp" id="p-etapa" data-ch="moverPara">' + ord.map((x) => '<option value="' + x.id + '"' + (x.id === c.etapa_id ? ' selected' : '') + '>' + esc(x.nome) + '</option>').join('') + '</select></label>' +
      '<div class="linha" style="gap:8px">' + (ant ? '<button type="button" class="btn cresce" data-a="mover" data-eid="' + ant.id + '">' + (e.tipo === 'encerrado' || e.tipo === 'concluido' ? 'Reabrir' : 'Voltar etapa') + '</button>' : '') +
      (enc && e.tipo !== 'encerrado' ? '<button type="button" class="btn cresce perigo" data-a="mover" data-eid="' + enc.id + '">Encerrar</button>' : '') + '</div>' +
      (faltaTentar(c) && e.tipo !== 'encerrado' && e.tipo !== 'concluido' ? '<div class="small muted">Por fazer: ' + faltaTentar(c) + '. Para encerrar agora, o sistema pede o motivo.</div>' : '') +
      (e.tipo === 'encerrado' && c.encerrado_motivo ? '<div class="aviso info">Motivo do encerramento: ' + esc(c.encerrado_motivo) + '</div>' : '') + '</div>' +
      '<div style="display:flex;flex-direction:column;gap:8px"><div class="rotulo">Próximo retorno</div><div class="linha" style="gap:8px"><input class="inp" type="date" id="p-ret" data-ch="retorno" value="' + (c.retorno_em || '') + '" style="flex:1 1 160px">' + (c.retorno_em ? '<button type="button" class="btn peq" data-a="adiar">Adiar 1 dia</button><button type="button" class="btn peq" data-a="semRetorno">Sem retorno</button>' : '') + '</div></div>' +
      '<div style="display:flex;flex-direction:column;gap:8px"><div class="rotulo">Etiquetas</div><div class="linha" style="gap:6px">' + etqs.map((t) => { const on = (c.etiquetas || []).indexOf(t) >= 0; return '<button type="button" class="btn peq" aria-pressed="' + on + '" data-a="etiqueta" data-t="' + esc(t) + '" style="border-radius:18px;' + (on ? 'background:' + tagCor(t)[0] + ';color:' + tagCor(t)[1] + ';border-color:' + tagCor(t)[1] : '') + '">' + (on ? '✓ ' : '') + esc(t) + '</button>'; }).join('') + '</div>' +
      '<form class="linha" style="gap:6px" data-sub="novaEtiqueta"><label class="sr" for="n-etq">Nova etiqueta</label><input class="inp" id="n-etq" maxlength="24" placeholder="Criar etiqueta" style="flex:1 1 140px"><button class="btn peq" type="submit">Criar</button></form><div class="small muted">Toque em quantas etiquetas quiser. Todas aparecem no cartão.</div></div>' +
      '<div style="display:flex;flex-direction:column;gap:10px"><div class="rotulo">Anotações e histórico</div><form class="linha" style="gap:6px" data-sub="novaNota"><label class="sr" for="n-nota">Nova anotação</label><input class="inp" id="n-nota" placeholder="Escreva uma anotação" style="flex:1 1 160px"><button class="btn pri peq" type="submit">Salvar</button></form>' +
      (notas == null ? simboloCarregando(32) : notas.length ? notas.map((n) => '<div class="nota"><div class="small muted">' + fmtDH(n.criado_em) + ' · ' + esc(nomeDe(n.autor_id)) + '</div><div style="color:' + (n.auto ? 'var(--muted)' : 'var(--txt)') + '">' + esc(n.texto) + '</div></div>').join('') : '<div class="small muted">Nenhuma anotação ainda.</div>') + '</div>' +
      '<button type="button" class="btn" data-a="comunicarCliente" data-id="' + c.id + '">Comunicar ação ao gestor (pontuação)</button>' + (pode('clientes') ? '<button type="button" class="btn perigo" data-a="excluirCliente">Excluir cliente</button>' : '') + '</aside>';
  }
  async function carregarNotas(id) {
    try { const r = await sb.from('notas').select('*').eq('cliente_id', id).order('criado_em', { ascending: false }).limit(200); S.notas[id] = ok(r) || []; } catch (e) { S.notas[id] = []; toast(msgErro(e), true); }
    renderLeve();
  }
  async function nota(id, texto, auto) {
    const r = await sb.from('notas').insert({ cliente_id: id, texto, auto: !!auto, autor_id: S.eu.id }).select().single();
    if (!r.error && S.notas[id]) S.notas[id].unshift(r.data);
    if (!r.error && auto && /^(Tentativa por |Mensagem enviada)/.test(texto)) (S.contatos = S.contatos || []).push(contatoDe({ criado_em: new Date().toISOString(), autor_id: S.eu.id, texto }));
  }
  async function atualizarCliente(id, campos, textoNota) {
    const r = await sb.from('clientes').update(campos).eq('id', id).select().single();
    if (r.error) throw r.error;
    const i = S.clientes.findIndex((c) => c.id === id); if (i >= 0) S.clientes[i] = r.data;
    if (textoNota) await nota(id, textoNota, true);
    return r.data;
  }
  async function moverCliente(id, eid, motivo) {
    const c = S.clientes.find((x) => x.id === id); const e = etapa(eid);
    if (!c || !e || c.etapa_id === eid) return;
    if (e.tipo === 'encerrado' && faltaTentar(c) && !motivo) { S.enc = { cid: id, eid, motivo: '', det: '' }; S.modal = janelaEncerrar(); render(); return; }
    const de = etapa(c.etapa_id);
    try {
      const campos = { etapa_id: eid, retorno_em: e.prazo_dias == null ? null : addDias(hoje(), e.prazo_dias) };
      if (motivo) campos.encerrado_motivo = motivo;
      await atualizarCliente(id, campos, 'Etapa: ' + (de ? de.nome : '—') + ' para ' + e.nome + '.');
      if (motivo) await nota(id, 'Encerrado antes das tentativas. Motivo: ' + motivo, true);
      S.bloqueio = ''; render(); return true;
    } catch (er) { toast(/encerrado_motivo/i.test(String(er && er.message)) ? 'Falta atualizar o banco de dados para encerrar com motivo.' : msgErro(er), true); render(); return false; }
  }

  // ---------- TAREFAS ----------
  function pgTarefas() {
    const h = hoje();
    const meus = S.clientes.filter((c) => c.corretor_id === S.eu.id && aberto(c) && c.retorno_em && c.retorno_em <= h);
    const comps = S.compromissos.filter((c) => c.corretor_id === S.eu.id && !c.feito && isoDe(new Date(c.quando)) <= h);
    const tars = S.tarefas.filter((t) => t.corretor_id === S.eu.id && (t.dia <= h && (!t.feito || t.dia === h)));
    const itens = [];
    meus.forEach((c) => itens.push({ k: 'r' + c.id, tipo: 'ret', id: c.id, atras: c.retorno_em < h, quando: c.retorno_em < h ? relDia(c.retorno_em) : 'Hoje', titulo: 'Retornar para ' + c.nome, sub: (etapa(c.etapa_id) || {}).nome || '', tag: ['Retorno', '#E7E9EE', '#3A4252'], feito: false }));
    comps.forEach((c) => { const d = isoDe(new Date(c.quando)); itens.push({ k: 'c' + c.id, tipo: 'comp', id: c.id, atras: d < h, quando: (d < h ? relDia(d) + ', ' : '') + fmtH(new Date(c.quando)), titulo: c.titulo, sub: 'Agenda', tag: ['Agenda', '#FAD9C4', '#7A3510'], feito: false }); });
    tars.forEach((t) => itens.push({ k: 't' + t.id, tipo: 'tar', id: t.id, atras: t.dia < h && !t.feito, quando: t.dia < h ? relDia(t.dia) : 'Hoje', titulo: t.titulo, sub: 'Tarefa', tag: ['Tarefa', '#DCE9F7', '#17406F'], feito: t.feito }));
    const atras = itens.filter((x) => x.atras); const hojeI = itens.filter((x) => !x.atras);
    const feitas = itens.filter((x) => x.feito).length;
    const linha = (x) => '<div class="item"><button type="button" role="checkbox" aria-checked="' + x.feito + '" data-a="concluir" data-tipo="' + x.tipo + '" data-id="' + x.id + '" aria-label="Marcar como feita: ' + esc(x.titulo) + '" style="width:44px;height:44px;border:0;background:transparent;display:flex;align-items:center;justify-content:center;flex-shrink:0;margin-left:-10px"><span style="width:24px;height:24px;border-radius:7px;border:2px solid ' + (x.feito ? 'var(--accent)' : 'var(--line2)') + ';background:' + (x.feito ? 'var(--accent)' : 'transparent') + ';color:var(--onAccent);display:flex;align-items:center;justify-content:center;font-size:15px">' + (x.feito ? '✓' : '') + '</span></button><div class="cresce" style="display:flex;flex-direction:column;gap:2px"><span style="font-weight:500;' + (x.feito ? 'text-decoration:line-through;color:var(--muted)' : '') + '">' + esc(x.titulo) + '</span><span class="small muted">' + esc(x.quando) + (x.sub ? ' · ' + esc(x.sub) : '') + '</span>' + (x.tipo === 'ret' ? '<button type="button" class="btn lnk small" data-a="abrirCliente" data-cid="' + x.id + '" style="align-self:flex-start;padding:0;min-height:30px">Abrir cliente →</button>' : '') + '</div><span class="chip" style="background:' + x.tag[1] + ';color:' + x.tag[2] + '">' + x.tag[0] + '</span></div>';
    const comLimite = (l, k) => { const n = (S.maisTar && S.maisTar[k]) || 50; return l.slice(0, n).map(linha).join('') + (l.length > n ? '<div class="item"><button type="button" class="btn peq" data-a="maisTar" data-k="' + k + '">Mostrar mais (' + (l.length - n) + ')</button></div>' : ''); };
    return '<div style="display:flex;flex-direction:column;gap:4px"><h1>' + (ehGestor() ? 'Minhas tarefas' : 'Tarefas do dia') + '</h1><div class="muted">Retornos do funil, compromissos da agenda e tarefas que você anotar.</div></div>' +
      '<div class="cartao pad" style="display:flex;flex-direction:column;gap:10px"><div class="linha" style="justify-content:space-between"><b>' + feitas + ' de ' + itens.length + ' feitas</b><span class="small" style="color:' + (atras.length ? 'var(--red)' : 'var(--muted)') + '">' + (atras.length ? atras.length + ' atrasada(s)' : 'Nada atrasado') + '</span></div><div style="height:8px;border-radius:4px;background:var(--soft)"><div style="width:' + (itens.length ? Math.round(100 * feitas / itens.length) : 0) + '%;height:8px;border-radius:4px;background:var(--accent)"></div></div>' +
      '<form class="linha" style="gap:8px" data-sub="novaTarefa"><label class="sr" for="n-tar">Nova tarefa</label><input class="inp" id="n-tar" placeholder="Anotar uma tarefa para hoje" style="flex:1 1 220px"><button type="submit" class="btn pri">Adicionar</button></form></div>' +
      (atras.length ? '<div class="cartao"><div class="pad" style="padding:14px 18px 4px"><div class="rotulo" style="color:var(--red)">Atrasadas</div></div><div class="lista">' + comLimite(atras, 'atras') + '</div></div>' : '') +
      '<div class="cartao"><div class="pad" style="padding:14px 18px 4px"><div class="rotulo">Hoje</div></div><div class="lista">' + (hojeI.length ? comLimite(hojeI, 'hoje') : '<div class="vazio">Nenhuma tarefa para hoje.</div>') + '</div></div>';
  }

  // ---------- AGENDA ----------
  // "dia 5/1" dito em 31/12 é janeiro do ano que vem; "dia 31" vai para o próximo mês que tem dia 31
  function dataFalada(base, dia, mes) {
    const existe = (a, m) => { const d = new Date(a, m, dia); return d.getDate() === dia ? d : null; };
    if (dia < 1 || dia > 31 || mes > 12) return null;
    if (mes) { const d = existe(base.getFullYear(), mes - 1); return d && base - d > 180 * 864e5 ? existe(base.getFullYear() + 1, mes - 1) : d; }
    for (let k = 0; k < 4; k++) { const d = existe(base.getFullYear(), base.getMonth() + k); if (d && d >= base) return d; }
    return null;
  }
  function interpretar(raw) {
    const t = raw.toLowerCase(); const base = new Date(); base.setHours(0, 0, 0, 0);
    let hh = null, mm = 0;
    let m = t.match(/(\d{1,2})\s*(?:h|:)\s*(\d{2})?/); if (!m) m = t.match(/[àa]s\s*(\d{1,2})\b/);
    if (m) { hh = parseInt(m[1], 10); mm = m[2] ? parseInt(m[2], 10) : 0; if (hh > 23 || mm > 59) hh = null; }
    let d = null;
    if (/depois de amanh/.test(t)) { d = new Date(base); d.setDate(d.getDate() + 2); } else if (/amanh/.test(t)) { d = new Date(base); d.setDate(d.getDate() + 1); } else if (/\bhoje\b/.test(t)) d = new Date(base);
    else {
      const dm = t.match(/dia\s*(\d{1,2})(?:\/(\d{1,2}))?/);
      if (dm) d = dataFalada(base, +dm[1], dm[2] ? +dm[2] : 0);
      else { const nm = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado']; const alt = ['domingo', 'segunda', 'terca', 'quarta', 'quinta', 'sexta', 'sabado'];
        for (let i = 0; i < 7; i++) if (t.indexOf(nm[i]) >= 0 || t.indexOf(alt[i]) >= 0) { d = new Date(base); let df = (i - base.getDay() + 7) % 7; if (df === 0) df = 7; d.setDate(d.getDate() + df); break; } }
    }
    return { d, hh, mm };
  }
  // ---------- AGENDA (calendário) ----------
  const CAL = () => (S.cal = S.cal || { mes: hoje().slice(0, 7), dia: hoje() });
  const confirmarApagar = () => confirm('Apagar este compromisso?');
  const cap1 = (t) => t.charAt(0).toUpperCase() + t.slice(1);
  const SEMC = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
  const podeEditarComp = (c) => ehGestor() || (!c.geral && c.corretor_id === S.eu.id);
  function compsVisiveis() {
    return S.compromissos.filter((c) => c.geral || (ehGestor() ? (!S.f.agCorretor || c.corretor_id === S.f.agCorretor) : c.corretor_id === S.eu.id));
  }
  function chipComp(c, curto) {
    const cor = c.geral ? 'background:var(--warnBg);color:var(--warn);border-left:3px solid #C9A227' : 'background:var(--tint);color:var(--tintInk);border-left:3px solid var(--accent)';
    return '<button type="button" class="cal-ev" data-a="abrirComp" data-id="' + c.id + '" style="' + cor + (c.feito ? ';opacity:.55;text-decoration:line-through' : '') + '" title="' + esc(fmtH(new Date(c.quando)) + ' ' + c.titulo) + '"><b>' + fmtH(new Date(c.quando)) + '</b> ' + esc(curto ? c.titulo.slice(0, 40) : c.titulo) + '</button>';
  }
  function pgAgenda() {
    const cal = CAL(); const h = hoje();
    const [ay, am] = cal.mes.split('-').map(Number); const primeiro = new Date(ay, am - 1, 1);
    const ini = addDias(isoDe(primeiro), -primeiro.getDay());
    const vis = compsVisiveis(); const porDia = {}; vis.forEach((c) => { const d = isoDe(new Date(c.quando)); (porDia[d] = porDia[d] || []).push(c); });
    Object.keys(porDia).forEach((d) => porDia[d].sort((a, b) => (a.quando < b.quando ? -1 : 1)));
    let grade = '';
    for (let k = 0; k < 42; k++) {
      const d = addDias(ini, k); if (k >= 35 && d.slice(0, 7) !== cal.mes) break;
      const evs = porDia[d] || []; const fora = d.slice(0, 7) !== cal.mes;
      grade += '<div class="cal-dia' + (fora ? ' fora' : '') + (d === h ? ' hoje' : '') + (d === cal.dia ? ' sel' : '') + '" data-a="calDia" data-k="' + d + '" role="gridcell" tabindex="0" aria-label="' + dataDe(d).getDate() + ' de ' + MES[dataDe(d).getMonth()] + (evs.length ? ', ' + evs.length + ' compromisso(s)' : '') + '">' +
        '<span class="cal-num">' + dataDe(d).getDate() + '</span>' +
        '<div class="cal-evs">' + evs.slice(0, 3).map((c) => chipComp(c, true)).join('') + (evs.length > 3 ? '<span class="small muted">+' + (evs.length - 3) + ' mais</span>' : '') + '</div>' +
        (evs.length ? '<span class="cal-pontos" aria-hidden="true">' + evs.slice(0, 4).map((c) => '<i style="background:' + (c.geral ? '#C9A227' : 'var(--accent)') + '"></i>').join('') + '</span>' : '') + '</div>';
    }
    const dsel = cal.dia; const dt = dataDe(dsel); const evsDia = porDia[dsel] || [];
    return '<div class="linha"><div class="cresce" style="display:flex;flex-direction:column;gap:4px"><h1>' + (ehGestor() ? 'Agenda da equipe' : 'Agenda') + '</h1><div class="muted small">' + (ehGestor() ? 'Você vê os compromissos de todos. Os que você marcar como "Todos (agenda geral)" aparecem para a equipe inteira.' : 'Só você vê os seus compromissos. Os em dourado são avisos gerais do gestor.') + '</div></div><button type="button" class="btn pri" data-a="novoCompDia" data-k="' + dsel + '">+ Novo compromisso</button></div>' +
      '<form class="cartao pad" style="display:flex;flex-direction:column;gap:8px" data-sub="novoComp"><label class="small muted" for="n-comp">Anotar rápido, do seu jeito</label><div class="linha" style="gap:8px"><input class="inp" id="n-comp" placeholder="Ex.: visita amanhã às 15h com Maria no Ilha de Safira" style="flex:1 1 280px"><button type="submit" class="btn">Anotar</button></div></form>' +
      '<div class="cal-wrap"><div class="cartao cal">' +
        '<div class="linha cal-topo"><button type="button" class="icone-btn" data-a="calMes" data-k="-1" aria-label="Mês anterior">‹</button><h2 class="cresce" style="text-align:center">' + cap1(MES[am - 1]) + ' de ' + ay + '</h2><button type="button" class="icone-btn" data-a="calMes" data-k="1" aria-label="Próximo mês">›</button><button type="button" class="btn peq" data-a="calHoje">Hoje</button></div>' +
        (ehGestor() ? '<div class="linha" style="padding:0 14px 10px;gap:8px"><label class="linha small muted" style="gap:8px">Mostrar<select class="inp" id="f-ag" data-ch="agCorretor" style="width:auto;height:36px"><option value="">Toda a equipe</option>' + S.perfis.filter(atendeContatos).map((p) => '<option value="' + p.id + '"' + (p.id === S.f.agCorretor ? ' selected' : '') + '>' + esc(p.nome) + '</option>').join('') + '</select></label><span class="small muted"><i class="cal-leg" style="background:var(--accent)"></i>Pessoal <i class="cal-leg" style="background:#C9A227;margin-left:10px"></i>Geral</span></div>' : '<div class="small muted" style="padding:0 14px 10px"><i class="cal-leg" style="background:var(--accent)"></i>Meus <i class="cal-leg" style="background:#C9A227;margin-left:10px"></i>Gerais do gestor</div>') +
        '<div class="cal-sem">' + SEMC.map((x) => '<span>' + x + '</span>').join('') + '</div><div class="cal-grade" role="grid">' + grade + '</div></div>' +
      '<div class="cartao cal-lado"><div class="pad" style="padding:14px 16px;border-bottom:1px solid var(--line)"><div class="rotulo">' + relDia(dsel) + '</div><h2>' + cap1(SEM[dt.getDay()]) + ', ' + dt.getDate() + ' de ' + MES[dt.getMonth()] + '</h2></div>' +
        '<div class="lista">' + (evsDia.length ? evsDia.map((c) => '<div class="item" style="align-items:flex-start">' +
          (podeEditarComp(c) ? '<button type="button" role="checkbox" aria-checked="' + c.feito + '" data-a="concluir" data-tipo="comp" data-id="' + c.id + '" aria-label="Marcar como feito: ' + esc(c.titulo) + '" style="width:36px;height:36px;border:0;background:transparent;margin-left:-8px;display:flex;align-items:center;justify-content:center;flex-shrink:0"><span style="width:20px;height:20px;border-radius:6px;border:2px solid ' + (c.feito ? 'var(--accent)' : 'var(--line2)') + ';background:' + (c.feito ? 'var(--accent)' : 'transparent') + ';color:var(--onAccent);font-size:13px;display:flex;align-items:center;justify-content:center">' + (c.feito ? '✓' : '') + '</span></button>' : '<span style="width:28px;flex-shrink:0"></span>') +
          '<button type="button" class="cresce" data-a="abrirComp" data-id="' + c.id + '" style="text-align:left;border:0;background:transparent;color:var(--txt);padding:6px 0;display:flex;flex-direction:column;gap:2px;cursor:pointer"><span><b style="color:var(--ink)">' + fmtH(new Date(c.quando)) + '</b> <span style="' + (c.feito ? 'text-decoration:line-through;color:var(--muted)' : '') + '">' + esc(c.titulo) + '</span></span>' +
          '<span class="small muted">' + (c.geral ? '<span class="chip" style="background:var(--warnBg);color:var(--warn)">Geral</span> ' : '') + (ehGestor() && !c.geral ? esc(nomeDe(c.corretor_id)) : '') + (c.descricao ? ' · ' + esc(c.descricao.slice(0, 80)) : '') + '</span></button></div>').join('')
          : '<div class="vazio">Nada marcado neste dia.</div>') + '</div>' +
        '<div class="pad" style="padding:12px 16px"><button type="button" class="btn" data-a="novoCompDia" data-k="' + dsel + '" style="width:100%">+ Marcar neste dia</button></div></div></div>';
  }
  function janelaComp(c) {
    const n = !c; const cal = CAL();
    c = c || { titulo: '', quando: new Date(cal.dia + 'T09:00').toISOString(), descricao: '', geral: false, corretor_id: S.eu.id, feito: false };
    const d = new Date(c.quando); const podeEd = n || podeEditarComp(c); const dis = podeEd ? '' : ' disabled';
    return () => '<form class="janela" role="dialog" aria-label="Compromisso" data-sub="salvarComp" data-id="' + (c.id || '') + '"><h2>' + (n ? 'Novo compromisso' : podeEd ? 'Editar compromisso' : 'Compromisso geral') + '</h2>' +
      '<label class="campo">O que é<input class="inp" id="cp-tit" value="' + esc(c.titulo) + '" required maxlength="200"' + dis + '></label>' +
      '<div class="linha" style="gap:12px"><label class="campo cresce">Dia<input class="inp" type="date" id="cp-dia" value="' + isoDe(d) + '" required' + dis + '></label><label class="campo cresce">Hora<input class="inp" type="time" id="cp-hora" value="' + fmtH(d) + '" required' + dis + '></label></div>' +
      (ehGestor() ? '<label class="campo">Para quem<select class="inp" id="cp-para">' + (pode('agenda') ? '<option value="__geral"' + (c.geral ? ' selected' : '') + '>Todos (agenda geral, a equipe inteira vê)</option>' : '') + S.perfis.filter((p) => atendeContatos(p) && p.ativo && (pode('agenda') || p.id === S.eu.id)).map((p) => '<option value="' + p.id + '"' + (!c.geral && c.corretor_id === p.id ? ' selected' : '') + '>' + esc(p.nome) + (p.id === S.eu.id ? ' (eu)' : '') + '</option>').join('') + '</select></label>' : '') +
      '<label class="campo">Detalhes (opcional)<textarea class="inp" id="cp-desc" rows="3" maxlength="1000"' + dis + '>' + esc(c.descricao || '') + '</textarea></label>' +
      (!n && podeEd ? '<label class="linha small" style="gap:8px"><input type="checkbox" id="cp-feito"' + (c.feito ? ' checked' : '') + '> Já foi feito</label>' : '') +
      (!podeEd ? '<div class="small muted">Compromisso geral criado pelo gestor. Só o gestor pode mudar.</div>' : '') +
      '<div class="linha" style="justify-content:flex-end;gap:8px">' + (!n && podeEd ? '<button type="button" class="btn perigo" data-a="apagarComp" data-id="' + c.id + '">Apagar</button><div class="cresce"></div>' : '') + '<button type="button" class="btn" data-a="fecharModal">' + (podeEd ? 'Cancelar' : 'Fechar') + '</button>' + (podeEd ? '<button type="submit" class="btn pri">Salvar</button>' : '') + '</div></form>';
  }

  // ---------- ANÁLISES ----------
  const PER_AN = [['todos', 'Todas as datas'], ['hoje', 'Hoje'], ['7d', 'Últimos 7 dias'], ['30d', 'Últimos 30 dias'], ['90d', 'Últimos 90 dias']];
  // Contato com o correspondente: só datas e de quem é a vez. Texto de e-mail nunca chega ao sistema.
  const faz = (iso) => { const h = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 3600000)); const d = Math.floor(h / 24); return h < 1 ? 'há menos de 1 h' : h < 24 ? 'há ' + h + ' h' : 'há ' + d + (d === 1 ? ' dia' : ' dias'); };
  const FIM_AN = ['vendido', 'reprovado', 'medioprazo'];
  function contatoAn(a) {
    const cca = a.respondido_em, nos = a.cobrado_em; const lin = (t, q) => (q ? '<div class="muted" style="white-space:nowrap">' + t + ' ' + fmtDH(q) + '</div>' : '');
    if (cca && (!nos || cca >= nos)) return '<div style="font-weight:600">CCA respondeu ' + faz(cca) + '</div>' + lin('Em', cca);
    if (nos) return '<div style="font-weight:600">' + (FIM_AN.indexOf(a.situacao) >= 0 ? 'Último contato foi nosso, ' : 'Aguardando o CCA ') + faz(nos) + '</div>' + lin('Nosso contato:', nos) + lin('CCA respondeu:', cca);
    return '<span class="muted">Sem registro de contato</span>';
  }
  // '3.200,00', '3200' ou 'R$ 3.200' viram número; qualquer outra coisa é recusada
  function lerRenda(t) {
    const x = String(t || '').replace(/^R\$\s*/i, '').trim();
    if (!/^(\d{1,3}(\.\d{3})+|\d+)(,\d{1,2})?$/.test(x)) return null;
    const v = Number(x.replace(/\./g, '').replace(',', '.')); return v > 0 && v <= 1000000 ? v : null;
  }
  const TIPO_RENDA = { formal: 'Formal', informal: 'Informal', mista: 'Formal e informal' };
  const fmtRenda = (v) => Number(v).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
  const rendaAn = (a) => (a.renda ? '<div style="font-weight:600;white-space:nowrap">' + fmtRenda(a.renda) + '</div>' : '<span class="muted">Não informada</span>') + (TIPO_RENDA[a.renda_tipo] ? '<div class="small muted">' + TIPO_RENDA[a.renda_tipo] + '</div>' : '');
  // data sem hora conhecida chega como meia-noite: mostra só o dia
  const envioAn = (q) => (fmtH(new Date(q)) === '00:00' ? fmtD(new Date(q)) : fmtDH(q));
  function avisoEnvio() {
    const e = S.envioAn; if (!e) return '';
    const nuv = S.envioNuvem; const parado = Date.now() - new Date(e).getTime() > (nuv ? 1 : 3) * 3600000;
    return '<div class="small' + (parado ? ' aviso erro' : ' muted') + '">' + (parado ? (nuv ? 'O leitor de e-mail não responde desde ' + fmtDH(e) + '. As análises abaixo podem estar desatualizadas.' : 'Sem atualização do painel desde ' + fmtDH(e) + '. Confira se o computador do escritório está ligado.') : (nuv ? 'E-mail da Eleva conferido em ' : 'Atualizado pelo painel da Eleva em ') + fmtDH(e) + '.') + '</div>';
  }
  function pgAnalises() {
    let base = S.analises.filter((a) => ehGestor() ? (!S.f.anCorretor || a.corretor_id === S.f.anCorretor) : a.corretor_id === S.eu.id);
    if (S.f.anPer !== 'todos') { const iv = intervalo(S.f.anPer); base = base.filter((a) => noIntervalo(a.enviado_em, iv)); }
    const cnt = (ks) => base.filter((a) => ks.indexOf(a.situacao) >= 0).length;
    const lista = base.filter((a) => !S.f.anSit || a.situacao === S.f.anSit);
    const usadas = Object.keys(SIT).filter((k) => cnt([k]));
    return '<div class="linha"><div class="cresce" style="display:flex;flex-direction:column;gap:4px"><h1>Análises de crédito</h1><div class="muted small">' + (ehGestor() ? 'Todas as análises da equipe.' : 'Só as suas análises aparecem aqui.') + ' Não coloque CPF nem dados de documentos.</div>' + avisoEnvio() + '</div><button type="button" class="btn pri" data-a="novaAnalise">+ Nova análise</button></div>' +
      '<div class="linha">' + (ehGestor() ? '<label class="linha small muted" style="gap:8px">Ver<select class="inp" id="f-anc" data-ch="anCorretor" style="width:auto;height:40px"><option value="">Toda a equipe</option>' + S.perfis.filter(atendeContatos).map((p) => '<option value="' + p.id + '"' + (p.id === S.f.anCorretor ? ' selected' : '') + '>' + esc(p.nome) + '</option>').join('') + '</select></label>' : '') + '<div class="cresce"></div>' + selectPeriodo('f-anper', S.f.anPer, PER_AN, 'anPer') + '</div>' +
      '<div class="kpis">' + kpi('Em análise', cnt(['enviado', 'aguardando', 'forasistema']), '#/analises') + kpi('Aprovadas', cnt(['aprovado', 'condicionado', 'formularios']), '#/analises') + kpi('Pendência de crédito', cnt(['credito', 'scr', 'restricao']), '#/analises') + kpi('Pendência de documento', cnt(['pendente']), '#/analises', cnt(['pendente']) > 0) + kpi('Sem retorno ou reprovadas', cnt(['semretorno', 'reprovado']), '#/analises') + '</div>' +
      '<div class="cartao"><div class="linha" style="padding:12px 16px;border-bottom:1px solid var(--line);gap:8px"><button type="button" class="btn peq" aria-pressed="' + !S.f.anSit + '" data-a="anSit" data-k="" style="' + (!S.f.anSit ? 'background:var(--accent);color:var(--onAccent);border-color:var(--accent)' : '') + '">Todas (' + base.length + ')</button>' + usadas.map((k) => '<button type="button" class="btn peq" aria-pressed="' + (S.f.anSit === k) + '" data-a="anSit" data-k="' + k + '" style="' + (S.f.anSit === k ? 'background:var(--accent);color:var(--onAccent);border-color:var(--accent)' : '') + '">' + SIT[k][0] + ' (' + cnt([k]) + ')</button>').join('') + '</div>' +
      '<div class="tab-wrap"><table class="t" style="min-width:1040px"><thead><tr><th scope="col">Cliente</th><th scope="col">Corretor</th><th scope="col">CCA</th><th scope="col">Enviado em</th><th scope="col">Etapa</th><th scope="col">Renda</th><th scope="col">Contato com o CCA</th><th scope="col">Observação</th></tr></thead><tbody>' +
      (lista.length ? lista.map((a) => '<tr class="clica" data-a="editarAnalise" data-id="' + a.id + '" tabindex="0"><th scope="row">' + esc(a.cliente_nome) + '</th><td>' + esc(nomeDe(a.corretor_id)) + '</td><td>' + esc(a.analista || '—') + '</td><td><div style="font-weight:600;white-space:nowrap">' + envioAn(a.enviado_em) + '</div><div class="small muted">' + relDia(isoDe(new Date(a.enviado_em))) + '</div></td><td><span class="chip" style="background:' + sit(a.situacao)[1] + ';color:' + sit(a.situacao)[2] + '">' + sit(a.situacao)[0] + '</span></td><td>' + rendaAn(a) + '</td><td class="small">' + contatoAn(a) + '</td><td class="small">' + esc(a.observacao || '') + '</td></tr>').join('') : '<tr><td colspan="8" class="muted">Nenhuma análise ' + (S.f.anPer !== 'todos' || S.f.anSit ? 'com esses filtros.' : 'registrada ainda.') + '</td></tr>') +
      '</tbody></table></div></div>';
  }
  function janelaAnalise(a) {
    const n = !a; a = a || { cliente_nome: '', analista: 'Cleo', situacao: 'enviado', observacao: '', enviado_em: new Date().toISOString(), corretor_id: S.eu.id };
    const d = new Date(a.enviado_em); const local = isoDe(d) + 'T' + fmtH(d);
    const dp = a.origem === 'painel'; const tr = dp ? ' disabled' : '';
    return () => '<form class="janela" role="dialog" aria-label="Análise de crédito" data-sub="salvarAnalise" data-id="' + (a.id || '') + '"><h2>' + (n ? 'Nova análise de crédito' : 'Análise de ' + esc(a.cliente_nome)) + '</h2>' +
      (dp ? '<div class="small muted">Etapa, CCA e datas vêm do painel da Eleva e se atualizam sozinhas. Aqui você completa a renda e a observação.</div>' : '') +
      '<label class="campo">Nome do cliente<input class="inp" id="a-nome" required value="' + esc(a.cliente_nome) + '"' + tr + '></label>' +
      '<div class="linha" style="gap:12px;align-items:flex-end"><label class="campo cresce">CCA<input class="inp" id="a-analista" list="analistas" value="' + esc(a.analista || '') + '"' + tr + '><datalist id="analistas"><option>Cleo</option><option>JM Processos</option></datalist></label><label class="campo cresce">Enviado em<input class="inp" type="datetime-local" id="a-quando" value="' + local + '"' + tr + '></label></div>' +
      (ehGestor() ? '<label class="campo">Corretor<select class="inp" id="a-cor"' + tr + '>' + S.perfis.filter((p) => atendeContatos(p) && p.ativo).map((p) => '<option value="' + p.id + '"' + (p.id === a.corretor_id ? ' selected' : '') + '>' + esc(p.nome) + '</option>').join('') + '</select></label>' : '') +
      '<label class="campo">Etapa<select class="inp" id="a-sit"' + tr + '>' + Object.keys(SIT).map((k) => '<option value="' + k + '"' + (k === a.situacao ? ' selected' : '') + '>' + SIT[k][0] + '</option>').join('') + '</select></label>' +
      '<div class="linha" style="gap:12px;align-items:flex-end"><label class="campo cresce">Renda mensal (R$)<input class="inp" id="a-renda" inputmode="decimal" maxlength="14" placeholder="Ex.: 3.200,00" value="' + (a.renda ? Number(a.renda).toLocaleString('pt-BR', { minimumFractionDigits: 2 }) : '') + '"></label><label class="campo cresce">Tipo de renda<select class="inp" id="a-rtipo"><option value="">Não informado</option>' + Object.keys(TIPO_RENDA).map((k) => '<option value="' + k + '"' + (k === a.renda_tipo ? ' selected' : '') + '>' + TIPO_RENDA[k] + '</option>').join('') + '</select></label></div>' +
      '<label class="campo">Observação<textarea class="inp" id="a-obs" maxlength="500" placeholder="Ex.: falta comprovante de renda">' + esc(a.observacao || '') + '</textarea></label>' +
      '<div class="small muted">Não coloque CPF nem números de documentos.</div>' +
      '<div class="linha" style="justify-content:flex-end;gap:8px">' + (!n && !dp ? '<button type="button" class="btn perigo" data-a="apagarAnalise" data-id="' + a.id + '">Apagar</button><div class="cresce"></div>' : '') + '<button type="button" class="btn" data-a="fecharModal">Cancelar</button><button type="submit" class="btn pri">Salvar</button></div></form>';
  }

  // ---------- DISTRIBUIR (gestor) ----------
  function vagasHoje() {
    const h = hoje();
    return S.perfis.filter((p) => atendeContatos(p) && p.ativo && p.recebe_contatos).reduce((t, p) => t + Math.max(0, (p.limite_dia || 0) - S.clientes.filter((c) => c.corretor_id === p.id && isoDe(new Date(c.criado_em)) === h).length), 0);
  }
  function contInfo() {
    const n = lerLista(S.nova.lista).length; const v = vagasHoje();
    if (!n) return 'Nenhum contato na lista ainda. Vagas na roleta hoje: ' + v + '.';
    return n + (n === 1 ? ' contato na lista' : ' contatos na lista') + ' · vagas na roleta hoje: ' + v + '.';
  }
  function loteHtml() {
    const l = S.lote; if (!l || !l.total) return '';
    const falta = Math.max(0, l.total - l.enviados); const pct = Math.round(l.enviados / l.total * 100);
    return '<div class="lote' + (falta ? '' : ' fim') + '" role="status"><div class="linha" style="gap:16px;flex-wrap:wrap"><span>Total do lote: <b>' + l.total + '</b></span><span>Distribuídos: <b>' + l.enviados + '</b></span><span>Faltam: <b>' + falta + '</b></span></div>' +
      '<div class="lote-barra" aria-hidden="true"><div style="width:' + pct + '%"></div></div>' +
      '<div class="small">' + (falta ? 'Os ' + falta + ' que faltam já estão na caixa abaixo. Distribua de novo quando houver vagas.' : 'Lista concluída: todos os ' + l.total + ' contatos foram distribuídos.') + '</div>' +
      '<button type="button" class="btn peq" data-a="novoLote" style="align-self:flex-start">Começar um novo lote</button></div>';
  }
  // Seleção inteligente: filtros, mistura de recentes e antigos e quantidade
  const SD = () => (S.sd = S.sd || { emp: '', de: '', ate: '', qtd: '', pular: true, gran: 'ano', cotas: null, preset: 'recentes', destino: '' });
  const dataBR = (iso) => (iso ? iso.slice(8, 10) + '/' + iso.slice(5, 7) + '/' + iso.slice(0, 4) : '');
  const MESES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
  function chavePer(iso, gran) {
    if (!iso) return 'sem';
    const a = iso.slice(0, 4), m = +iso.slice(5, 7);
    if (gran === 'mes') return a + '-' + two(m);
    if (gran === 'trimestre') return a + '-T' + Math.ceil(m / 3);
    if (gran === 'semestre') return a + '-S' + (m <= 6 ? 1 : 2);
    return a;
  }
  function nomePer(k) {
    if (k === 'sem') return 'Sem data';
    let m = k.match(/^(\d{4})-(\d{2})$/); if (m) return MESES[+m[2] - 1] + '/' + m[1];
    m = k.match(/^(\d{4})-T(\d)$/); if (m) return m[2] + 'º tri ' + m[1];
    m = k.match(/^(\d{4})-S(\d)$/); if (m) return m[2] + 'º sem ' + m[1];
    return k;
  }
  function fonesSistema() { const m = new Set(); S.clientes.forEach((c) => { const d = soDigitos(c.telefone); if (d.length >= 8) m.add(d.slice(-8)); }); return m; }
  // reparte um total entre os períodos (lista do mais novo ao mais antigo) conforme o modo escolhido
  function repartir(pers, total, modo) {
    const n = pers.length; const cot = {}; pers.forEach((p) => { cot[p.k] = 0; }); if (!n || !total) return cot;
    let pesos = pers.map((p, i) => (modo === 'igual' ? 1 : modo === 'antigos' ? Math.pow(2, i) : modo === 'ultimo' ? (i === 0 ? 1 : 0) : Math.pow(0.5, i)));
    let resto = total; let livres = pers.map((p, i) => i);
    while (resto > 0 && livres.length) {
      const soma = livres.reduce((t, i) => t + pesos[i], 0) || livres.length; let dado = 0;
      livres.forEach((i) => { const q = Math.min(pers[i].n - cot[pers[i].k], Math.floor(resto * (pesos[i] || (soma === livres.length ? 1 : 0)) / soma)); cot[pers[i].k] += q; dado += q; });
      if (!dado) { for (const i of livres) { if (resto - dado <= 0) break; if (cot[pers[i].k] < pers[i].n && (pesos[i] > 0 || modo !== 'ultimo')) { cot[pers[i].k]++; dado++; } } }
      resto -= dado; livres = livres.filter((i) => cot[pers[i].k] < pers[i].n && (pesos[i] > 0 || modo !== 'ultimo'));
      if (!dado) break;
      if (modo === 'ultimo' && !livres.length) { pesos = pers.map((p, i) => Math.pow(0.5, i)); livres = pers.map((p, i) => i).filter((i) => cot[pers[i].k] < pers[i].n); modo = 'recentes'; }
    }
    return cot;
  }
  let _pd = { k: null, v: null };
  function planoDist() {
    const sd0 = SD(); const k = [S.filaVer || 0, JSON.stringify(sd0), S.clientes.length, vagasHoje()].join('|');
    if (_pd.k === k) return _pd.v;
    const v = planoDistCru(); _pd = { k, v }; return v;
  }
  function planoDistCru() {
    const sd = SD(); const todos = contatosBanco(); const ja = sd.pular ? fonesSistema() : new Set();
    const vistos = new Set(); const pool = []; const repetidos = []; const noSistema = [];
    todos.forEach((c, i) => {
      c.i = i; const d = soDigitos(c.telefone).slice(-8);
      if (d.length === 8 && vistos.has(d)) { repetidos.push(c); return; }
      if (d.length === 8) vistos.add(d);
      if (d.length === 8 && ja.has(d)) { noSistema.push(c); return; }
      if (sd.emp && (c.emp || '') !== sd.emp) return;
      if ((sd.de || sd.ate) && !c.data) return;
      if (sd.de && c.data < sd.de) return;
      if (sd.ate && c.data > sd.ate) return;
      pool.push(c);
    });
    // períodos, do mais novo ao mais antigo
    const grupos = {}; pool.forEach((c) => { const k = chavePer(c.data, sd.gran); (grupos[k] = grupos[k] || []).push(c); });
    const pers = Object.keys(grupos).sort((a, b) => (a === 'sem' ? 1 : b === 'sem' ? -1 : a < b ? 1 : -1)).map((k) => ({ k, n: grupos[k].length, l: grupos[k].sort((x, y) => (x.data < y.data ? 1 : x.data > y.data ? -1 : x.i - y.i)) }));
    const vagas = vagasHoje();
    let cot;
    if (sd.cotas) { cot = {}; pers.forEach((p) => { cot[p.k] = Math.max(0, Math.min(p.n, sd.cotas[p.k] || 0)); }); }
    else { const total = sd.qtd === '' ? Math.min(sd.destino === '__banco' ? 50 : sd.destino === '__dia' ? Math.max(vagas, 20) : sd.destino ? 10 : vagas, pool.length) : Math.max(0, Math.min(pool.length, parseInt(sd.qtd, 10) || 0)); cot = repartir(pers, total, sd.preset); }
    // dentro de cada período, espalha a escolha por todo o período; depois intercala os períodos
    const marcados = [];
    pers.forEach((p) => { const q = cot[p.k] || 0; for (let k = 0; k < q; k++) marcados.push({ c: p.l[Math.floor(k * p.n / q)], pos: (k + 0.5) / q }); });
    marcados.sort((a, b) => a.pos - b.pos);
    const sel = marcados.map((x) => x.c);
    const emps = {}; todos.forEach((c) => { if (c.emp) emps[c.emp] = (emps[c.emp] || 0) + 1; });
    const ds = pool.filter((c) => c.data).map((c) => c.data).sort();
    return { todos, pool, sel, pers, cot, emps, repetidos, noSistema, vagas, qtd: sel.length, min: ds[0] || '', max: ds[ds.length - 1] || '' };
  }
  function intelHtml() {
    const sd = SD(); const P = planoDist();
    if (!S.filaOk) return S.filaErro ? '<div class="small muted">Assim que a conexão voltar, os contatos aparecem aqui.</div>' : simboloCarregando(40) + '<div class="small muted" role="status" style="text-align:center">Buscando os contatos guardados no banco de leads… <span id="fila-cont"></span></div>';
    if (!P.todos.length) return '<div class="small muted">O banco de leads está vazio. Carregue uma planilha ou cole contatos para começar.</div>';
    const temData = P.pers.some((p) => p.k !== 'sem');
    const preset = (v, t) => '<button type="button" class="btn peq' + (!sd.cotas && sd.preset === v ? ' pri' : '') + '" data-a="sdPreset" data-k="' + v + '">' + t + '</button>';
    const gran = (v, t) => '<option value="' + v + '"' + (sd.gran === v ? ' selected' : '') + '>' + t + '</option>';
    const empOpts = Object.keys(P.emps).sort((a, b) => a.localeCompare(b, 'pt-BR'));
    return '<div class="cartao pad" style="display:flex;flex-direction:column;gap:12px;background:var(--soft2)"><h3 style="margin:0">Seleção inteligente</h3>' +
      '<div class="small muted">' + P.pool.length + ' contatos disponíveis' + (P.min ? ', com datas de ' + dataBR(P.min) + ' a ' + dataBR(P.max) : '') + '.</div>' +
      '<div class="linha" style="gap:12px;align-items:flex-end;flex-wrap:wrap">' +
        (empOpts.length ? '<label class="campo" style="flex:1 1 200px">Empreendimento<select class="inp" data-ch="sdEmp"><option value="">Todos (' + P.todos.length + ')</option>' + empOpts.map((e) => '<option' + (e === sd.emp ? ' selected' : '') + ' value="' + esc(e) + '">' + esc(e) + ' (' + P.emps[e] + ')</option>').join('') + '</select></label>' : '') +
        (temData ? '<label class="campo" style="flex:0 1 160px">Contato de<input class="inp" type="date" value="' + esc(sd.de) + '" data-ch="sdDe"></label><label class="campo" style="flex:0 1 160px">até<input class="inp" type="date" value="' + esc(sd.ate) + '" data-ch="sdAte"></label>' : '') +
      '</div>' +
      (temData ? '<div style="display:flex;flex-direction:column;gap:8px">' +
        '<div class="linha" style="gap:12px;align-items:flex-end;flex-wrap:wrap"><label class="campo" style="flex:0 1 170px">Separar por<select class="inp" data-ch="sdGran">' + gran('ano', 'Ano') + gran('semestre', 'Semestre') + gran('trimestre', 'Trimestre') + gran('mes', 'Mês') + '</select></label>' +
        '<label class="campo" style="flex:0 1 150px">Total agora<input class="inp" type="number" min="0" max="' + P.pool.length + '" value="' + P.qtd + '" data-ch="sdQtd"></label></div>' +
        '<div class="linha" style="gap:6px;flex-wrap:wrap"><span class="small" style="align-self:center"><b>Dosar:</b></span>' + preset('ultimo', 'Só o período mais novo') + preset('recentes', 'Mais recentes') + preset('igual', 'Igual entre períodos') + preset('antigos', 'Mais antigos') + '</div>' +
        '<div class="tab-wrap" style="max-height:320px;overflow:auto;border:1px solid var(--line);border-radius:8px;background:var(--bg)"><table class="t"><thead><tr><th scope="col">Período</th><th scope="col">Disponíveis</th><th scope="col">Mandar agora</th></tr></thead><tbody>' +
        P.pers.map((p) => '<tr><th scope="row">' + esc(nomePer(p.k)) + '</th><td class="muted">' + p.n + '</td><td><input class="inp" type="number" min="0" max="' + p.n + '" value="' + (P.cot[p.k] || 0) + '" data-ch="sdCota" data-k="' + esc(p.k) + '" style="width:96px;height:36px" aria-label="Quantos de ' + esc(nomePer(p.k)) + '"></td></tr>').join('') +
        '</tbody></table></div>' +
        '<div class="small muted">Escolha um jeito de dosar ou digite quantos quer de cada período. Dentro de cada período, os contatos são escolhidos espalhados pelas datas, e cada corretor recebe a mesma mistura.</div></div>'
        : '<div class="linha" style="gap:12px;align-items:flex-end"><label class="campo" style="flex:0 1 150px">Quantos agora<input class="inp" type="number" min="0" max="' + P.pool.length + '" value="' + P.qtd + '" data-ch="sdQtd"></label><span class="small muted">A lista não tem coluna de data: os contatos saem na ordem da planilha.</span></div>') +
      '<label class="campo" style="max-width:360px">Enviar para<select class="inp" data-ch="sdDestino"><option value="">Roleta agora (um para cada corretor, respeitando o limite do dia)</option><option value="__dia"' + (sd.destino === '__dia' ? ' selected' : '') + '>Roleta programada (eu escolho os horários)</option>' + S.perfis.filter((p) => p.ativo && atendeContatos(p)).map((p) => '<option value="' + p.id + '"' + (sd.destino === p.id ? ' selected' : '') + '>Só para ' + esc(p.nome) + ' (manual, sem limite)</option>').join('') + '</select></label>' +
      (sd.destino === '__dia' ? (() => { const hs = horasLote(); const modo = sd.modoHora || 'lotes';
        return '<div class="cartao pad" style="display:flex;flex-direction:column;gap:10px;background:var(--bg)"><div class="linha" style="gap:16px;flex-wrap:wrap"><label class="linha small" style="gap:6px"><input type="radio" name="sd-modo" value="lotes"' + (modo === 'lotes' ? ' checked' : '') + ' data-ch="sdModoHora"> Soltar em lotes, nos horários que eu escolher</label><label class="linha small" style="gap:6px"><input type="radio" name="sd-modo" value="espalhar"' + (modo === 'espalhar' ? ' checked' : '') + ' data-ch="sdModoHora"> Espalhar aos poucos entre dois horários</label></div>' +
          (modo === 'lotes' ? '<div class="linha" style="gap:6px;flex-wrap:wrap"><span class="small" style="align-self:center">Atalhos:</span><button type="button" class="btn peq" data-a="sdHoras" data-k="09:00">1 vez (manhã)</button><button type="button" class="btn peq" data-a="sdHoras" data-k="09:00,14:00">2 vezes (manhã e tarde)</button><button type="button" class="btn peq" data-a="sdHoras" data-k="09:00,12:00,16:00">3 vezes</button></div>' +
            '<div class="linha" style="gap:8px;flex-wrap:wrap;align-items:flex-end">' + hs.map((h, k) => '<label class="campo" style="flex:0 0 120px">' + (k + 1) + 'º lote<span class="linha" style="gap:4px;flex-wrap:nowrap"><input class="inp" type="time" value="' + h + '" data-ch="sdHora" data-k="' + k + '" style="height:40px">' + (hs.length > 1 ? '<button type="button" class="icone-btn" data-a="sdHoraTirar" data-k="' + k + '" aria-label="Tirar este horário" style="width:32px;height:32px">×</button>' : '') + '</span></label>').join('') + (hs.length < 8 ? '<button type="button" class="btn peq" data-a="sdHoraMais" style="height:40px">+ horário</button>' : '') + '</div>' +
            '<span class="small muted">Os contatos são divididos igualmente entre os horários. Ex.: 20 contatos em 2 lotes = 10 de manhã e 10 à tarde. Horário que já passou hoje fica para amanhã.</span>'
          : '<div class="linha" style="gap:12px;align-items:flex-end;flex-wrap:wrap"><label class="campo" style="flex:0 1 140px">Começar às<input class="inp" type="time" value="' + esc(sd.hIni || '08:00') + '" data-ch="sdHIni"></label><label class="campo" style="flex:0 1 140px">Terminar às<input class="inp" type="time" value="' + esc(sd.hFim || '18:00') + '" data-ch="sdHFim"></label><span class="small muted" style="flex:1 1 200px">Saem um a um, espaçados nesse intervalo. Se o horário de hoje já passou, começa amanhã.</span></div>') +
          '<span class="small muted">Ninguém passa do limite do dia; o que sobrar sai no dia seguinte.</span></div>'; })() : '') +
      '<label class="linha small" style="gap:8px"><input type="checkbox" data-ch="sdPular"' + (sd.pular ? ' checked' : '') + '> Pular telefones que já estão no sistema' + (P.noSistema.length ? ' (' + P.noSistema.length + ' encontrados)' : '') + '</label>' +
      '<div class="aviso ok" role="status" aria-live="polite" style="margin:0"><b>' + (sd.destino === '__dia' ? 'Vão para a fila' : sd.destino === '__banco' ? 'Vão para o banco' : 'Vão sair agora') + ': ' + P.qtd + ' contato(s)</b>' + (temData && P.qtd ? ' — ' + P.pers.filter((p) => P.cot[p.k]).map((p) => P.cot[p.k] + ' de ' + nomePer(p.k)).join(', ') : '') + (sd.destino === '__dia' ? ((sd.modoHora || 'lotes') === 'lotes' ? '. Saem pela roleta em ' + horasLote().length + (horasLote().length === 1 ? ' lote, às ' : ' lotes, às ') + horasLote().join(', ') + '.' : '. Eles entram na fila e saem pela roleta entre ' + (sd.hIni || '08:00') + ' e ' + (sd.hFim || '18:00') + ', espaçados.') : sd.destino === '__banco' ? '. Eles vão para o Banco de leads; cada corretor puxa quando quiser.' : sd.destino && perfil(sd.destino) ? '. Todos vão para ' + esc(perfil(sd.destino).nome) + ', sem passar pela roleta.' : '. Vagas na roleta hoje: ' + P.vagas + '.' +
        (P.qtd > P.vagas ? ' Só ' + P.vagas + ' cabem hoje; o resto volta para a lista.' : '')) + (P.repetidos.length ? ' ' + P.repetidos.length + ' telefone(s) repetido(s) na lista serão ignorados.' : '') + '</div></div>';
  }
  function pgDistribuir() {
    const h = hoje();
    const cors = S.perfis.filter((p) => atendeContatos(p) && p.ativo);
    const hojeDe = (id) => S.clientes.filter((c) => c.corretor_id === id && isoDe(new Date(c.criado_em)) === h).length;
    const r = S.dist;
    if (!S.filaOk && !S.filaCarregando && !S.filaErro) carregarFila().then(() => { if (rota() === 'distribuir') render(); });
    // lista guardada por versões antigas do sistema: entra no banco uma única vez, pelo mesmo caminho seguro
    if (S.filaOk && S.lote && S.lote.texto && !S.migrando && !enviando && !S.env) {
      S.migrando = true; const antiga = lerListaCru(S.lote.texto);
      Promise.resolve().then(() => prepararEnvio(antiga, 'lista salva', false)).then(() => { if (!S.job) { loteGravar(null); S.nova.lista = ''; } }).catch(() => {});
    }
    const nB = (S.fila || []).filter((f) => f.destino === 'banco').length;
    return '<div style="display:flex;flex-direction:column;gap:4px"><h1>Distribuir contatos</h1><div class="muted">Tudo o que você carrega fica no <b>Banco de leads</b>, represado. Daqui você escolhe quais saem pela roleta (agora ou ao longo do dia) ou para um corretor. Os corretores também podem puxar do banco quando quiserem, na aba Banco de leads.</div></div>' +
      '<div class="dupla"><div style="display:flex;flex-direction:column;gap:16px"><div class="cartao pad" id="d-solte" style="display:flex;flex-direction:column;gap:12px"><h2>1. Carregar contatos</h2>' +
      '<div class="lote" role="status"><div class="linha" style="gap:16px;flex-wrap:wrap"><span>Guardados no banco: <b>' + (S.filaOk ? nB : '…') + '</b></span><span>Programados na roleta: <b>' + (S.filaOk ? (S.fila || []).length - nB : '…') + '</b></span></div></div>' +
      (S.filaErro ? '<div class="aviso erro" role="alert" style="display:flex;flex-direction:column;gap:8px"><span>Não consegui buscar os contatos agora (' + esc(S.filaErro) + '). Eles continuam guardados no servidor.</span><button type="button" class="btn" style="align-self:flex-start" data-a="buscarFila">Tentar de novo</button></div>' : '') +
      '<div class="linha" style="gap:12px;align-items:flex-end;flex-wrap:wrap"><label class="campo" style="flex:1 1 160px">Origem dos contatos<select class="inp" id="d-origem" data-ch="impOrigem">' + ORIGENS.map((o) => '<option' + (o === IMP().origem ? ' selected' : '') + '>' + o + '</option>').join('') + '</select></label><label class="campo" style="flex:1 1 200px">Empreendimento (se a planilha não tiver)<input class="inp" id="d-emp" maxlength="120" data-in="impEmp" value="' + esc(IMP().emp) + '"></label></div>' +
      '<div class="linha" style="gap:10px;align-items:center;flex-wrap:wrap"><button type="button" class="btn pri" data-a="escolherPlanilha">Carregar planilha (Excel ou CSV)</button>' + (nB ? '<button type="button" class="btn" data-a="escolherPlanilha" data-k="trocar">Substituir a lista</button>' : '') + '<span class="small muted" style="flex:1 1 100%">Clique ou arraste o arquivo para cá. Colunas lidas: nome, telefone, empreendimento e data do contato. Repetidos e quem já é cliente ficam de fora.</span></div>' +
      '<div id="d-envio">' + envioHtml() + '</div>' + (r && !r.lista && !r.dist ? '<div class="aviso ' + (r.erro ? 'erro' : 'ok') + '" role="status">' + esc(r.msg) + '</div>' : '') +
      '<details' + (S.colar ? ' open' : '') + '><summary class="small" style="color:var(--accent)">Ou colar contatos (um por linha)</summary><div style="display:flex;flex-direction:column;gap:8px;margin-top:8px"><textarea class="inp" id="d-lista" rows="5" data-in="colar" placeholder="Maria Souza; 82 99999-0000; Ilha de Safira; 10/12/2026&#10;João Lima; 82 98888-1111">' + esc(S.colar || '') + '</textarea><button type="button" class="btn peq" data-a="addColados" style="align-self:flex-start">Adicionar ao banco</button></div></details></div>' +
      '<form class="cartao pad" style="display:flex;flex-direction:column;gap:12px" data-sub="distribuir"><h2>2. Distribuir</h2><div id="d-intel">' + intelHtml() + '</div>' +
      '<button type="submit" class="btn pri">' + (SD().destino === '__dia' ? 'Programar na roleta do dia' : 'Distribuir agora') + '</button>' +
      (r && (r.lista || r.dist) ? '<div class="aviso ' + (r.erro ? 'erro' : 'ok') + '" role="status">' + esc(r.msg) + '</div>' + (r.lista ? '<div class="dados">' + r.lista.map((x) => '<div><span>' + esc(x[0]) + '</span><b>' + esc(x[1]) + '</b></div>').join('') + '</div>' : '') : '') + '</form></div>' +
      '<div style="display:flex;flex-direction:column;gap:16px">' + cartaoFila() + '<div class="cartao"><div class="pad" style="padding:16px 18px;border-bottom:1px solid var(--line)"><h2>Corretores na roleta</h2></div><div class="lista">' + (cors.length ? cors.map((p) => '<div class="item" style="flex-wrap:wrap"><div class="cresce" style="min-width:140px"><b>' + esc(p.nome) + selo() + '</b><div class="small muted">' + hojeDe(p.id) + ' recebido(s) hoje</div></div><label class="linha small muted" style="gap:6px">Limite/dia<input class="inp" type="number" min="0" max="500" value="' + p.limite_dia + '" data-ch="limite" data-id="' + p.id + '" style="width:80px;height:40px"></label><button type="button" class="switch" role="switch" aria-checked="' + p.recebe_contatos + '" data-a="roleta" data-id="' + p.id + '" aria-label="Receber contatos: ' + esc(p.nome) + '"><span class="trilho"></span><span class="small">' + (p.recebe_contatos ? 'Recebendo' : 'Off') + '</span></button></div>').join('') : '<div class="vazio">Nenhum corretor ativo. Crie os acessos em <a href="#/equipe">Acessos da equipe</a>.</div>') + '</div></div></div></div>';
  }
  // ---------- leitura da lista / planilha ----------
  async function lerArquivo(f, trocar) {
    if (enviando || (S.env && (S.env.fase === 'lendo' || S.env.fase === 'conferindo'))) { toast('Já existe uma planilha sendo carregada. Espere terminar.', true); return; }
    if (S.job) { toast('Termine o envio anterior antes: clique em "Continuar o envio".', true); return; }
    const falhou = (m) => { S.env = { fase: 'erro', msg: m }; mostrarEnvio(); toast(m, true); };
    S.dist = null; S.env = { fase: 'lendo', nome: f.name }; render(); await espera(40);   // deixa o aviso aparecer antes do trabalho pesado
    try {
      const nomeArq = f.name.toLowerCase(); const buf = await f.arrayBuffer(); const b = new Uint8Array(buf.slice(0, 8)); let lista = [];
      if (!buf.byteLength) { falhou('Esse arquivo está vazio.'); return; }
      if (b[0] === 0xD0 && b[1] === 0xCF && b[2] === 0x11 && b[3] === 0xE0) { falhou('Esse é o formato antigo do Excel (.xls) ou está com senha. Abra no Excel e use "Salvar como" > Pasta de Trabalho do Excel (.xlsx), sem senha.'); return; }
      if (b[0] === 0x50 && b[1] === 0x4B) {
        if (/\.numbers$/.test(nomeArq)) { falhou('Arquivo do Numbers: use Arquivo > Exportar para > Excel (.xlsx) ou CSV.'); return; }
        let falha = '';
        try { lista = linhasParaContatos(await comPrazo(lerXlsxProprio(buf), 60000)); } catch (e1) { falha = String((e1 && e1.message) || e1); console.error('leitor proprio', e1); }
        if (!lista.length) {
          try {
            if (!window.readXlsxFile) await new Promise((ok2, erro) => { const sc = document.createElement('script'); sc.src = 'ler-planilha.js?v=1'; sc.onload = ok2; sc.onerror = () => erro(new Error('leitor não carregou')); document.head.appendChild(sc); });
            const res = await comPrazo(window.readXlsxFile(new Blob([buf])), 30000);
            const abas = Array.isArray(res) && res.length && res[0] && res[0].data ? res : [{ data: res }];
            abas.forEach((a) => { if (!lista.length) lista = linhasParaContatos(a.data || []); });
          } catch (e2) { falha += ' / ' + String((e2 && e2.message) || e2); console.error('leitor 2', e2); }
        }
        if (!lista.length && falha) { falhou('Não consegui ler essa planilha (' + falha.slice(0, 120) + '). Tente salvar como CSV e carregar de novo.'); return; }
      } else {
        let txt = b[0] === 0xFF && b[1] === 0xFE ? new TextDecoder('utf-16le').decode(buf) : new TextDecoder('utf-8').decode(buf);
        if (txt.indexOf('\uFFFD') >= 0) txt = new TextDecoder('windows-1252').decode(buf);
        if (pareceBinario(txt)) { falhou('Esse arquivo não é uma planilha que eu consiga ler. Salve como Excel (.xlsx) ou CSV e carregue de novo.'); return; }
        lista = lerListaCru(txt.replace(/^\uFEFF/, ''));
      }
      if (!lista.length) { falhou('Não encontrei contatos nessa planilha. Confira se há colunas de nome e telefone.'); return; }
      await prepararEnvio(lista, f.name, trocar);
    } catch (e) { falhou('Não consegui abrir essa planilha (' + msgErro(e) + '). Tente de novo ou salve como .xlsx ou CSV.'); }
  }
  // Leitor próprio de .xlsx (reserva, caso a biblioteca não consiga): abre o zip e lê a primeira aba
  async function lerXlsxProprio(buf) {
    const u8 = new Uint8Array(buf); const dv = new DataView(buf);
    let fimCd = -1; for (let i = u8.length - 22; i >= Math.max(0, u8.length - 70000); i--) { if (dv.getUint32(i, true) === 0x06054b50) { fimCd = i; break; } }
    if (fimCd < 0) throw new Error('zip sem diretório');
    const qtd = dv.getUint16(fimCd + 10, true); let off = dv.getUint32(fimCd + 16, true); const arqs = {};
    const dec = new TextDecoder('utf-8');
    for (let n = 0; n < qtd; n++) {
      if (dv.getUint32(off, true) !== 0x02014b50) break;
      const met = dv.getUint16(off + 10, true), tam = dv.getUint32(off + 20, true), ln = dv.getUint16(off + 28, true), le = dv.getUint16(off + 30, true), lc = dv.getUint16(off + 32, true), loc = dv.getUint32(off + 42, true);
      arqs[dec.decode(u8.subarray(off + 46, off + 46 + ln))] = { met, tam, loc }; off += 46 + ln + le + lc;
    }
    const abrir = async (nome) => {
      const k = Object.keys(arqs).find((x) => x.toLowerCase() === nome.toLowerCase()); if (!k) return null; const a = arqs[k];
      const ini = a.loc + 30 + dv.getUint16(a.loc + 26, true) + dv.getUint16(a.loc + 28, true); const dados = u8.subarray(ini, ini + a.tam);
      if (a.met === 0) return dec.decode(dados);
      const ds = new Blob([dados]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
      return dec.decode(await new Response(ds).arrayBuffer());
    };
    const xml = (t) => new DOMParser().parseFromString(t, 'application/xml');
    const porTag = (doc, tag) => Array.from(doc.getElementsByTagNameNS('*', tag));
    let caminho = 'xl/worksheets/sheet1.xml';
    const wb = await abrir('xl/workbook.xml'); const rels = await abrir('xl/_rels/workbook.xml.rels');
    if (wb && rels) {
      const aba = porTag(xml(wb), 'sheet')[0]; const rid = aba && (aba.getAttribute('r:id') || aba.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'id'));
      const rel = porTag(xml(rels), 'Relationship').find((r) => r.getAttribute('Id') === rid);
      if (rel) { const alvo = rel.getAttribute('Target').replace(/^\//, ''); caminho = alvo.indexOf('xl/') === 0 ? alvo : 'xl/' + alvo; }
    }
    const ssT = await abrir('xl/sharedStrings.xml'); const ss = ssT ? porTag(xml(ssT), 'si').map((si) => porTag(si, 't').map((t) => t.textContent).join('')) : [];
    const stT = await abrir('xl/styles.xml'); const ehData = [];
    if (stT) {
      const st = xml(stT); const fmts = {}; porTag(st, 'numFmt').forEach((f) => { fmts[f.getAttribute('numFmtId')] = f.getAttribute('formatCode') || ''; });
      const xfs = porTag(st, 'cellXfs')[0]; if (xfs) Array.from(xfs.children).forEach((x, i) => { const id = +x.getAttribute('numFmtId'); const cod = fmts[id] || ''; ehData[i] = (id >= 14 && id <= 22) || (id >= 45 && id <= 47) || (!!cod && /[dy]/i.test(cod.replace(/\[[^\]]*\]|"[^"]*"/g, ''))); });
    }
    const sh = await abrir(caminho); if (!sh) throw new Error('aba não encontrada');
    const col = (r) => { const m = /^[A-Z]+/.exec(r || ''); if (!m) return -1; let n = 0; for (const ch of m[0]) n = n * 26 + ch.charCodeAt(0) - 64; return n - 1; };
    return porTag(xml(sh), 'row').map((row) => {
      const out = []; let pos = 0;
      porTag(row, 'c').forEach((c) => {
        const ci = col(c.getAttribute('r')); if (ci >= 0) pos = ci; const t = c.getAttribute('t'); const vEl = porTag(c, 'v')[0]; const v = vEl ? vEl.textContent : '';
        let val;
        if (t === 's') val = ss[+v] || ''; else if (t === 'inlineStr') val = porTag(c, 't').map((x) => x.textContent).join(''); else if (t === 'str' || t === 'b' || t === 'e') val = v;
        else if (v === '') val = ''; else { const num = +v; val = ehData[+c.getAttribute('s') || 0] && num > 0 ? new Date(Math.round((num - 25569) * 864e5)) : (String(Math.round(num)) === v ? v : num); }
        out[pos++] = val;
      });
      return out;
    });
  }

  function lerDataCel(v) {
    if (v == null || v === '') return '';
    if (v instanceof Date && !isNaN(v)) return isoDe(new Date(v.getTime() + v.getTimezoneOffset() * 60000));
    if (typeof v === 'number' && v > 20000 && v < 80000) { const d = new Date(Math.round((v - 25569) * 864e5)); return isoDe(new Date(d.getTime() + d.getTimezoneOffset() * 60000)); }
    const t = String(v).trim(); let m = t.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
    if (m) return +m[2] >= 1 && +m[2] <= 12 && +m[3] >= 1 && +m[3] <= new Date(+m[1], +m[2], 0).getDate() ? m[1] + '-' + two(+m[2]) + '-' + two(+m[3]) : '';
    m = t.match(/^(\d{1,2})[\/.\-](\d{1,2})[\/.\-](\d{2,4})/);
    if (m) { let a = +m[3]; if (a < 100) a += 2000; const d = +m[1], me = +m[2]; if (me >= 1 && me <= 12 && d >= 1 && d <= new Date(a, me, 0).getDate()) return a + '-' + two(me) + '-' + two(d); }
    return '';
  }
  const pareceTel = (v) => { const d = soDigitos(v); return typeof v !== 'object' && d.length >= 8 && d.length <= 15 && !/[a-zA-Z]/.test(String(v)) && !/^\d{1,2}[\/.]\d{1,2}[\/.]\d{2,4}$/.test(String(v).trim()); };
  function linhasParaContatos(rows) {
    rows = rows.filter((r) => r && r.some((c) => c != null && String(c).trim() !== ''));
    if (!rows.length) return [];
    const norm = (x) => String(x == null ? '' : x).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
    // planilha com título em cima: o cabeçalho é a primeira linha (das 10 iniciais) que tem nome e telefone
    const RE_TEL = /telefone|celular|whats|fone|phone|contato tel|^tel\b|^cel\b|^numero|numero de contato/;
    const ic0 = rows.slice(0, 10).findIndex((r) => { const l = Array.from(r, norm); return l.some((c) => RE_TEL.test(c)) && l.some((c) => /nome|cliente|lead/.test(c)); });
    if (ic0 > 0) rows = rows.slice(ic0);
    const cab = Array.from(rows[0], norm); const col = { nome: -1, tel: -1, emp: -1, data: -1 };
    cab.forEach((c, i) => {
      if (col.tel < 0 && RE_TEL.test(c)) col.tel = i;
      else if (col.data < 0 && /data|dia|cadastro|criado|entrada/.test(c)) col.data = i;
      else if (col.emp < 0 && /empreend|produto|imovel|projeto|condominio|residencial|interesse/.test(c)) col.emp = i;
      else if (col.nome < 0 && /nome|cliente|lead/.test(c)) col.nome = i;
    });
    const temCab = (col.nome >= 0 || col.tel >= 0) && !rows[0].some((c) => pareceTel(c) || (c instanceof Date) || (typeof c === 'string' && /^\d{1,2}[\/.\-]\d{1,2}[\/.\-]\d{2,4}/.test(c.trim())));
    const corpo = temCab ? rows.slice(1) : rows;
    return corpo.map((r) => {
      let nome = '', tel = '', emp = '', data = '';
      if (temCab) {
        nome = col.nome >= 0 ? r[col.nome] : ''; tel = col.tel >= 0 ? r[col.tel] : ''; emp = col.emp >= 0 ? r[col.emp] : ''; data = col.data >= 0 ? lerDataCel(r[col.data]) : '';
      } else {
        const textos = [];
        r.forEach((c) => { if (c == null || String(c).trim() === '') return; if (!tel && pareceTel(c)) tel = c; else if (!data && lerDataCel(c)) data = lerDataCel(c); else textos.push(c); });
        nome = textos[0] || ''; emp = textos[1] || '';
      }
      nome = String(nome == null ? '' : nome).trim(); tel = String(tel == null ? '' : tel).trim(); emp = String(emp == null ? '' : emp).trim();
      [nome, tel, emp] = [nome, tel, emp].map((x) => x.replace(/[\u0000-\u001F\uFFFE\uFFFF]+/g, ' ').trim());   // o banco recusa caractere de controle
      if (!nome && soDigitos(tel).length >= 8) nome = 'Contato sem nome';
      return { nome: nome.slice(0, 120), telefone: tel.slice(0, 40), emp: emp.slice(0, 120), data };
    }).filter((x) => x.nome && (x.telefone || x.nome !== 'Contato sem nome'));
  }
  let _ll = { t: null, r: [] };
  function lerLista(txt) {
    if (txt === _ll.t) return _ll.r.map((c) => Object.assign({}, c));
    const r = lerListaCru(txt); _ll = { t: txt, r: r.map((c) => Object.assign({}, c)) }; return r;
  }
  function lerListaCru(txt) {
    const linhas = String(txt || '').split(/\r?\n/).filter((l) => l.trim());
    if (!linhas.length) return [];
    const sep = linhas.slice(0, 5).some((l) => l.indexOf(';') >= 0) ? ';' : linhas.slice(0, 5).some((l) => l.indexOf('\t') >= 0) ? '\t' : ',';
    const cel = (l) => { const out = []; let cur = '', q = false; for (let k = 0; k < l.length; k++) { const ch = l[k]; if (ch === '"' && (q || !cur.trim())) { if (q && l[k + 1] === '"') { cur += '"'; k++; } else q = !q; } else if (ch === sep && !q) { out.push(cur.trim()); cur = ''; } else cur += ch; } out.push(cur.trim()); return q ? l.split(sep).map((x) => x.replace(/"/g, '').trim()) : out; };
    return linhasParaContatos(linhas.map(cel));
  }
  const contatosParaTexto = (l) => l.map((c) => [c.nome.replace(/;/g, ',').replace(/"/g, ''), c.telefone, (c.emp || '').replace(/;/g, ','), c.data ? dataBR(c.data) : ''].join('; ').replace(/(; )+$/, '')).join('\n');

  // ---------- EQUIPE (gestor) ----------
  function pgEquipe() {
    const em = S.emitido; const nv = S.nova;
    return '<div style="display:flex;flex-direction:column;gap:4px"><h1>Acessos da equipe</h1><div class="muted">Você cria o usuário e a senha de cada pessoa e envia para ela. Ninguém se cadastra sozinho.</div></div>' +
      (em ? '<div class="cartao pad" role="status" style="border-color:#9FD3CD;display:flex;flex-direction:column;gap:10px"><b style="color:var(--ok)">' + esc(em.titulo) + '</b><div class="linha" style="gap:8px 24px"><span>Usuário: <b class="mono">' + esc(em.usuario) + '</b></span><span>Senha provisória: <b class="mono">' + esc(em.senha) + '</b></span></div><div class="small" style="background:var(--soft2);border:1px solid var(--line);border-radius:8px;padding:10px 12px">' + esc(em.msg) + '</div><div class="linha" style="gap:8px"><a class="btn pri" href="https://wa.me/?text=' + encodeURIComponent(em.msg) + '" target="_blank" rel="noopener">Enviar no WhatsApp</a><button type="button" class="btn" data-a="copiarMsg">Copiar mensagem</button><button type="button" class="btn lnk" data-a="fecharEmitido">Fechar</button></div><div class="small muted">A senha provisória só aparece agora. No primeiro acesso, o corretor cria uma senha própria.</div></div>' : '') +
      '<div class="cartao"><div class="tab-wrap"><table class="t" style="min-width:720px"><thead><tr><th scope="col">Nome</th><th scope="col">Usuário</th><th scope="col">Perfil</th><th scope="col">Último acesso</th><th scope="col">Situação</th><th scope="col">Ações</th></tr></thead><tbody>' +
      S.perfis.map((p) => '<tr><th scope="row"><span class="linha" style="gap:10px;flex-wrap:nowrap">' + avatar(p, 32) + '<span>' + esc(p.nome) + selo() + (p.id === S.eu.id ? ' <span class="small muted">(você)</span>' : '') + '</span></span></th><td class="mono">' + esc(p.usuario) + '</td><td>' + (p.mestre ? 'Gestor · conta mestre' : p.papel === 'gestor' ? 'Gestor' + (ehMestre() ? '<div class="small muted">' + ((p.permissoes || []).length ? (p.permissoes || []).length + ' de ' + PODERES.length + ' poderes' : 'Sem poderes') + '</div>' : '') : p.papel === 'marketing' ? 'Marketing' : 'Corretor') + '</td><td class="muted">' + (p.ultimo_acesso ? fmtDH(p.ultimo_acesso) : (p.trocar_senha ? 'Ainda não entrou' : '—')) + '</td><td><span class="chip" style="background:' + (p.ativo ? 'var(--okBg);color:var(--ok)' : 'var(--redBg);color:var(--red)') + '">' + (p.ativo ? 'Ativo' : 'Bloqueado') + '</span></td><td><div class="linha" style="gap:6px"><label class="btn peq">Foto<input type="file" accept="image/*" class="sr" data-ch="foto" data-id="' + p.id + '"></label>' + (ehMestre() && !p.mestre ? '<button type="button" class="btn peq" data-a="poderes" data-id="' + p.id + '">Perfil e poderes</button>' : '') + (p.id !== S.eu.id && !p.mestre && (p.papel !== 'gestor' || ehMestre()) ? '<button type="button" class="btn peq" data-a="novaSenha" data-id="' + p.id + '">Nova senha</button><button type="button" class="btn peq ' + (p.ativo ? 'perigo' : '') + '" data-a="ativo" data-id="' + p.id + '">' + (p.ativo ? 'Bloquear' : 'Liberar') + '</button><button type="button" class="btn peq perigo" data-a="excluirAcesso" data-id="' + p.id + '">Excluir</button>' : '<a class="btn peq" href="#/config">Trocar minha senha</a>') + '</div></td></tr>').join('') +
      '</tbody></table></div></div>' +
      '<form class="cartao pad" style="display:flex;flex-direction:column;gap:12px;border-style:dashed" data-sub="criarAcesso"><h2>Criar novo acesso</h2><div class="linha" style="gap:12px;align-items:flex-end"><label class="campo" style="flex:1 1 220px">Nome completo<input class="inp" id="e-nome" data-in="eNome" value="' + esc(nv.eNome || '') + '" placeholder="Ex.: Leonardo Santos" required></label><label class="campo" style="flex:1 1 180px">Usuário<input class="inp mono" id="e-usuario" data-in="eUsuario" value="' + esc(nv.eUsuario || '') + '" placeholder="' + esc(sugUsuario(nv.eNome || '') || 'Ex.: leonardo.santos') + '" autocapitalize="none" spellcheck="false"></label><label class="campo">Perfil<select class="inp" id="e-papel"><option value="corretor">Corretor</option><option value="marketing">Marketing (só a aba Marketing)</option>' + (ehMestre() ? '<option value="gestor">Gestor</option>' : '') + '</select></label><button type="submit" class="btn pri">Criar acesso</button></div><div class="small muted">Se deixar o usuário em branco, o sistema usa nome.sobrenome. A senha provisória é gerada sozinha.</div></form>';
  }
  const msgAcesso = (nome, usuario, senha) => 'Olá, ' + nome.split(' ')[0] + '! Este é o seu acesso ao sistema da Eleva: ' + location.origin + location.pathname + '\n\nUsuário: ' + usuario + '\nSenha provisória: ' + senha + '\n\nNo primeiro acesso, o sistema pede para você criar uma senha nova. Não compartilhe com ninguém.';

  // ---------- banco de leads (fonte única: o que está represado no servidor) ----------
  async function carregarBanco() {
    try { const rb = await sb.rpc('listar_banco', { p_busca: S.bancoBusca || null, p_pagina: S.bancoPag || 1 }); S.banco = rb.error ? [] : (rb.data || []); } catch (e) { S.banco = []; }
  }
  const comPrazo = (q, ms) => Promise.race([Promise.resolve(q), new Promise((x, erro) => setTimeout(() => erro(new Error('A internet demorou para responder.')), ms))]);
  const espera = (ms) => new Promise((r) => setTimeout(r, ms));
  let filaEmCurso = null;
  function carregarFila() {
    if (!filaEmCurso) filaEmCurso = buscarFila().finally(() => { filaEmCurso = null; });
    return filaEmCurso;
  }
  // Depois de gravar: espera a busca que já estava rodando e busca de novo, para não ficar com dado velho
  async function recarregarFila() { if (filaEmCurso) await filaEmCurso; return carregarFila(); }
  async function buscarFila() {
    let todos = []; S.filaCarregando = true;
    try {
      let lidos = 0;
      const contar = (n) => { lidos += n; const c = document.getElementById('fila-cont'); if (c) c.textContent = lidos.toLocaleString('pt-BR') + ' até agora'; };
      const CAMPOS = 'id,nome,telefone,empreendimento,data_contato,origem,destino,liberar_em';
      // uma página de até 1000 contatos, com duas novas tentativas se a internet falhar
      const pagina = async (de, ate) => {
        for (let t = 0; ; t++) {
          try { let q = sb.from('leads_fila').select(CAMPOS).eq('status', 'aguardando').gt('id', de); if (ate) q = q.lte('id', ate); return ok(await comPrazo(q.order('id', { ascending: true }).limit(1000), 20000)) || []; }
          catch (e) { if (t >= 2) throw e; await espera(700 * (t + 1)); }
        }
      };
      const trecho = async (de, ate) => {
        const r = []; let ultimo = de;
        for (let volta = 0; volta < 400; volta++) { const l = await pagina(ultimo, ate); r.push(...l); contar(l.length); if (l.length < 1000) break; ultimo = l[l.length - 1].id; }
        return r;
      };
      todos = await pagina(0); contar(todos.length);
      if (todos.length >= 1000) {
        // lista grande: divide o que falta em 6 trechos e busca todos ao mesmo tempo; o último fica aberto para pegar o que acabou de entrar
        const ini = todos[todos.length - 1].id;
        let fim = [];
        try { fim = ok(await comPrazo(sb.from('leads_fila').select('id').eq('status', 'aguardando').order('id', { ascending: false }).limit(1), 20000)) || []; } catch (e) { /* sem o último número: o trecho aberto busca o que faltar */ }
        const passo = Math.max(1000, Math.ceil(((fim.length ? fim[0].id : ini) - ini) / 6));
        const partes = await Promise.all([0, 1, 2, 3, 4, 5].map((k) => trecho(ini + passo * k, k < 5 ? ini + passo * (k + 1) : null)));
        todos = todos.concat(...partes);
      }
      S.fila = todos; S.filaVer = (S.filaVer || 0) + 1; S.filaOk = true; S.filaErro = '';
    } catch (e) { S.filaErro = msgErro(e); }   // mantém na tela o que já tinha: erro de conexão não é lista vazia
    S.filaCarregando = false; return !S.filaErro;
  }
  const contatosBanco = () => (S.fila || []).filter((f) => f.destino === 'banco').map((f) => ({ id: f.id, nome: f.nome, telefone: f.telefone || '', emp: f.empreendimento || '', data: f.data_contato || '', origem: f.origem }));
  const ENVIO = 'eleva-envio';
  const envioLer = () => { try { const j = JSON.parse(localStorage.getItem(ENVIO) || 'null'); if (j) j.i = Math.max(0, parseInt(localStorage.getItem(ENVIO + '-i'), 10) || 0); return j; } catch (e) { return null; } };
  const envioGuardar = (j) => { try { localStorage.setItem(ENVIO, JSON.stringify(j)); localStorage.setItem(ENVIO + '-i', '0'); } catch (e) { /* lista grande demais para o aparelho: segue só na memória */ } };
  const envioLimpar = () => { try { localStorage.removeItem(ENVIO); localStorage.removeItem(ENVIO + '-i'); } catch (e) { /* nada */ } };
  const tel8 = (t) => { const d = soDigitos(t).slice(-8); return d.length === 8 ? d : ''; };
  const IMP = () => (S.imp = S.imp || { origem: 'Lista', emp: '' });
  function envioHtml() {
    const e = S.env; if (!e) return '';
    if (e.fase === 'lendo') return '<div class="aviso info" role="status">Lendo a planilha ' + esc(e.nome) + '…</div>';
    if (e.fase === 'conferindo') return '<div class="aviso info" role="status">Conferindo repetidos em ' + esc(e.nome) + '…</div>';
    if (e.fase === 'erro') return '<div class="aviso erro" role="alert">' + esc(e.msg) + '</div>';
    const pc = e.total ? Math.round(100 * e.i / e.total) : 100;
    return '<div class="aviso ' + (e.fase === 'parado' ? 'erro' : 'info') + '" role="status" style="display:flex;flex-direction:column;gap:8px"><span>' + (e.fase === 'parado' ? 'O envio parou em ' + e.i + ' de ' + e.total + ' (' + esc(e.msg) + '). Nada se perdeu: o restante está guardado neste aparelho.' : 'Guardando no banco de leads: ' + e.i + ' de ' + e.total + ' contatos (' + pc + '%)') + '</span>' +
      '<span class="barra-envio"><i style="width:' + pc + '%"></i></span>' + (e.fase === 'parado' ? '<button type="button" class="btn pri" style="align-self:flex-start" data-a="continuarEnvio">Continuar o envio</button>' : '') + '</div>';
  }
  const mostrarEnvio = () => { const d = document.getElementById('d-envio'); if (d) d.innerHTML = envioHtml(); };
  // Compara a planilha com o que já existe. Trocar a lista nunca apaga antes de guardar a nova.
  async function prepararEnvio(lista, nome, trocar) {
    S.env = { fase: 'conferindo', nome }; mostrarEnvio();
    const buscou = await recarregarFila();
    if (trocar && !buscou) { S.env = { fase: 'erro', msg: 'Não consegui conferir a lista atual (' + S.filaErro + '). Nada foi trocado. Tente de novo.' }; mostrarEnvio(); return; }
    const fila = S.fila || []; const ja = new Set(fila.map((f) => tel8(f.telefone)).filter(Boolean)); const sis = fonesSistema(); const vistos = new Set();
    const imp = IMP(); let repetidos = 0, noSistema = 0; const regs = [];
    lista.forEach((c) => {
      const d = tel8(c.telefone);
      if (d) { if (vistos.has(d)) { repetidos++; return; } vistos.add(d); if (sis.has(d)) { noSistema++; return; } if (ja.has(d)) { repetidos++; return; } }
      regs.push({ nome: c.nome, telefone: c.telefone || null, empreendimento: c.emp || imp.emp.trim().slice(0, 120) || null, data_contato: c.data || null, origem: imp.origem || 'Lista', destino: 'banco', status: 'aguardando' });
    });
    const apagar = trocar ? fila.filter((f) => f.destino === 'banco' && !vistos.has(tel8(f.telefone))).map((f) => f.id) : [];
    const job = { uid: S.eu.id, nome, regs, apagar, repetidos, noSistema, i: 0, novos: 0 };
    if (trocar) { S.troca = { job, ficam: fila.filter((f) => f.destino === 'banco').length - apagar.length }; S.env = null; S.modal = janelaTroca(); render(); return; }
    await enviarJob(job, true);
  }
  function janelaTroca() {
    return () => { const t = S.troca; if (!t) return ''; const j = t.job;
      return '<div class="janela" role="dialog" aria-label="Substituir a lista"><h2>Substituir a lista do banco?</h2><div class="dados"><div><span>Entram da planilha nova</span><b>' + j.regs.length + '</b></div><div><span>Continuam (estão nas duas listas)</span><b>' + t.ficam + '</b></div><div><span>Saem do banco</span><b style="color:var(--red)">' + j.apagar.length + '</b></div></div>' +
        '<div class="small muted">Primeiro o sistema guarda os novos; só depois tira os antigos. Os contatos já distribuídos e os programados na roleta não mudam.</div><div class="linha" style="justify-content:flex-end;gap:8px"><button type="button" class="btn" data-a="fecharModal">Cancelar</button><button type="button" class="btn pri" data-a="confirmarTroca">Substituir</button></div></div>'; };
  }
  function janelaEsvaziar() {
    return () => '<form class="janela" role="dialog" aria-label="Esvaziar o banco" data-sub="esvaziar"><h2>Apagar ' + contatosBanco().length + ' contatos do banco de leads?</h2><div class="small muted">Os contatos que ainda não foram distribuídos somem para toda a equipe. Para confirmar, escreva APAGAR.</div><label class="campo">Confirmação<input class="inp" id="es-conf" autocomplete="off" required></label><div class="linha" style="justify-content:flex-end;gap:8px"><button type="button" class="btn" data-a="fecharModal">Cancelar</button><button type="submit" class="btn perigo">Apagar contatos</button></div></form>';
  }
  const erroDeDado = (e) => /^(22|23|57014)/.test(String((e && e.code) || ''));
  // Uma linha com problema não derruba as outras: divide o lote até isolar a linha ruim
  async function inserirLote(l) {
    for (let t = 0; ; t++) {
      try { return { n: (ok(await comPrazo(sb.from('leads_fila').insert(l).select('id'), 30000)) || []).length, ruins: 0 }; }
      catch (e) {
        if (erroDeDado(e)) { if (l.length === 1) return { n: 0, ruins: 1 }; const m = l.length >> 1; const a = await inserirLote(l.slice(0, m)); const b = await inserirLote(l.slice(m)); return { n: a.n + b.n, ruins: a.ruins + b.ruins }; }
        if (e && e.code === '42501') throw new Error('sua conta não tem permissão para distribuir contatos');
        if (t >= 2) throw e; await espera(1000 * (t + 1));
      }
    }
  }
  let enviando = false;
  async function enviarJob(job, novo) {
    if (enviando) return; enviando = true; if (novo) envioGuardar(job);
    let ruins = 0; S.env = { fase: 'enviando', nome: job.nome, i: job.i, total: job.regs.length }; mostrarEnvio();
    try {
      while (job.i < job.regs.length) {
        const l = job.regs.slice(job.i, job.i + 250); const r = await inserirLote(l);
        job.i += l.length; job.novos += r.n; ruins += r.ruins; S.env.i = job.i; mostrarEnvio();
        try { localStorage.setItem(ENVIO + '-i', String(job.i)); } catch (e) { /* nada */ }
      }
      for (let k = 0; k < job.apagar.length; k += 200) ok(await comPrazo(sb.from('leads_fila').delete().in('id', job.apagar.slice(k, k + 200)).eq('status', 'aguardando').eq('destino', 'banco'), 30000));
    } catch (e) { enviando = false; S.job = job; S.env = { fase: 'parado', nome: job.nome, i: job.i, total: job.regs.length, msg: msgErro(e) }; if (rota() === 'distribuir') mostrarEnvio(); else toast('O envio da planilha parou. Abra Distribuir contatos para continuar.', true); return; }
    envioLimpar(); enviando = false; S.job = null; S.env = null; S.sd = null;
    await recarregarFila(); await carregarBanco();
    const rep = job.repetidos + Math.max(0, job.regs.length - job.novos - ruins);
    S.dist = { msg: (job.apagar.length ? 'Lista substituída. ' : '') + job.novos + ' contato(s) novos guardados no banco de leads.' + (rep ? ' ' + rep + ' já estavam na lista.' : '') + (job.noSistema ? ' ' + job.noSistema + ' já são clientes no sistema (ficaram de fora).' : '') + (ruins ? ' ' + ruins + ' linha(s) com dados inválidos ficaram de fora.' : '') + (S.filaErro ? '' : ' Total no banco agora: ' + contatosBanco().length + '. Eles ficam salvos mesmo se você sair ou desligar.') };
    if (rota() === 'distribuir') render(); else toast(S.dist.msg);
  }
  // Fechou a página no meio do envio? Na próxima entrada ele continua sozinho.
  function retomarEnvio() { const j = envioLer(); if (j && S.eu && j.uid === S.eu.id && Array.isArray(j.regs) && !enviando) enviarJob(j, false); }
  window.addEventListener('beforeunload', (ev) => { if (enviando) { ev.preventDefault(); ev.returnValue = ''; } });

  // ---------- fila: roleta ao longo do dia e banco de leads ----------
  const horasLote = () => { const sd = SD(); if (!sd.horas || !sd.horas.length) sd.horas = ['09:00', '14:00']; return sd.horas; };
  function horariosLotes(n, horas) {
    const agora = new Date(); const ord = horas.slice().sort();
    const quando = ord.map((h) => { const [hh, mm] = h.split(':').map(Number); const d = new Date(agora); d.setHours(hh, mm, 0, 0); if (d < new Date(agora.getTime() - 60000)) d.setDate(d.getDate() + 1); return d; }).sort((a, b) => a - b);
    const out = []; const base = Math.floor(n / quando.length); let resto = n % quando.length;
    quando.forEach((d) => { const q = base + (resto > 0 ? 1 : 0); if (resto > 0) resto--; for (let k = 0; k < q; k++) out.push(new Date(d.getTime() + k * 1000).toISOString()); });
    return out;
  }
  function horariosFila(n, hIni, hFim) {
    const agora = new Date(); const [ai, mi] = (hIni || '08:00').split(':').map(Number); const [af, mf] = (hFim || '18:00').split(':').map(Number);
    const em = (base, h, m) => { const d = new Date(base); d.setHours(h, m, 0, 0); return d; };
    let ini = em(agora, ai, mi), fim = em(agora, af, mf);
    if (fim <= ini) fim = new Date(ini.getTime() + 3600e3);
    if (agora >= fim) { ini = new Date(ini.getTime() + 864e5); fim = new Date(fim.getTime() + 864e5); } else if (agora > ini) ini = agora;
    const passo = n > 1 ? (fim - ini) / n : 0;
    const out = []; for (let k = 0; k < n; k++) out.push(new Date(ini.getTime() + passo * k + (k === 0 && ini === agora ? 0 : 0)).toISOString());
    return out;
  }
  async function enfileirar(P) {
    const sd = SD(); const horas = (sd.modoHora || 'lotes') === 'lotes' ? horariosLotes(P.sel.length, horasLote()) : horariosFila(P.sel.length, sd.hIni, sd.hFim);
    try {
      for (let i = 0; i < P.sel.length; i += 500) ok(await sb.rpc('programar_leads', { p_ids: P.sel.slice(i, i + 500).map((c) => c.id), p_horas: horas.slice(i, i + 500) }));
      sd.qtd = ''; sd.cotas = null; await recarregarFila(); await carregarBanco();
      S.dist = { msg: P.sel.length + ' contato(s) programados na roleta. O primeiro sai ' + relHora(horas[0]) + ' e o último ' + relHora(horas[horas.length - 1]) + '.' };
      render();
    } catch (e) { S.dist = { erro: true, msg: /programar_leads|function/i.test(String(e && e.message)) ? 'Falta atualizar o banco de dados para a roleta do dia.' : msgErro(e) }; render(); }
  }
  const relHora = (iso) => { const d = new Date(iso); const dia = isoDe(d); return (dia === hoje() ? 'hoje' : dia === addDias(hoje(), 1) ? 'amanhã' : dataBR(dia)) + ' às ' + fmtH(d); };
  function cartaoFila() {
    const prog = (S.fila || []).filter((f) => f.destino === 'roleta'); const bco = (S.fila || []).filter((f) => f.destino === 'banco');
    if (!prog.length && !bco.length) return '';
    return '<div class="cartao pad" style="display:flex;flex-direction:column;gap:10px"><h2>Fila de leads</h2>' +
      '<div class="dados"><div><span>Programados na roleta</span><b>' + prog.length + '</b></div>' + (prog.length ? '<div><span>Próximo sai</span><b>' + relHora(prog[0].liberar_em) + '</b></div><div><span>Último sai</span><b>' + relHora(prog[prog.length - 1].liberar_em) + '</b></div>' : '') + '<div><span>No Banco de leads</span><b>' + bco.length + '</b></div></div>' +
      '<div class="linha" style="gap:8px;flex-wrap:wrap">' + (prog.length ? '<button type="button" class="btn peq" data-a="filaAgora">Soltar os programados agora</button><button type="button" class="btn peq" data-a="filaDevolver" data-k="roleta">Devolver programados para o banco</button>' : '') + (bco.length ? '<button type="button" class="btn peq perigo" data-a="esvaziarBanco">Esvaziar o banco</button>' : '') + '</div></div>';
  }
  function pgBanco() {
    const lista = S.banco || []; const ja = lista.length ? lista[0].puxados_hoje : 0; const lim = lista.length ? lista[0].limite : ((S.cfg && S.cfg.max_puxar_dia) || 10); const total = lista.length ? (lista[0].total != null ? lista[0].total : lista.length) : 0;
    return '<div class="linha"><div class="cresce" style="display:flex;flex-direction:column;gap:4px"><h1>Banco de leads</h1><div class="muted small">Contatos represados à disposição da equipe. Terminou os seus atendimentos e quer mandar mais mensagens? Clique em "Atribuir a mim": o cliente vai para o seu funil, na etapa inicial.</div></div>' +
      '<div class="cartao pad" style="padding:10px 16px"><div class="small muted">Você puxou hoje</div><b style="font-size:20px;color:var(--ink)">' + ja + ' de ' + lim + '</b></div></div>' +
      (pode('distribuir') ? '<div class="cartao pad linha" style="gap:12px;flex-wrap:wrap;align-items:flex-end"><label class="campo" style="flex:0 1 260px">Quantos cada corretor pode puxar por dia<input class="inp" type="number" min="0" max="1000" id="bc-max" value="' + ((S.cfg && S.cfg.max_puxar_dia) != null ? S.cfg.max_puxar_dia : 10) + '"></label><button type="button" class="btn" data-a="salvarMaxPuxar">Salvar</button><span class="small muted cresce">Os leads entram aqui pela aba Distribuir contatos (carregar planilha).</span></div>' : '') +
      '<div class="cartao"><div class="linha" style="padding:12px 16px;border-bottom:1px solid var(--line);gap:10px;flex-wrap:wrap"><h2 class="cresce">' + total + ' disponíveis</h2><input class="inp" placeholder="Buscar por nome, telefone ou empreendimento" data-in="bancoBusca" value="' + esc(S.bancoBusca || '') + '" style="max-width:340px;height:40px"></div>' +
      (lista.length ? '<div class="tab-wrap"><table class="t"><thead><tr><th scope="col">Nome</th><th scope="col">Telefone</th>' + (lista.some((x) => x.empreendimento) ? '<th scope="col">Empreendimento</th>' : '') + '<th scope="col"></th></tr></thead><tbody>' +
        lista.map((x) => '<tr><td><b>' + esc(x.nome) + '</b></td><td style="white-space:nowrap">' + esc(fmtTel(x.telefone) || '—') + '</td>' + (lista.some((y) => y.empreendimento) ? '<td>' + esc(x.empreendimento || '—') + '</td>' : '') + '<td style="text-align:right"><button type="button" class="btn peq pri" data-a="puxarLead" data-id="' + x.id + '"' + (ja >= lim ? ' disabled title="Você chegou ao limite de hoje"' : '') + '>Atribuir a mim</button></td></tr>').join('') +
        '</tbody></table></div>' + (total > 50 ? (() => { const pg = S.bancoPag || 1, tot = Math.ceil(total / 50); return '<div class="linha" style="padding:12px 16px;gap:10px;justify-content:flex-end;border-top:1px solid var(--line)"><span class="small muted cresce">Página ' + pg + ' de ' + tot + '</span><button type="button" class="btn peq" data-a="bancoPag" data-k="' + (pg - 1) + '"' + (pg <= 1 ? ' disabled' : '') + '>‹ Anterior</button><button type="button" class="btn peq" data-a="bancoPag" data-k="' + (pg + 1) + '"' + (pg >= tot ? ' disabled' : '') + '>Próxima ›</button></div>'; })() : '')
        : '<div class="vazio">' + (S.bancoBusca ? 'Nenhum lead com essa busca.' : 'O banco está vazio no momento.') + '</div>') + '</div>';
  }
  const fmtTel = (t) => { if (/•/.test(String(t || ''))) return t; const d = soDigitos(t).replace(/^55(?=\d{10,11}$)/, ''); if (d.length === 11) return '(' + d.slice(0, 2) + ') ' + d.slice(2, 7) + '-' + d.slice(7); if (d.length === 10) return '(' + d.slice(0, 2) + ') ' + d.slice(2, 6) + '-' + d.slice(6); return t || ''; };

  // ---------- PONTUAÇÃO ----------
  const stPt = (x) => x.status === 'aprovado' ? '<span class="chip" style="background:var(--okBg);color:var(--ok)">Aprovado</span>' : x.status === 'recusado' ? '<span class="chip" style="background:var(--redBg);color:var(--red)">Recusado</span>' : '<span class="chip" style="background:var(--warnBg);color:var(--warn)">Aguardando o gestor</span>';
  const nomeTipo = (t) => (TPT[t] ? TPT[t][0] : t);
  const nomeCli = (id) => { const c = id && S.clientes.find((x) => x.id === id); return c ? c.nome : ''; };
  const ajResumo = () => {
    const a = S.aj || {}; const n = parseInt(a.pts, 10);
    if (!a.tipo) return 'Escolha o motivo e os pontos aparecem sozinhos.';
    if (isNaN(n) || n < 1) return 'Informe quantos pontos.';
    return (a.op === 'tirar' ? 'Vai retirar ' : 'Vai dar ') + n + (n === 1 ? ' ponto' : ' pontos') + (a.op === 'tirar' ? ' de ' : ' para ') + nomeDe(a.cor) + '.';
  };
  const ajMotivoTxt = (t) => (t === 'outro' ? 'Qual foi o motivo?' : 'Detalhes (opcional)');
  function formAjuste(cors) {
    const a = S.aj = S.aj || {}; if (!cors.some((p) => p.id === a.cor)) a.cor = cors.length ? cors[0].id : '';
    return '<form class="cartao pad" style="display:flex;flex-direction:column;gap:12px" data-sub="ajustarPontos"><div class="linha" style="gap:10px"><h2 class="cresce">Dar ou retirar pontos</h2><button type="button" class="btn peq" data-a="editarValores">Configurar valores</button></div>' +
      '<div class="linha" style="gap:12px;align-items:flex-end;flex-wrap:wrap"><label class="campo" style="flex:1 1 180px">Corretor<select class="inp" id="aj-cor" data-ch="ajMudou">' + cors.map((p) => '<option value="' + p.id + '"' + (a.cor === p.id ? ' selected' : '') + '>' + esc(p.nome) + '</option>').join('') + '</select></label>' +
      '<label class="campo" style="flex:0 1 150px">O que fazer<select class="inp" id="aj-op" data-ch="ajMudou"><option value="dar">Dar pontos</option><option value="tirar"' + (a.op === 'tirar' ? ' selected' : '') + '>Retirar pontos</option></select></label></div>' +
      '<div class="linha" style="gap:12px;align-items:flex-end;flex-wrap:wrap"><label class="campo" style="flex:1 1 220px">Motivo<select class="inp" id="aj-tipo" data-ch="ajTipo" required><option value="">Selecione o motivo</option>' + ACOES_PT.map((k) => '<option value="' + k + '"' + (a.tipo === k ? ' selected' : '') + '>' + TPT[k][0] + ' (' + ptsDe(k) + ' pt' + (ptsDe(k) === 1 ? '' : 's') + ')</option>').join('') + '</select></label>' +
      '<label class="campo" style="flex:0 1 110px">Pontos<input class="inp" type="number" id="aj-pts" min="1" max="1000" data-in="ajMudou" value="' + esc(a.pts == null ? '' : a.pts) + '" required></label></div>' +
      '<label class="campo"><span id="aj-mot-txt">' + esc(ajMotivoTxt(a.tipo)) + '</span><input class="inp" id="aj-mot" maxlength="300" data-in="ajMudou" value="' + esc(a.det || '') + '"></label>' +
      '<div class="small muted" id="aj-resumo" role="status">' + esc(ajResumo()) + '</div><button type="submit" class="btn pri" style="align-self:flex-start">Lançar</button></form>';
  }
  function ajMudou() {
    const a = S.aj = S.aj || {}; a.cor = val('aj-cor'); a.op = val('aj-op'); a.tipo = val('aj-tipo'); a.pts = val('aj-pts'); a.det = val('aj-mot');
    const r = document.getElementById('aj-resumo'); if (r) r.textContent = ajResumo();
    const t = document.getElementById('aj-mot-txt'); if (t) t.textContent = ajMotivoTxt(a.tipo);
  }
  function janelaValores() {
    return () => '<form class="janela" role="dialog" aria-label="Valor de cada ação" data-sub="salvarValores"><h2>Quantos pontos vale cada ação</h2><div class="small muted">O valor novo vale para os próximos lançamentos. Pontos já lançados não mudam.</div>' +
      ACOES_PT.map((k) => '<label class="linha" style="gap:12px;flex-wrap:nowrap"><span class="cresce">' + TPT[k][0] + '</span><input class="inp" type="number" min="0" max="1000" required id="vl-' + k + '" value="' + ptsDe(k) + '" style="width:100px"></label>').join('') +
      '<div class="linha" style="justify-content:flex-end;gap:8px"><button type="button" class="btn" data-a="fecharModal">Cancelar</button><button type="submit" class="btn pri">Salvar</button></div></form>';
  }
  function pgPontos() {
    const lista = S.pontos || []; const iv = intervalo('mes');
    const doMes = (x) => noIntervalo(x.criado_em, iv);
    const somaDe = (id) => lista.filter((x) => x.corretor_id === id && x.status === 'aprovado' && doMes(x)).reduce((t, x) => t + x.pontos, 0);
    const optTipos = ACOES_PT.map((k) => '<option value="' + k + '">' + TPT[k][0] + ' (' + ptsDe(k) + ' pt' + (ptsDe(k) === 1 ? '' : 's') + ')</option>').join('');
    const meusCli = S.clientes.filter((c) => c.corretor_id === S.eu.id).slice(0, 400);
    const formComunicar = '<form class="cartao pad" style="display:flex;flex-direction:column;gap:12px" data-sub="comunicar"><h2>Comunicar ação ao gestor</h2><div class="small muted">Conte o que você fez. Quando o gestor aprovar, os pontos entram no ranking.</div>' +
      '<div class="linha" style="gap:12px;align-items:flex-end;flex-wrap:wrap"><label class="campo" style="flex:1 1 220px">O que você fez<select class="inp" id="pt-tipo">' + optTipos + '</select></label>' +
      '<label class="campo" style="flex:1 1 220px">Cliente (opcional)<select class="inp" id="pt-cli"><option value="">Nenhum</option>' + meusCli.map((c) => '<option value="' + c.id + '"' + (S.ptCliente === c.id ? ' selected' : '') + '>' + esc(c.nome) + '</option>').join('') + '</select></label></div>' +
      '<label class="campo">Detalhes<input class="inp" id="pt-desc" maxlength="300" placeholder="Ex.: visita marcada para sábado às 10h no Ilha de Safira"></label><button type="submit" class="btn pri" style="align-self:flex-start">Enviar para aprovação</button></form>';
    const linhaHist = (x, gest) => '<tr><td style="white-space:nowrap">' + fmtDH(x.criado_em) + '</td>' + (gest ? '<td>' + esc(nomeDe(x.corretor_id)) + '</td>' : '') + '<td>' + esc(nomeTipo(x.tipo)) + (x.descricao ? '<div class="small muted">' + esc(x.descricao) + '</div>' : '') + (nomeCli(x.cliente_id) ? '<div class="small muted">Cliente: ' + esc(nomeCli(x.cliente_id)) + '</div>' : '') + '</td><td class="num" style="font-weight:700;color:' + (x.pontos < 0 ? 'var(--red)' : 'var(--ink)') + '">' + (x.pontos > 0 ? '+' : '') + x.pontos + '</td><td>' + stPt(x) + (x.motivo ? '<div class="small muted">' + esc(x.motivo) + '</div>' : '') + '</td>' +
      (gest ? '<td>' + (x.status === 'aprovado' && (x.corretor_id !== S.eu.id || ehMestre()) ? '<button type="button" class="btn peq perigo" data-a="ptRetirar" data-id="' + x.id + '">Retirar pontos</button>' : x.status === 'recusado' && (x.corretor_id !== S.eu.id || ehMestre()) ? '<button type="button" class="btn peq" data-a="ptAprovar" data-id="' + x.id + '">Aprovar</button>' : '') + '</td>' : '') + '</tr>';
    if (!pode('pontos')) {
      const meus = lista.filter((x) => x.corretor_id === S.eu.id);
      return '<div style="display:flex;flex-direction:column;gap:4px"><h1>Pontuação</h1><div class="muted small">Seus pontos do mês: <b style="color:var(--ink);font-size:16px">' + somaDe(S.eu.id) + '</b>. Só contam as ações aprovadas pelo gestor.</div></div>' + tabelaPontos() + formComunicar +
        '<div class="cartao"><div class="pad" style="padding:14px 18px;border-bottom:1px solid var(--line)"><h2>Minhas comunicações</h2></div><div class="tab-wrap"><table class="t"><thead><tr><th scope="col">Quando</th><th scope="col">Ação</th><th scope="col" class="num">Pontos</th><th scope="col">Situação</th></tr></thead><tbody>' +
        (meus.length ? meus.map((x) => linhaHist(x, false)).join('') : '<tr><td colspan="4" class="muted">Você ainda não comunicou nenhuma ação.</td></tr>') + '</tbody></table></div></div>' +
        '<div class="cartao pad"><h2>Quanto vale cada ação</h2><div class="dados" style="margin-top:8px">' + ACOES_PT.map((k) => '<div><span>' + TPT[k][0] + '</span><b>' + ptsDe(k) + ' pt' + (ptsDe(k) === 1 ? '' : 's') + '</b></div>').join('') + '</div><div class="small muted" style="margin-top:8px">O gestor pode ajustar o valor na aprovação.</div></div>';
    }
    const pend = lista.filter((x) => x.status === 'pendente');
    const cors = S.perfis.filter((p) => atendeContatos(p) && p.ativo && (p.id !== S.eu.id || ehMestre()));
    const f = S.ptFiltro || '';
    const hist = lista.filter((x) => x.status !== 'pendente' && (!f || x.corretor_id === f)).slice(0, 300);
    return '<div style="display:flex;flex-direction:column;gap:4px"><h1>Pontuação</h1><div class="muted small">Os corretores comunicam o que fizeram; você aprova e os pontos entram no ranking na hora. Você também pode dar ou retirar pontos.</div></div>' + tabelaPontos() +
      '<div class="cartao"><div class="pad" style="padding:14px 18px;border-bottom:1px solid var(--line)"><h2>Aguardando aprovação' + (pend.length ? ' (' + pend.length + ')' : '') + '</h2></div><div class="lista">' +
      (pend.length ? pend.map((x) => { const meu = x.corretor_id === S.eu.id && !ehMestre(); return '<div class="item" style="flex-wrap:wrap;gap:10px;align-items:center"><div class="cresce" style="min-width:220px"><b>' + esc(nomeDe(x.corretor_id)) + '</b> · ' + esc(nomeTipo(x.tipo)) + '<div class="small muted">' + fmtDH(x.criado_em) + (nomeCli(x.cliente_id) ? ' · Cliente: ' + esc(nomeCli(x.cliente_id)) : '') + (x.descricao ? ' · ' + esc(x.descricao) : '') + '</div></div>' +
        (meu ? '<span class="small muted">Outro gestor aprova as suas.</span>' : '<label class="linha small muted" style="gap:6px">Pontos<input class="inp" type="number" min="-1000" max="1000" value="' + x.pontos + '" id="pt-val-' + x.id + '" style="width:80px;height:38px"></label><input class="inp" id="pt-mot-' + x.id + '" placeholder="Motivo (se recusar)" style="width:200px;height:38px"><button type="button" class="btn peq pri" data-a="ptAprovar" data-id="' + x.id + '">Aprovar</button><button type="button" class="btn peq perigo" data-a="ptRecusar" data-id="' + x.id + '">Recusar</button>') + '</div>'; }).join('')
        : '<div class="vazio">Nenhuma comunicação aguardando. Tudo em dia.</div>') + '</div></div>' +
      formAjuste(cors) +
      '<div class="cartao"><div class="linha" style="padding:12px 16px;border-bottom:1px solid var(--line);gap:10px"><h2 class="cresce">Histórico</h2><label class="linha small muted" style="gap:8px">Corretor<select class="inp" data-ch="ptFiltro" style="width:auto;height:38px"><option value="">Todos</option>' + S.perfis.filter(atendeContatos).map((p) => '<option value="' + p.id + '"' + (f === p.id ? ' selected' : '') + '>' + esc(p.nome) + '</option>').join('') + '</select></label></div><div class="tab-wrap"><table class="t" style="min-width:720px"><thead><tr><th scope="col">Quando</th><th scope="col">Corretor</th><th scope="col">Ação</th><th scope="col" class="num">Pontos</th><th scope="col">Situação</th><th scope="col"></th></tr></thead><tbody>' +
      (hist.length ? hist.map((x) => linhaHist(x, true)).join('') : '<tr><td colspan="6" class="muted">Nada ainda.</td></tr>') + '</tbody></table></div></div>' +
      (ehGestorReal() ? formComunicar.replace('Comunicar ação ao gestor', 'Comunicar uma ação sua').replace('Quando o gestor aprovar', 'Outro gestor aprova') : '');
  }
  function janelaPoderes(p) {
    const tem = (k) => (p.permissoes || []).indexOf(k) >= 0;
    return () => '<form class="janela" role="dialog" aria-label="Perfil e poderes" data-sub="salvarPoderes" data-id="' + p.id + '"><h2>' + esc(p.nome) + '</h2>' +
      '<fieldset style="border:0;padding:0;margin:0;display:flex;gap:16px"><legend class="small muted" style="margin-bottom:6px">Perfil</legend><label class="linha" style="gap:6px"><input type="radio" name="pd-papel" value="corretor"' + (p.papel === 'corretor' ? ' checked' : '') + ' data-ch="pdPapel"> Corretor</label><label class="linha" style="gap:6px"><input type="radio" name="pd-papel" value="marketing"' + (p.papel === 'marketing' ? ' checked' : '') + ' data-ch="pdPapel"> Marketing</label><label class="linha" style="gap:6px"><input type="radio" name="pd-papel" value="gestor"' + (p.papel === 'gestor' ? ' checked' : '') + ' data-ch="pdPapel"> Gestor</label></fieldset>' +
      '<div id="pd-lista" style="display:' + (p.papel === 'gestor' ? 'flex' : 'none') + ';flex-direction:column;gap:8px"><div class="small muted">O que esse gestor pode fazer:</div>' +
      PODERES.map((k) => '<label class="linha" style="gap:10px;align-items:flex-start;padding:8px 10px;border:1px solid var(--line);border-radius:8px"><input type="checkbox" class="pd-perm" value="' + k[0] + '"' + (tem(k[0]) ? ' checked' : '') + ' style="margin-top:3px"><span><b>' + k[1] + '</b><div class="small muted">' + k[2] + '</div></span></label>').join('') + '</div>' +
      '<div class="small muted">Só a conta mestre muda perfis e poderes. Um gestor nunca aprova os próprios pontos.</div>' +
      '<div class="linha" style="justify-content:flex-end;gap:8px"><button type="button" class="btn" data-a="fecharModal">Cancelar</button><button type="submit" class="btn pri">Salvar</button></div></form>';
  }

  function cartaoReset() {
    return '<div class="cartao pad" style="display:flex;flex-direction:column;gap:10px;border-color:#E5B4AE"><h2>Resetar o sistema</h2><div class="small muted">Só a conta mestre vê esta área. O reset apaga dados de verdade e não pode ser desfeito.</div>' +
      '<div class="linha" style="gap:10px;flex-wrap:wrap"><button type="button" class="btn" data-a="abrirReset" data-k="operacao">Zerar a operação e manter a equipe</button><button type="button" class="btn perigo" data-a="abrirReset" data-k="tudo">Zerar tudo do zero</button></div></div>';
  }
  function janelaReset(modo) {
    const tudo = modo === 'tudo';
    return () => '<form class="janela" role="dialog" aria-label="Resetar o sistema" data-sub="resetar" data-k="' + modo + '"><h2>' + (tudo ? 'Zerar tudo do zero' : 'Zerar a operação') + '</h2>' +
      '<div class="aviso erro" style="margin:0">' + (tudo ? 'Apaga todos os clientes, anotações, agenda, tarefas, registros, análises, pontos e o banco de leads, <b>exclui os acessos de todos os corretores e gestores</b> (fica só a sua conta mestre) e volta as etapas e metas ao padrão.' : 'Apaga todos os clientes, anotações, agenda, tarefas, registros, análises, pontos e o banco de leads. <b>Os acessos da equipe continuam</b>: todos entram com o mesmo usuário e senha.') + '</div>' +
      '<div class="small">Isso não pode ser desfeito. Se tiver dúvida, faça antes uma cópia das informações importantes.</div>' +
      '<label class="campo">Para confirmar, digite RESETAR<input class="inp" id="rs-conf" autocomplete="off" placeholder="RESETAR"></label>' +
      '<div class="linha" style="justify-content:flex-end;gap:8px"><button type="button" class="btn" data-a="fecharModal">Cancelar</button><button type="submit" class="btn perigo">' + (tudo ? 'Zerar tudo' : 'Zerar a operação') + '</button></div></form>';
  }

  // ---------- CONFIG ----------
  function pgConfig() {
    const p = lerTema();
    const op = (v, t, d) => '<button type="button" role="radio" aria-checked="' + (p === v) + '" data-a="setTema" data-k="' + v + '" class="cartao" style="flex:1 1 180px;text-align:left;padding:16px;border:' + (p === v ? '2px solid var(--accent)' : '1px solid var(--line2)') + ';display:flex;flex-direction:column;gap:4px;color:var(--txt)"><b>' + t + '</b><span class="small muted">' + d + '</span></button>';
    return '<h1>Configurações</h1><div class="cartao pad" style="display:flex;flex-direction:column;gap:12px"><h2>Foto de perfil</h2><div class="linha" style="gap:16px">' + avatar(S.eu, 84) + '<div style="display:flex;flex-direction:column;gap:8px"><label class="btn pri" style="align-self:flex-start">Escolher foto<input type="file" accept="image/*" class="sr" data-ch="foto" data-id="' + S.eu.id + '"></label>' + (S.eu.foto ? '<button type="button" class="btn lnk perigo" data-a="tirarFoto" data-id="' + S.eu.id + '" style="align-self:flex-start;padding:0">Tirar foto</button>' : '') + '<span class="small muted">A foto aparece no menu, no painel e no ranking.</span></div></div></div><div class="cartao pad" style="display:flex;flex-direction:column;gap:12px"><h2 id="t-ap">Aparência</h2><div class="small muted">A escolha fica salva neste aparelho.</div><div role="radiogroup" aria-labelledby="t-ap" class="linha">' + op('light', 'Claro', 'Fundo branco-gelo e letras azuis.') + op('dark', 'Escuro', 'Fundo azul-marinho, bom para a noite.') + op('auto', 'Automático', 'Segue o modo do aparelho.') + '</div></div>' +
      '<form class="cartao pad" style="display:flex;flex-direction:column;gap:12px;max-width:560px" data-sub="minhaSenha"><h2>Trocar minha senha</h2>' + campoUsuarioFixo() + '<label class="campo">Nova senha (mínimo 10, com letras e números)<input class="inp" type="password" id="c-senha" autocomplete="new-password" minlength="10" required></label><label class="campo">Repita a nova senha<input class="inp" type="password" id="c-senha2" autocomplete="new-password" minlength="10" required></label><button type="submit" class="btn pri" style="align-self:flex-start">Salvar nova senha</button></form>' +
      (pode('integracao') ? cartaoBot() + cartaoAnalises() : '') + (ehMestre() && ehGestor() ? cartaoAuditoria() + cartaoReset() : '') +
      '<div class="cartao pad"><h2>Conta</h2><div class="muted" style="margin-top:6px">' + esc(S.eu.nome) + ' · usuário <span class="mono">' + esc(S.eu.usuario) + '</span> · ' + (ehGestor() ? 'Gestor' : ehSocial() ? 'Equipe de marketing' : 'Corretor') + '</div><button type="button" class="btn" data-a="sair" style="margin-top:12px">Sair do sistema</button></div>';
  }

  // ---------- registro de auditoria (só a conta mestre) ----------
  const ACAO_TXT = { INSERT: 'Criou', UPDATE: 'Alterou', DELETE: 'Apagou', ENTROU: 'Entrou no sistema', 'VIU CHAVE': 'Viu a chave da integração', 'TROCOU CHAVE': 'Trocou a chave da integração' };
  const TAB_TXT = { clientes: 'cliente', notas: 'anotação', analises: 'análise', compromissos: 'compromisso', pontos: 'pontuação', tarefas: 'tarefa', registros: 'registro do dia', perfis: 'acesso', etapas: 'etapa', config_eleva: 'metas', pontos_valores: 'valor dos pontos', mensagens_padrao: 'texto padrão', integracoes: '(BotConversa)', integracao_email: '(e-mail)', leads_fila: 'banco de leads', botconversa: '(BotConversa)', email: '(e-mail)' };
  const audVal = (v) => {
    if (v == null) return '—';
    if (typeof v === 'string' && /^[0-9a-f]{8}-[0-9a-f-]{27}$/.test(v)) { const p = perfil(v); return p ? p.nome.split(' ')[0] : 'pessoa excluída'; }
    if (Array.isArray(v)) return v.join(', ') || 'nenhum';
    if (v === true) return 'sim'; if (v === false) return 'não';
    return String(v).slice(0, 40);
  };
  const audResumo = (x) => {
    const o = x.antes || {}, n = x.depois || {};
    if (x.acao === 'ENTROU' || /CHAVE/.test(x.acao)) return x.navegador ? x.navegador.slice(0, 60) : '';
    if (Array.isArray(o)) return o.length + ' registro(s): ' + o.slice(0, 3).map((l) => String(l.nome || l.cliente_nome || l.titulo || l.texto || l.tipo || l.id || '').slice(0, 40)).join(', ') + (o.length > 3 ? '…' : '');
    if (x.acao === 'DELETE') return String(o.nome || o.cliente_nome || o.titulo || o.texto || o.tipo || '').slice(0, 90);
    if (x.acao === 'INSERT') return String(n.nome || n.usuario || '');
    return Object.keys(n).filter((k) => k !== 'id').map((k) => k + ': ' + audVal(o[k]) + ' → ' + audVal(n[k])).join('; ').slice(0, 180);
  };
  const audOque = (x) => (ACAO_TXT[x.acao] || x.acao) + (x.acao === 'ENTROU' || /CHAVE/.test(x.acao) ? '' : ' ' + (TAB_TXT[x.tabela] || x.tabela || '')) + (x.tabela === 'perfis' && x.acao === 'UPDATE' ? ' de ' + audVal(x.registro) : '');
  function cartaoAuditoria() {
    const L = S.aud;
    const tabela = (L || []).length ? '<div class="tab-wrap"><table class="t"><thead><tr><th scope="col">Quando</th><th scope="col">Quem</th><th scope="col">O quê</th><th scope="col">Detalhe</th><th scope="col">IP</th></tr></thead><tbody>' +
      L.map((x) => '<tr><td style="white-space:nowrap">' + esc(fmtDH(x.quando)) + '</td><td>' + esc(x.quem_nome || '—') + '</td><td>' + esc(audOque(x)) + '</td><td class="small">' + esc(audResumo(x)) + '</td><td class="small muted mono">' + esc(x.ip || '') + '</td></tr>').join('') + '</tbody></table></div>'
      : (L ? '<div class="vazio">Nada registrado ainda.</div>' : '');
    return '<div class="cartao pad" style="display:flex;flex-direction:column;gap:12px"><h2>Registro de auditoria</h2>' +
      '<div class="small muted">Fica gravado: o que foi apagado (com os dados, para recuperar), cliente passado de um corretor para outro, acesso criado, bloqueado, excluído ou com senha nova, poderes mudados, etapas e metas alteradas, quem viu ou trocou as chaves das integrações e as entradas no sistema (com IP). Só a conta mestre vê. Ninguém consegue apagar este registro pelo sistema.</div>' +
      tabela + '<button type="button" class="btn" data-a="verAuditoria" style="align-self:flex-start">' + (L ? 'Atualizar' : 'Ver as últimas 200 ações') + '</button></div>';
  }

  // ---------- integração BotConversa ----------
  const urlBot = () => CFG.url + '/rest/v1/rpc/receber_botconversa?apikey=' + encodeURIComponent(CFG.chave);
  const corpoBot = (nomeAt) => JSON.stringify({ token: S.chaveBot || '', nome: '{{nome}}', telefone: '{{telefone}}', atendente: nomeAt || 'Nome do corretor' }, null, 2);
  function cartaoAnalises() {
    return '<div class="cartao pad" style="display:flex;flex-direction:column;gap:12px"><h2>Análises de crédito do painel</h2>' +
      '<div class="small muted">' + (S.envioNuvem ? 'Um leitor na nuvem do Google, dentro da conta da Eleva, confere o e-mail a cada 5 minutos, mesmo com os computadores desligados. O painel do escritório completa a renda quando está ligado. Para cá vem' : 'O painel da Eleva, no computador do escritório, envia para cá') + ' só o necessário: cliente (primeiro e último nome), corretor, CCA, etapa, renda e as datas do contato. CPF, telefone, documentos, textos e acesso ao e-mail não passam por aqui.</div>' +
      (S.envioAn ? avisoEnvio() : '<div class="small muted">Nenhum envio recebido ainda.</div>') + '</div>';
  }
  function cartaoBot() {
    const lin = (t, v, a) => '<div style="display:flex;flex-direction:column;gap:4px"><span class="small muted">' + t + '</span><div class="linha" style="gap:8px;flex-wrap:nowrap"><code class="mono small" style="flex:1;min-width:0;overflow-wrap:anywhere;background:var(--soft2);border:1px solid var(--line);border-radius:8px;padding:8px 10px;white-space:pre-wrap">' + esc(v) + '</code>' + (a ? '<button type="button" class="btn" data-a="copiarBot" data-k="' + a + '">Copiar</button>' : '') + '</div></div>';
    return '<div class="cartao pad" style="display:flex;flex-direction:column;gap:12px"><h2>Integração com o BotConversa</h2>' +
      '<div class="small muted">Quando o BotConversa vincular um cliente a um atendente, o cliente aparece aqui no funil desse corretor, na etapa inicial, com origem BotConversa. Não passa pela roleta. Se o mesmo telefone já existir, o sistema não duplica: só troca o corretor quando o atendente mudar.</div>' +
      (S.chaveBot ? lin('Endereço (método POST)', urlBot(), 'url') + lin('Corpo da requisição (JSON) — o atendente é o nome do corretor como está na Equipe', corpoBot(), 'corpo') +
        '<div class="small muted">Nomes aceitos no campo atendente: ' + esc(S.perfis.filter((p) => atendeContatos(p) && p.ativo).map((p) => p.nome).join(', ')) + '. Também serve o usuário de login ou só o primeiro nome, se não houver outro igual.</div><div class="small muted">A chave é secreta: use só dentro do BotConversa.</div>'
        : '<button type="button" class="btn" data-a="verBot" style="align-self:flex-start">Mostrar dados da integração</button>') + '</div>';
  }

  // ---------- recorte da foto ----------
  const RC = 300;
  function desenharRecorte(cv, final) {
    const r = S.recorte; cv = cv || document.getElementById('rc-canvas'); if (!r || !cv) return;
    const W = cv.width, k = W / RC, ctx = cv.getContext('2d');
    const s0 = Math.max(RC / r.img.width, RC / r.img.height), s = s0 * r.z;
    const w = r.img.width * s, h = r.img.height * s;
    const mx = Math.max(0, (w - RC) / 2), my = Math.max(0, (h - RC) / 2);
    r.x = Math.max(-mx, Math.min(mx, r.x)); r.y = Math.max(-my, Math.min(my, r.y));
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, W, W);
    ctx.drawImage(r.img, (RC / 2 - w / 2 + r.x) * k, (RC / 2 - h / 2 + r.y) * k, w * k, h * k);
    if (!final) { ctx.fillStyle = 'rgba(10,16,40,.55)'; ctx.beginPath(); ctx.rect(0, 0, W, W); ctx.arc(W / 2, W / 2, W / 2 - 2, 0, Math.PI * 2, true); ctx.fill('evenodd'); ctx.strokeStyle = 'rgba(255,255,255,.9)'; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(W / 2, W / 2, W / 2 - 2, 0, Math.PI * 2); ctx.stroke(); }
  }
  const janelaRecorte = () => '<div class="janela" role="dialog" aria-label="Ajustar a foto de perfil" style="width:min(400px,calc(100% - 32px))"><h2>Ajustar a foto</h2><div class="small muted">Arraste a foto para enquadrar dentro do círculo e use o controle para aproximar ou afastar.</div>' +
    '<canvas id="rc-canvas" width="600" height="600" style="width:300px;height:300px;max-width:100%;align-self:center;border-radius:12px;touch-action:none;cursor:grab;background:#fff;border:1px solid var(--line)" aria-label="Área de recorte"></canvas>' +
    '<label class="campo">Aproximar<input type="range" id="rc-zoom" min="1" max="4" step="0.01" value="' + (S.recorte ? S.recorte.z : 1) + '" data-in="rcZoom"></label>' +
    '<div class="linha" style="justify-content:flex-end;gap:8px"><button type="button" class="btn" data-a="fecharModal">Cancelar</button><button type="button" class="btn pri" data-a="salvarRecorte">Salvar foto</button></div></div>';
  document.addEventListener('pointerdown', (ev) => {
    if (!ev.target || ev.target.id !== 'rc-canvas' || !S.recorte) return;
    const cv = ev.target, esc2 = RC / cv.getBoundingClientRect().width; let px = ev.clientX, py = ev.clientY;
    cv.setPointerCapture(ev.pointerId); cv.style.cursor = 'grabbing';
    const mv = (e) => { S.recorte.x += (e.clientX - px) * esc2; S.recorte.y += (e.clientY - py) * esc2; px = e.clientX; py = e.clientY; desenharRecorte(); };
    const up = () => { cv.style.cursor = 'grab'; cv.removeEventListener('pointermove', mv); cv.removeEventListener('pointerup', up); cv.removeEventListener('pointercancel', up); };
    cv.addEventListener('pointermove', mv); cv.addEventListener('pointerup', up); cv.addEventListener('pointercancel', up);
  });
  document.addEventListener('wheel', (ev) => {
    if (!ev.target || ev.target.id !== 'rc-canvas' || !S.recorte) return;
    ev.preventDefault(); S.recorte.z = Math.max(1, Math.min(4, S.recorte.z * (ev.deltaY < 0 ? 1.06 : 0.94))); const z = document.getElementById('rc-zoom'); if (z) z.value = S.recorte.z; desenharRecorte();
  }, { passive: false });

  // ---------- janelas ----------
  function janelaNovoCliente() {
    return () => '<form class="janela" role="dialog" aria-label="Novo cliente" data-sub="salvarCliente"><h2>Novo cliente</h2><label class="campo">Nome<input class="inp" id="c-nome" required maxlength="120"></label><label class="campo">Telefone (com DDD)<input class="inp" id="c-tel" maxlength="40" inputmode="tel" placeholder="82 99999-0000"></label>' +
      '<div class="linha" style="gap:12px;align-items:flex-end"><label class="campo cresce">Origem<select class="inp" id="c-origem">' + ORIGENS.map((o) => '<option>' + o + '</option>').join('') + '</select></label><label class="campo cresce">Empreendimento<input class="inp" id="c-emp"></label></div>' +
      (ehGestor() ? '<label class="campo">Corretor<select class="inp" id="c-cor">' + S.perfis.filter((p) => atendeContatos(p) && p.ativo).map((p) => '<option value="' + p.id + '">' + esc(p.nome) + '</option>').join('') + '</select></label>' : '') +
      '<div class="linha" style="justify-content:flex-end;gap:8px"><button type="button" class="btn" data-a="fecharModal">Cancelar</button><button type="submit" class="btn pri">Salvar</button></div></form>';
  }
  function janelaEtapas() {
    return () => { const ord = etapasOrd(); const meio = ord.filter((e) => e.tipo === 'normal');
      return '<div class="janela larga" role="dialog" aria-label="Etapas do funil"><div class="linha"><h2 class="cresce">Etapas do funil</h2><button type="button" class="btn pri" data-a="fecharModal">Concluir</button></div><div class="small muted">Crie, renomeie, mude a cor, a ordem e o prazo de retorno. Novo, Concluído e Encerrado são fixas: o sistema usa essas três para contatos novos, vendas e a regra de encerramento.</div>' +
        '<div class="dados">' + ord.map((e) => { const fixa = e.tipo !== 'normal'; const k = meio.indexOf(e); const n = S.clientes.filter((c) => c.etapa_id === e.id).length;
          return '<div style="flex-wrap:wrap;align-items:center;border-left:5px solid ' + corOk(e.cor) + '"><div class="linha" style="gap:6px;width:96px">' + (!fixa && k > 0 ? '<button type="button" class="btn peq" data-a="ordemEtapa" data-id="' + e.id + '" data-k="-1" aria-label="Mover ' + esc(e.nome) + ' para a esquerda">←</button>' : '') + (!fixa && k < meio.length - 1 ? '<button type="button" class="btn peq" data-a="ordemEtapa" data-id="' + e.id + '" data-k="1" aria-label="Mover ' + esc(e.nome) + ' para a direita">→</button>' : '') + (fixa ? '<span class="chip" style="background:var(--soft);color:var(--muted)">Fixa</span>' : '') + '</div>' +
            '<input class="inp" style="flex:1 1 180px;height:40px" value="' + esc(e.nome) + '" maxlength="28" aria-label="Nome da etapa" data-ch="nomeEtapa" data-id="' + e.id + '">' +
            '<select class="inp" style="width:140px;height:40px" aria-label="Cor" data-ch="corEtapa" data-id="' + e.id + '">' + PAL.map((p) => '<option value="' + p[1] + '"' + (p[1] === e.cor ? ' selected' : '') + '>' + p[0] + '</option>').join('') + (PAL.some((p) => p[1] === e.cor) ? '' : '<option value="' + corOk(e.cor) + '" selected>Atual</option>') + '</select>' +
            '<label class="linha small muted" style="gap:6px">Retorno em<input class="inp" type="number" min="0" max="60" style="width:70px;height:40px" value="' + (e.prazo_dias == null ? '' : e.prazo_dias) + '" placeholder="—" data-ch="prazoEtapa" data-id="' + e.id + '">dias</label>' +
            '<span class="small muted" style="width:80px">' + n + ' cliente(s)</span>' + (!fixa ? '<button type="button" class="btn peq perigo" data-a="apagarEtapa" data-id="' + e.id + '">Excluir</button>' : '<span style="width:64px"></span>') + '</div>'; }).join('') + '</div>' +
        '<form class="linha" style="gap:8px;background:var(--soft2);border:1px dashed var(--line2);border-radius:10px;padding:12px" data-sub="novaEtapa"><b>Nova etapa</b><label class="sr" for="ne-nome">Nome</label><input class="inp" id="ne-nome" maxlength="28" placeholder="Ex.: Proposta enviada" style="flex:1 1 200px"><label class="sr" for="ne-cor">Cor</label><select class="inp" id="ne-cor" style="width:140px">' + PAL.map((p) => '<option value="' + p[1] + '"' + (p[0] === 'Roxo' ? ' selected' : '') + '>' + p[0] + '</option>').join('') + '</select><button type="submit" class="btn pri">Adicionar etapa</button></form></div>'; };
  }

  // ---------- ações ----------
  const A = {
    tema: () => { aplicarTema(temaAtual() === 'dark' ? 'light' : 'dark'); render(); },
    setTema: (el) => { aplicarTema(el.dataset.k); render(); },
    verSenha: () => { S.login.ver = !S.login.ver; const u = document.getElementById('usuario'); const v = u ? u.value : ''; render(); const u2 = document.getElementById('usuario'); if (u2) u2.value = v; },
    esqueci: () => { S.login.esqueci = !S.login.esqueci; render(); },
    sair: async () => { if (enviando || S.job) { if (!confirm('Ainda há contatos de uma planilha que não foram guardados. Sair mesmo assim e perder esses contatos?')) return; } envioLimpar(); S.job = null; S.env = null; S.fila = []; S.filaOk = false; clearTimeout(loteSalvaTimer); loteLimparLocal(); await sb.auth.signOut(); S.sel = null; S.modal = null; location.hash = ''; },
    menu: () => { if (celular()) S.menu = !S.menu; else { S.recolhido = false; salvarRecolhido(); } render(); },
    esconderMenu: () => { if (celular()) S.menu = false; else { S.recolhido = true; salvarRecolhido(); } render(); },
    fecharMenu: (el) => { const estava = S.menu; S.menu = false; S.sel = null; if (estava && el && el.getAttribute('href') === location.hash) render(); },
    sino: () => { S.sino = !S.sino; render(); },
    sdHoras: (el) => { SD().horas = el.dataset.k.split(','); redesenharIntel(); },
    sdHoraMais: () => { const hs = horasLote(); const ult = hs[hs.length - 1] || '09:00'; const h = Math.min(20, +ult.slice(0, 2) + 2); hs.push(two(h) + ':00'); redesenharIntel(); },
    sdHoraTirar: (el) => { const hs = horasLote(); hs.splice(+el.dataset.k, 1); redesenharIntel(); },
    sdPreset: (el) => { const sd = SD(); const P = planoDist(); sd.qtd = String(P.qtd || Math.min(P.vagas, P.pool.length)); sd.preset = el.dataset.k; sd.cotas = null; redesenharIntel(); },
    novoLote: () => { loteGravar(null); S.nova.lista = ''; S.dist = null; render(); },
    modo: () => { S.modoCor = !S.modoCor; try { localStorage.setItem('eleva-modo', S.modoCor ? 'corretor' : 'gestor'); } catch (e) { /* sem armazenamento */ } S.sino = false; S.menu = false; S.sel = null; const alvo = S.modoCor ? '#/inicio' : '#/painel'; if (location.hash === alvo) render(); else location.hash = alvo; toast(S.modoCor ? 'Você está no modo corretor.' : 'Você voltou ao modo gestor.'); },
    fecharSino: () => { S.sino = false; S.menu = false; S.sel = null; },
    atualizar: () => recarregar(false),
    fecharModal: () => { if (S.recorte) { URL.revokeObjectURL(S.recorte.url); S.recorte = null; } S.modal = null; renderLeve(); },
    salvarRecorte: async (el) => {
      const r = S.recorte; if (!r) return; el.disabled = true; el.textContent = 'Salvando…';
      const T = 256, cv = document.createElement('canvas'); cv.width = T; cv.height = T;
      desenharRecorte(cv, true);
      const dados = cv.toDataURL('image/jpeg', 0.85);
      try { ok(await sb.rpc('definir_foto', { p_id: r.id, p_foto: dados })); const p = perfil(r.id); if (p) p.foto = dados; if (r.id === S.eu.id) S.eu.foto = dados; URL.revokeObjectURL(r.url); S.recorte = null; S.modal = null; render(); toast('Foto atualizada.'); }
      catch (e) { el.disabled = false; el.textContent = 'Salvar foto'; toast(msgErro(e), true); }
    },
    receber: async () => { const v = !S.eu.recebe_contatos; try { ok(await sb.rpc('ajustar_corretor', { p_id: S.eu.id, p_recebe: v, p_limite: null })); S.eu.recebe_contatos = v; const p = perfil(S.eu.id); if (p) p.recebe_contatos = v; render(); toast(v ? 'Você voltou para a roleta.' : 'Você saiu da roleta.'); } catch (e) { toast(msgErro(e), true); } },
    regMais: (el) => { S.reg[el.dataset.k]++; render(); },
    regMenos: (el) => { S.reg[el.dataset.k] = Math.max(0, S.reg[el.dataset.k] - 1); render(); },
    salvarReg: async () => { try { const r = await sb.from('registros').upsert({ corretor_id: S.eu.id, dia: hoje(), ligacoes: S.reg.ligacoes, whatsapp: S.reg.whatsapp, instagram: S.reg.instagram }, { onConflict: 'corretor_id,dia' }).select().single(); const d = ok(r); S.registros = S.registros.filter((x) => !(x.corretor_id === S.eu.id && x.dia === d.dia)).concat([d]); S.reg.salvo = true; render(); toast('Dia registrado.'); } catch (e) { toast(msgErro(e), true); } },
    abrirCliente: (el) => { if (Date.now() - arrasto.fim < 400) return; const id = +el.dataset.cid; S.sel = id; S.modal = null; if (!S.notas[id]) carregarNotas(id); renderLeve(); if (location.hash.indexOf('funil') < 0) location.hash = '#/funil'; },
    fecharCliente: () => { S.sel = null; renderLeve(); },
    limparFiltros: () => { S.f.busca = ''; S.f.origem = ''; S.f.etiqueta = ''; S.f.corretor = ''; render(); },
    fecharBloqueio: () => { S.bloqueio = ''; render(); },
    novoCliente: () => { S.modal = janelaNovoCliente(); render(); const el = document.getElementById('c-nome'); if (el) el.focus(); },
    etapas: () => { S.modal = janelaEtapas(); render(); },
    mover: (el) => { if (el.getAttribute('aria-disabled') === 'true') { const c = S.clientes.find((x) => x.id === S.sel); moverCliente(c.id, +el.dataset.eid); return; } moverCliente(S.sel, +el.dataset.eid); },
    tentar: async (el) => {
      const c = S.clientes.find((x) => x.id === S.sel); if (!c) return;
      const k = el.dataset.k; const agora = new Date().toISOString(); const campo = k === 'whatsapp' ? 'tentou_whatsapp' : 'tentou_ligacao';
      const novo = etapaTipo('novo'); const campos = { [campo]: true };
      let txt = k === 'whatsapp' ? 'Tentativa por WhatsApp.' : 'Tentativa por ligação.';
      if (novo && c.etapa_id === novo.id) { const prox = etapaTent(1) || etapasOrd().find((e) => e.tipo === 'normal'); if (prox) { campos.etapa_id = prox.id; campos.retorno_em = prox.prazo_dias == null ? null : addDias(hoje(), prox.prazo_dias); txt += ' Etapa: ' + novo.nome + ' para ' + prox.nome + '.'; } }
      else if (k === 'whatsapp' && numTent(etapa(c.etapa_id))) { const pz = etapa(c.etapa_id).prazo_dias; campos.retorno_em = addDias(hoje(), pz == null ? 1 : Math.max(1, pz)); }
      try {
        const antes = nTent(c); await atualizarCliente(c.id, campos, txt);
        if (k === 'whatsapp') { S.tent = S.tent || {}; S.tent[c.id] = { n: antes + 1, em: agora }; }
        render();
      } catch (e) { toast(msgErro(e), true); }
    },
    abrirMsg: (el) => { const c = S.clientes.find((x) => x.id === S.sel); if (!c) return; S.wa = { cid: c.id, tipo: el.dataset.k, txt: montarMsg(el.dataset.k, c) }; S.modal = janelaMsg(); renderLeve(); },
    enviarWa: async (el, ev) => {
      const w = S.wa || {}; const c = S.clientes.find((x) => x.id === w.cid);
      if (!c || !String(w.txt || '').trim()) { ev.preventDefault(); toast('Escreva a mensagem.', true); return; }
      S.modal = null; setTimeout(render, 0);   // o link abre primeiro, depois a janela fecha
      if (/^tentativa_/.test(w.tipo)) {
        const u = S.tent && S.tent[c.id];
        if (u && u.em && Date.now() - new Date(u.em).getTime() < 600000) { toast('Reenvio em menos de 10 minutos: não contei como nova tentativa.'); return; }
        await A.tentar({ dataset: { k: 'whatsapp' } });
      } else {
        try { await atualizarCliente(c.id, { tentou_whatsapp: true }, 'Mensagem enviada: ' + esc(nomeMsg(w.tipo)) + '.'); render(); } catch (e) { toast(msgErro(e), true); }
      }
    },
    abrirTextos: () => { S.wa = null; S.modal = janelaTextos(); render(); },
    editarMsgs: () => { S.modal = janelaTextos(); render(); },
    criarEtapasTent: async () => {
      const CORES = { 1: '#4A86C5', 2: '#7E5BC2', 3: '#C2508A' };
      try {
        const meio = etapasOrd().filter((e) => e.tipo === 'normal');
        for (const n of faltamEtapasTent()) {
          const nova = ok(await sb.from('etapas').insert({ nome: n === 1 ? 'Em tentativa' : n + 'ª tentativa', cor: CORES[n], ordem: 89, prazo_dias: 1, tipo: 'normal' }).select().single());
          meio.splice(n === 1 ? 0 : meio.findIndex((e) => numTent(e) === n - 1) + 1, 0, nova); S.etapas.push(nova);
        }
        for (let i = 0; i < meio.length; i++) if (meio[i].ordem !== i + 1) { ok(await sb.from('etapas').update({ ordem: i + 1 }).eq('id', meio[i].id)); meio[i].ordem = i + 1; }
        render(); toast('Etapas de tentativa criadas no funil.');
      } catch (e) { toast(msgErro(e), true); await recarregar(true); }
    },
    adiar: async () => { const c = S.clientes.find((x) => x.id === S.sel); try { await atualizarCliente(c.id, { retorno_em: addDias(c.retorno_em < hoje() ? hoje() : c.retorno_em, 1) }, 'Retorno adiado em 1 dia.'); render(); } catch (e) { toast(msgErro(e), true); } },
    semRetorno: async () => { try { await atualizarCliente(S.sel, { retorno_em: null }, 'Retorno retirado.'); render(); } catch (e) { toast(msgErro(e), true); } },
    etiqueta: async (el) => { const c = S.clientes.find((x) => x.id === S.sel); const t = el.dataset.t; const on = (c.etiquetas || []).indexOf(t) >= 0; try { await atualizarCliente(c.id, { etiquetas: on ? c.etiquetas.filter((x) => x !== t) : (c.etiquetas || []).concat([t]) }); render(); } catch (e) { toast(msgErro(e), true); } },
    excluirCliente: async () => { const c = S.clientes.find((x) => x.id === S.sel); if (!confirm('Excluir ' + c.nome + ' e todo o histórico? Não dá para desfazer.')) return; try { ok(await sb.from('clientes').delete().eq('id', c.id)); S.clientes = S.clientes.filter((x) => x.id !== c.id); S.sel = null; render(); toast('Cliente excluído.'); } catch (e) { toast(msgErro(e), true); } },
    concluir: async (el) => {
      const id = +el.dataset.id; const t = el.dataset.tipo;
      try {
        if (t === 'ret') { await atualizarCliente(id, { retorno_em: null }, 'Retorno feito.'); toast('Retorno marcado como feito. Defina o próximo no cliente, se precisar.'); }
        else if (t === 'comp') { const c = S.compromissos.find((x) => x.id === id); const r = await sb.from('compromissos').update({ feito: !c.feito }).eq('id', id).select().single(); Object.assign(c, ok(r)); }
        else { const x = S.tarefas.find((y) => y.id === id); const r = await sb.from('tarefas').update({ feito: !x.feito }).eq('id', id).select().single(); Object.assign(x, ok(r)); }
        render();
      } catch (e) { toast(msgErro(e), true); }
    },
    bancoPag: async (el) => { S.bancoPag = Math.max(1, +el.dataset.k || 1); await carregarBanco(); render(); window.scrollTo(0, 0); },
    puxarLead: async (el) => {
      el.disabled = true;
      try { const r = await sb.rpc('puxar_lead', { p_id: +el.dataset.id }); ok(r); await recarregar(true); render(); toast(r.data ? 'Atribuído a você! O cliente já está no seu funil, na etapa inicial.' : 'Esse contato já era cliente de alguém da equipe. Ele foi retirado do banco para não duplicar.', !r.data); }
      catch (e) { toast(msgErro(e), true); await recarregar(true); render(); }
    },
    salvarMaxPuxar: async () => {
      const v = Math.max(0, parseInt(val('bc-max'), 10) || 0);
      try { S.cfg = ok(await sb.from('config_eleva').update({ max_puxar_dia: v }).eq('id', 1).select().single()); render(); toast('Limite de puxadas salvo: ' + v + ' por dia.'); } catch (e) { toast(msgErro(e), true); }
    },
    filaAgora: async () => {
      if (!confirm('Soltar agora todos os contatos programados pela roleta?')) return;
      try { ok(await sb.from('leads_fila').update({ liberar_em: new Date().toISOString() }).eq('status', 'aguardando').eq('destino', 'roleta')); const r = await sb.rpc('liberar_fila'); ok(r); await recarregar(true); await recarregarFila(); render(); toast(r.data + ' contato(s) entregues agora.' + ((S.fila || []).some((f) => f.destino === 'roleta') ? ' O restante espera vaga no limite dos corretores.' : '')); } catch (e) { toast(msgErro(e), true); }
    },
    filaDevolver: async () => {
      const itens = (S.fila || []).filter((f) => f.destino === 'roleta'); if (!itens.length) return;
      if (!confirm('Devolver ' + itens.length + ' contato(s) programados para o banco de leads?')) return;
      try { ok(await sb.from('leads_fila').update({ destino: 'banco', liberar_em: null }).eq('status', 'aguardando').eq('destino', 'roleta')); await recarregarFila(); await carregarBanco(); render(); toast(itens.length + ' contato(s) voltaram para o banco.'); } catch (e) { toast(msgErro(e), true); }
    },
    esvaziarBanco: () => { if (contatosBanco().length) { S.modal = janelaEsvaziar(); render(); } },
    escolherPlanilha: (el) => { const i = document.getElementById('arq-planilha'); i.dataset.trocar = el.dataset.k === 'trocar' ? '1' : ''; i.click(); },
    confirmarTroca: () => { const t = S.troca; S.troca = null; S.modal = null; render(); if (t) enviarJob(t.job, true); },
    continuarEnvio: () => { if (S.job) enviarJob(S.job, false); },
    buscarFila: () => { S.filaErro = ''; const p = carregarFila().then(render); render(); return p; },
    addColados: async () => {
      const lista = lerListaCru(S.colar || val('d-lista')); if (!lista.length) { toast('Cole pelo menos um contato: nome; telefone.', true); return; }
      if (enviando || S.job) { toast('Termine o envio anterior antes.', true); return; }
      S.dist = null; S.colar = ''; await prepararEnvio(lista, 'contatos colados', false);
    },

    verLista: () => { S.verLista = true; render(); },
    abrirReset: (el) => { S.modal = janelaReset(el.dataset.k); render(); },
    poderes: (el) => { const p = perfil(el.dataset.id); if (p) { S.modal = janelaPoderes(p); render(); } },
    comunicarCliente: (el) => { S.ptCliente = +el.dataset.id; S.sel = null; location.hash = '#/pontos'; render(); },
    ptAprovar: async (el) => {
      const id = +el.dataset.id; const x = S.pontos.find((y) => y.id === id); if (!x) return;
      const inp = document.getElementById('pt-val-' + id); const v = inp ? parseInt(inp.value, 10) : x.pontos;
      try { const r = ok(await sb.from('pontos').update({ status: 'aprovado', pontos: isNaN(v) ? x.pontos : v, motivo: null }).eq('id', id).select().single()); Object.assign(x, r); await carregarRanking(); render(); toast('Aprovado: ' + (r.pontos > 0 ? '+' : '') + r.pontos + ' para ' + nomeDe(r.corretor_id).split(' ')[0] + '.'); } catch (e) { toast(msgErro(e), true); }
    },
    ptRecusar: async (el) => {
      const id = +el.dataset.id; const x = S.pontos.find((y) => y.id === id); if (!x) return; const m = (document.getElementById('pt-mot-' + id) || {}).value || '';
      try { const r = ok(await sb.from('pontos').update({ status: 'recusado', motivo: m.trim() || null }).eq('id', id).select().single()); Object.assign(x, r); render(); toast('Comunicação recusada.'); } catch (e) { toast(msgErro(e), true); }
    },
    ptRetirar: async (el) => {
      const id = +el.dataset.id; const x = S.pontos.find((y) => y.id === id); if (!x) return; if (!confirm('Retirar os ' + x.pontos + ' pontos de ' + nomeDe(x.corretor_id) + '?')) return;
      try { const r = ok(await sb.from('pontos').update({ status: 'recusado', motivo: 'Pontos retirados pelo gestor' }).eq('id', id).select().single()); Object.assign(x, r); await carregarRanking(); render(); toast('Pontos retirados.'); } catch (e) { toast(msgErro(e), true); }
    },
    editarValores: () => { S.modal = janelaValores(); render(); },
    editarMetas: () => { S.modal = janelaMetas(); render(); },
    calMes: (el) => { const cal = CAL(); const [y, m] = cal.mes.split('-').map(Number); const d = new Date(y, m - 1 + (+el.dataset.k), 1); cal.mes = isoDe(d).slice(0, 7); cal.dia = cal.mes === hoje().slice(0, 7) ? hoje() : isoDe(d); render(); },
    calHoje: () => { const cal = CAL(); cal.mes = hoje().slice(0, 7); cal.dia = hoje(); render(); },
    calDia: (el, ev) => { if (ev && ev.target.closest('.cal-ev')) return; CAL().dia = el.dataset.k; render(); },
    abrirComp: (el) => { const c = S.compromissos.find((x) => x.id === +el.dataset.id); if (!c) return; CAL().dia = isoDe(new Date(c.quando)); S.modal = janelaComp(c); render(); },
    novoCompDia: (el) => { CAL().dia = el.dataset.k || CAL().dia; S.modal = janelaComp(null); render(); const t = document.getElementById('cp-tit'); if (t) t.focus(); },
    apagarComp: async (el) => { const id = +el.dataset.id; if (!confirmarApagar()) return; try { ok(await sb.from('compromissos').delete().eq('id', id)); S.compromissos = S.compromissos.filter((x) => x.id !== id); S.modal = null; render(); toast('Compromisso apagado.'); } catch (e) { toast(msgErro(e), true); } },
    anSit: (el) => { S.f.anSit = el.dataset.k; render(); },
    novaAnalise: () => { S.modal = janelaAnalise(null); render(); const el = document.getElementById('a-nome'); if (el) el.focus(); },
    editarAnalise: (el) => { const a = S.analises.find((x) => x.id === +el.dataset.id); if (a) { S.modal = janelaAnalise(a); render(); } },
    apagarAnalise: async (el) => { const id = +el.dataset.id; if (!confirm('Apagar esta análise?')) return; try { ok(await sb.from('analises').delete().eq('id', id)); S.analises = S.analises.filter((x) => x.id !== id); S.modal = null; render(); } catch (e) { toast(msgErro(e), true); } },
    roleta: async (el) => { const p = perfil(el.dataset.id); const v = !p.recebe_contatos; try { ok(await sb.rpc('ajustar_corretor', { p_id: p.id, p_recebe: v, p_limite: p.limite_dia })); p.recebe_contatos = v; render(); } catch (e) { toast(msgErro(e), true); } },
    novaSenha: async (el) => { const p = perfil(el.dataset.id); if (!confirm('Gerar uma senha nova para ' + p.nome + '? A senha atual deixa de funcionar.')) return; const s = gerarSenha(); try { ok(await sb.rpc('redefinir_senha', { p_id: p.id, p_senha: s })); p.trocar_senha = true; S.emitido = { titulo: 'Nova senha gerada para ' + p.nome, usuario: p.usuario, senha: s, msg: msgAcesso(p.nome, p.usuario, s) }; render(); window.scrollTo(0, 0); } catch (e) { toast(msgErro(e), true); } },
    excluirAcesso: async (el) => {
      const p = perfil(el.dataset.id); if (!p || p.id === S.eu.id) return;
      if (!confirm('Excluir o acesso de ' + p.nome + ' (' + p.usuario + ') de vez? Ele nunca mais entra e isso não pode ser desfeito. Se só quer impedir a entrada por um tempo, use Bloquear.')) return;
      try { ok(await sb.rpc('excluir_acesso', { p_id: p.id })); S.perfis = S.perfis.filter((x) => x.id !== p.id); render(); toast('Acesso excluído.'); }
      catch (e) { const m = String((e && e.message) || e); toast(/foreign key|violates|clientes|compromissos/i.test(m) ? 'Este usuário ainda tem clientes ou compromissos. Passe-os para outro corretor ou use Bloquear.' : /Could not find the function|excluir_acesso/i.test(m) ? 'Falta ativar a exclusão no banco de dados (rodar o arquivo SQL uma vez).' : msgErro(e), true); }
    },
    ativo: async (el) => { const p = perfil(el.dataset.id); const v = !p.ativo; if (!v && !confirm('Bloquear o acesso de ' + p.nome + '? O histórico continua guardado.')) return; try { ok(await sb.rpc('definir_ativo', { p_id: p.id, p_ativo: v })); p.ativo = v; render(); toast(v ? 'Acesso liberado.' : 'Acesso bloqueado.'); } catch (e) { toast(msgErro(e), true); } },
    tirarFoto: async (el) => { const id = el.dataset.id; try { ok(await sb.rpc('definir_foto', { p_id: id, p_foto: null })); const p = perfil(id); if (p) p.foto = null; if (id === S.eu.id) S.eu.foto = null; render(); } catch (e) { toast(msgErro(e), true); } },
    verAuditoria: async () => { const r = await sb.from('auditoria').select('quando,quem_nome,acao,tabela,registro,antes,depois,ip,navegador').order('quando', { ascending: false }).limit(200); if (r.error) { toast(/auditoria|relation|exist|schema cache/i.test(r.error.message || '') ? 'Falta rodar a atualização do banco (banco.sql) no Supabase.' : msgErro(r.error), true); return; } S.aud = r.data || []; render(); },
    verBot: async () => { const r = await sb.rpc('chave_botconversa'); if (r.error) { toast('Não deu para carregar a integração. Rode a atualização do banco.', true); return; } S.chaveBot = r.data; render(); },
    copiarBot: async (el) => { try { await navigator.clipboard.writeText(el.dataset.k === 'url' ? urlBot() : corpoBot()); toast('Copiado.'); } catch (e) { toast('Não deu para copiar. Selecione o texto e copie.', true); } },
    maisCol: (el) => { const id = el.dataset.id; S.maisCol = S.maisCol || {}; S.maisCol[id] = limiteCol(id) + 100; render(); },
    maisTar: (el) => { const k = el.dataset.k; S.maisTar = S.maisTar || {}; S.maisTar[k] = (S.maisTar[k] || 50) + 100; render(); },
    cafeQuem: (el) => { S.modal = janelaCurtidas(el.dataset.id); render(); },
    cafeCurtir: async (el) => {
      const id = el.dataset.id; if (!cafeAchar(id) || (S.curtindo = S.curtindo || {})[id]) return; S.curtindo[id] = true;
      const antes = (S.curt = S.curt || {})[id] || []; const tinha = antes.includes(S.eu.id);
      S.curt[id] = tinha ? antes.filter((x) => x !== S.eu.id) : antes.concat(S.eu.id); render();   // aparece na hora
      try {
        const r = tinha ? await sb.from('cafe_curtidas').delete().eq('post', id).eq('corretor_id', S.eu.id) : await sb.from('cafe_curtidas').insert({ post: id, corretor_id: S.eu.id });
        if (r.error && r.error.code !== '23505') throw r.error;   // 23505: já estava curtido em outro aparelho
      } catch (e) { S.curt[id] = antes; render(); toast(/cafe_curtidas/i.test(String(e && e.message)) && /exist|relation|schema cache|find the table/i.test(String(e && e.message)) ? 'Falta atualizar o banco de dados para as curtidas.' : msgErro(e), true); }
      S.curtindo[id] = false;
    },
    cafeAnt: (el) => { cafeIr(el.dataset.id, -1); },
    cafeProx: (el) => { cafeIr(el.dataset.id, 1); },
    cafeMais: (el) => { const id = el.dataset.id; CF.aberto[id] = !CF.aberto[id]; render(); },
    mktAba: (el) => { S.mktAba = el.dataset.k; render(); },
    mktPost: (el) => { S.mktPost = el.dataset.k; render(); if (window.innerWidth < 900) { const d = document.querySelector('.mk-det'); if (d) d.scrollIntoView({ block: 'start' }); } },
    igAtualizar: async () => { try { const r = await igChamar({ acao: 'atualizar' }); await carregarMkt(); render(); toast(r.recente ? 'Os números já foram atualizados há menos de 5 minutos.' : 'Números atualizados.'); } catch (e) { toast(msgErro(e), true); } },
    igDesconectar: async () => { if (!confirm('Desconectar o Instagram? Os números já lidos continuam guardados, mas param de atualizar.')) return; try { ok(await sb.rpc('ig_desconectar')); await carregarMkt(); render(); toast('Instagram desconectado.'); } catch (e) { toast(msgErro(e), true); } },
    cafeAba: (el) => { CF.aba = el.dataset.k; render(); window.scrollTo(0, 0); },
    cafeSalvar: (el) => { const id = el.dataset.id; const l = cafeSalvas(); const tem = l.includes(id); cafeGravar('salvas', (tem ? l.filter((x) => x !== id) : l.concat(id)).join(',')); render(); toast(tem ? 'Tirado dos salvos.' : 'Salvo neste aparelho.'); },
    cafeCopiar: async (el) => {
      const p = cafeAchar(el.dataset.id); if (!p) return;
      const txt = p.ang ? [p.n + ' · ' + p.b].concat(cafeLegenda(p), cafePreco(p)).join('\n') : p.tipo === 'imovel' ? [p.n + ' · ' + p.b, 'Onde fica: ' + p.onde, 'Como é: ' + p.como, 'Para quem é: ' + p.quem, 'Lazer e diferenciais: ' + p.lazer + '.', p.preco ? 'A partir de ' + cafeReais(p.preco) + '. Pode mudar conforme unidade, andar e data.' : 'Valor sob consulta.'].join('\n')
        : [p.titulo].concat(p.legenda, 'Na prática:\n' + p.pratica.map((x) => '- ' + x).join('\n')).join('\n\n');
      try { await navigator.clipboard.writeText(txt); toast('Texto copiado.'); } catch (e) { toast('Não deu para copiar. Selecione o texto e copie.', true); }
    },
    copiarMsg: async () => { try { await navigator.clipboard.writeText(S.emitido.msg); toast('Mensagem copiada.'); } catch (e) { toast('Não deu para copiar. Selecione o texto e copie.', true); } },
    fecharEmitido: () => { S.emitido = null; render(); },
    ordemEtapa: async (el) => {
      const meio = etapasOrd().filter((e) => e.tipo === 'normal'); const i = meio.findIndex((e) => e.id === +el.dataset.id); const j = i + (+el.dataset.k);
      if (j < 0 || j >= meio.length) return; const a = meio[i], b = meio[j];
      try { await Promise.all([sb.from('etapas').update({ ordem: b.ordem }).eq('id', a.id), sb.from('etapas').update({ ordem: a.ordem }).eq('id', b.id)]); const t = a.ordem; a.ordem = b.ordem; b.ordem = t; if (a.ordem === b.ordem) { b.ordem += (+el.dataset.k); await sb.from('etapas').update({ ordem: b.ordem }).eq('id', b.id); } render(); } catch (e) { toast(msgErro(e), true); }
    },
    apagarEtapa: async (el) => { const e = etapa(+el.dataset.id); const n = S.clientes.filter((c) => c.etapa_id === e.id).length; if (n) { toast('A etapa ' + e.nome + ' tem ' + n + ' cliente(s). Mova antes de excluir.', true); return; } if (!confirm('Excluir a etapa ' + e.nome + '?')) return; try { ok(await sb.from('etapas').delete().eq('id', e.id)); S.etapas = S.etapas.filter((x) => x.id !== e.id); render(); } catch (er) { toast(msgErro(er), true); } }
  };

  const CH = {
    ajMudou: () => ajMudou(),
    waTipo: (el) => { const c = S.clientes.find((x) => x.id === (S.wa || {}).cid); if (!c) return; S.wa.tipo = el.value; S.wa.txt = montarMsg(el.value, c); render(); },
    ajTipo: (el) => { const p = document.getElementById('aj-pts'); if (p) p.value = TPT[el.value] ? ptsDe(el.value) : ''; ajMudou(); },
    encMudou: () => encMudou(),
    tabPer: async (el) => { S.tabPer = el.value; await carregarTabela(); render(); },
    per: async (el) => { S.f.per = el.value; render(); await carregarRanking(); render(); },
    anPer: (el) => { S.f.anPer = el.value; render(); },
    anCorretor: (el) => { S.f.anCorretor = el.value; render(); },
    agCorretor: (el) => { S.f.agCorretor = el.value; render(); },
    origem: (el) => { S.f.origem = el.value; render(); },
    etiqueta: (el) => { S.f.etiqueta = el.value; render(); },
    corretor: (el) => { S.f.corretor = el.value; render(); },
    moverPara: (el) => moverCliente(S.sel, +el.value),
    trocarCorretor: async (el) => { const p = perfil(el.value); try { await atualizarCliente(S.sel, { corretor_id: el.value }, 'Cliente passado para ' + (p ? p.nome : '') + '.'); render(); } catch (e) { toast(msgErro(e), true); } },
    retorno: async (el) => { try { await atualizarCliente(S.sel, { retorno_em: el.value || null }, el.value ? 'Retorno marcado para ' + fmtD(dataDe(el.value)) + '.' : 'Retorno retirado.'); render(); } catch (e) { toast(msgErro(e), true); } },
    limite: async (el) => { const p = perfil(el.dataset.id); const v = Math.max(0, Math.min(500, parseInt(el.value, 10) || 0)); try { ok(await sb.rpc('ajustar_corretor', { p_id: p.id, p_recebe: p.recebe_contatos, p_limite: v })); p.limite_dia = v; toast('Limite de ' + p.nome.split(' ')[0] + ': ' + v + ' por dia.'); } catch (e) { toast(msgErro(e), true); } },
    csv: (el) => { const f = el.files && el.files[0]; const trocar = el.dataset.trocar === '1'; el.value = ''; el.dataset.trocar = ''; if (f) lerArquivo(f, trocar); },
    impOrigem: (el) => { IMP().origem = el.value; },
    ptFiltro: (el) => { S.ptFiltro = el.value; render(); },
    pdPapel: (el) => { const l = document.getElementById('pd-lista'); if (l) l.style.display = el.value === 'gestor' ? 'flex' : 'none'; },
    sdEmp: (el) => { SD().emp = el.value; SD().cotas = null; redesenharIntel(); },
    sdDe: (el) => { SD().de = el.value; SD().cotas = null; redesenharIntel(); },
    sdAte: (el) => { SD().ate = el.value; SD().cotas = null; redesenharIntel(); },
    sdQtd: (el) => { const sd = SD(); sd.qtd = el.value === '' ? '' : String(Math.max(0, parseInt(el.value, 10) || 0)); sd.cotas = null; redesenharIntel(); },
    sdGran: (el) => { const sd = SD(); const P = planoDist(); sd.qtd = String(P.qtd); sd.gran = el.value; sd.cotas = null; redesenharIntel(); },
    sdCota: (el) => { const sd = SD(); const P = planoDist(); if (!sd.cotas) sd.cotas = Object.assign({}, P.cot); sd.cotas[el.dataset.k] = Math.max(0, parseInt(el.value, 10) || 0); redesenharIntel(); },
    sdModoHora: (el) => { SD().modoHora = el.value; redesenharIntel(); },
    sdHora: (el) => { const hs = horasLote(); hs[+el.dataset.k] = el.value || hs[+el.dataset.k]; redesenharIntel(); },
    sdHIni: (el) => { SD().hIni = el.value || '08:00'; redesenharIntel(); },
    sdHFim: (el) => { SD().hFim = el.value || '18:00'; redesenharIntel(); },
    sdDestino: (el) => { SD().destino = el.value; SD().qtd = ''; SD().cotas = null; render(); },
    sdPular: (el) => { SD().pular = el.checked; SD().cotas = null; redesenharIntel(); },
    foto: (el) => {
      const f = el.files && el.files[0]; if (!f) return; const id = el.dataset.id;
      if (!/^image\//.test(f.type) && !/\.(heic|heif)$/i.test(f.name)) { toast('Escolha um arquivo de imagem.', true); return; }
      const img = new Image(); const url = URL.createObjectURL(f);
      el.value = '';
      img.onload = () => { S.recorte = { id, img, url, z: 1, x: 0, y: 0 }; S.modal = janelaRecorte; render(); };
      img.onerror = () => { URL.revokeObjectURL(url); toast(/heic|heif/i.test(f.type + f.name) ? 'Essa foto está no formato HEIC (do iPhone), que o navegador não abre. Tire um print da foto ou salve como JPG e tente de novo.' : 'Não deu para abrir essa imagem. Tente uma foto em JPG ou PNG.', true); };
      img.src = url;
    },
    nomeEtapa: async (el) => { const v = el.value.trim(); if (!v) return; try { ok(await sb.from('etapas').update({ nome: v }).eq('id', +el.dataset.id)); etapa(+el.dataset.id).nome = v; render(); } catch (e) { toast(msgErro(e), true); } },
    corEtapa: async (el) => { try { ok(await sb.from('etapas').update({ cor: el.value }).eq('id', +el.dataset.id)); etapa(+el.dataset.id).cor = el.value; render(); } catch (e) { toast(msgErro(e), true); } },
    prazoEtapa: async (el) => { const v = el.value === '' ? null : Math.max(0, Math.min(60, parseInt(el.value, 10) || 0)); try { ok(await sb.from('etapas').update({ prazo_dias: v }).eq('id', +el.dataset.id)); etapa(+el.dataset.id).prazo_dias = v; } catch (e) { toast(msgErro(e), true); } }
  };
  const IN = {
    colar: (el) => { S.colar = el.value; },
    impEmp: (el) => { IMP().emp = el.value; },
    encMudou: () => encMudou(),
    waTxt: (el) => { if (!S.wa) return; S.wa.txt = el.value; const l = document.getElementById('wa-link'); if (l) l.href = linkWa(); },
    ajMudou: () => ajMudou(),
    bancoBusca: (el) => { S.bancoBusca = el.value; S.bancoPag = 1; clearTimeout(intelTimer); intelTimer = setTimeout(async () => { await carregarBanco(); render(); const i = document.querySelector('[data-in=bancoBusca]'); if (i) { i.focus(); i.setSelectionRange(i.value.length, i.value.length); } }, 300); },
    lista: (el) => { S.nova.lista = el.value; const c = document.getElementById('d-cont'); if (c) c.textContent = contInfo(); loteRascunho(); clearTimeout(intelTimer); intelTimer = setTimeout(redesenharIntel, 400); },
    rcZoom: (el) => { if (S.recorte) { S.recorte.z = +el.value; desenharRecorte(); } },
    busca: (el) => { S.f.busca = el.value; render(); },
    eNome: (el) => { S.nova.eNome = el.value; render(); },
    eUsuario: (el) => { S.nova.eUsuario = el.value; }
  };
  const val = (id) => { const el = document.getElementById(id); return el ? el.value : ''; };

  const SUB = {
    entrar: async () => {
      const u = limparUsuario(val('usuario')); const s = val('senha');
      const manter = !!(document.getElementById('manter') || {}).checked;
      try { localStorage.setItem('eleva-manter', manter ? '1' : '0'); } catch (e) { /* sem armazenamento */ }
      const b = document.getElementById('btn-entrar'); if (b) { b.disabled = true; b.textContent = 'Entrando…'; }
      const r = await sb.auth.signInWithPassword({ email: u + DOMINIO, password: s });
      if (r.error) { S.login.erro = msgErro(r.error); render(); const el = document.getElementById('usuario'); if (el) el.value = u; return; }
      // só guarda o usuário depois que ele entrou: um nome digitado errado não pode voltar preenchido toda vez
      try { if (manter) localStorage.setItem('eleva-usuario', u); else localStorage.removeItem('eleva-usuario'); } catch (e) { /* sem armazenamento */ }
      S.login.erro = '';
    },
    primeiro: async () => {
      const nome = val('p-nome').trim(), u = val('p-usuario').trim().toLowerCase(), s = val('p-senha'), s2 = val('p-senha2');
      if (senhaFraca(s)) { S.login.erro = SENHA_REGRA; render(); return; }
      if (s !== s2) { S.login.erro = 'As duas senhas não são iguais.'; render(); return; }
      const r = await sb.rpc('criar_primeiro_gestor', { p_nome: nome, p_usuario: u, p_senha: s });
      if (r.error) { S.login.erro = msgErro(r.error); render(); return; }
      S.login.erro = ''; S.temGestor = true;
      const l = await sb.auth.signInWithPassword({ email: u + DOMINIO, password: s });
      if (l.error) { S.login.erro = msgErro(l.error); render(); }
    },
    trocarSenha: async () => {
      const s = val('n-senha'), s2 = val('n-senha2');
      if (senhaFraca(s)) { S.login.erro = SENHA_REGRA; render(); return; }
      if (s !== s2) { S.login.erro = 'As duas senhas não são iguais.'; render(); return; }
      const r = await sb.auth.updateUser({ password: s }); if (r.error) { S.login.erro = msgErro(r.error); render(); return; }
      await sb.rpc('senha_trocada'); S.eu.trocar_senha = false; S.login.erro = '';
      await carregarTudo(); render(); toast('Senha criada. Bem-vindo!');
    },
    minhaSenha: async () => {
      const s = val('c-senha'), s2 = val('c-senha2');
      if (senhaFraca(s)) { toast(SENHA_REGRA, true); return; }
      if (s !== s2) { toast('As duas senhas não são iguais.', true); return; }
      const r = await sb.auth.updateUser({ password: s }); if (r.error) { toast(msgErro(r.error), true); return; }
      toast('Senha trocada.'); render();
    },
    salvarCliente: async () => {
      const novo = etapaTipo('novo');
      const reg = { nome: val('c-nome').trim(), telefone: val('c-tel').trim() || null, origem: val('c-origem'), empreendimento: val('c-emp').trim() || null, corretor_id: ehGestor() ? val('c-cor') : S.eu.id, etapa_id: novo ? novo.id : null, retorno_em: hoje() };
      if (!reg.nome) return;
      try { const r = await sb.from('clientes').insert(reg).select().single(); const c = ok(r); S.clientes.unshift(c); await nota(c.id, 'Cliente cadastrado por ' + S.eu.nome.split(' ')[0] + '.', true); S.modal = null; render(); toast('Cliente salvo.'); } catch (e) { toast(msgErro(e), true); }
    },
    novaEtiqueta: async () => { const t = val('n-etq').trim(); if (!t) return; const c = S.clientes.find((x) => x.id === S.sel); if ((c.etiquetas || []).indexOf(t) >= 0) return; try { await atualizarCliente(c.id, { etiquetas: (c.etiquetas || []).concat([t]) }); render(); } catch (e) { toast(msgErro(e), true); } },
    novaNota: async () => { const t = val('n-nota').trim(); if (!t) return; try { await nota(S.sel, t, false); const el = document.getElementById('n-nota'); if (el) el.value = ''; render(); } catch (e) { toast(msgErro(e), true); } },
    igConectar: async () => { const chave = val('ig-chave').trim(); if (!chave) return; await igChamar({ acao: 'conectar', chave }); S.mktAba = 'hoje'; await carregarMkt(); render(); toast('Instagram conectado.'); },
    novaTarefa: async () => { const t = val('n-tar').trim(); if (!t) return; try { const r = await sb.from('tarefas').insert({ titulo: t, dia: hoje(), corretor_id: S.eu.id }).select().single(); S.tarefas.push(ok(r)); document.getElementById('n-tar').value = ''; render(); } catch (e) { toast(msgErro(e), true); } },
    novoComp: async () => {
      const txt = val('n-comp').trim(); const dd = val('n-comp-d'), hh = val('n-comp-h');
      let quando = null;
      if (dd && hh) quando = new Date(dd + 'T' + hh);
      else { const p = interpretar(txt); if (!p.d) { toast('Para qual dia é? Escreva, por exemplo: amanhã, sexta ou dia 22.', true); return; } if (p.hh == null) { toast('Que horas? Escreva, por exemplo: às 15h.', true); return; } quando = new Date(p.d); quando.setHours(p.hh, p.mm, 0, 0); }
      if (!txt) { toast('Escreva o compromisso.', true); return; }
      const titulo = txt.charAt(0).toUpperCase() + txt.slice(1);
      try { const r = await sb.from('compromissos').insert({ titulo, quando: quando.toISOString(), corretor_id: ehGestor() && val('n-comp-cor') ? val('n-comp-cor') : S.eu.id }).select().single(); S.compromissos.push(ok(r)); S.compromissos.sort((a, b) => (a.quando < b.quando ? -1 : 1)); { const cal = CAL(); cal.dia = isoDe(quando); cal.mes = cal.dia.slice(0, 7); } render(); document.getElementById('n-comp').value = ''; toast('Anotado: ' + SEM[quando.getDay()] + ', ' + quando.getDate() + ' de ' + MES[quando.getMonth()] + ', às ' + fmtH(quando) + '.'); } catch (e) { toast(msgErro(e), true); }
    },
    resetar: async (form) => {
      if (val('rs-conf').trim() !== 'RESETAR') { toast('Digite RESETAR, em letras maiúsculas, para confirmar.', true); return; }
      try { const r = await sb.rpc('resetar_sistema', { p_modo: form.dataset.k, p_confirmacao: 'RESETAR' }); ok(r); S.modal = null; S.fila = []; S.filaOk = false; await carregarTudo(); render(); toast(r.data); } catch (e) { toast(msgErro(e), true); }
    },
    comunicar: async () => {
      const tipo = val('pt-tipo'); const cli = val('pt-cli'); const desc = val('pt-desc').trim();
      if (tipo === 'outro' && !desc) { toast('Explique nos detalhes o que você fez.', true); return; }
      try { const r = ok(await sb.from('pontos').insert({ corretor_id: S.eu.id, tipo, pontos: ptsDe(tipo), descricao: desc || null, cliente_id: cli ? +cli : null, status: 'pendente' }).select().single()); S.pontos.unshift(r); S.ptCliente = null; render(); toast('Enviado para o gestor aprovar.'); } catch (e) { toast(/pontos/i.test(String(e && e.message)) && /exist|relation/i.test(String(e && e.message)) ? 'Falta atualizar o banco de dados para a pontuação.' : msgErro(e), true); }
    },
    ajustarPontos: async () => {
      const cor = val('aj-cor'), tipo = val('aj-tipo'), tirar = val('aj-op') === 'tirar'; const n = parseInt(val('aj-pts'), 10); const det = val('aj-mot').trim();
      if (!cor) { toast('Escolha o corretor.', true); return; }
      if (!TPT[tipo] || tipo === 'ajuste') { toast('Escolha o motivo.', true); return; }
      if (isNaN(n) || n < 1 || n > 1000) { toast('Os pontos precisam ser um número de 1 a 1000.', true); return; }
      if (tipo === 'outro' && !det) { toast('Escreva qual foi o motivo.', true); return; }
      const v = tirar ? -n : n;
      try { const r = ok(await sb.from('pontos').insert({ corretor_id: cor, tipo, pontos: v, descricao: det || null, status: 'aprovado' }).select().single()); S.pontos.unshift(r); S.aj = { cor }; await carregarRanking(); render(); toast((v > 0 ? '+' : '') + v + (n === 1 ? ' ponto' : ' pontos') + ' para ' + nomeDe(cor) + '.'); } catch (e) { toast(msgErro(e), true); }
    },
    encerrar: async () => {
      encMudou(); const w = S.enc || {}; const det = String(w.det || '').trim();
      if (MOTIVOS_ENC.indexOf(w.motivo) < 0) { toast('Escolha o motivo.', true); return; }
      if (w.motivo === 'Outro motivo' && det.length < 5) { toast('Escreva qual foi o motivo.', true); return; }
      const txt = w.motivo === 'Outro motivo' ? det : w.motivo + (det ? ': ' + det : '');
      S.modal = null; if (await moverCliente(w.cid, w.eid, txt)) { S.enc = null; toast('Cliente encerrado.'); } else { S.modal = janelaEncerrar(); render(); }
    },
    esvaziar: async () => {
      if (val('es-conf').trim().toUpperCase() !== 'APAGAR') { toast('Escreva APAGAR para confirmar.', true); return; }
      try { ok(await sb.from('leads_fila').delete().eq('status', 'aguardando').eq('destino', 'banco')); S.modal = null; S.dist = null; await recarregarFila(); await carregarBanco(); render(); toast('Banco de leads esvaziado.'); } catch (e) { toast(msgErro(e), true); }
    },
    salvarMsgs: async () => {
      const linhas = tiposMsg().map((k) => ({ id: k, texto: val('mp-' + k).trim() }));
      if (linhas.some((x) => !x.texto)) { toast('Nenhum texto pode ficar em branco.', true); return; }
      try {
        ok(await sb.from('mensagens_padrao').upsert(linhas)); S.msgs = S.msgs || {}; linhas.forEach((x) => { S.msgs[x.id] = x.texto; });
        S.modal = null; const c = S.sel && S.wa && S.clientes.find((x) => x.id === S.wa.cid); if (c && c.id === S.sel) { S.wa.txt = montarMsg(S.wa.tipo, c); S.modal = janelaMsg(); }
        render(); toast('Textos padrão salvos para toda a equipe.');
      } catch (e) { toast(/mensagens_padrao/i.test(String(e && e.message)) && /exist|relation|schema cache|find the table/i.test(String(e && e.message)) ? 'Falta atualizar o banco de dados para mudar os textos.' : msgErro(e), true); }
    },
    salvarValores: async () => {
      const linhas = ACOES_PT.map((k) => ({ id: k, pontos: parseInt(val('vl-' + k), 10) }));
      if (linhas.some((x) => isNaN(x.pontos) || x.pontos < 0 || x.pontos > 1000)) { toast('Cada valor precisa ser um número de 0 a 1000.', true); return; }
      try { ok(await sb.from('pontos_valores').upsert(linhas)); S.ptVal = {}; linhas.forEach((x) => { S.ptVal[x.id] = x.pontos; }); S.aj = { cor: (S.aj || {}).cor }; S.modal = null; render(); toast('Pontuação salva. Vale para os próximos lançamentos.'); }
      catch (e) { toast(/pontos_valores/i.test(String(e && e.message)) && /exist|relation|schema cache|find the table/i.test(String(e && e.message)) ? 'Falta atualizar o banco de dados para mudar os valores.' : msgErro(e), true); }
    },
    salvarPoderes: async (form) => {
      const p = perfil(form.dataset.id); if (!p) return;
      const papel = (form.querySelector('input[name=pd-papel]:checked') || {}).value || p.papel;
      const perms = Array.from(form.querySelectorAll('.pd-perm:checked')).map((x) => x.value);
      try {
        if (papel !== p.papel) ok(await sb.rpc('definir_papel', { p_id: p.id, p_papel: papel }));
        if (papel === 'gestor') ok(await sb.rpc('definir_permissoes', { p_id: p.id, p_perms: perms }));
        await carregarTudo(); S.modal = null; render(); toast('Perfil de ' + p.nome.split(' ')[0] + ' atualizado.');
      } catch (e) { toast(msgErro(e), true); }
    },
    salvarMetas: async () => {
      const reg = { meta_docs_semana: Math.max(0, parseInt(val('mt-doc'), 10) || 0), meta_visitas_semana: Math.max(0, parseInt(val('mt-vis'), 10) || 0) };
      try { const r = ok(await sb.from('config_eleva').update(reg).eq('id', 1).select().single()); S.cfg = r; S.modal = null; render(); toast('Metas salvas.'); } catch (e) { toast(msgErro(e), true); }
    },
    salvarComp: async (form) => {
      const id = form.dataset.id; const titulo = val('cp-tit').trim(); const dia = val('cp-dia'), hora = val('cp-hora');
      if (!titulo || !dia || !hora) { toast('Preencha o que é, o dia e a hora.', true); return; }
      const reg = { titulo, quando: new Date(dia + 'T' + hora).toISOString(), descricao: val('cp-desc').trim() || null };
      if (ehGestor()) { const para = val('cp-para'); reg.geral = para === '__geral'; reg.corretor_id = reg.geral ? S.eu.id : para; } else if (!id) { reg.corretor_id = S.eu.id; reg.geral = false; }
      const fe = document.getElementById('cp-feito'); if (fe) reg.feito = fe.checked;
      try {
        const q = id ? sb.from('compromissos').update(reg).eq('id', +id) : sb.from('compromissos').insert(reg);
        const c = ok(await q.select().single());
        S.compromissos = S.compromissos.filter((x) => x.id !== c.id).concat([c]).sort((a, b) => (a.quando < b.quando ? -1 : 1));
        const cal = CAL(); cal.dia = dia; cal.mes = dia.slice(0, 7); S.modal = null; render(); toast(id ? 'Compromisso atualizado.' : 'Compromisso marcado.');
      } catch (e) { toast(/geral|column/i.test(String(e && e.message)) ? 'Falta atualizar o banco de dados para a agenda nova.' : msgErro(e), true); }
    },
    salvarAnalise: async (form) => {
      const id = form.dataset.id;
      const ant = S.analises.find((x) => x.id === +id); const rt = val('a-renda').trim();
      const renda = lerRenda(rt); if (rt && !renda) { toast('Confira a renda: use só o valor, por exemplo 3.200,00.', true); return; }
      const tipo = val('a-rtipo') || null;
      let reg = { cliente_nome: val('a-nome').trim(), analista: val('a-analista').trim() || null, enviado_em: new Date(val('a-quando')).toISOString(), situacao: val('a-sit'), observacao: val('a-obs').trim() || null, atualizado_em: new Date().toISOString() };
      if (ehGestor()) reg.corretor_id = val('a-cor'); else if (!id) reg.corretor_id = S.eu.id;
      if (ant && ant.origem === 'painel') reg = { observacao: reg.observacao };
      if (!ant || (Number(ant.renda) || null) !== renda || (ant.renda_tipo || null) !== tipo) { reg.renda = renda; reg.renda_tipo = tipo; reg.renda_manual = !!(renda || tipo); }
      if (/\d{3}\.?\d{3}\.?\d{3}-?\d{2}/.test(reg.observacao || '') || /\d{3}\.?\d{3}\.?\d{3}-?\d{2}/.test(reg.cliente_nome || '')) { toast('Parece que tem um CPF no texto. Tire antes de salvar.', true); return; }
      try { const q = id ? sb.from('analises').update(reg).eq('id', +id) : sb.from('analises').insert(reg); const r = await q.select().single(); const a = ok(r); S.analises = S.analises.filter((x) => x.id !== a.id); S.analises.unshift(a); S.analises.sort((x, y) => (x.enviado_em < y.enviado_em ? 1 : -1)); S.modal = null; render(); toast('Análise salva.'); } catch (e) { toast(msgErro(e), true); }
    },
    distribuir: async () => {
      const P = planoDist();
      if (!P.todos.length) { S.dist = { dist: true, erro: true, msg: 'O banco de leads está vazio. Carregue uma planilha primeiro.' }; render(); return; }
      if (!P.sel.length) { S.dist = { dist: true, erro: true, msg: 'Nenhum contato atende aos filtros escolhidos. Mude o empreendimento, o período ou a quantidade.' }; render(); return; }
      if (SD().destino === '__dia') { await enfileirar(P); return; }
      const h = hoje(); const dest = SD().destino ? perfil(SD().destino) : null;
      const cors = dest ? [{ p: Object.assign({}, dest, { limite_dia: Infinity }), ja: 0 }] : S.perfis.filter((p) => atendeContatos(p) && p.ativo && p.recebe_contatos).map((p) => ({ p, ja: S.clientes.filter((c) => c.corretor_id === p.id && isoDe(new Date(c.criado_em)) === h).length }));
      if (!cors.length) { S.dist = { dist: true, erro: true, msg: 'Nenhum corretor está recebendo contatos agora. Ligue a roleta de alguém ao lado.' }; render(); return; }
      const itens = []; let i = 0;
      for (const ct of P.sel) {
        let achou = null;
        for (let k = 0; k < cors.length; k++) { const c = cors[(i + k) % cors.length]; if (c.ja < c.p.limite_dia) { achou = c; i = (i + k + 1) % cors.length; break; } }
        if (!achou) break;
        achou.ja++; itens.push({ id: ct.id, cor: achou.p.id });
      }
      if (!itens.length) { S.dist = { dist: true, erro: true, msg: 'Todos os corretores já chegaram ao limite de hoje. Aumente o limite ao lado ou use a roleta ao longo do dia.' }; render(); return; }
      try {
        const r = await sb.rpc('distribuir_leads', { p_itens: itens, p_texto: dest ? 'Contato enviado manualmente pelo gestor.' : 'Contato recebido pela roleta.' }); ok(r);
        const cont = {}; itens.forEach((x) => { cont[x.cor] = (cont[x.cor] || 0) + 1; });
        SD().qtd = ''; SD().cotas = null;
        await recarregar(true); await recarregarFila();
        S.dist = { msg: r.data + ' contato(s) distribuído(s).' + (r.data < itens.length ? ' ' + (itens.length - r.data) + ' já eram clientes de alguém e saíram da lista sem duplicar.' : '') + ' Ficam ' + contatosBanco().length + ' no banco de leads.', lista: Object.keys(cont).map((id) => [perfil(id).nome, cont[id] + ' contato(s)']) };
        render();
      } catch (e) { S.dist = { dist: true, erro: true, msg: msgErro(e) }; render(); }
    },
    criarAcesso: async () => {
      const nome = val('e-nome').trim().replace(/\s+/g, ' '); const u = (val('e-usuario').trim() || sugUsuario(nome)).toLowerCase(); const papel = val('e-papel');
      if (!nome) return;
      const s = gerarSenha();
      try { const r = await sb.rpc('criar_acesso', { p_nome: nome, p_usuario: u, p_senha: s, p_papel: papel }); ok(r); S.emitido = { titulo: 'Acesso criado para ' + nome, usuario: u, senha: s, msg: msgAcesso(nome, u, s) }; S.nova.eNome = ''; S.nova.eUsuario = ''; await carregarTudo(); render(); window.scrollTo(0, 0); } catch (e) { toast(msgErro(e), true); }
    },
    novaEtapa: async () => {
      const nome = val('ne-nome').trim(); if (!nome) return;
      if (S.etapas.some((e) => e.nome.toLowerCase() === nome.toLowerCase())) { toast('Já existe uma etapa com esse nome.', true); return; }
      const meio = etapasOrd().filter((e) => e.tipo === 'normal'); const ordem = meio.length ? meio[meio.length - 1].ordem + 1 : 1;
      try { const r = await sb.from('etapas').insert({ nome, cor: val('ne-cor'), ordem: Math.min(ordem, 89), prazo_dias: 1, tipo: 'normal' }).select().single(); S.etapas.push(ok(r)); render(); toast('Etapa ' + nome + ' criada antes de Concluído.'); } catch (e) { toast(msgErro(e), true); }
    }
  };

  // ---------- eventos ----------
  document.addEventListener('click', (ev) => {
    if (S.sino && !ev.target.closest('.sino-wrap')) { S.sino = false; render(); }
    const el = ev.target.closest('[data-a]'); if (!el) return;
    const fn = A[el.dataset.a]; if (!fn) return;
    if (el.tagName === 'A' && (el.dataset.a === 'tentar' || el.dataset.a === 'enviarWa' || el.dataset.a === 'fecharMenu' || el.dataset.a === 'fecharSino')) { comEspera(fn(el, ev)); return; }
    if (el.tagName === 'A' && el.getAttribute('href') && el.getAttribute('href').charAt(0) === '#') { fn(el, ev); return; }
    ev.preventDefault(); comEspera(fn(el, ev));
  });
  document.addEventListener('keydown', (ev) => {
    if (ev.key === 'Escape') { if (S.sino) { S.sino = false; render(); } else if (S.modal) { S.modal = null; renderLeve(); } else if (S.sel) { S.sel = null; renderLeve(); } else if (S.menu) { S.menu = false; render(); } }
    if (ev.key === 'Enter' && ev.target.matches('tr[data-a]')) { ev.preventDefault(); A[ev.target.dataset.a](ev.target, ev); }
  });
  document.addEventListener('change', (ev) => { const el = ev.target.closest('[data-ch]'); if (el && CH[el.dataset.ch]) comEspera(CH[el.dataset.ch](el, ev)); });
  document.addEventListener('input', (ev) => { const el = ev.target.closest('[data-in]'); if (el && IN[el.dataset.in]) IN[el.dataset.in](el, ev); });
  document.addEventListener('submit', (ev) => {
    const f = ev.target.closest('[data-sub]'); if (!f) return; ev.preventDefault();
    const fn = SUB[f.dataset.sub]; if (!fn) return;
    comEspera(Promise.resolve(fn(f, ev))).catch((e) => toast(msgErro(e), true));
  });

  // campo de arquivo fixo, fora da parte que é redesenhada: escolher o arquivo nunca "cai no vazio"
  { const i = document.createElement('input'); i.type = 'file'; i.id = 'arq-planilha'; i.className = 'sr'; i.tabIndex = -1; i.setAttribute('aria-hidden', 'true'); i.dataset.ch = 'csv'; i.accept = '.xlsx,.csv,.txt,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel'; document.body.appendChild(i); }
  document.addEventListener('dragover', (ev) => { if (!ev.dataTransfer || Array.from(ev.dataTransfer.types).indexOf('Files') < 0) return; ev.preventDefault(); const z = document.getElementById('d-solte'); if (z) z.classList.toggle('sobre', !!ev.target.closest('#d-solte')); });
  document.addEventListener('drop', (ev) => { const f = ev.dataTransfer && ev.dataTransfer.files && ev.dataTransfer.files[0]; if (!f) return; ev.preventDefault(); const z = document.getElementById('d-solte'); if (z) { z.classList.remove('sobre'); if (ev.target.closest('#d-solte')) lerArquivo(f, false); } });

  // arrastar cartões com o mouse
  const arrasto = { fim: 0 };
  document.addEventListener('pointerdown', (ev) => {
    const card = ev.target.closest('.card'); if (!card || ev.button !== 0 || ev.pointerType === 'touch') return;
    const sx = ev.clientX, sy = ev.clientY; let fant = null, sobre = null, ox = 0, oy = 0;
    const marcar = (col) => { if (sobre === col) return; if (sobre) sobre.classList.remove('sobre'); sobre = col; if (sobre) sobre.classList.add('sobre'); };
    const mv = (e) => {
      if (!fant) {
        if (Math.abs(e.clientX - sx) + Math.abs(e.clientY - sy) < 6) return;
        const r = card.getBoundingClientRect(); ox = sx - r.left; oy = sy - r.top;
        fant = card.cloneNode(true); fant.classList.add('fantasma'); fant.style.width = r.width + 'px'; document.body.appendChild(fant); card.style.opacity = '.35'; document.body.style.cursor = 'grabbing';
      }
      e.preventDefault(); fant.style.left = (e.clientX - ox) + 'px'; fant.style.top = (e.clientY - oy) + 'px';
      const hit = document.elementFromPoint(e.clientX, e.clientY); marcar(hit ? hit.closest('.coluna') : null);
    };
    const up = () => {
      window.removeEventListener('pointermove', mv); window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', up);
      if (!fant) return;
      fant.remove(); card.style.opacity = ''; document.body.style.cursor = ''; arrasto.fim = Date.now();
      const col = sobre; marcar(null);
      if (col) moverCliente(+card.dataset.cid, +col.dataset.eid);
    };
    window.addEventListener('pointermove', mv); window.addEventListener('pointerup', up); window.addEventListener('pointercancel', up);
  });

  // no telefone: segurar o cartão por um instante e arrastar; deslizar normal só rola o funil
  function ligarArrasteToque() {
    const kb = document.getElementById('kanban'); if (!kb) return;
    let card = null, timer = null, fant = null, sobre = null, sx = 0, sy = 0, x = 0, y = 0, ox = 0, oy = 0, rolar = null;
    const marcar = (col) => { if (sobre === col) return; if (sobre) sobre.classList.remove('sobre'); sobre = col; if (sobre) sobre.classList.add('sobre'); };
    const por = () => { fant.style.left = (x - ox) + 'px'; fant.style.top = (y - oy) + 'px'; const hit = document.elementFromPoint(x, y); marcar(hit ? hit.closest('.coluna') : null); };
    const soltar = () => { clearTimeout(timer); clearInterval(rolar); if (fant) { fant.remove(); fant = null; card.style.opacity = ''; kb.classList.remove('arrastando'); arrasto.fim = Date.now(); } marcar(null); card = null; };
    kb.addEventListener('touchstart', (ev) => {
      soltar(); const c = ev.target.closest('.card'); if (!c || ev.touches.length !== 1) return;
      card = c; sx = x = ev.touches[0].clientX; sy = y = ev.touches[0].clientY;
      timer = setTimeout(() => {
        const r = card.getBoundingClientRect(); ox = sx - r.left; oy = sy - r.top;
        fant = card.cloneNode(true); fant.classList.add('fantasma'); fant.style.width = r.width + 'px'; document.body.appendChild(fant); card.style.opacity = '.35'; kb.classList.add('arrastando'); por();
        try { if (navigator.vibrate) navigator.vibrate(15); } catch (e) { /* aparelho sem vibração */ }
        rolar = setInterval(() => { const w = window.innerWidth; const px = x > w - 56 ? 12 : x < 56 ? -12 : 0; const py = y > window.innerHeight - 70 ? 10 : y < 110 ? -10 : 0; if (px) kb.scrollLeft += px; if (py) window.scrollBy(0, py); if (px || py) por(); }, 16);
      }, 320);
    }, { passive: true });
    kb.addEventListener('touchmove', (ev) => {
      if (!card) return; x = ev.touches[0].clientX; y = ev.touches[0].clientY;
      if (!fant) { if (Math.abs(x - sx) + Math.abs(y - sy) > 10) { clearTimeout(timer); card = null; } return; }
      ev.preventDefault(); por();
    }, { passive: false });
    kb.addEventListener('touchend', (ev) => { const id = card && +card.dataset.cid, col = sobre, foi = !!fant; soltar(); if (foi) { ev.preventDefault(); if (col) moverCliente(id, +col.dataset.eid); } }, { passive: false });
    kb.addEventListener('touchcancel', soltar, { passive: true });
    kb.addEventListener('contextmenu', (ev) => { if (card) ev.preventDefault(); });
  }

  // tempo real: quando alguém mexe em cliente, pontos ou agenda, a tela de todos atualiza
  let tempoReal = null, recargaTimer = null, recargaPendente = false;
  const podeRecarregar = () => document.visibilityState === 'visible' && S.sessao && S.carregado && !S.modal && !S.sel && !S.recorte && rota() !== 'distribuir' && !document.activeElement.matches('input,textarea,select') && !document.querySelector('.fantasma');
  function agendarRecarga() { clearTimeout(recargaTimer); recargaTimer = setTimeout(() => { if (podeRecarregar()) { recargaPendente = false; recarregar(true).then(() => carregarRanking && carregarRanking().then(render).catch(() => {})); } else recargaPendente = true; }, 1200); }
  function ligarTempoReal() {
    try {
      if (tempoReal) { sb.removeChannel(tempoReal); tempoReal = null; }
      if (!S.sessao || ehSocial()) return;
      tempoReal = sb.channel('eleva-mudancas');
      ['clientes', 'pontos', 'compromissos', 'leads_fila', 'analises'].concat(S.curtOk ? ['cafe_curtidas'] : []).forEach((t) => tempoReal.on('postgres_changes', { event: '*', schema: 'public', table: t }, agendarRecarga));
      tempoReal.subscribe();
    } catch (e) { /* sem tempo real: a atualização a cada minuto e meio continua */ }
  }
  setInterval(() => { if (recargaPendente && podeRecarregar()) { recargaPendente = false; recarregar(true); } }, 3000);
  window.addEventListener('hashchange', () => { if (rota() === 'distribuir' && pode('distribuir')) carregarFila().then(() => { if (rota() === 'distribuir' && !S.modal && !document.activeElement.matches('input,textarea,select')) render(); }); });
  window.addEventListener('hashchange', () => { if (rota() === 'pontos' && S.carregado) carregarTabela().then(render); });
  window.addEventListener('hashchange', () => { S.menu = false; if (rota() !== 'funil') S.sel = null; render(); window.scrollTo(0, 0); });
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && S.sessao && S.carregado && !S.modal && !S.sel) recarregar(true); });
  setInterval(() => { if (document.visibilityState === 'visible' && S.sessao && S.carregado && !S.modal && !S.sel && !S.recorte && rota() !== 'distribuir' && !document.activeElement.matches('input,textarea,select')) recarregar(true); }, 90000);

  sb.auth.onAuthStateChange((evento, sessao) => {
    if (evento === 'SIGNED_IN' && S.sessao && sessao && S.sessao.user.id === sessao.user.id) { S.sessao = sessao; return; }
    if (evento === 'TOKEN_REFRESHED' || evento === 'USER_UPDATED') { S.sessao = sessao; return; }
    setTimeout(() => iniciarSessao(sessao), 0);
  });
})();
