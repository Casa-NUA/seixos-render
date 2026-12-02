// motor-seixos.js — o algoritmo on-chain dos Pebbles, rodando NO PRÓPRIO APARELHO.
//
// O script on-chain (pebbles_script.js) continua intacto no disco. Este motor o remenda em
// tempo de execução, como o engine.js do servidor sempre fez, e acrescenta quatro mudanças de
// CUSTO que não mudam a obra (provado por SHA-256 dos pixels contra o motor do servidor):
//
//   1. Textura de fundo sem a tabela gigante. O original sorteia 62 milhões de números para
//      dentro de 20 milhões de arrays pequenos (~1,5 GB) e depois os consome em ordem. Aqui as
//      linhas são sorteadas sob demanda, na MESMA ordem, e descartadas depois de usadas.
//   2. Teste de colisão com caixa envolvente (o conserto do §24), agora com a caixa calculada
//      por nós — o navegador não tem Path2D.getBounds().
//   3. Cor das formas por tabela de 256 entradas em vez de conta por pixel.
//   4. Grão final em paralelo. São 100 "toques", cada um com 16 milhões de sorteios. O sorteio
//      é um xorshift, que é linear: dá para SALTAR direto para o estado do início de cada
//      toque e entregar cada um a um núcleo. O resultado é aplicado na ordem original.
//
// Funciona em Node (com @napi-rs/canvas) e no navegador (canvas do próprio aparelho).
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.MotorSeixos = factory();
})(typeof self !== 'undefined' ? self : this, function () {
'use strict';

const CE_ORIG = "function ce(e,t,a=10){let l=t[0]-e[0],n=t[1]-e[1];for(let r of L.filter((a=>!a.start||e[0]<a.end[0]&&t[0]>a.start[0]&&t[1]>a.start[1]&&e[1]<a.end[1]))){let i=l,o=n,f=[...e];r.start&&(r.end[0]-e[0]>t[0]-r.start[0]?(i=t[0]-r.start[0],f[0]=r.start[0]):i=r.end[0]-e[0],i>l&&(i=l,f[0]=e[0]),r.end[1]-e[1]>t[1]-r.start[1]?(o=t[1]-r.start[1],f[1]=r.start[1]):o=r.end[1]-e[1],o>n&&(o=n,f[1]=e[1]));for(let e=0;e<=a;e++)for(let t=0;t<=a;t++){if(m.isPointInPath(r.path,f[0]+e*i/a,f[1]+t*o/a))return!0}}return!1}";
const CE_RAPIDO = "function ce(e,t,a=10){let l=t[0]-e[0],n=t[1]-e[1];for(let _i=L.length-1;_i>=0;_i--){let r=L[_i];if(r.start&&!(e[0]<r.end[0]&&t[0]>r.start[0]&&t[1]>r.start[1]&&e[1]<r.end[1]))continue;let _b=r.__b;if(_b===undefined)_b=r.__b=(r.path&&r.path.getBounds?r.path.getBounds():null);if(_b&&(_b[2]<e[0]||_b[0]>t[0]||_b[3]<e[1]||_b[1]>t[1]))continue;let i=l,o=n,f=[...e];r.start&&(r.end[0]-e[0]>t[0]-r.start[0]?(i=t[0]-r.start[0],f[0]=r.start[0]):i=r.end[0]-e[0],i>l&&(i=l,f[0]=e[0]),r.end[1]-e[1]>t[1]-r.start[1]?(o=t[1]-r.start[1],f[1]=r.start[1]):o=r.end[1]-e[1],o>n&&(o=n,f[1]=e[1]));for(let e=0;e<=a;e++)for(let t=0;t<=a;t++){if(m.isPointInPath(r.path,f[0]+e*i/a,f[1]+t*o/a))return!0}}return!1}";

// ---------------------------------------------------------------- remendos no script
function remendar(s) {
  const troca = (de, para, todas) => {
    if (!s.includes(de)) throw new Error('remendo não casou (o script mudou?): ' + de.slice(0, 60));
    s = todas ? s.split(de).join(para) : s.replace(de, para);
  };
  // --- os mesmos remendos do engine.js do servidor ---
  s = s.replace(/^let hash='[^']*'/, 'let hash=window.__SEED__');
  troca(',d=1.294,', ',d=window.__ASPECT__,');
  troca('t.get("render_static")', '"false"');                 // modo progressivo: cada passo devolve o controle
  troca('t.get("height")', 'String(window.__H__||0)');
  troca('function o(){return i^=i<<13,i^=i>>17,i^=i<<5,(i<0?1+~i:i)%1e3/1e3}',
        'function o(){i^=i<<13,i^=i>>17,i^=i<<5;var _r=(i<0?1+~i:i)%1e3/1e3;if(__oc<__ocMax){__oc++;var _v=__forc[__oc];return _v!==undefined?_v:_r}return _r}');
  troca('let Q=[[function', 'window.__TRAITS__=Object.assign({},traits);if(window.__SOTRAITS__)throw new Error("__SOTRAITS__");let Q=[[function');
  troca('[{"palettes":"MemeMaxis"}]', '[{"palettes":(window.__MINT__||"MemeMaxis")}]');
  troca(CE_ORIG, CE_RAPIDO);
  troca('r.push(...l(ue,n,pe,i,a)),L.push(...r)', 'r.push(...l(ue,n,pe,i,a)),L.push(...r),window.__DESENHOU__(L.length)');

  // --- 1. textura: linhas sob demanda, na mesma ordem de sorteio ---
  troca('if(0==e)for(let e=0;e<4e3;e++){let e=[o(),o()];for(let t=0;t<4e3*d;t++)e.push([o(),o(),o()]);X.push(e)}',
        'if(0==e)X=__TX(4e3,4e3*d);X.c(Z);window.__P(1,e/h);');
  troca('if(0==e)for(let e=0;e<4e3*d;e++){let e=[o(),o()];for(let t=0;t<4e3;t++)e.push([o(),o(),o()]);X.push(e)}',
        'if(0==e)X=__TX(4e3*d,4e3);X.c(te);window.__P(2,e/s);');
  troca('X[0].length-2', 'X.m', true);
  troca('X[e[t].i][a]*e[t].l', 'X.r(e[t].i)[a]*e[t].l', true);
  troca('X[e[t].i][2+l[a].i][n]*e[t].l*l[a].l', 'X.r(e[t].i)[2+3*l[a].i+n]*e[t].l*l[a].l');
  troca('X[e[l].i][2+a[t].i][n]*a[t].l*e[l].l', 'X.r(e[l].i)[2+3*a[t].i+n]*a[t].l*e[l].l');
  // sem pintar a tela a cada coluna/linha; ao fim de cada passe, consome os sorteios que sobraram
  troca('ne<h?(ee(ne++),M.putImageData(W,0,0),requestAnimationFrame(re)):(ne=0,X=[],requestAnimationFrame(ie))',
        'ne<h?(ee(ne++),window.__MOSTRA__()&&M.putImageData(W,0,0),requestAnimationFrame(re)):(ne=0,X.fim(),X=[],requestAnimationFrame(ie))');
  troca('else if(ne<s)le(ne++),M.putImageData(W,0,0),requestAnimationFrame(ie);else{ne=0;for(let e in B)',
        'else if(ne<s)le(ne++),window.__MOSTRA__()&&M.putImageData(W,0,0),requestAnimationFrame(ie);else{ne=0,X.fim(),X=[],M.putImageData(W,0,0);window.__P(3,0);for(let e in B)');
  troca('let Q=[[function',
        'function __TX(R,Cn){var n=0,m=0;for(var e=0;e<R;e++)n++;for(var t=0;t<Cn;t++)m++;var rows={},next=0,low=0;' +
        'function gen(){var r=new Float64Array(2+3*m);r[0]=o();r[1]=o();for(var t=0,k=2;t<m;t++){r[k++]=o();r[k++]=o();r[k++]=o()}return r}' +
        'return{length:n,m:m,' +
        'r:function(i){while(next<=i){rows[next]=gen();next++}return rows[i]},' +
        'c:function(z){for(;low<z&&low<next;low++)delete rows[low]},' +
        'fim:function(){var k=(n-next)*(2+3*m);for(var q=0;q<k;q++)o();next=n;rows={}}}}' +
        'let Q=[[function');

  // --- 3. cor das formas por tabela (o resultado de f+=(a-f)*t só depende de f, que vai de 0 a 255) ---
  troca('for(let e=0;e<f.length/4;e++)f[4*e]+=(a-f[4*e])*t,f[4*e+1]+=(l-f[4*e+1])*t,f[4*e+2]+=(n-f[4*e+2])*t;',
        '{const _T=new Uint8ClampedArray(1),_A=new Uint8ClampedArray(256),_L=new Uint8ClampedArray(256),_N=new Uint8ClampedArray(256);' +
        'for(let v=0;v<256;v++){_T[0]=v;_T[0]+=(a-_T[0])*t;_A[v]=_T[0];_T[0]=v;_T[0]+=(l-_T[0])*t;_L[v]=_T[0];_T[0]=v;_T[0]+=(n-_T[0])*t;_N[v]=_T[0]}' +
        'for(let e=0,_z=f.length;e<_z;e+=4)f[e]=_A[f[e]],f[e+1]=_L[f[e+1]],f[e+2]=_N[f[e+2]]}');

  // --- 4. grão final: De() inteira é substituída ---
  const a = s.indexOf('function De(){'), b = s.indexOf('l?re():requestAnimationFrame(re);');
  if (a < 0 || b < 0 || b - a !== 955) throw new Error('De() não está onde se esperava (o script mudou?) ' + (b - a));
  s = s.slice(0, a) +
      'function De(){for(let e=0;e<100;e++)we.push([o()*h|0,o()*s|0]);W=M.getImageData(0,0,h,s),G=W.data;' +
      'window.__GRAO__({pts:we,h:h,s:s,G:G,estado:i,fixa:function(v){i=v},mostra:function(){M.putImageData(W,0,0)}},function(){M.putImageData(W,0,0),console.log("done")})}' +
      s.slice(b);
  // contador de sorteios forçados (genoma) como variáveis locais, não propriedades de window
  s = 'var __oc=0,__forc=window.__FORCED__||{},__ocMax=window.__OCMAX__|0;' + s;
  return s;
}

// ---------------------------------------------------------------- Path2D com caixa envolvente
// Uma curva quadrática fica dentro do casco dos seus pontos de controle, então o retângulo que
// envolve todos os pontos passados ao path envolve o path. addPath com matriz: o retângulo dos
// quatro cantos transformados envolve a forma transformada. A folga de 0,01 cobre a diferença
// entre a nossa conta (64 bits) e a do rasterizador (32 bits) — as coordenadas vão até ~1600.
function fazPath(Base) {
  return class PathSeixo extends Base {
    constructor() { super(); this.x0 = Infinity; this.y0 = Infinity; this.x1 = -Infinity; this.y1 = -Infinity; this.semCaixa = false; }
    _p(x, y) { if (x < this.x0) this.x0 = x; if (x > this.x1) this.x1 = x; if (y < this.y0) this.y0 = y; if (y > this.y1) this.y1 = y; }
    moveTo(x, y) { this._p(x, y); return super.moveTo(x, y); }
    lineTo(x, y) { this._p(x, y); return super.lineTo(x, y); }
    quadraticCurveTo(cx, cy, x, y) { this._p(cx, cy); this._p(x, y); return super.quadraticCurveTo(cx, cy, x, y); }
    roundRect(x, y, w, h, r) {
      this._p(x, y); this._p(x + w, y + h);
      if (typeof super.roundRect === 'function') return super.roundRect(x, y, w, h, r);
      // Safari anterior ao 16 não tem roundRect. Mesma geometria da especificação: quatro
      // cantos circulares (tl, tr, br, bl), reduzidos por igual se não couberem no lado.
      const q = (Array.isArray(r) ? r : [r, r, r, r]).map(v => +v || 0);
      let tl = q[0], tr = q.length > 1 ? q[1] : tl, br = q.length > 2 ? q[2] : tl, bl = q.length > 3 ? q[3] : tr;
      const k = Math.min(1, w / (tl + tr || 1), w / (bl + br || 1), h / (tl + bl || 1), h / (tr + br || 1));
      tl *= k; tr *= k; br *= k; bl *= k;
      super.moveTo(x + tl, y); super.lineTo(x + w - tr, y); super.arcTo(x + w, y, x + w, y + tr, tr);
      super.lineTo(x + w, y + h - br); super.arcTo(x + w, y + h, x + w - br, y + h, br);
      super.lineTo(x + bl, y + h); super.arcTo(x, y + h, x, y + h - bl, bl);
      super.lineTo(x, y + tl); super.arcTo(x, y, x + tl, y, tl); super.closePath();
    }
    addPath(p, m) {
      if (!p || p.semCaixa || p.x0 === undefined) this.semCaixa = true;
      else if (p.x0 <= p.x1) {
        if (m) for (const [x, y] of [[p.x0, p.y0], [p.x1, p.y0], [p.x0, p.y1], [p.x1, p.y1]]) this._p(m.a * x + m.c * y + m.e, m.b * x + m.d * y + m.f);
        else { this._p(p.x0, p.y0); this._p(p.x1, p.y1); }
      }
      return m ? super.addPath(p, m) : super.addPath(p);
    }
    // qualquer outro jeito de desenhar não é usado pelo script; se um dia for, desliga a poda
    arc() { this.semCaixa = true; return super.arc.apply(this, arguments); }
    arcTo() { this.semCaixa = true; return super.arcTo.apply(this, arguments); }
    bezierCurveTo() { this.semCaixa = true; return super.bezierCurveTo.apply(this, arguments); }
    ellipse() { this.semCaixa = true; return super.ellipse.apply(this, arguments); }
    rect() { this.semCaixa = true; return super.rect.apply(this, arguments); }
    getBounds() { return (this.semCaixa || !(this.x0 <= this.x1)) ? null : [this.x0 - 0.01, this.y0 - 0.01, this.x1 + 0.01, this.y1 + 0.01]; }
  };
}

// ---------------------------------------------------------------- salto do sorteio (xorshift é linear)
function passo(i) { i ^= i << 13; i ^= i >> 17; i ^= i << 5; return i | 0; }
function aplica(M, x) { let r = 0; for (let j = 0; j < 32; j++) if (x & (1 << j)) r ^= M[j]; return r | 0; }
function compoe(A, B) { const C = new Int32Array(32); for (let j = 0; j < 32; j++) C[j] = aplica(A, B[j]); return C; }
function matrizDoSalto(n) {
  let R = new Int32Array(32), P = new Int32Array(32);
  for (let j = 0; j < 32; j++) { R[j] = 1 << j; P[j] = passo(1 << j); }
  while (n > 0) { if (n & 1) R = compoe(P, R); P = compoe(P, P); n = Math.floor(n / 2); }
  return R;
}

// ---------------------------------------------------------------- núcleo de UM toque do grão
// Função pura e autocontida (vai como texto para os workers). Reproduz, conta por conta e na
// mesma ordem de soma, o corpo de De() do script: 16 milhões de sorteios numa matriz de bits
// 4000x4000, um sorteio para o raio, e a média ponderada dessa matriz em cada pixel do círculo.
function NUCLEO(st, tx, ty, h, s) {
  var i = st | 0, N = 4000, A = new Uint8Array(N * N), k, v;
  for (k = 0; k < N * N; k++) { i ^= i << 13; i ^= i >> 17; i ^= i << 5; A[k] = ((i < 0 ? -i : i) % 1000) < 500 ? 0 : 1; }
  i ^= i << 13; i ^= i >> 17; i ^= i << 5; v = (i < 0 ? -i : i) % 1e3 / 1e3;
  var l = (100 + 301 * v) * s / 1030 | 0, n = N / (2 * l), r = 1 / n;
  var c = tx - l, d = tx + l, u = ty - l, p = ty + l, lado = 2 * l;
  // listas de (índice, peso) por coluna — o estado atravessa as colunas, como no original
  var cIni = new Int32Array(lado + 1), cIdx = [], cW = [], ii = -1, f = 0, o, e, w, q = 0;
  for (e = 0; e < lado; e++) {
    cIni[e] = q; o = 0;
    for (; o < 1;) { if (f <= 0) { f += r; ii++; } w = f >= 1 ? 1 : f; if (o + w > 1) w = 1 - o; f -= w; if (ii < N) { cIdx.push(ii); cW.push(w); q++; } o += w; }
  }
  cIni[lado] = q;
  // listas por linha — recomeçam a cada coluna no original, logo são as mesmas para todas
  var rIni = new Int32Array(lado + 1), rIdx = [], rW = [], cc = -1, dd = 0, f2;
  q = 0;
  for (e = 0; e < lado; e++) {
    rIni[e] = q; f2 = 0;
    for (; f2 < 1;) { if (dd <= 0) { dd += r; cc++; } w = dd >= 1 ? 1 : dd; if (f2 + w > 1) w = 1 - f2; dd -= w; if (cc < N) { rIdx.push(cc); rW.push(w); q++; } f2 += w; }
  }
  rIni[lado] = q;
  var CI = Int32Array.from(cIdx), CW = Float64Array.from(cW), RI = Int32Array.from(rIdx), RW = Float64Array.from(rW);
  var x0 = Math.max(c, 0), x1 = Math.min(d, h), y0 = Math.max(u, 0), y1 = Math.min(p, s);
  var out = new Float64Array(Math.max(0, x1 - x0) * Math.max(0, y1 - y0)), z = 0, x, y, a, b, a0, a1, b0, b1, ol, base, c3, f3;
  for (x = x0; x < x1; x++) {
    b0 = cIni[x - c]; b1 = cIni[x - c + 1];
    for (y = y0; y < y1; y++) {
      a0 = rIni[y - u]; a1 = rIni[y - u + 1];
      f3 = Math.sqrt(Math.pow(x - tx, 2) + Math.pow(y - ty, 2)); c3 = 0;
      for (a = a0; a < a1; a++) { ol = RW[a]; base = RI[a] * N; for (b = b0; b < b1; b++) if (A[base + CI[b]]) c3 += ol * CW[b]; }
      out[z++] = 15 * (1 - f3 / l) * c3;
    }
  }
  return { x0: x0, x1: x1, y0: y0, y1: y1, d: out, estado: i };
}

// ---------------------------------------------------------------- quem executa os toques
// Devolver o controle sem esperar: setTimeout(0) custa 4 ms por volta no navegador (e 1 s com a
// aba em segundo plano); um MessageChannel entrega na volta seguinte do laço de eventos.
const pausa = (function () {
  if (typeof setImmediate === 'function') return () => new Promise(r => setImmediate(r));
  if (typeof MessageChannel === 'function') {
    const ch = new MessageChannel(), fila = [];
    ch.port1.onmessage = () => { const r = fila.shift(); if (r) r(); };
    return () => new Promise(r => { fila.push(r); ch.port2.postMessage(0); });
  }
  return () => new Promise(r => setTimeout(r, 0));
})();

function poolNaLinha() {            // sem workers: um toque por vez, no fio principal
  return { n: 1, tipo: 'linha', toque: async (...a) => { await pausa(); return NUCLEO(...a); }, fim() {} };
}
function poolNavegador(n) {
  const src = 'var NUCLEO=' + NUCLEO.toString() + ';self.onmessage=function(e){var r=NUCLEO.apply(null,e.data.a);self.postMessage({id:e.data.id,r:r},[r.d.buffer])}';
  const url = URL.createObjectURL(new Blob([src], { type: 'application/javascript' }));
  return poolGenerico(n, 'workers', () => { const w = new Worker(url); return { envia: m => w.postMessage(m), aoReceber: f => { w.onmessage = e => f(e.data); }, aoErrar: f => { w.onerror = e => f(new Error(e.message || 'worker falhou')); }, mata: () => w.terminate() }; });
}
function poolNode(n) {
  const { Worker } = require('worker_threads');
  const src = 'const{parentPort}=require("worker_threads");var NUCLEO=' + NUCLEO.toString() + ';parentPort.on("message",function(m){var r=NUCLEO.apply(null,m.a);parentPort.postMessage({id:m.id,r:r},[r.d.buffer])})';
  return poolGenerico(n, 'threads', () => { const w = new Worker(src, { eval: true }); return { envia: m => w.postMessage(m), aoReceber: f => w.on('message', f), aoErrar: f => w.on('error', f), mata: () => w.terminate() }; });
}
function poolGenerico(n, tipo, cria) {
  const livres = [], fila = [], espera = new Map(); let seq = 0, todos = [];
  for (let k = 0; k < n; k++) {
    const w = cria(); todos.push(w); livres.push(w);
    w.aoReceber(m => { const p = espera.get(m.id); espera.delete(m.id); livres.push(w); p.res(m.r); bomba(); });
    w.aoErrar(err => { for (const p of espera.values()) p.rej(err); espera.clear(); });
  }
  function bomba() { while (livres.length && fila.length) { const w = livres.pop(), t = fila.shift(); espera.set(t.id, t); w.envia({ id: t.id, a: t.a }); } }
  return { n, tipo, toque: (...a) => new Promise((res, rej) => { fila.push({ id: ++seq, a, res, rej }); bomba(); }), fim() { todos.forEach(w => w.mata()); } };
}
function criarPool(n) {
  try {
    if (typeof Worker === 'function' && typeof Blob === 'function' && typeof URL !== 'undefined' && URL.createObjectURL) return poolNavegador(n);
    if (typeof require === 'function' && typeof process !== 'undefined' && process.versions && process.versions.node) return poolNode(n);
  } catch (e) { /* cai para o modo sem workers */ }
  return poolNaLinha();
}

// ---------------------------------------------------------------- grão: despacha, confere, aplica em ordem
const SORTEIOS_POR_TOQUE = 16000001;       // 4000x4000 bits + 1 raio
let SALTO = null;
async function grao(ctx, pool, aoProgredir) {
  const { pts, h, s, G } = ctx, T = pts.length;
  if (!SALTO) SALTO = matrizDoSalto(SORTEIOS_POR_TOQUE);
  const est = new Int32Array(T + 1); est[0] = ctx.estado | 0;
  for (let k = 0; k < T; k++) est[k + 1] = aplica(SALTO, est[k]);
  await new Promise((res, rej) => {
    const prontos = new Map(); let prox = 0, aplicados = 0, emVoo = 0, morto = false;
    const falha = e => { if (!morto) { morto = true; rej(e); } };
    const lanca = () => {
      while (!morto && emVoo < pool.n && prox < T && prox - aplicados < pool.n * 2) {
        const k = prox++; emVoo++;
        pool.toque(est[k], pts[k][0], pts[k][1], h, s).then(r => {
          emVoo--;
          // autoconferência: o estado em que o toque terminou tem de ser o que o salto previu
          if ((r.estado | 0) !== est[k + 1]) return falha(new Error('sorteio fora de sincronia no toque ' + k));
          prontos.set(k, r);
          while (prontos.has(aplicados)) {
            const t = prontos.get(aplicados); prontos.delete(aplicados);
            const d = t.d; let z = 0;
            for (let x = t.x0; x < t.x1; x++) for (let y = t.y0; y < t.y1; y++) { const v = d[z++], p = 4 * (y * h + x); G[p] += v; G[p + 1] += v; G[p + 2] += v; }
            aplicados++; aoProgredir(aplicados / T); if (ctx.aoAplicar) ctx.aoAplicar();
          }
          if (aplicados === T) res(); else lanca();
        }, falha);
      }
    };
    if (T === 0) res(); else lanca();
  });
  ctx.fixa(est[T]);
}

// ---------------------------------------------------------------- o motor
// amb = { script, criarCanvas(w,h), Path2D, DOMMatrix, nucleos? }
function criarMotor(amb) {
  const FN = new Function('window', 'document', 'requestAnimationFrame', 'console', 'Path2D', 'DOMMatrix', remendar(amb.script));
  const PathSeixo = fazPath(amb.Path2D);
  const agora = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());
  let pool = null;

  // Só os traits (para os botões e os menus): roda o script até o ponto em que os traits ficam
  // prontos e para ali, antes de qualquer desenho. Síncrono e barato.
  function traits(hash, genoma, mint, aspecto) {
    const forc = genoma || {}; let ocMax = 0; for (const k in forc) if (+k > ocMax) ocMax = +k;
    const win = { __SEED__: hash, __FORCED__: forc, __OCMAX__: ocMax, __ASPECT__: aspecto || 1.294, __H__: 50, __MINT__: mint || 'MemeMaxis', __TRAITS__: null, __SOTRAITS__: true, __MOSTRA__: () => false, __DESENHOU__: () => {}, innerHeight: 50, innerWidth: 39 };
    const stub = () => new Proxy({ style: {}, children: [] }, { get(t, k) { if (k in t) return t[k]; if (k === 'innerText' || k === 'innerHTML' || k === 'textContent') return ''; return () => {}; }, set(t, k, v) { t[k] = v; return true; } });
    const doc = { location: { search: '' }, createElement(tag) { return String(tag).toLowerCase() === 'canvas' ? amb.criarCanvas(39, 50) : stub(); }, body: { appendChild() {}, style: {} }, head: { appendChild() {} } };
    try { FN(win, doc, () => 0, { log() {} }, PathSeixo, amb.DOMMatrix); } catch (e) { /* como no quiosque antigo: um valor fora da faixa faz o script falhar; os menus só ignoram esse ponto */ }
    return win.__TRAITS__;
  }

  async function render(hash, genoma, H, opc) {
    opc = opc || {};
    const aoProgredir = opc.aoProgredir || (() => {});
    const t0 = agora(), tempos = {}; let fase = 0, tFase = t0;
    const nomes = ['', 'texturaH', 'texturaV', 'formas', 'grao'];
    const marca = (f) => { if (f !== fase) { if (fase) tempos[nomes[fase]] = Math.round(agora() - tFase); fase = f; tFase = agora(); } };
    const RAF = []; let principal = null, feito = false, pendente = null, erroGrao = null;
    // Revelar (opcional): mostra a obra se formando — fundo, seixos um a um, acabamento. Só PINTA o
    // que o script já calculou; a ordem dos sorteios e o resultado final não mudam.
    const aoQuadro = opc.aoQuadro || null, ritmo = opc.ritmoFormasMs || 0, tetoFormas = opc.tetoFormasMs || 12000;
    let ultQuadro = 0, querQuadro = false, desenhos = 0, tFormas = 0, tamL = 0, mostrados = 0;
    const quadro = () => { if (aoQuadro && principal) { try { aoQuadro(principal, fase); } catch (e) {} } querQuadro = false; ultQuadro = agora(); };
    const forc = genoma || {}; let ocMax = 0; for (const k in forc) if (+k > ocMax) ocMax = +k;
    const win = {
      __SEED__: hash, __FORCED__: forc, __OCMAX__: ocMax, __ASPECT__: opc.aspecto || 1.294, __H__: H, __MINT__: opc.mint || 'MemeMaxis', __TRAITS__: null,
      innerHeight: H, innerWidth: Math.round(H / (opc.aspecto || 1.294)),
      __P: (f, frac) => { marca(f); if (f === 3) { tFormas = agora(); querQuadro = true; mostrados = desenhos; } aoProgredir(nomes[f], frac); },
      __MOSTRA__: () => { if (!aoQuadro || agora() - ultQuadro < 120) return false; querQuadro = true; ultQuadro = agora(); return true; },
      // L é o registro de tudo que já foi pintado; alguns tipos de forma o preenchem por dentro e devolvem
      // lista vazia, por isso conta-se pelo tamanho de L, não pelo que a função devolveu
      __DESENHOU__: (n) => { if (n !== tamL) { tamL = n; desenhos++; } },
      __GRAO__: (ctx, cb) => {
        marca(4);
        // sem o grão (só para a conferência do servidor): o grão é a última fase e só clareia a imagem —
        // fundo e seixos já estão prontos aqui, e pular o grão não muda nada que veio antes
        if (opc.semGrao) { pendente = Promise.resolve().then(cb); return; }
        if (!pool) pool = opc.semWorkers ? poolNaLinha() : criarPool(amb.nucleos || 2);
        if (aoQuadro) ctx.aoAplicar = () => { if (agora() - ultQuadro >= 150) { ctx.mostra(); quadro(); } };
        pendente = grao(ctx, pool, fr => aoProgredir('grao', fr)).then(cb, e => { erroGrao = e; });
      },
    };
    const stub = () => new Proxy({ style: {}, children: [] }, { get(t, k) { if (k in t) return t[k]; if (k === 'innerText' || k === 'innerHTML' || k === 'textContent') return ''; return () => {}; }, set(t, k, v) { t[k] = v; return true; } });
    const doc = {
      location: { search: '' },
      createElement(tag) { return String(tag).toLowerCase() === 'canvas' ? amb.criarCanvas(300, 150) : stub(); },
      body: { appendChild(n) { if (n && typeof n.getContext === 'function') principal = n; }, style: {} },
      head: { appendChild() {} },
    };
    FN(win, doc, cb => { RAF.push(cb); return RAF.length; }, { log: m => { if (m === 'done') feito = true; } }, PathSeixo, amb.DOMMatrix);
    const orcamento = opc.orcamentoMs || 40; let t = agora(), i = 0;
    while (!feito) {
      if (i < RAF.length) {
        const d0 = desenhos;
        RAF[i++](agora());
        if (i > 4096) { RAF.splice(0, i); i = 0; }
        // revelar acelerando: um seixo por quadro no primeiro meio segundo, depois 2, 4, 8… por quadro.
        // Medido (1000 px): seixo comum desenha 4 a 180, Boulderette ~5600, Craglet ~10 000. Com um por
        // quadro e teto fixo, o Craglet mostrava ~4% e o resto surgia de uma vez; dobrando a cada 0,5 s
        // ele se preenche em ~5 s sem salto, e um comum continua aparecendo um a um.
        const lote = Math.pow(2, Math.floor((agora() - tFormas) / 500));
        if (ritmo && aoQuadro && desenhos !== d0 && fase === 3 && desenhos - mostrados >= lote && agora() - tFormas < tetoFormas) {
          mostrados = desenhos; quadro(); await new Promise(r => setTimeout(r, ritmo)); t = agora();
        } else if (agora() - t > orcamento) { if (querQuadro || (aoQuadro && fase === 3)) quadro(); await pausa(); t = agora(); }
      } else if (pendente) { const p = pendente; pendente = null; await p; if (erroGrao) throw erroGrao; }
      else break;
    }
    marca(0);
    if (aoQuadro && feito) quadro();
    if (!feito) throw new Error('o render parou sem terminar');
    tempos.total = Math.round(agora() - t0);
    tempos.desenhos = desenhos;
    return { canvas: principal, traits: win.__TRAITS__, tempos, pool: pool ? pool.tipo + '×' + pool.n : 'nenhum' };
  }
  return { render, traits, encerrar() { if (pool) { pool.fim(); pool = null; } } };
}

return { criarMotor, _interno: { remendar, NUCLEO, passo, aplica, matrizDoSalto, fazPath } };
});
