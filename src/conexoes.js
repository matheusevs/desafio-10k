// Conjunto de conexões HTTP/2 abertas antes do desafio e reaproveitadas até o fim.
import http2 from 'node:http2';

const { NGHTTP2_CANCEL } = http2.constants;
const JANELA = 8 * 1024 * 1024; // permite baixar a lista de mensagens sem pausas
// Erros em que o servidor garante que não processou a requisição.
const NAO_PROCESSADA = new Set([
  'ERR_HTTP2_GOAWAY_SESSION', 'ERR_HTTP2_INVALID_SESSION',
  'ERR_HTTP2_OUT_OF_STREAMS', 'ECONNREFUSED', 'ENOTFOUND',
]);

export class Conexoes {
  constructor(base, { quantidade, ca, cabecalhos = {} }) {
    this.base = base;
    this.ca = ca;
    this.fixos = cabecalhos;
    this.quantidade = quantidade;
    this.lista = [];
    this.reaberturas = 0;
    this.falhasSeguidas = 0;
    this.encerrado = false;
    this.aoLiberar = () => {};
    this.aoEncerrar = () => {};
  }

  async abrir() {
    await Promise.all(Array.from({ length: this.quantidade }, () => this.#conectar()));
    // Um ping em cada conexão confirma que todas respondem e mede a rede.
    const pings = await Promise.all(this.lista.map((c) => new Promise((ok, erro) => {
      c.sessao.ping((e, ms) => (e ? erro(e) : ok(ms)));
    })));
    return Math.min(...pings);
  }

  #conectar() {
    return new Promise((ok, erro) => {
      const sessao = http2.connect(this.base, {
        ca: this.ca,
        settings: { initialWindowSize: JANELA, enablePush: false },
      });
      const conexao = { sessao, ativas: 0, canceladas: 0, ultimo: Infinity, pronta: false };
      const limite = setTimeout(() => sessao.destroy(new Error('tempo esgotado ao conectar')), 10_000);
      sessao.once('remoteSettings', () => {
        clearTimeout(limite);
        sessao.setLocalWindowSize(JANELA);
        conexao.pronta = true;
        this.falhasSeguidas = 0;
        this.lista.push(conexao);
        this.aoLiberar();
        ok();
      });
      let ultimoErro;
      sessao.on('error', (e) => { ultimoErro = e; });
      const sair = () => {
        const i = this.lista.indexOf(conexao);
        if (i < 0) return;
        this.lista.splice(i, 1);
        this.#reabrir();
      };
      sessao.on('goaway', (codigo, ultimo) => {
        // O servidor informa o último envio que recebeu; os seguintes não foram processados.
        conexao.ultimo = ultimo;
        if (codigo) this.aoEncerrar({ codigo, ultimo, ativas: conexao.ativas, canceladas: conexao.canceladas });
        sair();
      });
      sessao.on('close', () => {
        clearTimeout(limite);
        if (conexao.pronta) sair();
        else erro(ultimoErro ?? new Error('conexão fechada'));
      });
    });
  }

  #reabrir() {
    if (this.encerrado) return;
    this.reaberturas++;
    const espera = this.falhasSeguidas ? Math.min(2000, 50 * 2 ** this.falhasSeguidas) : 0;
    setTimeout(() => {
      if (this.encerrado) return;
      this.#conectar().catch(() => { this.falhasSeguidas++; this.#reabrir(); });
    }, espera);
  }

  #menosOcupada() {
    let melhor = null;
    for (const c of this.lista) {
      if (c.sessao.closed || c.sessao.destroyed) continue;
      if (c.ativas >= (c.sessao.remoteSettings.maxConcurrentStreams ?? 100)) continue;
      if (!melhor || c.ativas < melhor.ativas) melhor = c;
    }
    return melhor;
  }

  temVaga() { return this.#menosOcupada() !== null; }

  // Devolve { promessa, cancelar }. O erro traz `naoProcessada` quando é seguro reenviar.
  pedir(metodo, caminho, { cabecalhos = {}, corpo, tempoLimite = 10_000, aoReceber } = {}) {
    let cancelar = () => {};
    const promessa = new Promise((ok, erro) => {
      let conexao, req;
      const falhar = (e) => {
        // O Node usa o mesmo erro para todos os envios da conexão; aqui cada um recebe o seu.
        const naoProcessada = req?.id > conexao?.ultimo || NAO_PROCESSADA.has(e.code) || /REFUSED_STREAM/.test(e.message);
        erro(Object.assign(new Error(e.message), { code: e.code, naoProcessada }));
      };
      conexao = this.#menosOcupada();
      if (!conexao) return falhar(Object.assign(new Error('sem conexão livre'), { code: 'ERR_HTTP2_OUT_OF_STREAMS' }));
      const inicio = performance.now();
      const envio = { ':method': metodo, ':path': caminho, accept: 'application/json', ...this.fixos, ...cabecalhos };
      if (corpo !== undefined) {
        envio['content-type'] = 'application/json';
        envio['content-length'] = Buffer.byteLength(corpo);
      }
      try { req = conexao.sessao.request(envio, { endStream: corpo === undefined }); } catch (e) { return falhar(e); }
      conexao.ativas++;
      let resposta = {}, texto = '', terminou = false, motivo;
      const relogio = setTimeout(() => cancelar('tempo esgotado'), tempoLimite);
      cancelar = (m = 'cancelada') => {
        motivo ??= Object.assign(new Error(m), { code: m === 'tempo esgotado' ? 'TEMPO_ESGOTADO' : 'CANCELADA' });
        if (!req.closed) conexao.canceladas++;
        req.close(NGHTTP2_CANCEL);
      };
      req.setEncoding('utf8');
      req.on('response', (h) => { resposta = h; });
      req.on('data', (d) => { texto += d; aoReceber?.(d, resposta[':status']); });
      req.on('end', () => { terminou = true; });
      req.on('error', (e) => { motivo ??= e; });
      req.on('close', () => {
        clearTimeout(relogio);
        conexao.ativas--;
        if (!motivo && terminou && resposta[':status']) {
          ok({ status: resposta[':status'], cabecalhos: resposta, texto, ms: performance.now() - inicio });
        } else falhar(motivo ?? new Error('conexão encerrada sem resposta'));
        this.aoLiberar();
      });
      if (corpo !== undefined) req.end(corpo);
    });
    return { promessa, cancelar: (m) => cancelar(m) };
  }

  fechar() {
    this.encerrado = true;
    for (const c of this.lista) c.sessao.destroy();
  }
}
