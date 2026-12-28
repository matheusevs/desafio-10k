import { cenario } from './apoio.js';

cenario('tudo junto', { latencia: 10, variacao: 30, erro500: 0.02, erro503: 0.02, perdidas: 0.005, erroDepois: 0.02, fecharApos: 700 });
