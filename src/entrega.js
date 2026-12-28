// Regra principal: enviar tudo o mais rápido possível e só reenviar com segurança.
//  - 502, 504 e tempo esgotado frequentes: sinal de sobrecarga, diminui o ritmo.
//  - 429/503 ou conexão recusada: não foi processada, volta para a fila.
//  - tempo esgotado, queda ou outros erros: fica "em dúvida" até /desafios/pendentes responder.
//  - resposta muito mais lenta que o normal: é largada para liberar a vaga e também fica em dúvida.
import { Conexoes } from './conexoes.js';
import { LeitorDeMensagens } from './leitor.js';
import { arred, contar, percentis } from './medicoes.js';
import { lerPendentes } from './pendentes.js';
import { Ritmo } from './ritmo.js';

const ESPERA_SEGURA = 9000; // maior demora vista na API oficial foi de 8,2 s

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
  const duvidas = new Map();     // id -> { desde, apos, largada }; só reenvia se seguir pendente depois de `apos`
  const latencias = [], latenciasOk = [], linhaDoTempo = [];
  const status = {}, erros = {}, amostras = {}, enviosPorVm = {};
  let token = null, listaCompleta = false, total = null, erroFatal = null;
  let envios = 0, reenvios = 0, consultas = 0, consultando = false, ultimaConsulta = 0;
  const ritmo = new Ritmo({ inicial, minimo, maximo });
  let corteLenta = 3000;                // acima disso, a resposta é largada (ajustado durante a execução)
  let esperaReenvio = ESPERA_SEGURA;    // quanto esperar antes de reenviar uma mensagem largada
  let largadas = 0, ultimaResposta = 0;
  const provas = { gravadas: 0, pendentes: 0 };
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
      ultimaResposta = performance.now();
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
      else duvidas.set(m.id, { desde: performance.now(), apos: performance.now() });
    } catch (e) {
      soltar();
      if (e.code !== 'CANCELADA') { contar(erros, e.code ?? e.message); anotarTempo(e.code); }
      if (e.code === 'TEMPO_ESGOTADO') ritmo.anotarResposta(true, envio.inicio);
      if (!entregues.has(m.id) && e.code !== 'CANCELADA') {
        if (e.naoProcessada) fila.push(m);
        else duvidas.set(m.id, { desde: performance.now(), apos: performance.now() + 100 });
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
    const haVaga = () => (ritmo.sondando ? sondas() < 1 : enviando.size < ritmo.limite) && rede.temVaga();
    while (fila.length && haVaga()) enviar(fila.shift());
    if (listaCompleta && !fila.length) filaVazia ??= performance.now();
  }
  rede.aoLiberar = bombear;

  async function consultarPendentes() {
    consultas++;
    const inicio = performance.now();
    const r = await rede.pedir('GET', '/desafios/pendentes', { cabecalhos: auth(), tempoLimite: 5000 }).promessa;
    if (r.status !== 200) throw new Error(`/pendentes respondeu ${r.status}`);
    amostras.pendentes ??= r.texto.slice(0, 300);
    return { ids: lerPendentes(r.texto), inicio };
  }

  // Descobre, pelas primeiras mensagens largadas, quando é seguro reenviar.
  function aprender(duvida, pendente, consulta) {
    const idade = consulta - duvida.desde;
    if (!duvida.largada || duvida.contada || esperaReenvio !== ESPERA_SEGURA || idade < 300) return;
    if (idade < 2000) {
      duvida.contada = true;
      provas[pendente ? 'pendentes' : 'gravadas']++;
      // A API grava na hora e só atrasa a resposta: o que segue pendente se perdeu mesmo.
      if (provas.gravadas >= 20 && provas.gravadas > provas.pendentes * 4) esperaReenvio = 1000;
    }
  }

  // Resolve as dúvidas: só volta para a fila o que o servidor diz que ainda falta.
  async function conferir() {
    if (consultando || !listaCompleta || erroFatal || !duvidas.size || ritmo.sondando) return;
    // No meio da execução consulta pouco, porque a resposta é grande.
    if (performance.now() - ultimaConsulta < (fila.length > ritmo.limite ? 1000 : 150)) return;
    consultando = true;
    try {
      const { ids, inicio } = await consultarPendentes();
      let vencidas = 0, perdidas = 0;
      for (const [id, d] of [...duvidas]) {
        const pendente = ids === null || ids.has(String(id));
        if (d.desde > inicio) continue; // entrou depois da consulta
        if (ids) aprender(d, pendente, inicio);
        const limiteEspera = d.largada ? Math.min(d.apos, d.desde + esperaReenvio) : d.apos;
        if (d.largada && inicio >= d.apos) { vencidas++; if (pendente) perdidas++; }
        if (!pendente) marcarEntregue(id);
        else if (limiteEspera <= inicio) { duvidas.delete(id); fila.push(mensagens.get(id)); }
      }
      // Passou o tempo máximo e quase nada foi gravado: largar cancela o envio, dá para reenviar logo.
      if (vencidas >= 5 && perdidas > vencidas * 0.8) esperaReenvio = Math.min(esperaReenvio, 300);
    } catch (e) { contar(erros, `pendentes: ${e.message}`); }
    ultimaConsulta = performance.now();
    consultando = false;
    bombear();
  }

  // Larga as respostas muito lentas e percebe quando a API parou de responder.
  function vigiar() {
    const agora = performance.now();
    if (enviando.size && ultimaResposta && agora - ultimaResposta > 1500) ritmo.parar();
    for (const [id, e] of [...enviando]) {
      if (agora - e.inicio < corteLenta) continue;
      enviando.delete(id);
      largadas++;
      anotarTempo('largada');
      duvidas.set(id, { desde: agora, apos: e.inicio + ESPERA_SEGURA, largada: true });
      e.cancelar();
      if (ritmo.sondando) ritmo.anotarResposta(true, e.inicio);
    }
    bombear();
  }
  const vigia = setInterval(() => { vigiar(); conferir(); }, 25);
  const medidor = setInterval(() => {
    ritmo.recuperar();
    const p = percentis(latenciasOk.slice(-1000));
    if (p) corteLenta = Math.min(tempoLimite, Math.max(600, 10 * p.p50));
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
    envios, reenvios, abandonadas: largadas, esperaReenvio, duplicadasNoServidor: statusServidor?.duplicadas ?? null,
    consultasPendentes: consultas, quedas: ritmo.quedas, reaberturas: rede.reaberturas,
    respostasPorStatus: status, erros, enviosPorVm,
    configuracao: { conexoes, inicial, maximo, tempoLimite, maiorLimite: ritmo.maiorLimite, limiteFinal: ritmo.limite },
    amostras, statusServidor, linhaDoTempo: linhaDoTempo.filter(Boolean),
  };
}
