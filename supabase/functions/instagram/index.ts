// Lê o Instagram da Eleva pela ferramenta oficial da Meta e grava no banco.
// Aceita os dois tipos de chave: login unificado (EAA..., aplicativos novos) e login do Instagram (IG..., aplicativos antigos).
// A chave do Instagram fica no cofre do Supabase; nunca volta para a tela, nem aparece em erro ou registro.
// Ações: conectar (gestor com o poder Marketing), atualizar (quem vê a aba) e rotina (o relógio do banco).
const URL_SB = Deno.env.get("SUPABASE_URL")!;
const segredo = (novo: string, antigo: string) => {
  const v = Deno.env.get(antigo);
  if (v) return v;
  try { return Object.values(JSON.parse(Deno.env.get(novo) || "{}"))[0] as string; } catch { return ""; }
};
const SERVICO = segredo("SUPABASE_SECRET_KEYS", "SUPABASE_SERVICE_ROLE_KEY");
const PUBLICA = segredo("SUPABASE_PUBLISHABLE_KEYS", "SUPABASE_ANON_KEY");
const GRAPH = "https://graph.instagram.com/v24.0", GRAPH_FB = "https://graph.facebook.com/v26.0";
const unificada = (chave: string) => chave.startsWith("EAA");
const CONTA = "elevaevolucao"; // só esta conta pode ser conectada
const HORA = 3600e3, DIA = 24 * HORA;

class Aviso extends Error {}

const cab = {
  "Access-Control-Allow-Origin": "*", // quem autoriza é o login ou a senha da rotina, não a origem
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Content-Type": "application/json",
  "Cache-Control": "no-store",
};
const resp = (x: unknown, status = 200) => new Response(JSON.stringify(x), { status, headers: cab });

// ---------- banco ----------
async function banco(caminho: string, init: RequestInit = {}, auth?: string) {
  const chave = auth ? PUBLICA : SERVICO;
  const h: Record<string, string> = { apikey: chave, "Content-Type": "application/json", ...(init.headers as Record<string, string> || {}) };
  if (auth) h.Authorization = auth; else if (chave.startsWith("eyJ")) h.Authorization = "Bearer " + chave;
  const r = await fetch(`${URL_SB}/rest/v1/${caminho}`, { ...init, headers: h, signal: AbortSignal.timeout(15000) });
  const t = await r.text();
  if (!r.ok) { console.error("banco", caminho.split("?")[0], r.status); throw new Error("banco"); }
  return t ? JSON.parse(t) : null;
}
const rpc = (nome: string, args: unknown, auth?: string) => banco("rpc/" + nome, { method: "POST", body: JSON.stringify(args) }, auth);
const gravar = (tabela: string, linhas: unknown, chave: string) =>
  banco(`${tabela}?on_conflict=${chave}`, { method: "POST", body: JSON.stringify(linhas), headers: { Prefer: "resolution=merge-duplicates,return=minimal" } });

// ---------- Meta ----------
class ErroMeta extends Error { constructor(public codigo: number) { super("meta " + codigo); } }
// deno-lint-ignore no-explicit-any
async function meta(caminho: string, chave: string, q: Record<string, string> = {}, base = unificada(chave) ? GRAPH_FB : GRAPH): Promise<any> {
  const u = new URL(base + caminho);
  for (const [k, v] of Object.entries(q)) u.searchParams.set(k, v);
  u.searchParams.set("access_token", chave);
  let r: Response;
  try { r = await fetch(u, { signal: AbortSignal.timeout(15000) }); } catch { throw new ErroMeta(0); } // o erro original traz o endereço com a chave
  const j = await r.json().catch(() => ({}));
  if (!r.ok || j.error) throw new ErroMeta(Number(j?.error?.code) || r.status);
  return j;
}
function explicar(e: unknown): string {
  if (e instanceof Aviso) return e.message;
  if (e instanceof ErroMeta) {
    if (e.codigo === 190 || e.codigo === 401) return "O Instagram não aceitou a chave. Gere uma nova e conecte de novo.";
    if (e.codigo === 10 || (e.codigo >= 200 && e.codigo < 300)) return "A chave não tem permissão para ler os números. Gere outra com a permissão de estatísticas (insights).";
    if ([4, 17, 32, 613, 429].includes(e.codigo)) return "O Instagram pediu uma pausa. A próxima leitura tenta de novo sozinha.";
    return "O Instagram não respondeu agora. A próxima leitura tenta de novo sozinha.";
  }
  return "Não deu para concluir a leitura. Tente de novo em alguns minutos.";
}
// caminho da conta: no login unificado é o número da conta; no do Instagram, /me
async function caminhoDaConta(chave: string): Promise<string> {
  if (!unificada(chave)) return "/me";
  const l = (await meta("/me/assigned_instagram_accounts", chave, { fields: "id,username" })).data || [];
  const c = l.find((x: { username?: string }) => String(x.username).toLowerCase() === CONTA);
  if (!c || !/^\d{5,40}$/.test(String(c.id))) throw new Aviso("Essa chave não dá acesso à conta @" + CONTA + ". Gere outra escolhendo essa conta.");
  return "/" + c.id;
}
// deno-lint-ignore no-explicit-any
const valores = (j: any) => {
  const o: Record<string, number> = {};
  for (const m of j?.data || []) { const v = m.total_value?.value ?? m.values?.[0]?.value; if (typeof v === "number") o[m.name] = Math.round(v); }
  return o;
};
const diaMaceio = (ms: number) => new Date(ms - 3 * HORA).toISOString().slice(0, 10);

// deno-lint-ignore no-explicit-any
async function numerosDoPost(m: any, chave: string) {
  const reels = m.media_product_type === "REELS";
  const v = valores(await meta(`/${m.id}/insights`, chave, { metric: "reach,views,likes,comments,saved,shares" + (reels ? ",ig_reels_avg_watch_time" : "") }));
  return {
    alcance: v.reach ?? null, visualizacoes: v.views ?? null, curtidas: v.likes ?? m.like_count ?? null, comentarios: v.comments ?? m.comments_count ?? null,
    salvos: v.saved ?? null, envios: v.shares ?? null, tempo_medio_ms: v.ig_reels_avg_watch_time ?? null,
  };
}

async function ler(chave: string, completa: boolean) {
  const agora = Date.now(), iso = new Date(agora).toISOString();
  const conta = await caminhoDaConta(chave);
  const eu = await meta(conta, chave, { fields: "username,followers_count,media_count" });
  // deno-lint-ignore no-explicit-any
  const midias: any[] = ((await meta(conta + "/media", chave, { fields: "id,caption,media_type,media_product_type,permalink,timestamp,like_count,comments_count", limit: "50" })).data || [])
    .filter((m: { id: string; timestamp: string }) => /^\d{5,40}$/.test(m.id) && !isNaN(Date.parse(m.timestamp)));
  const tem = new Set((await banco("ig_leituras?select=post_id,marco&order=lida_em.desc&limit=1000")).map((x: { post_id: string; marco: string }) => x.post_id + x.marco));
  // fora da janela não grava: um post antigo não ganha uma "leitura de 24 horas" inventada
  const marco = (m: { id: string; timestamp: string }) => {
    const h = (agora - Date.parse(m.timestamp)) / HORA;
    const k = h >= 24 && h < 36 ? "24h" : h >= 168 && h < 192 ? "7d" : null;
    return k && !tem.has(m.id + k) ? k : null;
  };
  const alvo = midias.filter((m) => completa || marco(m));
  const posts: unknown[] = [], leituras: unknown[] = [];
  let falhas = 0, ultimo: unknown = null;
  for (let i = 0; i < alvo.length; i += 6) {
    await Promise.all(alvo.slice(i, i + 6).map(async (m) => {
      const link = String(m.permalink || "").split("?")[0];
      try {
        const n = await numerosDoPost(m, chave);
        posts.push({
          id: m.id, formato: m.media_product_type === "REELS" ? "reels" : m.media_type === "CAROUSEL_ALBUM" ? "carrossel" : m.media_type === "VIDEO" ? "video" : "foto",
          legenda: String(m.caption || "").slice(0, 2200), link: /^https:\/\/www\.instagram\.com\/[A-Za-z0-9_./-]+$/.test(link) ? link : null,
          publicado_em: m.timestamp, lido_em: iso, ...n,
        });
        const k = marco(m);
        if (k && n.alcance !== null) leituras.push({ post_id: m.id, marco: k, lida_em: iso, ...n });
      } catch (e) { falhas++; ultimo = e; }
    }));
  }
  if (alvo.length && falhas === alvo.length) throw ultimo;
  if (posts.length) await gravar("ig_posts", posts, "id");
  if (leituras.length) await gravar("ig_leituras", leituras, "post_id,marco");
  const hoje = diaMaceio(agora);
  await gravar("ig_dias", { dia: hoje, seguidores: eu.followers_count ?? null }, "dia");
  if (completa) {
    // ontem e anteontem: a Meta pode levar até 48 horas para fechar os números de um dia
    const zero = Date.parse(hoje + "T03:00:00Z"); // meia-noite em Maceió
    for (const n of [1, 2]) {
      try {
        const v = valores(await meta(conta + "/insights", chave, { metric: "reach,views,total_interactions", period: "day", metric_type: "total_value", since: String((zero - n * DIA) / 1000), until: String((zero - (n - 1) * DIA) / 1000) }));
        await gravar("ig_dias", { dia: diaMaceio(zero - n * DIA), alcance: v.reach ?? null, visualizacoes: v.views ?? null, interacoes: v.total_interactions ?? null }, "dia");
      } catch (e) { console.error("resumo do dia", (e as Error).message); }
    }
  }
  await banco("ig_conta?id=eq.1", { method: "PATCH", body: JSON.stringify({ usuario: eu.username, seguidores: eu.followers_count ?? null, publicacoes: eu.media_count ?? null, lido_em: iso, erro: null }) });
  return { posts: posts.length, leituras: leituras.length, falhas };
}

// a chave do login do Instagram vale 60 dias e se renova sozinha quando já passaram uns 10; a unificada segue o prazo escolhido na Meta
async function renovar(chave: string, vence: string | null) {
  if (unificada(chave)) return chave;
  if (vence && Date.parse(vence) - Date.now() > 50 * DIA) return chave;
  try {
    const j = await meta("/refresh_access_token", chave, { grant_type: "ig_refresh_token" }, "https://graph.instagram.com");
    if (!j.access_token) return chave;
    await rpc("_ig_guardar_chave", { p_chave: j.access_token });
    await banco("ig_conta?id=eq.1", { method: "PATCH", body: JSON.stringify({ chave_vence_em: new Date(Date.now() + (Number(j.expires_in) || 60 * 86400) * 1000).toISOString() }) });
    return j.access_token as string;
  } catch (e) { console.error("renovar", (e as Error).message); return chave; }
}

async function vencimento(chave: string): Promise<string | null> {
  if (!unificada(chave)) return new Date(Date.now() + 60 * DIA).toISOString();
  try {
    const t = Number((await meta("/debug_token", chave, { input_token: chave })).data?.expires_at);
    return t > 0 ? new Date(t * 1000).toISOString() : null; // 0 = não vence
  } catch { return null; }
}
async function conectar(bruta: unknown) {
  const chave = String(bruta || "").trim();
  if (!/^(IG|EAA)[A-Za-z0-9_-]{40,900}$/.test(chave)) throw new Aviso("Isso não parece a chave do Instagram. Ela começa com EAA ou IG e é bem comprida.");
  const conta = await caminhoDaConta(chave);
  const eu = await meta(conta, chave, { fields: "username" });
  if (String(eu.username).toLowerCase() !== CONTA) throw new Aviso("Essa chave é de outra conta. Gere a chave da conta @" + CONTA + ".");
  const fim = Math.floor(Date.now() / 1000);
  await meta(conta + "/insights", chave, { metric: "reach", period: "day", metric_type: "total_value", since: String(fim - 86400), until: String(fim) }); // confirma a permissão de estatísticas
  await rpc("_ig_guardar_chave", { p_chave: chave });
  await gravar("ig_conta", { id: 1, usuario: CONTA, conectado_em: new Date().toISOString(), chave_vence_em: await vencimento(chave), erro: null }, "id");
  return await lerComRegistro(chave, true);
}
async function lerComRegistro(chave: string, completa: boolean) {
  try { return await ler(chave, completa); } catch (e) {
    await banco("ig_conta?id=eq.1", { method: "PATCH", body: JSON.stringify({ erro: explicar(e) }) }).catch(() => {});
    throw e;
  }
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cab });
  if (req.method !== "POST") return resp({ ok: false, erro: "Método não aceito." }, 405);
  try {
    const corpo = await req.json().catch(() => ({}));
    const acao = corpo?.acao;
    if (acao === "rotina") {
      const dada = req.headers.get("x-rotina") || "", certa = await rpc("_ig_cofre", { p_nome: "ig_rotina" });
      if (!certa || dada.length !== certa.length || dada !== certa) return resp({ ok: false, erro: "Sem permissão." }, 403);
    } else {
      const auth = req.headers.get("authorization") || "";
      const pode = /^Bearer eyJ/.test(auth) ? await rpc("ig_permissao", {}, auth).catch(() => null) : null;
      if (!pode || (acao === "conectar" && pode !== "gerir")) return resp({ ok: false, erro: "Você não tem permissão para fazer isso." }, 403);
      if (acao === "conectar") return resp({ ok: true, ...(await conectar(corpo.chave)) });
      if (acao !== "atualizar") return resp({ ok: false, erro: "Pedido desconhecido." }, 400);
    }
    const c = (await banco("ig_conta?id=eq.1&select=chave_vence_em,lido_em"))[0];
    let chave = c ? await rpc("_ig_cofre", { p_nome: "ig_chave" }) : null;
    if (!chave) return resp({ ok: false, erro: "O Instagram ainda não está conectado." });
    const lido = c.lido_em ? Date.parse(c.lido_em) : 0;
    if (acao === "atualizar" && Date.now() - lido < 5 * 60e3) return resp({ ok: true, recente: true });
    chave = await renovar(chave, c.chave_vence_em);
    // completa: quando alguém pede, e toda manhã a partir das 6h de Maceió
    const h = new Date(Date.now() - 3 * HORA).getUTCHours();
    return resp({ ok: true, ...(await lerComRegistro(chave, acao === "atualizar" || h === 6)) });
  } catch (e) {
    console.error("instagram", e instanceof Aviso ? "recusado" : (e as Error).message);
    return resp({ ok: false, erro: explicar(e) });
  }
});
