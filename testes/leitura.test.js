import test from 'node:test';
import assert from 'node:assert/strict';
import { lerPendentes } from '../src/pendentes.js';
import { LeitorDeMensagens } from '../src/leitor.js';

test('leitor funciona com a resposta cortada em qualquer ponto', () => {
  const dados = { token: 'a"b', total: 3, mensagens: [{ id: 1, texto: 'x}' }, { id: 2, texto: '\\"{' }, { id: 3, texto: 'é]' }] };
  const json = JSON.stringify(dados);
  const lidas = [];
  let token;
  const l = new LeitorDeMensagens({ aoToken: (t) => { token = t; }, aoMensagem: (m) => lidas.push(m) });
  for (const c of json) l.receber(c);
  assert.equal(token, 'a"b');
  assert.deepEqual(lidas, dados.mensagens);
});

test('aceita os formatos prováveis de /pendentes', () => {
  assert.deepEqual(lerPendentes('[1,2]'), new Set(['1', '2']));
  assert.deepEqual(lerPendentes('{"total":1,"mensagens":[{"id":7}]}'), new Set(['7']));
  assert.deepEqual(lerPendentes('{"pendentes":0}'), new Set());
  assert.equal(lerPendentes('<html>'), null);
});
