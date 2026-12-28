import { cenario } from './apoio.js';

cenario('limite de requisições (429)', { latencia: 5, variacao: 5, limiteRps: 3000 });
