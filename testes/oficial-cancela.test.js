import { cenario } from './apoio.js';

cenario('como a API oficial, cancelando o que foi largado', { latencia: 25, variacao: 10, erro500: 0.15, maxAbertas: 245, lentas: 0.2, gravaAntes: 0, cancelaAborta: 1 });
