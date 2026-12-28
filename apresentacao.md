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

## 28/12/2026 às 17:00

Primeira execução oficial pelas duas VMs.

### Qual arquitetura você desenvolveu?

A mesma do registro anterior: o programa principal e o Nginx na VM 1, e dois processos de envio em cada VM. A VM 1 fez cerca de 56% dos envios e a VM 2, cerca de 44%.

### Quais decisões técnicas tomou e por quê?

As mesmas do registro anterior. A que mais ajudou foi consultar as mensagens pendentes antes de reenviar: mesmo com muitos erros, terminamos sem nenhuma mensagem duplicada.

### Que problemas encontrou durante a execução?

A API respondeu "Falha simulada" 1.737 vezes, cerca de 15% dos envios que ela processou. Isso faz parte do desafio.

Sempre que chegávamos perto de 250 envios ao mesmo tempo, a API começava a responder com erro 502.

A API também ficou sem responder em dois momentos. O primeiro durou cerca de 28 segundos e o segundo, cerca de 9 segundos. Juntos, eles tomaram perto de um terço do tempo total. É provável que o nosso volume de envios tenha contribuído para isso, mas não temos como confirmar.

### Como resolveu esses problemas?

As mensagens que falharam foram reenviadas depois da consulta dos pendentes. Foram 2.247 reenvios.

Quando os erros aumentavam, o programa diminuía o ritmo, testava com um envio por vez e voltava a acelerar. Isso funcionou para concluir a entrega, mas ele voltava a passar do limite da API várias vezes. Esse ponto ainda precisa melhorar.

### Qual foi o tempo total de execução?

121,715 segundos, medidos pela API. Foram entregues 10.000 de 10.000 mensagens, sem duplicadas e sem inválidas.

### Quantas mensagens por segundo sua aplicação entregou?

82,16 mensagens por segundo, em média.

### Como sua solução se comportaria com 10 milhões de mensagens?

No mesmo ritmo, levaria cerca de 34 horas. É só um cálculo, não um teste.

A versão atual não está preparada para esse volume. Seria preciso receber as mensagens em lotes, porque a lista inteira ocuparia memória demais, e gravar o progresso em disco, para continuar de onde parou em caso de queda. Colocar mais máquinas não resolveria sozinho, porque nesta execução o limite foi a API.

## 28/12/2026 às 17:11

Segunda execução oficial pelas duas VMs, depois de ajustar o controle de ritmo.

### Qual arquitetura você desenvolveu?

A mesma dos registros anteriores: o programa principal e o Nginx na VM 1, e dois processos de envio em cada VM. Desta vez, cada VM fez cerca de metade dos envios.

### Quais decisões técnicas tomou e por quê?

A infra não mudou. Mudamos a forma de enviar, com base no que vimos na execução das 17:00.

O programa não fica mais preso em respostas lentas. A maioria das respostas chega em cerca de 30 milissegundos, mas uma parte demora vários segundos. Quando isso acontece, ele libera a vaga, segue com outra mensagem e depois consulta se aquela foi entregue.

Diminuímos o máximo de 380 para 150 envios ao mesmo tempo, para não sobrecarregar a API.

O programa também passou a perceber mais cedo quando a API para, e só acelera se as entregas estiverem funcionando.

### Que problemas encontrou durante a execução?

A API respondeu "Falha simulada" 1.729 vezes, e 3.514 respostas demoraram mais do que o normal.

O controle de ritmo foi cauteloso demais. Ele parou de acelerar logo no começo, ficou em 40 envios ao mesmo tempo e depois caiu para 30, bem abaixo do máximo de 150. Com isso, a entrega foi mais lenta do que poderia ser.

Tivemos 12 mensagens duplicadas, porque algumas foram reenviadas antes de a API terminar de registrar o primeiro envio.

### Como resolveu esses problemas?

As falhas foram reenviadas depois da consulta dos pendentes. As respostas lentas não travaram mais a execução, e desta vez a API não parou de responder.

O ritmo cauteloso demais e as 12 duplicadas ainda precisam de ajuste.

### Qual foi o tempo total de execução?

77,140 segundos, medidos pela API. Foram entregues 10.000 de 10.000 mensagens, sem inválidas. Foi 37% mais rápido que a execução das 17:00.

### Quantas mensagens por segundo sua aplicação entregou?

129,63 mensagens por segundo, em média.

### Como sua solução se comportaria com 10 milhões de mensagens?

No mesmo ritmo, levaria cerca de 21 horas. É só um cálculo, não um teste.

Continuam valendo as mudanças do registro anterior: receber as mensagens em lotes e gravar o progresso em disco. A consulta dos pendentes também teria que ser em partes, porque hoje a API devolve a lista inteira de uma vez.

## 28/12/2026 às 17:44

Terceira execução oficial pelas duas VMs, depois de corrigir o controle de ritmo e uma trava encontrada nos testes internos.

### Qual arquitetura você desenvolveu?

A mesma dos registros anteriores: o programa principal e o Nginx na VM 1, e dois processos de envio em cada VM. Cada VM fez cerca de metade dos envios.

### Quais decisões técnicas tomou e por quê?

A infra não mudou. As mudanças foram na forma de enviar.

O programa agora acelera enquanto a API responde rápido e segura quando ela começa a ficar lenta. Antes, as respostas lentas confundiam essa conta e ele desistia de acelerar cedo demais.

A espera antes de reenviar uma mensagem sem resposta passou de 9 para 12 segundos, para evitar duplicadas.

Se a API recusar envios por excesso, o programa passa a contar também as mensagens lentas que ficaram para trás. Nesta execução isso não foi necessário.

### Que problemas encontrou durante a execução?

A API respondeu "Falha simulada" 1.789 vezes, e 3.327 respostas demoraram mais do que o normal.

Em 191 envios, a resposta não chegou, e não dava para saber na hora se a mensagem tinha sido entregue.

A fila ficou vazia em 14 segundos. Os outros 18 segundos foram para confirmar as mensagens sem resposta e reenviar as que faltavam.

Antes desta execução, os testes internos mostraram que o programa podia travar se a API parasse quando a fila já estivesse vazia.

### Como resolveu esses problemas?

As falhas foram reenviadas depois da consulta dos pendentes. As mensagens sem resposta só foram reenviadas depois da espera de 12 segundos, e só se continuassem pendentes. Por isso não houve nenhuma duplicada.

A trava foi corrigida antes da execução: com a fila vazia, o programa consulta os pendentes e segue sozinho.

### Qual foi o tempo total de execução?

32,215 segundos, medidos pela API. Foram entregues 10.000 de 10.000 mensagens, sem duplicadas e sem inválidas. Foi 58% mais rápido que a execução das 17:11.

### Quantas mensagens por segundo sua aplicação entregou?

310,41 mensagens por segundo, em média.

### Como sua solução se comportaria com 10 milhões de mensagens?

No mesmo ritmo, levaria cerca de 9 horas. É só um cálculo, não um teste.

Continuam valendo as mudanças dos registros anteriores: receber as mensagens em lotes, gravar o progresso em disco e consultar os pendentes em partes.
