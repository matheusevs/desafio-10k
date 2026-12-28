// Compara configurações contra um servidor falso já iniciado. Uso: node testes/comparar.js URL CA "conexoes:inicial:maximo" ...
import { readFileSync } from 'node:fs';
import { entregar } from '../src/entrega.js';

const [base, ca, ...configs] = process.argv.slice(2);
const rodar = (c) => {
  const [conexoes, inicial, maximo] = c.split(':').map(Number);
  return entregar({ base, ca: readFileSync(ca), nome: 'comparacao', ip: '127.0.0.1', conexoes, inicial, maximo, log: () => {} });
};
await rodar(configs[0]); // aquecimento, descartado
const tempos = Object.fromEntries(configs.map((c) => [c, []]));
for (let i = 0; i < 5; i++) for (const c of configs) { // alternadas, para dividir o ruído
  const cpu = process.cpuUsage();
  const r = await rodar(c);
  const u = process.cpuUsage(cpu);
  if (!r.sucesso) throw new Error(r.erroFatal);
  tempos[c].push({ ms: r.tempoTotalMs, cpu: (u.user + u.system) / 1000, p50: r.latenciasMs.p50, dup: r.duplicadasNoServidor });
}
for (const [c, t] of Object.entries(tempos)) {
  t.sort((a, b) => a.ms - b.ms);
  console.log(`${c.padEnd(14)} mediana ${t[2].ms.toFixed(0)} ms (${t[0].ms.toFixed(0)}-${t[4].ms.toFixed(0)}), ${Math.round(1e7 / t[2].ms)} msg/s, CPU ${t[2].cpu.toFixed(0)} ms, p50 ${t[2].p50} ms, dup ${t[2].dup}`);
}
