# Apresentação: desafio das 10.000 mensagens

## 28/12/2026 às 16:33

### Qual arquitetura você desenvolveu?

Usamos duas máquinas virtuais com Ubuntu 24.04, cada uma com 4 CPUs e 4 GB de memória.

A VM 1 (192.168.0.99) comanda a execução. Nela ficam o programa principal, o Nginx e dois processos de envio. A VM 2 (192.168.0.170) ajuda no envio, com mais dois processos iguais.

O programa principal cria o desafio e recebe as 10.000 mensagens. Cada mensagem passa pelo Nginx, que escolhe um processo de envio em uma das duas VMs. Esse processo entrega a mensagem para a API do desafio e devolve a resposta pelo mesmo caminho. No fim, o programa principal consulta as mensagens pendentes e reenvia somente o que faltar.

Não usamos banco de dados. As mensagens ficam na memória durante a execução, e a própria API informa o que ainda está pendente.

### Quais decisões técnicas tomou e por quê?

Usamos duas VMs para dividir o trabalho. Se a VM 2 cair, a VM 1 continua sozinha. Se a VM 1 cair, a execução para, porque o programa principal e o Nginx estão nela.

Colocamos o Nginx como balanceador. Ele manda cada mensagem para a VM com menos envios em andamento. Se não conseguir se conectar a uma VM em 1 segundo, tenta a outra. Quando uma VM falha, ela fica 10 segundos sem receber mensagens.

Usamos o PM2 com dois processos de envio em cada VM, quatro no total. Cada processo do Node usa praticamente uma CPU, então com dois aproveitamos melhor a máquina e ainda sobra CPU para o Nginx e o programa principal. Se um processo cair, o PM2 liga de novo. O Nginx e o PM2 também ligam sozinhos quando a VM reinicia.

O código foi feito pensando nessa estrutura. Por isso ele tem duas partes: o programa principal, que controla tudo e roda só na VM 1, e o processo de envio, que é igual nas duas VMs. Assim, dá para ter mais processos sem duas partes enviarem a mesma mensagem por conta própria.

Mantemos as conexões abertas o tempo todo, tanto entre o Nginx e os processos quanto entre os processos e a API. Cada processo mantém duas conexões com a API, e cada conexão leva vários envios ao mesmo tempo. Com isso, não perdemos tempo abrindo conexão depois que o cronômetro começa.

Deixamos o ritmo automático. O programa começa com 20 envios ao mesmo tempo e pode chegar a 380. Ele acelera enquanto isso traz ganho e diminui quando a API mostra sinais de sobrecarga.

Quando uma resposta se perde, o programa consulta as mensagens pendentes antes de reenviar. Fazemos isso para evitar mensagens duplicadas.

Na segurança, o Nginx só atende dentro da própria VM 1, e os processos de envio só aceitam pedidos das duas VMs.
