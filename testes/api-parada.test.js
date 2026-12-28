import { cenario } from './apoio.js';

cenario('API para de responder por 8 segundos', { latencia: 25, variacao: 10, erro500: 0.15, maxAbertas: 245, lentas: 0.2, apagaoEm: 2000, apagaoMs: 8000 });
