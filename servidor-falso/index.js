import { parseArgs } from 'node:util';
import { readFileSync } from 'node:fs';
import { criarServidorFalso } from './servidor.js';

const campos = ['total', 'latencia', 'variacao', 'capacidade', 'erro500', 'erro503', 'perdidas', 'erroDepois', 'limiteRps', 'fecharApos', 'sobrecarga', 'quedaMs',
  'lentas', 'lentaMin', 'lentaMax', 'gravaAntes', 'cancelaAborta', 'fecharCancelados', 'seguraLargadas', 'maxAbertas', 'apagaoEm', 'apagaoMs'];
const { values: v } = parseArgs({ options: {
  porta: { type: 'string', default: '4000' }, host: { type: 'string', default: '127.0.0.1' },
  key: { type: 'string' }, cert: { type: 'string' },
  ...Object.fromEntries(campos.map((c) => [c, { type: 'string' }])),
} });
const op = Object.fromEntries(campos.filter((c) => v[c] !== undefined).map((c) => [c, Number(v[c])]));
if (v.cert) Object.assign(op, { key: readFileSync(v.key), cert: readFileSync(v.cert) });
const porta = await criarServidorFalso(op).ouvir(Number(v.porta), v.host);
console.log(`Servidor falso em ${v.cert ? 'https' : 'http'}://${v.host}:${porta}`, op.cert ? '' : op);
