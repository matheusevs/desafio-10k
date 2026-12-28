// Regra principal: enviar tudo o mais rápido possível e só reenviar com segurança.
//  - 502, 504 e tempo esgotado frequentes: sinal de sobrecarga, diminui o ritmo.
//  - 429/503 ou conexão recusada: não foi processada, volta para a fila.
//  - tempo esgotado, queda ou outros erros: fica "em dúvida" até /desafios/pendentes responder.
import { Conexoes } from './conexoes.js';
import { LeitorDeMensagens } from './leitor.js';
import { arred, contar, percentis } from './medicoes.js';
import { lerPendentes } from './pendentes.js';
import { Ritmo } from './ritmo.js';

const esperar = (ms) => new Promise((r) => setTimeout(r, ms));

export async function entregar(opcoes) {
  const {
    base, nome, ip, ca, conexoes = 8, inicial = 20, minimo = 4,
    tempoLimite = 10_000, prazoTotal = 600_000, log = console.log,
  } = opcoes;

  // Sobra sempre uma folga nas conexões para as consultas de conferência.
  const maximo = Math.min(opcoes.maximo ?? 760, conexoes * 95);
  const rede = new Conexoes(base, { quantidade: conexoes, ca, cabecalhos: opcoes.cabecalhos });
  const pingMs = await rede.abrir();
  log(`${conexoes} conexões abertas (rede: ${pingMs.toFixed(0)} ms). Criando o desafio...`);

  const mensagens = new Map();   // id -> { id, corpo, tentativas }
  const fila = [];
  const enviando = new Map();    // id -> { inicio, cancelar }
  const entregues = new Set();
  const duvidas = new Map();     // id -> momento a partir do qual a consulta é confiável
  const latencias = [], latenciasOk = [], linhaDoTempo = [];
  const status = {}, erros = {}, amostras = {}, enviosPorVm = {};
  let token = null, listaCompleta = false, total = null, erroFatal = null;
  let envios = 0, reenvios = 0, consultas = 0, consultando = false, ultimaConsulta = 0;
  const ritmo = new Ritmo({ inicial, minimo, maximo });
  let presas = 0, corteLenta = 1500; // envios que demoram além do corte, em ms
  let primeiroEnvio = null, ultimaEntrega = null, filaVazia = null, concluir;
  const concluido = new Promise((r) => { concluir = r; });

  const auth = () => ({ authorization: `Bearer ${token}` });

  function falharTudo(motivo) { erroFatal ??= motivo; concluir(); }

  function marcarEntregue(id) {
    duvidas.delete(id);
    if (entregues.has(id)) return;
    entregues.add(id);
    ultimaEntrega = performance.now();
    if (listaCompleta && entregues.size === total) concluir();
  }

  // Um ponto por segundo, para entender depois o que aconteceu.
  function anotarTempo(chave) {
    const s = Math.floor((performance.now() - inicio) / 1000);
    contar(linhaDoTempo[s] ??= { s, limite: ritmo.limite }, chave);
  }

  async function enviar(m) {
    primeiroEnvio ??= performance.now();
    ritmo.iniciar();
    envios++;
    if (m.tentativas++ > 0) reenvios++;
    if (m.tentativas > 50) return falharTudo(`mensagem ${m.id} falhou 50 vezes`);
    const { promessa, cancelar } = rede.pedir('POST', '/desafios/mensagens', {
      cabecalhos: auth(), corpo: m.corpo, tempoLimite,
    });
    const envio = { inicio: performance.now(), cancelar };
    enviando.set(m.id, envio);
    const soltar = () => { if (enviando.get(m.id) === envio) enviando.delete(m.id); };
    try {
      const r = await promessa;
      soltar();
      contar(status, r.status);
      if (r.cabecalhos['x-vm']) contar(enviosPorVm, r.cabecalhos['x-vm']);
      latencias.push(r.ms);
      amostras[r.status] ??= r.texto.slice(0, 300);
      anotarTempo(r.status);
      ritmo.anotarResposta([502, 503, 504].includes(r.status), envio.inicio);
      if (r.status >= 200 && r.status < 300) { latenciasOk.push(r.ms); marcarEntregue(m.id); ritmo.anotarEntrega(); }
      else if (entregues.has(m.id)) { /* já confirmada por outra via */ }
      else if (r.status === 429 || r.status === 503 || r.status === 403) {
        // Um 503 isolado não justifica frear; vários seguidos, sim.
        const pausa = Number(r.cabecalhos['retry-after']) || (r.status === 403 ? 1 : 0);
        if (r.status !== 503 || pausa) ritmo.reduzir(pausa);
        fila.push(m);
      } else if (r.status === 401 || r.status === 421) falharTudo(`envio recusado (${r.status})`);
      else duvidas.set(m.id, performance.now());
    } catch (e) {
      soltar();
      if (e.code !== 'CANCELADA') { contar(erros, e.code ?? e.message); anotarTempo(e.code); }
      if (e.code === 'TEMPO_ESGOTADO') ritmo.anotarResposta(true, envio.inicio);
      if (!entregues.has(m.id) && e.code !== 'CANCELADA') {
        if (e.naoProcessada) fila.push(m);
        else duvidas.set(m.id, performance.now() + 100);
      }
    }
    bombear();
  }

  const sondas = () => {
    let n = 0;
    for (const e of enviando.values()) if (e.inicio >= ritmo.ultimaReducao) n++;
    return n;
  };

  let despertador = null;
  function bombear() {
    if (erroFatal || !token) return;
    const pausa = ritmo.pausaAte - performance.now();
    if (pausa > 0) {
      despertador ??= setTimeout(() => { despertador = null; bombear(); }, pausa + 1);
      return;
    }
    const haVaga = () => (ritmo.sondando ? sondas() < 1 : enviando.size - presas < ritmo.limite) && rede.temVaga();
    while (fila.length && haVaga()) enviar(fila.shift());
    if (listaCompleta && !fila.length) filaVazia ??= performance.now();
  }
  rede.aoLiberar = bombear;

  async function consultarPendentes() {
    consultas++;
    const inicio = performance.now();
    const r = await rede.pedir('GET', '/desafios/pendentes', { cabecalhos: auth(), tempoLimite }).promessa;
    if (r.status !== 200) throw new Error(`/pendentes respondeu ${r.status}`);
    amostras.pendentes ??= r.texto.slice(0, 300);
    return { ids: lerPendentes(r.texto), inicio };
  }

  function lentas() {
    if (filaVazia === null) return [];
    const agora = performance.now();
    return [...enviando].filter(([, e]) => agora - e.inicio > corteLenta).map(([id]) => id);
  }

  // Resolve as dúvidas: só volta para a fila o que o servidor diz que ainda falta.
  async function conferir() {
    if (consultando || !listaCompleta || erroFatal || fila.length > ritmo.limite) return;
    if (performance.now() - ultimaConsulta < 100) return;
    const atrasadas = lentas();
    if (!duvidas.size && !atrasadas.length) return;
    consultando = true;
    try {
      const { ids, inicio } = await consultarPendentes();
      const falta = (id) => ids === null || ids.has(String(id));
      for (const [id, apos] of [...duvidas]) {
        if (!falta(id)) marcarEntregue(id);
        else if (apos <= inicio) { duvidas.delete(id); fila.push(mensagens.get(id)); }
      }
      if (ids) for (const id of atrasadas) {
        const envio = enviando.get(id);
        if (!envio) continue;
        enviando.delete(id);
        if (falta(id)) fila.push(mensagens.get(id)); else marcarEntregue(id);
        envio.cancelar();
      }
    } catch (e) { contar(erros, `pendentes: ${e.message}`); }
    ultimaConsulta = performance.now();
    consultando = false;
    bombear();
  }
  // Respostas presas deixam de ocupar vaga, sem cancelar o envio original.
  function contarPresas() {
    const agora = performance.now();
    presas = 0;
    for (const e of enviando.values()) if (agora - e.inicio > corteLenta) presas++;
    presas = Math.min(presas, Math.floor(ritmo.limite / 2)); // lentidão geral não pode virar enxurrada
    if (presas) bombear();
  }
  const vigia = setInterval(() => { contarPresas(); conferir(); }, 25);
  const medidor = setInterval(() => {
    ritmo.recuperar();
    const p = percentis(latenciasOk.slice(-1000));
    if (p) corteLenta = Math.max(250, 4 * p.p95);
  }, 250);
  const prazo = setTimeout(() => falharTudo('prazo total esgotado'), prazoTotal);

  function adicionar({ id, texto }) {
    if (mensagens.has(id)) return;
    const m = { id, texto, corpo: JSON.stringify({ id, texto }), tentativas: 0 };
    mensagens.set(id, m);
    fila.push(m);
  }

  const inicioData = new Date();
  const inicio = performance.now();
  let listaRecebida = null, criacaoMs = null;
  try {
    // Nunca é repetido sozinho: cada chamada cria uma participação pública.
    const leitor = new LeitorDeMensagens({ aoToken: (t) => { token = t; }, aoMensagem: adicionar });
    const r = await rede.pedir('POST', '/desafios', {
      corpo: JSON.stringify({ nome, ip }), tempoLimite: 60_000,
      aoReceber: (d, s) => { if (s >= 200 && s < 300) { leitor.receber(d); bombear(); } },
    }).promessa;
    if (r.status < 200 || r.status > 299) throw new Error(`POST /desafios respondeu ${r.status}: ${r.texto.slice(0, 200)}`);
    listaRecebida = performance.now();
    criacaoMs = r.ms;
    const dados = JSON.parse(r.texto);
    token = dados.token;
    dados.mensagens.forEach(adicionar);
    // Confere se a leitura aos poucos bate com a resposta completa.
    for (const m of dados.mensagens) {
      if (mensagens.get(m.id).texto !== m.texto) throw new Error(`leitura divergente na mensagem ${m.id}`);
    }
    total = mensagens.size;
    if (dados.total !== total) log(`Aviso: total informado ${dados.total}, mensagens recebidas ${total}`);
    listaCompleta = true;
    if (entregues.size === total) concluir();
    bombear();
    await concluido;

    // Conferência final: o servidor é quem decide se acabou.
    for (let i = 0; !erroFatal && i < 20; i++) {
      let ids;
      try { ({ ids } = await consultarPendentes()); } catch (e) { contar(erros, `pendentes: ${e.message}`); await esperar(200); continue; }
      if (ids === null || ids.size === 0) break;
      for (const id of entregues) if (ids.has(String(id))) { entregues.delete(id); fila.push(mensagens.get(id)); }
      const novo = new Promise((r2) => { concluir = r2; });
      bombear();
      await novo;
    }
  } catch (e) { erroFatal ??= e.message; }

  clearInterval(vigia);
  clearInterval(medidor);
  clearTimeout(prazo);
  clearTimeout(despertador);
  let statusServidor = null;
  for (let i = 0; token && i < 5 && !statusServidor; i++) {
    try {
      const r = await rede.pedir('GET', '/desafios/status', { cabecalhos: auth() }).promessa;
      if (r.status === 200) statusServidor = JSON.parse(r.texto); else await esperar(200);
    } catch { await esperar(200); }
  }
  // O token é exclusivo: nunca vai para a tela nem para o arquivo de resultado.
  if (statusServidor && typeof statusServidor === 'object') delete statusServidor.token;
  rede.fechar();

  const duracao = (ultimaEntrega ?? performance.now()) - inicio;
  return {
    sucesso: !erroFatal && total !== null && entregues.size === total,
    erroFatal, base, nome, ip, inicio: inicioData.toISOString(),
    total, entregues: entregues.size,
    tempoTotalMs: arred(duracao),
    mensagensPorSegundo: arred(entregues.size / (duracao / 1000)),
    etapasMs: {
      criacaoEDownload: criacaoMs && arred(criacaoMs),
      primeiroEnvio: primeiroEnvio && arred(primeiroEnvio - inicio),
      listaRecebida: listaRecebida && arred(listaRecebida - inicio),
      filaVazia: filaVazia && arred(filaVazia - inicio),
    },
    latenciasMs: percentis(latencias), latenciasEntregasMs: percentis(latenciasOk),
    pingMs: arred(pingMs),
    envios, reenvios, duplicadasNoServidor: statusServidor?.duplicadas ?? null,
    consultasPendentes: consultas, quedas: ritmo.quedas, reaberturas: rede.reaberturas,
    respostasPorStatus: status, erros, enviosPorVm,
    configuracao: { conexoes, inicial, maximo, tempoLimite, maiorLimite: ritmo.maiorLimite, limiteFinal: ritmo.limite },
    amostras, statusServidor, linhaDoTempo: linhaDoTempo.filter(Boolean),
  };
}
