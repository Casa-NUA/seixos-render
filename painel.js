// PAINEL (admin.nua.casa) — dez 2026. Acompanhamento ao vivo dos Seixos gerados no site, com o código
// único, as marcações de follow-up (impressão, moldura, cliente, entrega, pagamento) e pedidos ao Mac
// (desenho em alta e envio por e-mail). Tudo aqui exige sessão; nada pessoal é servido sem ela.
//
// Entrada: passkey (Face ID / Touch ID; sincroniza pelo iCloud) ou link de uso único mandado por e-mail
// a um endereço autorizado (PAINEL_EMAILS_SHA: SHA-256 dos endereços, para o e-mail não ficar no repositório público). O link serve para o primeiro acesso,
// para cadastrar a passkey, e como reserva.
//
// O Mac (painel-mac.js, sob launchd) consulta /painel/mac/pedidos com o ADMIN_TOKEN e só desenha o que o
// painel pediu. Ele nunca desenha por conta própria.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

let WA = null; try { WA = require('@simplewebauthn/server'); } catch (e) { WA = null; }

module.exports = function criarPainel(ctx) {
  const { STORE, ADMIN_TOKEN, RESEND_KEY, FROM_EMAIL, json, cors, readBodyLimited, emailHtml, nextSeq, codigoPara, geradoLimpo } = ctx;
  const RP_ID = process.env.PAINEL_RP || 'admin.nua.casa';
  const ORIGENS = (process.env.PAINEL_ORIGENS || 'https://admin.nua.casa').split(',').map(s => s.trim()).filter(Boolean);
  const URL_PAINEL = process.env.PAINEL_URL || 'https://admin.nua.casa';
  // Quem pode pedir o link de entrada. O repositório é público: guardamos só o SHA-256 do endereço, não o endereço.
  const EMAILS_SHA = (process.env.PAINEL_EMAILS_SHA || 'f5313745dc14113b3620ea7c2aa08eba2856f58a942395bd89c293bb08b94c54').split(',').map(s => s.trim()).filter(Boolean);
  const autorizado = e => EMAILS_SHA.includes(crypto.createHash('sha256').update(e).digest('hex'));
  const DEBUG = process.env.PAINEL_DEBUG === '1';

  const F = n => path.join(STORE, n);
  const ESTADO = F('_painel.json');            // passkeys + sessões (só hashes das sessões)
  const ACOMP = F('_acomp.jsonl');             // marcações de follow-up (cada linha muda campos; a última vence)
  const PEDIDOS = F('_pedidos.jsonl');         // pedidos ao Mac e seus estados
  const TH = F('_th');                         // miniaturas enviadas pelo site (servidas em /th/<id>.jpg)
  try { fs.mkdirSync(TH, { recursive: true }); } catch (e) {}

  const sha = s => crypto.createHash('sha256').update(s).digest('hex');
  const b64u = buf => Buffer.from(buf).toString('base64url');
  const idDe = r => 's' + sha(r.hash + '|' + JSON.stringify(r.genome) + '|' + (r.mint || 'MemeMaxis')).slice(0, 12);

  let est = { creds: [], sessoes: {} };
  try { est = Object.assign(est, JSON.parse(fs.readFileSync(ESTADO, 'utf8'))); } catch (e) {}
  const salva = () => { try { fs.writeFileSync(ESTADO + '.tmp', JSON.stringify(est)); fs.renameSync(ESTADO + '.tmp', ESTADO); } catch (e) { process.stderr.write('[painel] estado ' + e + '\n'); } };

  const links = new Map();       // token do link por e-mail -> expira
  const desafios = new Map();    // desafio WebAuthn -> { exp, tipo }
  let envioLinks = [];           // limite: 6 links por hora
  let macVisto = 0, macInfo = null;

  function novaSessao(origem) {
    const t = crypto.randomBytes(32).toString('base64url');
    est.sessoes[sha(t)] = { exp: Date.now() + 120 * 86400e3, origem, criada: new Date().toISOString() };
    for (const [k, v] of Object.entries(est.sessoes)) if (v.exp < Date.now()) delete est.sessoes[k];
    salva(); return t;
  }
  function logado(req) {
    const t = String(req.headers['x-sessao'] || ''); if (!t) return false;
    const s = est.sessoes[sha(t)]; return !!(s && s.exp > Date.now());
  }
  const ehMac = req => !!ADMIN_TOKEN && String(req.headers['x-admin'] || '') === ADMIN_TOKEN;

  const linhas = f => { try { return fs.readFileSync(f, 'utf8').split('\n').filter(Boolean).map(l => { try { return JSON.parse(l); } catch (e) { return null; } }).filter(Boolean); } catch (e) { return []; } };
  const anexa = (f, o) => fs.appendFileSync(f, JSON.stringify(Object.assign({ ts: new Date().toISOString() }, o)) + '\n');

  // Junta tudo por Seixo: gerados, salvos, códigos, e-mails, acompanhamento, pedidos.
  function lista() {
    const m = {};
    const pega = r => { const id = idDe(r); return m[id] || (m[id] = { id, hash: r.hash, genome: r.genome, mint: r.mint || 'MemeMaxis', ts: r.ts, evs: {}, emails: [], acomp: {}, pedidos: [] }); };
    for (const r of linhas(F('_gerados.jsonl'))) { const e = pega(r); if (r.ts < e.ts) e.ts = r.ts; e.evs[r.ev] = (e.evs[r.ev] || 0) + 1; if (r.traits && !e.traits) e.traits = r.traits; if (r.codigo) e.codigo = r.codigo; if (r.ev === 'salvo' && r.h) e.salvoH = r.h; }
    for (const r of linhas(F('_codigos.jsonl'))) { const e = pega(r); e.codigo = r.codigo; e.codTs = r.ts; if (r.ts < e.ts) e.ts = r.ts; if (r.traits && !e.traits) e.traits = r.traits; }
    for (const r of linhas(F('_renders.jsonl'))) if (r.type === 'email' && r.src === 'device' && r.hash && r.genome) {
      const e = pega(r); if (r.ts < e.ts) e.ts = r.ts; e.evs.email = (e.evs.email || 0) + 1; if (r.codigo) e.codigo = r.codigo;
      e.emails.push({ ts: r.ts, to: r.email, key: r.key }); if (!e.img) e.img = r.key;
    }
    const porId = {}; for (const e of Object.values(m)) porId[e.id] = e;
    for (const r of linhas(ACOMP)) { const e = porId[r.id]; if (e) Object.assign(e.acomp, r.campos, { _ts: r.ts }); }
    for (const r of linhas(PEDIDOS)) { const e = porId[r.id]; if (!e) continue; let p = e.pedidos.find(x => x.pid === r.pid); if (!p) e.pedidos.push(p = { pid: r.pid }); Object.assign(p, r); }
    for (const e of Object.values(m)) { e.th = fs.existsSync(path.join(TH, e.id + '.jpg')); if (e.img && !fs.existsSync(F(e.img))) e.img = null; }
    return Object.values(m).sort((a, b) => a.ts < b.ts ? 1 : -1);
  }
  function seixoPorId(id) { return lista().find(e => e.id === id) || null; }

  async function mandaEmail(to, subject, html, attachments) {
    if (!RESEND_KEY) { if (DEBUG) process.stderr.write('[painel] (sem Resend) ' + subject + ' -> ' + to + '\n' + html.replace(/<[^>]+>/g, ' ') + '\n'); return DEBUG; }
    const r = await fetch('https://api.resend.com/emails', { method: 'POST', headers: { authorization: 'Bearer ' + RESEND_KEY, 'content-type': 'application/json' },
      body: JSON.stringify(Object.assign({ from: FROM_EMAIL, to, subject, html }, attachments ? { attachments } : {}, ctx.REPLY_TO ? { reply_to: ctx.REPLY_TO } : {})) });
    if (!r.ok) process.stderr.write('[painel] resend ' + r.status + ' ' + (await r.text().catch(() => '')) + '\n');
    return r.ok;
  }

  // ---- rotas; devolve true se tratou ----
  return async function rota(req, res, u) {
    const p = u.pathname;

    if (p.startsWith('/th/') && req.method === 'GET') {              // miniatura pública (é só a arte)
      const id = p.slice(4).replace(/\.jpg$/, ''); if (!/^s[0-9a-f]{12}$/.test(id)) { res.writeHead(404); res.end(); return true; }
      const f = path.join(TH, id + '.jpg'); if (!fs.existsSync(f)) { cors(res); res.writeHead(404); res.end(); return true; }
      cors(res); res.writeHead(200, { 'content-type': 'image/jpeg', 'cache-control': 'public, max-age=31536000, immutable' }); fs.createReadStream(f).pipe(res); return true;
    }
    if (!p.startsWith('/painel/')) return false;
    const rota = p.slice('/painel/'.length);

    // ---------- Mac ----------
    if (rota.startsWith('mac/')) {
      if (!ehMac(req)) { json(res, 403, { error: 'forbidden' }); return true; }
      macVisto = Date.now();
      if (rota === 'mac/pedidos') {
        const abertos = {}; for (const r of linhas(PEDIDOS)) { abertos[r.pid] = Object.assign(abertos[r.pid] || {}, r); }
        const fila = Object.values(abertos).filter(r => r.estado === 'fila').map(r => { const e = seixoPorId(r.id); return e ? Object.assign({}, r, { hash: e.hash, genome: e.genome, mint: e.mint, codigo: e.codigo || null, traits: e.traits || null }) : null; }).filter(Boolean);
        try { macInfo = JSON.parse(String(req.headers['x-mac-info'] || 'null')); } catch (e) {}
        json(res, 200, { fila }); return true;
      }
      if (rota === 'mac/estado' && req.method === 'POST') {
        const b = await readBodyLimited(req, 4096); if (!b || !b.pid) { json(res, 400, { error: 'bad' }); return true; }
        const r = linhas(PEDIDOS).find(x => x.pid === b.pid); if (!r) { json(res, 404, { error: 'no' }); return true; }
        anexa(PEDIDOS, { pid: b.pid, id: r.id, estado: String(b.estado || '').slice(0, 20), arquivo: b.arquivo ? String(b.arquivo).slice(0, 300) : undefined, erro: b.erro ? String(b.erro).slice(0, 300) : undefined, seg: b.seg });
        json(res, 200, { ok: true }); return true;
      }
      if (rota === 'mac/email' && req.method === 'POST') {          // o Mac desenhou 1920 px; aqui guarda e manda
        const b = await readBodyLimited(req, 6 * 1024 * 1024); if (!b || !b.pid || typeof b.jpeg !== 'string') { json(res, 400, { error: 'bad' }); return true; }
        const ped = {}; for (const r of linhas(PEDIDOS)) if (r.pid === b.pid) Object.assign(ped, r);
        const e = ped.id && seixoPorId(ped.id); if (!e || !ped.to) { json(res, 404, { error: 'no' }); return true; }
        const buf = Buffer.from(b.jpeg, 'base64'); if (buf[0] !== 0xFF || buf[1] !== 0xD8) { json(res, 400, { error: 'jpeg' }); return true; }
        const key = crypto.randomBytes(8).toString('hex') + '.jpg';
        fs.writeFileSync(F(key), buf);
        const seq = nextSeq(), createdAt = new Date().toISOString();
        try { fs.writeFileSync(F(key + '.json'), JSON.stringify({ traits: b.traits || e.traits || null, w: b.w, h: b.h, seq, createdAt, src: 'painel' })); } catch (er) {}
        ctx.logRec({ type: 'email', src: 'device', via: 'painel', key, email: ped.to, hash: e.hash, genome: e.genome, mint: e.mint, lang: ped.lang || 'pt', codigo: e.codigo || null });
        const en = ped.lang === 'en';
        const ok = await mandaEmail(ped.to, en ? 'Your Pebble — Casa NUA' : 'Seu Seixo — Casa NUA', emailHtml(ctx.base, key, b.traits || e.traits, ped.lang || 'pt', true, e.codigo || null),
          [{ filename: 'Seixo' + (e.codigo ? '_' + e.codigo : '') + '.jpg', content: buf.toString('base64') }]);
        if (ok) try { fs.appendFileSync(ctx.VISITORS_FILE, JSON.stringify({ ts: createdAt, createdAt, seq, key, email: ped.to, palette: (e.traits && e.traits.Palette) || null, size: (e.traits && e.traits.Size) || null, filename: key, src: 'painel', codigo: e.codigo || null }) + '\n'); } catch (er) {}
        anexa(PEDIDOS, { pid: b.pid, id: ped.id, estado: ok ? 'enviado' : 'erro', erro: ok ? undefined : 'Resend recusou' });
        json(res, ok ? 200 : 502, { ok }); return true;
      }
      json(res, 404, { error: 'no' }); return true;
    }

    // ---------- entrada ----------
    if (rota === 'link' && req.method === 'POST') {
      const b = await readBodyLimited(req, 2048) || {};
      const email = String(b.email || '').trim().toLowerCase();
      envioLinks = envioLinks.filter(t => Date.now() - t < 3600e3);
      if (autorizado(email) && envioLinks.length < 6) {
        envioLinks.push(Date.now());
        const t = crypto.randomBytes(24).toString('base64url');
        links.set(t, Date.now() + 20 * 60e3);
        const url = URL_PAINEL + '/#entrar=' + t;
        await mandaEmail(email, 'Entrar no painel dos Seixos', `<div style="font-family:-apple-system,Helvetica,Arial,sans-serif;max-width:480px;margin:0 auto;color:#1d1d1f;line-height:1.55"><p style="font-size:12px;letter-spacing:.18em;text-transform:uppercase;color:#9a8038">Casa NUA · Painel dos Seixos</p><p>Toque para entrar no painel. O link vale por 20 minutos e só funciona uma vez.</p><p style="margin:22px 0"><a href="${url}" style="background:#1d1d1f;color:#fff;padding:12px 20px;border-radius:10px;text-decoration:none;font-weight:700">Entrar no painel</a></p><p style="font-size:12px;color:#8a8a8a">Se não foi você que pediu, ignore este e-mail.</p></div>`);
        if (DEBUG) process.stderr.write('[painel] link ' + url + '\n');
      }
      json(res, 200, { ok: true }); return true;               // mesma resposta sempre: não revela quem é autorizado
    }
    if (rota === 'entrar' && req.method === 'POST') {
      const b = await readBodyLimited(req, 2048) || {};
      const t = String(b.t || ''); const exp = links.get(t);
      if (!exp || exp < Date.now()) { json(res, 401, { error: 'link' }); return true; }
      links.delete(t);
      json(res, 200, { sessao: novaSessao('link'), temPasskey: est.creds.length > 0 }); return true;
    }
    if (rota === 'passkey/login-opcoes' && req.method === 'POST') {
      if (!WA) { json(res, 501, { error: 'webauthn' }); return true; }
      const o = await WA.generateAuthenticationOptions({ rpID: RP_ID, userVerification: 'required', allowCredentials: [] });
      desafios.set(o.challenge, { exp: Date.now() + 5 * 60e3, tipo: 'login' });
      json(res, 200, o); return true;
    }
    if (rota === 'passkey/login' && req.method === 'POST') {
      if (!WA) { json(res, 501, { error: 'webauthn' }); return true; }
      const b = await readBodyLimited(req, 16384) || {};
      const cred = est.creds.find(c => c.id === (b.resp && b.resp.id));
      let desafio = null; try { desafio = JSON.parse(Buffer.from(b.resp.response.clientDataJSON, 'base64url').toString()).challenge; } catch (e) {}
      const d = desafio && desafios.get(desafio);
      if (!cred || !d || d.exp < Date.now() || d.tipo !== 'login') { json(res, 401, { error: 'passkey' }); return true; }
      desafios.delete(desafio);
      try {
        const v = await WA.verifyAuthenticationResponse({ response: b.resp, expectedChallenge: desafio, expectedOrigin: ORIGENS, expectedRPID: RP_ID, requireUserVerification: true,
          credential: { id: cred.id, publicKey: Buffer.from(cred.pk, 'base64url'), counter: cred.counter || 0, transports: cred.transports } });
        if (!v.verified) throw new Error('nao verificado');
        cred.counter = v.authenticationInfo.newCounter; cred.usada = new Date().toISOString(); salva();
        json(res, 200, { sessao: novaSessao('passkey:' + cred.nome) });
      } catch (e) { process.stderr.write('[painel] login ' + e.message + '\n'); json(res, 401, { error: 'passkey' }); }
      return true;
    }

    // ---------- daqui em diante: só com sessão ----------
    if (!logado(req)) { json(res, 401, { error: 'sessao' }); return true; }

    if (rota === 'passkey/registro-opcoes' && req.method === 'POST') {
      if (!WA) { json(res, 501, { error: 'webauthn' }); return true; }
      const o = await WA.generateRegistrationOptions({ rpName: 'Casa NUA · Painel dos Seixos', rpID: RP_ID, userName: 'admin', userDisplayName: 'Casa NUA',
        userID: Buffer.from('casa-nua-admin'), attestationType: 'none', excludeCredentials: est.creds.map(c => ({ id: c.id })),
        authenticatorSelection: { residentKey: 'required', userVerification: 'required' } });
      desafios.set(o.challenge, { exp: Date.now() + 5 * 60e3, tipo: 'registro' });
      json(res, 200, o); return true;
    }
    if (rota === 'passkey/registro' && req.method === 'POST') {
      if (!WA) { json(res, 501, { error: 'webauthn' }); return true; }
      const b = await readBodyLimited(req, 16384) || {};
      let desafio = null; try { desafio = JSON.parse(Buffer.from(b.resp.response.clientDataJSON, 'base64url').toString()).challenge; } catch (e) {}
      const d = desafio && desafios.get(desafio);
      if (!d || d.exp < Date.now() || d.tipo !== 'registro') { json(res, 400, { error: 'desafio' }); return true; }
      desafios.delete(desafio);
      try {
        const v = await WA.verifyRegistrationResponse({ response: b.resp, expectedChallenge: desafio, expectedOrigin: ORIGENS, expectedRPID: RP_ID, requireUserVerification: true });
        if (!v.verified) throw new Error('nao verificado');
        const c = v.registrationInfo.credential;
        est.creds.push({ id: c.id, pk: b64u(c.publicKey), counter: c.counter, transports: c.transports, nome: String(b.nome || 'passkey').slice(0, 40), criada: new Date().toISOString() });
        salva(); json(res, 200, { ok: true });
      } catch (e) { process.stderr.write('[painel] registro ' + e.message + '\n'); json(res, 400, { error: 'registro' }); }
      return true;
    }
    if (rota === 'passkeys' && req.method === 'GET') { json(res, 200, { passkeys: est.creds.map(c => ({ id: c.id.slice(0, 8), nome: c.nome, criada: c.criada, usada: c.usada || null })) }); return true; }
    if (rota === 'sair' && req.method === 'POST') { delete est.sessoes[sha(String(req.headers['x-sessao'] || ''))]; salva(); json(res, 200, { ok: true }); return true; }

    if (rota === 'seixos' && req.method === 'GET') {
      const mac = macVisto ? { visto: new Date(macVisto).toISOString(), online: Date.now() - macVisto < 90e3, info: macInfo } : { online: false };
      json(res, 200, { agora: new Date().toISOString(), mac, seixos: lista() }); return true;
    }
    if (rota === 'acomp' && req.method === 'POST') {
      const b = await readBodyLimited(req, 16384) || {};
      if (!/^s[0-9a-f]{12}$/.test(String(b.id || '')) || !b.campos || typeof b.campos !== 'object') { json(res, 400, { error: 'bad' }); return true; }
      const campos = {}; for (const [k, v] of Object.entries(b.campos).slice(0, 30)) { if (!/^[a-z_]{1,24}$/.test(k)) continue; campos[k] = typeof v === 'boolean' ? v : String(v == null ? '' : v).slice(0, 2000); }
      anexa(ACOMP, { id: b.id, campos }); json(res, 200, { ok: true }); return true;
    }
    if (rota === 'pedido' && req.method === 'POST') {
      const b = await readBodyLimited(req, 4096) || {};
      const e = seixoPorId(String(b.id || '')); if (!e) { json(res, 404, { error: 'seixo' }); return true; }
      const pid = crypto.randomBytes(6).toString('hex');
      if (b.tipo === 'alta') {
        const h = [3840, 7680, 15360].includes(+b.h) ? +b.h : 0; if (!h) { json(res, 400, { error: 'h' }); return true; }
        anexa(PEDIDOS, { pid, id: e.id, tipo: 'alta', h, formato: b.formato === 'jpg' ? 'jpg' : 'png', estado: 'fila' });
      } else if (b.tipo === 'email') {
        const to = String(b.to || '').trim(); if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(to) || to.length > 200) { json(res, 400, { error: 'email' }); return true; }
        anexa(PEDIDOS, { pid, id: e.id, tipo: 'email', to, lang: b.lang === 'en' ? 'en' : 'pt', estado: 'fila' });
      } else if (b.tipo === 'cancelar') {
        const r = linhas(PEDIDOS).filter(x => x.pid === b.pid); if (!r.length) { json(res, 404, { error: 'pid' }); return true; }
        anexa(PEDIDOS, { pid: b.pid, id: e.id, estado: 'cancelado' }); json(res, 200, { ok: true }); return true;
      } else { json(res, 400, { error: 'tipo' }); return true; }
      json(res, 200, { ok: true, pid }); return true;
    }
    if (rota === 'codigo' && req.method === 'POST') {              // dá código a um Seixo que ainda não tem (ex.: gerado sem "Levar")
      const b = await readBodyLimited(req, 2048) || {};
      const e = seixoPorId(String(b.id || '')); if (!e) { json(res, 404, { error: 'seixo' }); return true; }
      const r = geradoLimpo({ ev: 'gerado', hash: e.hash, genome: e.genome, mint: e.mint, traits: e.traits });
      json(res, 200, { codigo: r ? codigoPara(r) : null }); return true;
    }
    json(res, 404, { error: 'no' }); return true;
  };
};

// Usado pela rota /gerado: grava a miniatura (≤ 60 KB, JPEG) que o site manda junto.
module.exports.gravaMiniatura = function (STORE, r, b64) {
  try {
    if (typeof b64 !== 'string' || b64.length > 90000) return;
    const buf = Buffer.from(b64.replace(/^data:image\/jpeg;base64,/, ''), 'base64');
    if (buf.length < 500 || buf.length > 64000 || buf[0] !== 0xFF || buf[1] !== 0xD8 || buf[2] !== 0xFF) return;
    const id = 's' + crypto.createHash('sha256').update(r.hash + '|' + JSON.stringify(r.genome) + '|' + (r.mint || 'MemeMaxis')).digest('hex').slice(0, 12);
    const f = path.join(STORE, '_th', id + '.jpg'); if (fs.existsSync(f)) return;
    fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, buf);
  } catch (e) {}
};
