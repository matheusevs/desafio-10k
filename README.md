# entrega-10k

Recebe 10.000 mensagens da API do desafio e devolve todas no menor tempo possível. Roda nas duas VMs, com Node.js, Nginx e PM2.

## Estrutura

`Programa principal (VM 1) → Nginx (VM 1) → repassadores (VM 1 e VM 2) → API do desafio`

| VM | Endereço | O que roda |
|---|---|---|
| VM 1 | 192.168.0.99 | Programa principal, Nginx e 2 repassadores |
| VM 2 | 192.168.0.170 | 2 repassadores |

O projeto fica em `~/entrega-10k`. O Nginx usa `vm/nginx.conf`, na porta local 8080. Os repassadores usam a porta 3000 e só aceitam as duas VMs.

## Comandos nas VMs

| Objetivo | VM | Comando |
|---|---|---|
| Iniciar | 2 | `./vm/projeto.sh iniciar-vm2` |
| Iniciar | 1 | `./vm/projeto.sh iniciar-vm1` |
| Atualizar o código (depois, iniciar de novo) | 1 e 2 | `git pull` |
| Ver o estado | 1 e 2 | `./vm/projeto.sh estado` |
| Parar | 1 e 2 | `./vm/projeto.sh parar` |
| Ligar o servidor falso | 2 | `./vm/projeto.sh falso --latencia 20 --variacao 10` |
| Executar no servidor falso | 1 | `./vm/executar.sh teste` |
| Execução oficial | 1 | `./vm/executar.sh oficial NOME` |

Depois de reiniciar uma VM, é preciso iniciar o projeto de novo. Cada execução oficial cria uma participação pública e inicia o cronômetro. Os testes automáticos rodam com `npm test`.

## Opções

| Opção | Padrão | Função |
|---|---|---|
| `--conexoes` | 8 (4 nas VMs) | Conexões abertas antes do desafio |
| `--inicial` | 20 | Envios simultâneos no começo |
| `--maximo` | 760 (380 nas VMs) | Limite de envios simultâneos |
| `--tempo-limite` | 10000 | Espera máxima por resposta, em ms |

## Tratamento de falhas

| Situação | Ação |
|---|---|
| 429 | Diminui o ritmo, respeita `Retry-After` e reenvia |
| 502, 503, 504 ou tempo esgotado com frequência | Diminui o ritmo |
| Tempo esgotado, queda ou outros erros | Consulta `/desafios/pendentes` e reenvia só o que falta |
| Fim da fila | Confere `/desafios/pendentes` e `/desafios/status` |

## Pastas

| Pasta | Conteúdo |
|---|---|
| `src` | Programa principal e repassador |
| `vm` | Nginx, PM2 e comandos das VMs |
| `servidor-falso` | API simulada, com atraso e falhas |
| `testes` | Testes e comparação de configurações |
| `resultados` | Medições de cada execução, sem o token |
