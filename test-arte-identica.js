// Prova de que uma mudança no motor NÃO alterou a obra.
//
// Renderiza UM seixo do conjunto (por índice) e imprime o SHA-256 dos PIXELS crus.
// Qualquer diferença geométrica — um ponto que mudou de lado, uma forma a mais ou a
// menos — muda o digest. Igualdade de digest é prova de que a arte é idêntica.
//
// Roda um por processo, para que um render travado não leve o teste inteiro junto:
//    node test-arte-identica.js <indice>
//
// O teste de colisão trabalha em coordenadas de referência 1000×1294, independentes
// da resolução de saída, então renderizar pequeno exercita exatamente a mesma lógica
// e é rápido. H=700 basta.
const fs = require('fs');
const crypto = require('crypto');
const { render } = require('./engine.js');

const H = parseInt(process.env.TEST_H || '700', 10);
const set = JSON.parse(fs.readFileSync(__dirname + '/test-conjunto.json', 'utf8'));
const i = parseInt(process.argv[2], 10);
const item = set[i];
if (!item) { console.error('indice fora do conjunto'); process.exit(2); }

(async () => {
  const t0 = Date.now();
  const r = await render(item.hash, item.genome, H, 1.294, item.mint, false);
  if (!r.canvas) { console.log(`${item.nome}\tSEM-CANVAS\t${Date.now() - t0}ms`); process.exit(1); }
  const ctx = r.canvas.getContext('2d');
  const px = ctx.getImageData(0, 0, r.canvas.width, r.canvas.height).data;
  const dig = crypto.createHash('sha256').update(Buffer.from(px.buffer, px.byteOffset, px.byteLength)).digest('hex');
  const size = r.traits && r.traits.Size;
  console.log(`${item.nome}\t${dig}\t${r.canvas.width}x${r.canvas.height}\tSize=${size}\tdone=${r.done}\t${Date.now() - t0}ms`);
})().catch(e => { console.log(`${item.nome}\tERRO: ${e && e.message}`); process.exit(1); });
