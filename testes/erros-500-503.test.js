import { cenario } from './apoio.js';

cenario('erros 500 e 503', { latencia: 5, variacao: 10, erro500: 0.03, erro503: 0.02 });
