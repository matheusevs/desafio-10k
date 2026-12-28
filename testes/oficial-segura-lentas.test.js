import { cenario } from './apoio.js';

cenario('como a API oficial, com as lentas ocupando a API', { total: 4000, latencia: 25, variacao: 10, erro500: 0.15, maxAbertas: 245, lentas: 0.3, lentaMax: 9500, gravaAntes: 0, seguraLargadas: 1 });
