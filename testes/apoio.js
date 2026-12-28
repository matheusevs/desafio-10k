import test from 'node:test';
import assert from 'node:assert/strict';
import { criarServidorFalso } from '../servidor-falso/servidor.js';
import { entregar } from '../src/entrega.js';

// Cada arquivo roda em um processo próprio, então os cenários são testados ao mesmo tempo.
export function cenario(nome, op) {
  test(nome, { timeout: 60_000 }, async () => {
    const s = criarServidorFalso(op);
    const porta = await s.ouvir();
    try {
      const r = await entregar({ base: `http://127.0.0.1:${porta}`, nome: 'teste', ip: '127.0.0.1', tempoLimite: 3000, prazoTotal: 50_000, log: () => {} });
      const [d] = s.desafios.values();
      const f = s.resumo(d);
      assert.equal(s.desafios.size, 1);
      assert.equal(r.sucesso, true, r.erroFatal);
      assert.equal(d.entregues.size, op.total ?? 10_000);
      assert.equal(f.invalidas, 0);
      assert.equal(f.duplicadas, 0);
      console.log(`${nome}: ${r.tempoTotalMs} ms, ${r.reenvios} reenvios, ${f.duplicadas} duplicadas, até ${r.configuracao.maiorLimite}, erros ${JSON.stringify(r.erros)}`);
    } finally { s.fechar(); }
  });
}
