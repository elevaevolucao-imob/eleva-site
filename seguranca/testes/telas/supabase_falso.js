/* Supabase de mentira para testar as telas no navegador sem tocar no banco de verdade.
   Os dados vêm de window.__DB (o teste injeta antes da página carregar). */
(function () {
  const DB = window.__DB || {};
  window.__gravacoes = [];
  function consulta(tabela) {
    let linhas = (DB[tabela] || []).slice();
    const api = {
      select() { return api; }, order() { return api; }, limit() { return api; }, gte() { return api; }, gt() { return api; },
      lt() { return api; }, lte() { return api; }, or() { return api; }, like() { return api; }, in() { return api; }, neq() { return api; },
      eq(k, v) { linhas = linhas.filter((r) => r[k] === v || r[k] === undefined); return api; },
      insert(x) { window.__gravacoes.push(['insert', tabela, x]); return api; },
      update(x) { window.__gravacoes.push(['update', tabela, x]); return api; },
      upsert(x) { window.__gravacoes.push(['upsert', tabela, x]); return api; },
      delete() { window.__gravacoes.push(['delete', tabela]); return api; },
      maybeSingle() { return Promise.resolve({ data: linhas[0] || null, error: null }); },
      single() { return Promise.resolve({ data: linhas[0] || null, error: null }); },
      then(ok, erro) { return Promise.resolve({ data: linhas, error: null }).then(ok, erro); }
    };
    return api;
  }
  const canal = { on() { return canal; }, subscribe() { return canal; }, unsubscribe() { return Promise.resolve(); } };
  const cliente = {
    from: consulta,
    rpc: (nome) => Promise.resolve({ data: (DB.rpc || {})[nome] === undefined ? null : DB.rpc[nome], error: null }),
    channel: () => canal,
    removeChannel: () => Promise.resolve(),
    auth: {
      onAuthStateChange(cb) { setTimeout(() => cb('INITIAL_SESSION', DB.sessao || null), 0); return { data: { subscription: { unsubscribe() {} } } }; },
      getSession: () => Promise.resolve({ data: { session: DB.sessao || null }, error: null }),
      signOut: () => Promise.resolve({ error: null }),
      signInWithPassword: () => Promise.resolve({ data: {}, error: { message: 'Invalid login credentials' } }),
      updateUser: () => Promise.resolve({ data: {}, error: null })
    }
  };
  window.supabase = { createClient: () => cliente };
})();
