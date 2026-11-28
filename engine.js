// Headless Pebbles renderer — runs the exact on-chain generative script via @napi-rs/canvas.
const napi = require('@napi-rs/canvas');
const fs = require('fs');

const RAW = fs.readFileSync(__dirname + '/pebbles_script.js', 'utf8');

const CE_ORIG = "function ce(e,t,a=10){let l=t[0]-e[0],n=t[1]-e[1];for(let r of L.filter((a=>!a.start||e[0]<a.end[0]&&t[0]>a.start[0]&&t[1]>a.start[1]&&e[1]<a.end[1]))){let i=l,o=n,f=[...e];r.start&&(r.end[0]-e[0]>t[0]-r.start[0]?(i=t[0]-r.start[0],f[0]=r.start[0]):i=r.end[0]-e[0],i>l&&(i=l,f[0]=e[0]),r.end[1]-e[1]>t[1]-r.start[1]?(o=t[1]-r.start[1],f[1]=r.start[1]):o=r.end[1]-e[1],o>n&&(o=n,f[1]=e[1]));for(let e=0;e<=a;e++)for(let t=0;t<=a;t++){if(m.isPointInPath(r.path,f[0]+e*i/a,f[1]+t*o/a))return!0}}return!1}";
const CE_RAPIDO = "function ce(e,t,a=10){let l=t[0]-e[0],n=t[1]-e[1];for(let _i=L.length-1;_i>=0;_i--){let r=L[_i];if(r.start&&!(e[0]<r.end[0]&&t[0]>r.start[0]&&t[1]>r.start[1]&&e[1]<r.end[1]))continue;let _b=r.__b;if(_b===undefined)_b=r.__b=(r.path&&r.path.getBounds?r.path.getBounds():null);if(_b&&(_b[2]<e[0]||_b[0]>t[0]||_b[3]<e[1]||_b[1]>t[1]))continue;let i=l,o=n,f=[...e];r.start&&(r.end[0]-e[0]>t[0]-r.start[0]?(i=t[0]-r.start[0],f[0]=r.start[0]):i=r.end[0]-e[0],i>l&&(i=l,f[0]=e[0]),r.end[1]-e[1]>t[1]-r.start[1]?(o=t[1]-r.start[1],f[1]=r.start[1]):o=r.end[1]-e[1],o>n&&(o=n,f[1]=e[1]));for(let e=0;e<=a;e++)for(let t=0;t<=a;t++){if(m.isPointInPath(r.path,f[0]+e*i/a,f[1]+t*o/a))return!0}}return!1}";

function patch(s){
  s = s.replace(/^let hash='[^']*'/, "let hash=window.__SEED__");
  s = s.replace(",d=1.294,", ",d=window.__ASPECT__,");
  s = s.replace('t.get("render_static")', '(window.__PROGRESSIVE__?"false":"true")');   // STATIC by default (fast, synchronous). Some genomes infinite-loop in the static path (the iPad renders them fine because it uses PROGRESSIVE); a stuck render is retried with __PROGRESSIVE__=true, which drains via rAF (engine loop below) and completes. Memory is bounded by per-64-frame GC + the child-process exiting after each render.
  s = s.replace('l&&M.putImageData(W,0,0),console.log("done")', 'M.putImageData(W,0,0),console.log("done")');
  s = s.replace('t.get("height")', 'String(window.__H__||0)');
  s = s.replace("function o(){return i^=i<<13,i^=i>>17,i^=i<<5,(i<0?1+~i:i)%1e3/1e3}",
    "function o(){i^=i<<13,i^=i>>17,i^=i<<5;var _r=(i<0?1+~i:i)%1e3/1e3;window.__OC__=(window.__OC__|0)+1;var f=window.__FORCED__;return(f&&f[window.__OC__]!==undefined)?f[window.__OC__]:_r}");
  s = s.replace("let Q=[[function", "window.__TRAITS__=Object.assign({},traits);let Q=[[function");
  s = s.replace('[{"palettes":"MemeMaxis"}]', '[{"palettes":(window.__MINT__||"MemeMaxis")}]');   // mint type configurable -> manual picks of the 7 special palettes (HyperMaxis/UltraMaxis/Sgt. Pepe) render with the right palette set
  // §24 — CONSERTO DO CUSTO QUADRATICO (28/nov/2026). ce() pergunta "ja tem forma aqui?"
  // amostrando 11x11 pontos e testando contra as formas ja desenhadas. Dois defeitos de custo:
  //   1. L.filter(...) alocava um array NOVO a cada chamada — sao milhoes de chamadas.
  //   2. o filtro de caixa so funcionava para as formas que carregam start/end; as outras eram
  //      testadas SEMPRE, contra tudo. Em Boulderette/Craglet sao milhares de formas sem caixa.
  // A correcao NAO pode mudar a obra. Ela e segura porque ce() e um PREDICADO PURO: nao sorteia
  // nada (nao chama o()), nao desenha, nao altera estado, e retorna no PRIMEIRO acerto. Logo
  // qualquer ordem de varredura e qualquer poda que jamais descarte um acerto devolvem o MESMO
  // booleano — e byte a byte a mesma arte.
  //   - poda: Path2D.getBounds() do @napi-rs/canvas devolve limites CONSERVADORES (inclui os
  //     pontos de controle da curva). Um ponto dentro do path esta dentro desses limites, e os
  //     pontos amostrados estao sempre dentro do retangulo consultado, entao caixas disjuntas
  //     nao podem acertar. A comparacao usa < e > estritos: encostar nao e descartado.
  //   - ordem: varre do mais novo para o mais velho. Num algoritmo de ladrilho o vizinho que
  //     colide e quase sempre recente, entao o retorno antecipado acontece muito antes.
  //   - sem alocacao: o filter virou laco com continue.
  // Provado com test-arte-identica.js: SHA-256 dos pixels crus identico em 8 seixos.
  s = s.replace(CE_ORIG, CE_RAPIDO);
  return s;
}
const PATCHED = patch(RAW);

function makeStubEl(){ return new Proxy({ style:{}, children:[] }, {
  get(t,k){ if(k in t) return t[k]; if(k==='innerText'||k==='innerHTML'||k==='textContent') return ''; return ()=>{}; },
  set(t,k,v){ t[k]=v; return true; }
}); }

// One-time global setup
global.Path2D   = napi.Path2D;
global.DOMMatrix= napi.DOMMatrix;
global.DOMPoint = napi.DOMPoint;
global.ImageData= napi.ImageData;
global.Image    = napi.Image;

let RAF=[]; let MAIN=null; let lastCanvas=null;   // do NOT retain every canvas — the algorithm makes many transient pattern canvases per frame; holding them leaks GBs. Keep only the main (appended) canvas + the most recent as fallback.
global.requestAnimationFrame = (cb)=>{ RAF.push(cb); return RAF.length; };
global.cancelAnimationFrame = ()=>{};

global.document = {
  location: { search: '' },
  createElement(tag){
    if(String(tag).toLowerCase()==='canvas'){ const c=napi.createCanvas(300,150); lastCanvas=c; return c; }
    return makeStubEl();
  },
  createElementNS(){ return makeStubEl(); },
  body: { appendChild(n){ if(n && typeof n.getContext==='function') MAIN=n; }, style:{}, },
  head: { appendChild(){} },
  querySelector(sel){ return MAIN || lastCanvas || null; },
  querySelectorAll(){ return []; },
  getElementById(){ return null; },
  addEventListener(){}, removeEventListener(){},
};
global.window = global;
global.location = global.document.location;
global.navigator = { userAgent:'node' };
global.devicePixelRatio = 1;

const FN = new Function(PATCHED);   // compiled once

// Render one pebble. genome = {1:..,2:..,...}; hash = '0x...'; h = target height px.
// async: yields to the event loop periodically so a long render never blocks the server (health checks keep passing)
// and forced GC can run, keeping peak RSS down. Logs rss to stderr for diagnosis.
async function render(hash, genome, h, aspect=1.294, mint='MemeMaxis', progressive=false){
  RAF = []; MAIN = null; lastCanvas = null;
  window.__SEED__ = hash;
  window.__FORCED__ = genome;
  window.__ASPECT__ = aspect;
  window.__H__ = h;
  window.__MINT__ = mint || 'MemeMaxis';
  window.__PROGRESSIVE__ = !!progressive;   // false = fast static render (default); true = progressive rAF path (used on retry to escape static-path infinite loops)
  window.__OC__ = 0;
  window.__TRAITS__ = null;
  let done = false;
  const prevLog = console.log;
  const elog = (...a)=>{ try{ process.stderr.write('[engine] '+a.join(' ')+'\n'); }catch(e){} };
  global.console.log = (m)=>{ if(m==='done') done=true; };
  const t0=Date.now();
  elog('start h='+h+' rss(MB)='+Math.round(process.memoryUsage().rss/1048576));
  // Only the PROGRESSIVE path may throw synchronously as a matter of course (it schedules rAF and
  // unwinds). In STATIC mode a throw is a real mid-render failure and must NOT be hidden: swallowing
  // it here is what produced ~68 KB background-only "successes" from 25 Jul onward (first seen at
  // seq 602, the deploy's own test pebble). Let it propagate so worker.js reports the true error.
  try { FN(); } catch(e){ if(!progressive){ global.console.log = prevLog; elog('STATIC THROW ' + (e && e.message)); throw e; } }
  let guard=0;
  while(RAF.length && !done && guard++ < 5_000_000){
    const cb=RAF.shift();
    try{ cb(performance.now()); }catch(e){ global.console.log=prevLog; elog('THROW '+(e&&e.message)); throw e; }
    if((guard & 63)===0){
      if(global.gc) global.gc();
      await new Promise(r=>setImmediate(r));               // yield: keep event loop responsive + let GC reclaim
      elog('frame='+guard+' rss(MB)='+Math.round(process.memoryUsage().rss/1048576)+' done='+done+' ms='+(Date.now()-t0));  // DIAG: every 64 frames
    }
  }
  if(global.gc) global.gc();
  global.console.log = prevLog;
  const cv = MAIN || lastCanvas;
  elog('FINISH frames='+guard+' done='+done+' canvas='+(cv&&(cv.width+'x'+cv.height))+' rss(MB)='+Math.round(process.memoryUsage().rss/1048576)+' ms='+(Date.now()-t0));
  return { canvas: cv, traits: window.__TRAITS__, done, frames: guard, w: cv&&cv.width, hgt: cv&&cv.height };
}
module.exports = { render };
