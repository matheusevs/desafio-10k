import { cenario } from './apoio.js';

cenario('sobrecarga com 502', { latencia: 30, capacidade: 20, sobrecarga: 60, erro500: 0.16 });
