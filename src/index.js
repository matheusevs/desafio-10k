import { parseArgs } from 'node:util';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { isIP } from 'node:net';
import { entregar } from './entrega.js';

const OFICIAL = 'https://arquietura-aula.sonax.net.br';
const { values: v } = parseArgs({ options: {
  url: { type: 'string' }, via: { type: 'string' }, oficial: { type: 'boolean', default: false },
  nome: { type: 'string' }, ip: { type: 'string' }, ca: { type: 'string' },
  conexoes: { type: 'string', default: '8' }, inicial: { type: 'string', default: '20' },
  maximo: { type: 'string', default: '760' }, 'tempo-limite': { type: 'string', default: '13000' },
} });

function sair(msg) { console.error(msg); process.exit(2); }
// Com --via, os envios passam pelo Nginx das VMs; sem isso, vão direto.
const base = v.via ?? (v.oficial ? OFICIAL : v.url ?? 'http://127.0.0.1:4000');
// Evita criar uma participação pública por engano.
if (!v.oficial && new URL(base).hostname === new URL(OFICIAL).hostname) sair('Para o desafio real, use --oficial.');
if (!v.nome || /\s/.test(v.nome)) sair('Informe --nome sem espaços.');
if (!v.ip || !isIP(v.ip)) sair('Informe --ip com um IP válido.');
const numero = (c) => { const n = Number(v[c]); if (!Number.isInteger(n) || n < 1) sair(`--${c} inválido`); return n; };

const r = await entregar({
  base, cabecalhos: v.via ? { 'x-destino': v.oficial ? 'oficial' : 'teste' } : {},
  nome: v.nome, ip: v.ip, ca: v.ca && readFileSync(v.ca),
  conexoes: numero('conexoes'), inicial: numero('inicial'), maximo: numero('maximo'),
  tempoLimite: numero('tempo-limite'),
}).catch((e) => sair(`Não foi possível conectar: ${e.message}`));

const pasta = new URL('../resultados/', import.meta.url);
mkdirSync(pasta, { recursive: true });
const arquivo = `${r.inicio.replace(/[:.]/g, '-')}${v.oficial ? '-oficial' : ''}.json`;
writeFileSync(new URL(arquivo, pasta), JSON.stringify(r, null, 2));

console.log(`
${r.sucesso ? 'CONCLUÍDO' : `FALHOU: ${r.erroFatal}`}
Entregues:       ${r.entregues} de ${r.total}
Tempo total:     ${(r.tempoTotalMs / 1000).toFixed(3)} s
Mensagens/s:     ${r.mensagensPorSegundo}
Latência (ms):   p50 ${r.latenciasMs?.p50} | p95 ${r.latenciasMs?.p95} | p99 ${r.latenciasMs?.p99} | máx ${r.latenciasMs?.max}
Etapas (ms):     ${JSON.stringify(r.etapasMs)}
Respostas:       ${JSON.stringify(r.respostasPorStatus)}
Erros:           ${JSON.stringify(r.erros)}
Envios por VM:   ${JSON.stringify(r.enviosPorVm)}
Reenvios:        ${r.reenvios}
Duplicadas:      ${r.duplicadasNoServidor ?? 'não informado'} (contadas pelo servidor)
Envios ao mesmo tempo: até ${r.configuracao.maiorLimite}
Status no servidor: ${JSON.stringify(r.statusServidor)}
Detalhes:        resultados/${arquivo}`);
process.exit(r.sucesso ? 0 : 1);
