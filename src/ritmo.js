// Controla quantos envios ficam em andamento ao mesmo tempo.
// Sobe enquanto houver ganho e desce quando a API dá sinais de sobrecarga.
export class Ritmo {
  constructor({ inicial, minimo, maximo }) {
    this.minimo = minimo;
    this.maximo = maximo; // diminui quando a API cai: não volta ao nível que a derrubou
    this.limite = Math.min(inicial, maximo);
    this.maiorLimite = this.limite;
    this.pausaAte = 0;
    this.sondando = false; // em queda: um envio por vez até a API voltar
    this.quedas = 0;
    this.ultimaReducao = 0;
    this.crescendo = true;
    this.rodada = { ok: 0, inicio: 0 };
    this.melhorRitmo = 0;
    this.melhorLimite = this.limite;
    this.semGanho = 0;
    this.falhasRecentes = 0; // média móvel de 0 a 1
    this.entregas = 0; // desde a última recuperação
  }

  iniciar() {
    if (!this.rodada.inicio) this.rodada.inicio = performance.now();
  }

  // A cada rodada de entregas, dobra o limite se a velocidade aumentou.
  anotarEntrega() {
    const agora = performance.now();
    this.entregas++;
    if (++this.rodada.ok < this.limite) return;
    const ritmo = this.rodada.ok / (agora - this.rodada.inicio);
    this.rodada = { ok: 0, inicio: agora };
    if (!this.crescendo) return; // depois de frear, só sobe devagar
    if (this.semGanho >= 2) return; // nível já escolhido
    if (ritmo > this.melhorRitmo * 1.1) {
      this.melhorRitmo = ritmo;
      this.melhorLimite = this.limite;
      this.semGanho = 0;
      this.limite = Math.min(this.maximo, this.limite * 2);
    } else if (++this.semGanho === 2) this.limite = this.melhorLimite; // sem ganho duas vezes: volta
    this.maiorLimite = Math.max(this.maiorLimite, this.limite);
  }

  reduzir(esperaSegundos = 0) {
    const agora = performance.now();
    if (esperaSegundos > 0) this.pausaAte = Math.max(this.pausaAte, agora + Math.min(30_000, esperaSegundos * 1000));
    if (agora - this.ultimaReducao < 200) return;
    this.ultimaReducao = agora;
    this.crescendo = false;
    this.falhasRecentes = 0; // exige novos sinais antes de frear outra vez
    this.limite = Math.max(this.minimo, Math.floor(this.limite * 0.7));
    this.pausaAte = Math.max(this.pausaAte, agora + 50);
    this.rodada = { ok: 0, inicio: agora };
  }

  // Recebe o resultado de cada envio. Muitas falhas seguidas significam queda.
  anotarResposta(falhou, enviadoEm) {
    if (enviadoEm < this.ultimaReducao) return; // resposta de antes da pausa
    if (this.sondando) {
      if (falhou) this.pausaAte = performance.now() + 250;
      else this.sondando = false;
      return;
    }
    this.falhasRecentes += ((falhou ? 1 : 0) - this.falhasRecentes) / 20;
    if (this.falhasRecentes > 0.2) this.parar();
  }

  // Queda: para de enviar e testa com um envio por vez até a API responder.
  parar() {
    if (this.sondando) return;
    this.maximo = Math.max(this.minimo, Math.min(this.maximo, Math.floor(this.limite * 0.9)));
    this.reduzir();
    this.sondando = true;
    this.quedas++;
  }

  // Chamado de tempos em tempos: recupera a velocidade aos poucos depois de frear.
  recuperar() {
    const parada = this.entregas === 0; // sem entregas, não acelera
    this.entregas = 0;
    if (parada || this.crescendo || this.sondando || performance.now() - this.ultimaReducao < 1000) return;
    this.limite = Math.min(this.maximo, this.limite + Math.max(1, Math.ceil(this.limite * 0.02)));
  }
}
