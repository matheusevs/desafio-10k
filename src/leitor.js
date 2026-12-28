// Lê a resposta de criação aos poucos: cada mensagem é liberada assim que chega,
// sem esperar o download da lista inteira.
export class LeitorDeMensagens {
  constructor({ aoToken, aoMensagem }) {
    this.aoToken = aoToken;
    this.aoMensagem = aoMensagem;
    this.texto = '';
    this.pos = 0;
    this.inicioObjeto = -1;
    this.nivel = 0;
    this.emTexto = false;
    this.escape = false;
    this.naLista = false;
    this.fim = false;
    this.token = null;
  }

  receber(parte) {
    this.texto += parte;
    if (this.fim) return;
    if (!this.naLista) {
      const m = /"mensagens"\s*:\s*\[/.exec(this.texto);
      const t = /"token"\s*:\s*("(?:[^"\\]|\\.)*")/.exec(m ? this.texto.slice(0, m.index) : this.texto);
      if (t && !this.token) { this.token = JSON.parse(t[1]); this.aoToken(this.token); }
      if (!m) return;
      this.naLista = true;
      this.pos = m.index + m[0].length;
    }
    for (; this.pos < this.texto.length; this.pos++) {
      const c = this.texto[this.pos];
      if (this.emTexto) {
        if (this.escape) this.escape = false;
        else if (c === '\\') this.escape = true;
        else if (c === '"') this.emTexto = false;
      } else if (c === '"') this.emTexto = true;
      else if (c === '{') { if (this.nivel++ === 0) this.inicioObjeto = this.pos; }
      else if (c === '}') {
        if (--this.nivel === 0) this.aoMensagem(JSON.parse(this.texto.slice(this.inicioObjeto, this.pos + 1)));
      } else if (c === ']' && this.nivel === 0) { this.fim = true; return; }
    }
  }
}
