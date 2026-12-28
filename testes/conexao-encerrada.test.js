import { cenario } from './apoio.js';

cenario('API fecha a conexão por excesso de cancelamentos', { latencia: 25, variacao: 10, erro500: 0.15, lentas: 0.3, lentaMax: 9500, gravaAntes: 0, fecharCancelados: 200 });
