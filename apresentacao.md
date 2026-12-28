# Apresentação: desafio das 10.000 mensagens

| Pergunta | Situação |
|---|---|
| 1. Arquitetura | Respondida |
| 2. Decisões técnicas | Respondida |
| 3. Problemas encontrados | Parcial, completar após a execução oficial |
| 4. Como foram resolvidos | Parcial, completar após a execução oficial |
| 5. Tempo total | Aguardando a execução oficial |
| 6. Mensagens por segundo | Aguardando a execução oficial |
| 7. 10 milhões de mensagens | Respondida, falta o cálculo com o tempo oficial |

## 1. Qual arquitetura você desenvolveu?

`Programa principal (VM 1) → Nginx (VM 1) → repassadores (VM 1 e VM 2) → API do desafio`

| Parte | Função |
|---|---|
| Programa principal | Cria o desafio, controla o ritmo e confere os pendentes |
| Nginx | Divide os envios entre as duas VMs |
| Repassadores (2 por VM, com PM2) | Enviam para a API por conexões já abertas |

## 2. Quais decisões técnicas tomou e por quê?

| Decisão | Motivo |
|---|---|
| Node.js | Lida bem com muitas requisições ao mesmo tempo |
| Nginx com duas VMs | Divide o trabalho e continua se a VM 2 cair |
| Conexões abertas antes do início | Esse tempo fica fora do cronômetro |
| Enviar enquanto a lista chega | Não espera o download terminar |
| Ritmo automático | Acelera enquanto há ganho e freia com sinais de sobrecarga |
| Consultar os pendentes antes de reenviar | Evita duplicadas quando a resposta se perde |
| Sem banco de dados | A API já guarda o progresso, e gravar acrescentaria tempo |

## 3 e 4. Que problemas encontrou e como resolveu?

| Problema | Solução |
|---|---|
| Excesso de envios gerou erros 502 na primeira tentativa, ainda no Windows | Começar com menos envios, parar na queda e retomar aos poucos |
| Respostas perdidas podiam gerar duplicadas | Consultar os pendentes e reenviar só o que falta |
| Erros isolados freavam demais o envio | Frear só quando os erros são frequentes |
| A criação falhava se a conexão estivesse reabrindo | Esperar a conexão voltar |

## 5. Qual foi o tempo total de execução?

Aguardando a execução oficial pelas VMs.

## 6. Quantas mensagens por segundo sua aplicação entregou?

Aguardando a execução oficial pelas VMs.

## 7. Como sua solução se comportaria com 10 milhões de mensagens?

A versão atual não está preparada para esse volume. O que mudaria:

| Mudança | Motivo |
|---|---|
| Receber as mensagens em lotes | A lista inteira ocuparia memória demais |
| Gravar o progresso em disco ou em uma fila | Continuar de onde parou após uma queda |
| Consultar os pendentes em páginas | Uma resposta única ficaria grande demais |
| Usar mais processos e máquinas | Só ajuda enquanto a API aguentar mais envios |
