import { cenario } from './apoio.js';

cenario('textos com acentos, aspas e chaves', { latencia: 2, total: 2000, gerarTexto: (i) => `ção "${i}" }{][ \\ \n 🚀 mensagens":[` });
