const path = require('node:path');

module.exports = {
  apps: [{
    name: 'repassador',
    cwd: path.join(__dirname, '..'),
    script: 'src/repassador.js',
    exec_mode: 'cluster',
    instances: 2,
    env: {
      OFICIAL: 'https://arquietura-aula.sonax.net.br',
      FALSO: 'http://192.168.0.170:5432', // usado só nos testes internos
      PORTA: 3000,
      CONEXOES: 2,
    },
  }],
};
