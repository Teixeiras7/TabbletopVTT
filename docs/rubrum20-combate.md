# Como funciona o combate do Rubrum20 (observado em Batalha avulsa, sem conta)

Referência só de lógica e de interface. O Rubrum20 é de Tormenta20; as regras, ações, custos e números aqui descritos são do T20 e NÃO valem para o Reinos de Ferro. Não copiar regras, textos ou arte.

## 1. Estrutura da tela
- Mapa em grade no centro (zoom na roda, arrastar para mover, WASD, tecla C = mapa inteiro).
- Faixa de iniciativa no topo: retrato de cada combatente com PV (ex.: 24/24). Aliados em azul, inimigos em vermelho. O marcador "↻ III" mostra onde começa a próxima rodada. Bandidos iguais aparecem agrupados com letras A, B.
- Ficha resumida à esquerda: Defesa, Deslocamento (em quadrados e metros), PV, PM, armas na mão/mochila, e "Neste turno" com o que ainda resta.
- Crônica (log) abaixo do mapa, com bandeja do último dado.
- Mão de cartas embaixo do mapa, com o botão "Passar a vez" (tecla E).
- Barra de status acima das cartas diz o que fazer agora ("Nenhuma ação escolhida. Clique numa casa para andar, num inimigo para ver até onde ele anda, ou escolha uma carta").

## 2. Contagem de ações (por turno)
- P = ação padrão (atacar, lançar, manobrar). M = ação de movimento (andar até o deslocamento). C = ação completa (gasta P e M juntas). R = reação (fora do turno, uma por rodada). L = ação livre (não gasta nada, ex.: Largar arma).
- A ficha mostra "Ação de movimento: andar 4 q (+1 q sobrando)", ou seja, o movimento restante é mostrado e pode ser dividido.
- Mover antes de atacar é normal: Valéria andou 2q e atacou; Tomé andou 3q e atacou. Isso gasta M e P, sem ação completa.
- Correr é ação completa: Iara (deslocamento 6q) correu 12q, ou seja, 2x o deslocamento. Gasta tudo e desabilita todas as cartas.
- Cada passar de vez sem usar ação pede confirmação extra (tecla E duas vezes).

## 3. Cartas
- Grupos: Ataques (armas + Investida, Golpe de misericórdia, Preparar ataque, Corrida), Magias, Manobras (maço), Perícias (maço), Itens.
- Cada carta tem um selo do tipo de ação (P, C, L...).
- Carta indisponível fica cinza com X e o motivo escrito no nome/dica: "A ação padrão deste turno já foi usada", "Ação completa: precisa da ação padrão e da de movimento", "Bandido não está indefeso".
- Atalhos: 1 a 9 escolhem o golpe, M mira, I investe, Esc desfaz a escolha, F abre a ficha completa, G abre a ficha do inimigo sob o cursor.
- Escolher uma carta de ataque mostra os alvos válidos com anel vermelho tracejado. Ao passar o cursor, aparece distância, alcance e a faixa de penalidade.
- (Ver seção 9 para o significado das faixas do mapa.)
- Painel extra para ataque: opção "Ataque Especial" com gasto opcional de 1 PM; para Investida, o botão "Atropelar livre".
- Há opção para a reação ser "perguntar / auto / nunca" (ex.: Escudo da Fé do clérigo).

## 4. Alcance e movimento
- Medido em quadrados (q), com equivalência em metros. Arma de alcance (arco) tem faixas de penalidade por distância.
- Investida: linha reta, até 2x o deslocamento, +2 no ataque e -2 na Defesa até o próximo turno. O jogo mostra um quadrado tracejado com o ponto de chegada.
- Clicar num inimigo mostra até onde ele anda (alcance de movimento), útil para decidir.
- Clicar numa casa vazia anda (e pode gastar a ação de movimento inteira se for longe).

## 5. Rolagem e crônica
- Formato: "Espada longa em Bandido: d20=7 -> 15 vs 13 -> acerto", seguido de "dano 6 (6 corte) -> Bandido com 0 PV" com os dados de dano e o bônus (d8=2 +4).
- Mudança de estado em linha própria: "Bandido: de pé -> morto". Morte com PV <= 0 (apareceu -2 PV).
- Inimigos dão resultado igual: "Arco curto em Iara: d20=4 -> 13 vs 17 -> erro".
- Movimento também entra no log: "move 1,9 -> 7,4 (12q)".
- Bandeja de dados mostra d20 grande, "16 +4 = 20 contra 13" e "Sucesso/Falha". Opção "Dados animados" liga/desliga.

## 6. Turnos, IA e menu
- Iniciativa mostrada em ordem; rodadas numeradas (Rodada I, II).
- Inimigos jogam sozinhos (mover e atacar). Há opção "IA joga o grupo" para os heróis também.
- Velocidade de animação 1x, 2x, 4x, pular.
- Menu de pausa: Mesa, Opções, Atalhos, Recomeçar, Sair. Há "semente" da batalha (reprodutível).

## 6b. Escopo escolhido pelo usuário para o VTT
Só: tabuleiro que mostra o alcance de movimento antes de escolher ação (máximo gastando todas) e o alcance da ação depois de escolhida, cartões de ação embaixo (sem abrir a ficha), contador de ações do Reinos de Ferro com reservas restritas (ex.: Recarga Rápida, ação extra só para recarregar) e extensível por habilidades, amplificação de dado, e magias de buff que escolhem aliado/si mesmo. Iniciativa já existe no VTT. O resto do Rubrum não entra.

## 7. O que levar para o VTT (ligado ao plano)
1. Contador P/M/C/R sempre visível na ficha do turno, com sobra de movimento.
2. Mão de cartas inferior com selo de ação e estado desabilitado com motivo.
3. Dica de alcance ao passar o cursor (distância, alcance, faixa de penalidade).
4. Alvos válidos destacados ao escolher a carta.
5. Fluxo mover + atacar sem exigir ação completa; Investida/Corrida como ações completas separadas.
6. Crônica no formato rolagem -> resultado -> dano -> mudança de estado (no VTT: só rolagens e dinheiro vão ao chat, PV não).
7. Fora do combate, as mesmas cartas funcionam manualmente na ficha (sem iniciativa, sem contagem), como o usuário decidiu.

## 8. Alcance e cartas (complemento, turno da Lia)
- Cada carta de ataque calcula sozinha se há alvo possível e, se não há, explica: "Investida: nenhum inimigo em linha reta até 2x o deslocamento", "Mirar (ação de movimento): Gnoll além do dobro do alcance", "Golpe de misericórdia: alvo não está indefeso".
- Corpo a corpo e à distância aparecem como cartas separadas (Adaga / Arremessar adaga). Mirar é uma ação de movimento que prepara o tiro.
- Magia: o maço abre com cartas mostrando custo (1 PM) e tipo de ação (P). Ao escolher a magia, surge um painel com custo, PM atual, limite por uso, extras opcionais (+1d6 de dano por +1 PM, "em chamas" por +1 PM) e o aviso "Escolha o alvo ou a área no mapa. Esc cancela."
- A reação (Armadura Arcana, Escudo da Fé) tem configuração perguntar / auto / nunca.
- Limite da minha ferramenta: não consegui clicar em tokens no mapa, então o ciclo completo mover + escolher carta + clicar no alvo foi descrito pelo log e pelo que o usuário jogou, não por mim.

## 9. Correção: o que as faixas do mapa mostram (explicado pelo usuário)
- Ao escolher uma carta, o mapa pinta o alcance de MOVIMENTO do personagem, não penalidade de arma.
- Cinza liso: casas que ele alcança gastando só a ação de movimento (deslocamento, ex.: 6q).
- Hachurado: casas que ele alcança gastando as duas ações, movimento e padrão (até 2x o deslocamento). Chegar lá consome a ação padrão, então não sobra ataque.
- Bege liso: fora do alcance neste turno.
- Alvo só fica destacado (anel vermelho tracejado) se estiver ao alcance da arma/golpe; senão a mensagem manda andar primeiro, e a distância aparece ao passar o cursor.
- Ideia para o VTT: pintar no grid o alcance de movimento em duas camadas (1 ação / 2 ações) e deixar claro o custo em ações de cada casa.

## 10. Testes feitos por mim (turno da Lia, Rodada II)
- Mover: dica ao passar o cursor numa casa = "Andar 5 q (7,5 m)". Clique anda e o log diz "move 0,4 -> 4,4 (5q)". A ficha passou a mostrar a ação de movimento riscada ("andar 6 q, +1 q sobrando") e a ação padrão continuou livre. Mover nao pede confirmacao.
- Dica de ataque sobre inimigo (Arremessar adaga no Gnoll): barra de 1 a 20 com faixas falha/erra/acerta/crítico, "precisa tirar 20+ no d20 (5%)", dano 1d4 e crítico 2d4 (19-20), "chance de derrubar 0%", e "Por quê": d20 -2 (des +3, além do alcance -5) contra Defesa 20 (Defesa 15 + cobertura leve de Barril +5). Distância 11q (16,5 m), alcance 6q, até 12q com -5. Ou seja: além do alcance não bloqueia, penaliza (-5) até 2x o alcance. Cobertura do terreno entra na Defesa.
- Magia Seta Infalível de Talude (1 PM, ação padrão): painel com projéteis "0/2 - clique nos alvos", opções "três setas +2 PM" e outras travadas por círculo. Dica do alvo: "~7.0 de dano, sem teste". Cada clique no alvo atribui um projétil; o PM é gasto (11 -> 10).
- Log da magia: "Seta Infalível de Talude (1 PM) -> Gnoll saqueador", depois uma linha de dano por projétil: "dano 2 (2 essencia) -> Gnoll saqueador com 13 PV" e "dano 3 (3 essencia) -> ... com 10 PV" (d4+1 cada). O turno da Lia acabou sozinho ao gastar a ação padrão (passou para a vez do Gnoll).
- Magia sem teste de acerto nao rola d20; so rola dano.

## 11. Fim do combate (jogado até o final)
- Turno dos inimigos é automático e rápido: o Gnoll correu 6q até a Iara e usou Lança + Mordida no mesmo turno (dois ataques), 9 e 5 de dano (Iara 19 -> 5 PV). Aviso na barra: "Os inimigos agem. Suas cartas voltam no próximo turno."
- Iara, com a dica de ataque aberta no Gnoll (a 2q): arco longo, 35% de acerto, "alvo em corpo a corpo -5" (atirar com inimigo colado penaliza), alcance 20q (até 40q com -5), 20% de derrubar. Rolou 19 -> acerto, dano 12 (d8+5), Gnoll com -2 PV.
- Log encerra com "Gnoll saqueador: de pé -> morto" e "Vitória na rodada 3". Entra o aviso "O combate terminou." e as cartas somem.
- Tela de Vitória: "3 rodadas, ninguém morreu", lista do grupo com PV final (Valéria 24/24, Iara 5/19, Lia 10/10, Tomé 23/23) e botões "Repetir seed" e "Nova batalha".
- Morte: PV <= 0 vira "de pé -> morto" e o token sai do mapa (X no chão).
- Ficha de cada combatente (clicar na iniciativa ou G) mostra PV, Defesa, deslocamento e ataques do inimigo.

## Não observado
- Derrota do grupo e estados como caído/inconsciente.
- Manobras e perícias em detalhe (maços fechados).
