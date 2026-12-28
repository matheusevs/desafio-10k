// Imita a API do desafio, com atraso e falhas configuráveis.
import http2 from 'node:http2';
import { randomBytes, randomUUID } from 'node:crypto';

export function criarServidorFalso(op = {}) {
  const {
    total = 10_000, latencia = 0, variacao = 0, capacidade = Infinity,
    erro500 = 0, erro503 = 0, perdidas = 0, erroDepois = 0, limiteRps = 0,
    fecharApos = 0, sobrecarga = Infinity, quedaMs = 300,
    // Comportamento visto na execução oficial: parte das respostas demora de propósito,
    // há um teto de requisições abertas e a API pode parar por um tempo.
    lentas = 0, lentaMin = 1000, lentaMax = 8000, gravaAntes = 1, cancelaAborta = 0,
    seguraLargadas = 0, // 1: a mensagem lenta ocupa a API mesmo depois de largada (pior caso)
    fecharCancelados = 0, // fecha a conexão depois de N envios cancelados, como a oficial parece fazer
    maxAbertas = Infinity, apagaoEm = 0, apagaoMs = 0, gerarTexto = () => randomBytes(12).toString('hex'), key, cert,
  } = op;
  const desafios = new Map();
  let abertas = 0, foraAte = 0, processando = 0, janela = 0, naJanela = 0;
  const espera = [];

  const responder = (st, codigo, corpo, extra) => {
    if (st.destroyed || st.closed) return;
    st.respond({ ':status': codigo, 'content-type': 'application/json; charset=utf-8', ...extra });
    st.end(JSON.stringify(corpo));
  };
  const resumo = (d) => ({
    nome: d.nome, ip: d.ip, total, entregues: d.entregues.size, pendentes: total - d.entregues.size,
    duplicadas: d.duplicadas, invalidas: d.invalidas, fim: d.fim && new Date(d.fim).toISOString(),
    tempoMs: (d.fim ?? Date.now()) - d.inicio,
  });
  // `capacidade` limita quantas requisições são tratadas juntas, como um servidor real.
  const atender = (fn) => {
    if (processando >= capacidade) return espera.push(fn);
    processando++;
    setTimeout(() => {
      processando--;
      fn();
      if (espera.length) atender(espera.shift());
    }, latencia + Math.random() * variacao);
  };

  function gravar(d, id) {
    if (d.entregues.has(id)) { d.duplicadas++; return false; }
    d.entregues.add(id);
    if (d.entregues.size === total) d.fim = Date.now();
    return true;
  }

  function mensagem(st, d, corpo) {
    abertas++;
    let segurando = false;
    st.on('close', () => { if (!segurando) abertas--; });
    if (abertas > maxAbertas) return responder(st, 502, { erro: 'error code: 502' });
    const idade = Date.now() - d.inicio;
    if (apagaoMs && idade >= apagaoEm && idade < apagaoEm + apagaoMs) return; // não responde
    if (limiteRps) {
      const s = Math.floor(Date.now() / 1000);
      if (s !== janela) { janela = s; naJanela = 0; }
      if (++naJanela > limiteRps) return responder(st, 429, { erro: 'muitas requisições' }, { 'retry-after': '1' });
    }
    // Acima de `sobrecarga` requisições juntas, responde 502 por um tempo, como na execução oficial.
    const agora = Date.now();
    if (processando + espera.length >= sobrecarga) foraAte = agora + quedaMs;
    if (agora < foraAte) return responder(st, 502, { erro: 'error code: 502' });
    atender(() => {
      const x = Math.random();
      if (x < erro500) return responder(st, 500, { erro: 'falha interna' });
      if (x < erro500 + erro503) return responder(st, 503, { erro: 'indisponível' });
      let m;
      try { m = JSON.parse(corpo); } catch { d.invalidas++; return responder(st, 400, { erro: 'json inválido' }); }
      if (d.mensagens.get(m.id) !== m.texto || m.texto === undefined) { d.invalidas++; return responder(st, 422, { erro: 'mensagem inválida' }); }
      if (d.entregues.has(m.id)) { d.duplicadas++; return responder(st, 200, { id: m.id, duplicada: true, entregues: d.entregues.size }); }
      if (Math.random() < lentas) {
        if (gravaAntes) gravar(d, m.id);
        segurando = Boolean(seguraLargadas);
        return setTimeout(() => {
          if (segurando) { segurando = false; if (st.closed || st.destroyed) abertas--; }
          if (!gravaAntes) {
            if (cancelaAborta && (st.closed || st.destroyed)) return;
            if (!gravar(d, m.id)) return responder(st, 200, { id: m.id, duplicada: true });
          }
          responder(st, 201, { id: m.id, entregues: d.entregues.size });
        }, lentaMin + Math.random() * (lentaMax - lentaMin));
      }
      d.entregues.add(m.id);
      if (d.entregues.size === total) d.fim = Date.now();
      const y = Math.random();
      if (y < perdidas) return; // gravou, mas a resposta nunca chega
      if (y < perdidas + erroDepois) return responder(st, 502, { erro: 'gravou, mas respondeu erro' });
      responder(st, 201, { id: m.id, entregues: d.entregues.size, concluido: Boolean(d.fim) });
    });
  }

  function rotear(st, h) {
    const rota = `${h[':method']} ${h[':path']}`;
    st.on('error', () => {});
    if (st.session?.encerrando) return;
    let corpo = '';
    st.setEncoding('utf8');
    st.on('data', (x) => { corpo += x; });
    st.on('end', () => {
      if (rota === 'POST /desafios') {
        const { nome, ip } = JSON.parse(corpo);
        const token = randomUUID();
        const mensagens = new Map(Array.from({ length: total }, (_, i) => [i + 1, gerarTexto(i + 1)]));
        desafios.set(token, { nome, ip, mensagens, entregues: new Set(), duplicadas: 0, invalidas: 0, inicio: Date.now(), fim: null });
        return responder(st, 201, { token, total, mensagens: [...mensagens].map(([id, texto]) => ({ id, texto })) });
      }
      if (rota === 'GET /desafios/ranking') return responder(st, 200, [...desafios.values()].map(resumo));
      const d = desafios.get((h.authorization ?? '').replace('Bearer ', ''));
      if (!d) return responder(st, 401, { erro: 'token inválido' });
      if (rota === 'POST /desafios/mensagens') return mensagem(st, d, corpo);
      if (rota === 'GET /desafios/status') return responder(st, 200, resumo(d));
      if (rota === 'GET /desafios/pendentes') {
        return setTimeout(() => responder(st, 200, {
          ...resumo(d), mensagens: [...d.mensagens].filter(([id]) => !d.entregues.has(id)).map(([id, texto]) => ({ id, texto })),
        }), latencia);
      }
      responder(st, 404, { erro: 'rota inexistente' });
    });
  }

  const ajustes = { settings: { maxConcurrentStreams: 100, initialWindowSize: 1 << 20 } };
  const servidor = cert ? http2.createSecureServer({ ...ajustes, key, cert }) : http2.createServer(ajustes);
  const sessoes = new Set();
  servidor.on('session', (s) => {
    sessoes.add(s);
    s.on('close', () => sessoes.delete(s));
    s.on('error', () => {});
    let n = 0, cancelados = 0, ultimo = 0;
    s.on('stream', (st) => {
      if (s.encerrando) return;
      ultimo = st.id;
      st.on('close', () => {
        if (!fecharCancelados || st.rstCode !== http2.constants.NGHTTP2_CANCEL || ++cancelados !== fecharCancelados) return;
        s.encerrando = true; // o que chegar depois de `ultimo` não é processado, como manda o HTTP/2
        s.goaway(http2.constants.NGHTTP2_ENHANCE_YOUR_CALM, ultimo);
        setTimeout(() => s.destroy(), 20);
      });
    });
    // Fecha a conexão depois de N requisições, como proxies costumam fazer.
    s.on('stream', () => { if (fecharApos && ++n === fecharApos) s.close(); });
  });
  servidor.on('stream', rotear);
  return {
    desafios, resumo,
    ouvir: (porta = 0, host = '127.0.0.1') => new Promise((ok) => servidor.listen(porta, host, () => ok(servidor.address().port))),
    fechar: () => { for (const s of sessoes) s.destroy(); servidor.close(); },
  };
}
