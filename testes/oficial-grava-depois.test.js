import { cenario } from './apoio.js';

cenario('como a API oficial, gravando depois de atrasar', { latencia: 25, variacao: 10, erro500: 0.15, maxAbertas: 245, lentas: 0.3, lentaMax: 9500, gravaAntes: 0 });
