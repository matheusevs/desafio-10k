const path = require('node:path');
const raiz = path.join(__dirname, '..');

const apps = [{
  name: 'repassador',
  cwd: raiz,
  script: 'src/repassador.js',
  exec_mode: 'cluster',
  instances: 2,
  env: {
    OFICIAL: 'https://arquietura-aula.sonax.net.br',
    FALSO: 'http://192.168.0.170:5432', // porta já liberada entre as VMs; só durante os testes
    PORTA: 3000,
    CONEXOES: 2,
  },
}];

if (process.env.BALANCEADOR === '1') apps.push({
  name: 'nginx',
  cwd: __dirname,
  script: '/usr/sbin/nginx',
  args: `-p ${__dirname}/ -c nginx.conf -e tmp/erros.log`,
  interpreter: 'none',
});

module.exports = { apps };
