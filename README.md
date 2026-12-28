# entrega-10k

Recebe 10.000 mensagens da API do desafio e devolve todas no menor tempo possível. Roda nas duas VMs, com Node.js, Nginx e PM2.

## Estrutura

`Programa principal (VM 1) → Nginx (VM 1) → repassadores (VM 1 e VM 2) → API do desafio`

| VM | Endereço | O que roda |
|---|---|---|
| VM 1 | 192.168.0.99 | Programa principal, Nginx e 2 repassadores |
| VM 2 | 192.168.0.170 | 2 repassadores |

O projeto fica em `~/entrega-10k`. A configuração do Nginx é `vm/nginx.conf`, instalada em `/etc/nginx/sites-available/entrega-10k`, na porta local 8080. Os repassadores usam a porta 3000 e só aceitam as duas VMs.

## Tratamento de falhas

| Situação | Ação |
|---|---|
| 429 | Diminui o ritmo, respeita `Retry-After` e reenvia |
| 502, 503, 504 ou tempo esgotado com frequência | Diminui o ritmo |
| Tempo esgotado, queda ou outros erros | Consulta `/desafios/pendentes` e reenvia só o que falta |
| Resposta muito mais lenta que o normal | Libera a vaga e confere depois se a mensagem chegou |
| API parada | Para de enviar e testa com um envio por vez |
| Fim da fila | Confere `/desafios/pendentes` e `/desafios/status` |

## Pastas

| Pasta | Conteúdo |
|---|---|
| `src` | Programa principal e repassador |
| `vm` | Configurações do Nginx e do PM2 |
| `servidor-falso` | API simulada, com atraso e falhas |
| `testes` | Testes e comparação de configurações |
| `resultados` | Medições de cada execução, sem o token |
