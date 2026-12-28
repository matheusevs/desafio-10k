// Roda nas duas VMs atrás do Nginx. Recebe cada envio e repassa para a API do desafio
// por conexões HTTP/2 que já ficam abertas.
import http from 'node:http';
import os from 'node:os';
import { Conexoes } from './conexoes.js';

const { OFICIAL, FALSO, PORTA = '3000', CONEXOES = '2' } = process.env;
const ROTAS = new Set(['POST /desafios', 'POST /desafios/mensagens', 'GET /desafios/status', 'GET /desafios/pendentes']);
// Só as duas VMs podem usar o repassador.
const PERMITIDOS = new Set(['127.0.0.1', '192.168.0.99', '192.168.0.170']);
const destinos = { oficial: { url: OFICIAL }, teste: { url: FALSO } };

function rede(nome) {
  const d = destinos[nome];
  if (d.pronta) return d.pronta;
  const r = new Conexoes(d.url, { quantidade: Number(CONEXOES) });
  r.aoEncerrar = (dados) => console.log('conexão encerrada pela API', nome, new Date().toISOString(), JSON.stringify(dados));
  d.pronta = r.abrir().then(() => r);
  d.pronta.catch(() => { r.fechar(); d.pronta = null; });
  return d.pronta;
}

// Mantém as conexões oficiais vivas e troca as que morreram em silêncio.
async function manterAbertas() {
  try {
    for (const { sessao } of (await rede('oficial')).lista) {
      const limite = setTimeout(() => sessao.destroy(), 5000);
      sessao.ping((e) => { clearTimeout(limite); if (e) sessao.destroy(); });
    }
  } catch (e) { console.error('API indisponível:', e.message); }
}
manterAbertas();
setInterval(manterAbertas, 20_000);

const lerCorpo = async (req) => {
  const partes = [];
  for await (const p of req) partes.push(p);
  return Buffer.concat(partes);
};

const servidor = http.createServer(async (req, res) => {
  const responder = (codigo, texto, extra) => {
    if (res.headersSent) return res.destroy();
    res.writeHead(codigo, { 'content-type': 'application/json', ...extra });
    res.end(texto);
  };
  try {
    if (!PERMITIDOS.has(req.socket.remoteAddress)) return responder(403, '{"erro":"acesso negado"}');
    if (req.url === '/saude') return responder(200, JSON.stringify({ vm: os.hostname() }));
    const rota = `${req.method} ${req.url}`;
    const destino = req.headers['x-destino'];
    // Sem destino explícito nada é enviado: evita criar participação por engano.
    if (!ROTAS.has(rota) || !Object.hasOwn(destinos, destino ?? '')) return responder(421, '{"erro":"rota ou destino recusado"}');
    const corpo = await lerCorpo(req);
    let conexoes;
    try { conexoes = await rede(destino); } catch { return responder(503, '{"erro":"sem conexão com a API"}'); }
    const criando = rota === 'POST /desafios';
    // Se as conexões estiverem reabrindo, espera um pouco em vez de falhar.
    for (let i = 0; i < 100 && !conexoes.temVaga(); i++) await new Promise((ok) => setTimeout(ok, 50));
    const { promessa, cancelar } = conexoes.pedir(req.method, req.url, {
      cabecalhos: req.headers.authorization ? { authorization: req.headers.authorization } : {},
      corpo: req.method === 'POST' ? corpo : undefined,
      tempoLimite: criando ? 58_000 : 12_000,
      // A lista de mensagens segue adiante conforme chega.
      aoReceber: criando ? (parte, status) => {
        if (!res.headersSent) res.writeHead(status, { 'content-type': 'application/json' });
        res.write(parte);
      } : undefined,
    });
    res.on('close', () => { if (!res.writableEnded) cancelar(); });
    const r = await promessa;
    if (criando && res.headersSent) return res.end();
    const espera = r.cabecalhos['retry-after'];
    responder(r.status, r.texto, espera && { 'retry-after': espera });
  } catch (e) {
    // 503: com certeza não foi processada. 504: não dá para saber.
    responder(e.naoProcessada ? 503 : 504, '{"erro":"falha ao repassar"}');
  }
});
servidor.keepAliveTimeout = 120_000;
servidor.listen(Number(PORTA), '0.0.0.0', () => console.log(`Repassador na porta ${PORTA}`));
