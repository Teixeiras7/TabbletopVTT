# Plano — extensão do combate

Aprovado pelo usuário em 2026-12-05. **Situação (2026-12-15):** fatias 1a e 1b prontas; fatia 1c (equipamento, §2.11) em andamento (1b inclui iniciativa por criatura e emboscada); auditoria e correções antes da fatia 2 feitas (commits b6a83b9 a 0044, `docs/progresso.md`); a fatia 2 não começou. Regra geral: **o que o livro diz prevalece**; quando o livro não escreve, a decisão é do Mestre (usuário) e fica marcada como **regra da casa**; leitura duvidosa fica como **leitura literal, a confirmar**, sem travar o trabalho.

O Rubrum20 (`docs/rubrum20-combate.md`) é só referência de interface e de fluxo. Nenhuma regra, número ou nome do Tormenta20 entra.

---

## 1. Como funciona hoje

- **Combate**: estado em `combates.estado` (`{round, turn, order, surprise?}`), só do servidor (sem GRANT, fora do Realtime). Regras puras em `src/lib/engine/combat.ts`: iniciativa (2d6 + Iniciativa; empate rola de novo só para a ordem entre os empatados, p. 197; Nyss +1 no teste, p. 110), `currentEntry`/`isTurnOf` (a única conta de "de quem é a vez"), `nextTurn` (grava só round/turn/order/surprise), `combatFor` (visão do jogador sem criaturas ocultas). Servidor em `src/lib/mesas/combat.ts`: passar a vez e zerar as ações de quem começa num comando SQL só, gravado só se o combate ainda for o lido.
- **Nome na iniciativa**: a `order` não guarda nome. O `sceneView` lê o nome atual pelo id (personagem: `personagens.nome`; criatura: nome do catálogo + " #" + número) e só então aplica o filtro do jogador. O cartão de iniciativa do chat guarda o nome da hora da rolagem.
- **Tokens** (`src/lib/mesas/tokens.ts`): personagem **ou** criatura (instância), `placeToken`/`removeToken` únicos (`TokenRef`), que devolvem o motivo da recusa. Confere dono/Mestre, mesma mesa e casa dentro do tabuleiro; não confere VEL, vez nem casa ocupada (fatia 2). **Em combate** só o Mestre põe ou tira token; o jogador só move o que já está no mapa (A8, provisório até a fatia 2).
- **Ações gastas** (decisão do estado do turno, 2026-12-14): ficam em `personagens.estado.actionsUsed` e `criaturas_instancias.estado.actionsUsed`, zeradas pelo servidor no mesmo comando que passa a vez. Não foram para `combates.estado`: a ficha e os cartões leem do personagem, e a trava fica no servidor. Em combate o jogador só acrescenta gasto; devolver uma ação gasta é com o Mestre. A fatia 4 (cartões de ação) passa a gastar pelo servidor, na ação escolhida.
- **Segredo**: criatura oculta sai no próprio SELECT do `sceneView`; `tokens` e `combates` sem GRANT e fora do Realtime; só `cenas` (versão) e `mensagens` na publicação.
- **Mapa** (`src/app/mesas/[id]/`): `table-canvas.tsx` (tokens, arrasto, menu), `use-measure.tsx` (Medir: reta, cone, raio, muro e cilindro, privado), `token-node.tsx` (desenho do token), `combat-tracker.tsx` (lista de turnos).
- **Catálogo**: `actions.json` com 15 ações (`cost` quick/attack/full, `freeWith`, `altCost`); armas sem estatística (só em `docs/regras/06`); habilidades só texto; Bestiário com 17 criaturas (1b).
- **Bug conhecido**: `castSpell` gasta sempre rápida normal (não usa a extra do Conjurador Rápido) e não confere se o personagem correu (fatia 5).
- **Aba Mestre** (`mestre-panel.tsx`): XP, Bestiário, iniciar combate (normal/emboscada). O Mestre já edita ficha e token de qualquer jogador (`canManage`).

## 2. Decisões

### 2.1 Mapa, medida e visão
- 1 casa = 1″ (1″ = 2 m, p. 196). Toda base ocupa 1 casa.
- **Movimento** (p. 199, lido em 2026-12-14): "meça a distância entre a frente da sua base no início do movimento até a frente da base no final dele". É o deslocamento de um mesmo ponto da base, que numa linha reta é igual ao deslocamento do centro: a Reta do Medir (centro a centro) serve para o movimento. Girar no lugar não custa movimento, mas conta como ter se movido; o personagem só anda na direção da face. Não passa sobre a base de outro; atravessa aliado só terminando além da base dele.
- **Alcance e distância entre personagens**: euclidiana **de borda a borda** = distância entre centros − 1 (o livro mede com régua, p. 196). Corpo-a-corpo 0,5″ alcança as 8 vizinhas (diagonal ≈ 0,41″); arma de Alcance (2″) alcança casas com centro a até 3.
- Visão: arco frontal de 180° (p. 196) + paredes do Mestre. **Personagens e criaturas não bloqueiam a visão**; só paredes. Sem alcance máximo. Visão por jogador, não compartilhada; aliados sempre visíveis; Mestre vê tudo.
- Não se ataca quem não se vê. "Cego" não existe nos caps. 4–6 e 9 (só como dano de gigante-a-vapor, cap. 8): fica registrado no catálogo de condições, sem efeito.
- Paredes só o Mestre vê; o jogador vê só o resultado.
- Girar é livre e não custa movimento, mas **conta como ter se movido** (p. 199): cancela o Mirar; a tela avisa antes de confirmar o giro quando houver Mirar ativo.
- Fora de combate: tudo livre e manual (mover, girar, conjurar gastando foco/fadiga). Em combate: mover, girar e agir só na vez do personagem ou pelo Mestre.

### 2.2 Criaturas
- Criatura começa **oculta** até o Mestre revelar.
- Vez de criatura que o jogador não vê: ela **não aparece** na lista do jogador e nada fica destacado; o Mestre joga sem nada aparecer.
- Casa ocupada por criatura oculta (destino ou caminho): recusa com **"Não é possível ir para lá."**, sem revelar.
- Iniciativa: **uma por criatura** (1ª versão). Rolagens de criatura não vão para o chat.

### 2.3 Ataque e defesa
- Alcance de arma: até o efetivo normal; entre efetivo e extremo **–5**; além do extremo, erro automático (p. 254). Arremesso não tem extremo.
- **Alvo engajado** (p. 206; resumo p. 207-209): ataque à distância ou mágico contra alvo em combate corpo-a-corpo sofre **–4**. Não vale: para rajada (p. 208); para ataque mágico de quem está engajado com o próprio alvo (p. 209). Se errar e o alvo estava no alcance, rola de novo, na hora, contra outro personagem daquele corpo-a-corpo (os engajados com o alvo e os engajados com estes, aliados incluídos; exceto quem não pode ser alvo ou com LdV totalmente bloqueada por terreno; interpostos ignorados; sorteio entre os possíveis, sem o original); errar o novo alvo erra de vez. Fora do alcance: erra e não acerta outro. ADE que erra alvo engajado é desviado. **É isso que o usuário chamava de "cobertura por personagem".**
- **Personagem no caminho não dá bônus de DEF** (livro): cobertura vem só de terreno (p. 202).
- **Cobertura** (p. 202): ação rápida "Encontrar cobertura" a até 1″ do terreno; vale 1 rodada contra ataques vindos do outro lado do terreno; renovar a cada turno; não vale contra rajada. Ocultação: +2 DEF vs à distância/mágico. Cobertura sólida: +4 DEF vs à distância/mágico e +2 vs corpo-a-corpo se o terreno estiver entre os dois. O Mestre define, ao desenhar a parede, se ela dá ocultação ou cobertura sólida.
- **Não acumulam** (p. 202): cobertura, ocultação e deitar — vale o melhor. **Elevação** (+2 DEF, p. 207) soma.
- DEF = base + max(cobertura, ocultação, deitar) + elevação.
- **Regra da casa**: derrubado ou imóvel = DEF base 5 (p. 215), e os bônus acima somam por cima.
- POD "—" na tabela mas com valor no texto: vale o do texto.
- Reação fora do turno: pergunta ao dono do personagem; o Mestre pode decidir por ele.

### 2.4 Áreas (livro)
- **ADE** (p. 207): círculo de diâmetro ADE centrado no centro da base do alvo; atinge quem tem parte da base dentro do modelo; só encostar na borda não conta (decisão de 2026-12-10, `docs/regras-rajada-livro.md`). No grid: atinge a casa cujo centro esteja a MENOS de ADE/2 + 0,5 do centro do impacto. Dano direto `2d6+POD`, explosão `2d6+½POD`; ataque mágico de ADE `2d6+ARC`. Detalhes (pp. 207-208, lidos em 2026-12-14):
  - cada dano é rolado e ampliado em separado; o efeito crítico só vale no acerto direto, mas aí todos sob o modelo sofrem o efeito crítico;
  - deitado ganha **+4 ARM contra dano de explosão**;
  - ADE mirada no chão é desviada automaticamente;
  - alvo fora do ALC: erra sozinho, e o desvio parte do ponto na linha até o alvo, a ALC polegadas da origem (máximo de desvio: metade do ALC);
  - alvo no alcance que erra: desvio a partir do centro do alvo (máximo: metade da distância da origem até o alvo, valor exato, sem arredondar);
  - desvio: 1d6 direção pelo modelo (1 = passa do alvo, 4 = cai antes) e 1d6″ de distância;
  - ADE desviada nunca dá acerto direto e não é bloqueada por terreno nem por personagem;
  - ADE que erra alvo engajado é desviada (não segue a regra do novo alvo); o ponto de impacto é a origem do dano da explosão.
- **Rajada** (p. 207-208, modelo na p. 342): trapézio estreito, com a ponta tocando a borda da base do ponto de origem e centrado sobre um alvo possível; comprimentos 6/8/10″. Medidas usadas: **ponta de 0,4″ e largura de 0,4″ + 0,14″ por polegada de distância da ponta** (conferidas pelo usuário no PDF). Atinge quem tem parte da base dentro do modelo (encostar não conta); ataque e dano separados por personagem, cada um ampliável; ignora ocultação, cobertura, furtividade e interpostos; sem o –4 contra engajado, e erro contra engajado é erro; terreno que bloqueia LdV bloqueia a rajada; cada atingido sofre acerto direto. Na p. 342 a escala da figura não permite medir centésimos: as medidas ficam como constantes do engine, fáceis de ajustar.

### 2.5 Emboscada (livro, p. 197) — feita na 1b, parte 5
- "Iniciar combate" (aba Mestre) tem ao lado a escolha **Normal / Emboscada dos jogadores / Emboscada das criaturas**.
- Rodada surpresa: só o lado emboscador rola iniciativa e age, em ordem; seus ataques ganham **+2 de ataque pelas costas** (p. 204). Hoje a lista de turnos mostra "Rodada surpresa · +2 nos ataques (pelas costas)"; o +2 automático entra com os ataques (fatia 4).
- A cada movimento ou ação o Mestre decide se foram detectados (botão **"Detectados"** na lista de turnos): a **iniciativa é rolada de novo para todos** no mapa, os emboscadores também, e a batalha começa na rodada 1. A ação em curso termina à mão (investida/atropelar/lançar em curso pode terminar); ações adiadas se perdem (adiar ainda não existe).
- **Sem detecção, outra rodada surpresa começa** (livro: "Se uma rodada surpresa terminar sem a descoberta dos personagens, uma nova surpresa rodada começa"). O plano anterior dizia que a batalha começaria sozinha no fim da primeira; o livro prevalece.
- Quem chega ao mapa durante a surpresa só entra se for do lado emboscador; o outro lado entra no "Detectados".
- **Emboscada das criaturas:** o jogador não recebe o combate (nem criatura revelada, nem rodada) até "Detectados"; nada vai ao chat. Emboscada dos jogadores: os cartões de iniciativa dos personagens vão ao chat como sempre.
- Estado: `combates.estado.surprise = { side: "personagens" | "criaturas" }`; sai no "Detectados".
- A habilidade Emboscada (ataque e dano ampliados na 1ª rodada contra inimigos ainda não ativados) entra na fatia 5.

### 2.6 Leituras literais (a confirmar no livro, sem travar)
| Tema | Decisão | Página |
|---|---|---|
| Limite do alcance | Ataques/habilidades: "dentro da distância" = borda mais próxima dentro (≤). Magia: distância **menor que** o ALC (<) | 196; 228 |
| Investida | É movimento; não gasta a ação de ataque; o 1º ataque depois é contra o alvo; nada impede 2 rápidas depois | 199-200 |
| Recarga Rápida | Vale para "recarregar arma à distância": inclui recarregar cilindro; não inclui substituir disco/pente | 254 |
| Mirar | Proíbe ação rápida no turno, logo proíbe conjurar (literal) | 207 |
| Corrida | A única ação rápida pode vir antes ou depois de correr | 201 |
| Granada sem bandoleira | Pegar (R) + pino (R) + arremessar (A) não cabe num turno (literal) | 201, 260 |
| Fogo / corrosão | Fogo = jogada de dano POD 12 contra ARM; corrosão = 1d3 direto, sem ARM; término em combate: 1d6, 1–2 termina, na Manutenção | 211, 214 |
| Aura de Proteção | Catálogo de magias: CST 2, CJR/CTR. Na criatura Humano Arcanista: CST 3, PROP/CTRL, como no bestiário | 232; 333 |
| Tiro Duplo | Exige abrir mão do movimento, não exige ação de ataque; não combina com Mirar | 164 |
| Rearme Rápido | Só a ação "rearmar" da arma escolhida | 153-164 |
| Saque Rápido | 1º turno **do personagem** no combate; "arma" não inclui granada | 164 |
| Escapar do agarrão | 1ª tentativa custa a ação de ataque; ataques adicionais dão novas tentativas | 206 |
| Habilidoso | Ataque extra de qualquer tipo | 113 |
| Pistola quadrangular | Obedece "um ataque só concede um adicional" | 201, 263 |
| Levantar sem movimento | Proíbe ataques que envolvam movimento (lançar, investir) | 202 |
| Magias mantidas | 1 ofensiva + 1 não ofensiva por conjurador | 229 |
| Efígie Flamejante | Vale o alcance da tabela (CJR) | 233 |
| Ataque em Sequência: Sangrar | É ataque adicional | 155 |

### 2.7 Regras da casa
- **Toda base tem 1″ (1 casa)**, de personagem ou criatura (decisão do usuário em 2026-12-10). O livro usa 30 mm (~1,18″) para base pequena (humanos, anões, gobbers, iosanos, nyss) e 40 mm para média (ogrun, trolloides, gigantes leves), pp. 196-197 (e o exemplo da p. 199); a diferença fica como regra da casa para caber no grid.
- DEF base 5 (derrubado/imóvel) recebe cobertura/ocultação/deitar (o melhor) e elevação por cima.
- Espiral das 4 criaturas dividida entre os ramos (ver §6): hipótese até conferir no livro.

### 2.8 Criaturas agem como personagens do Mestre (aprovado em 2026-12-06)
A criatura usa o mesmo fluxo da ficha de personagem.
- **Ações:** gasto em `criaturas_instancias.estado.actionsUsed`, zerado no início da vez dela, no mesmo comando SQL que passa a vez (feito na 1b, parte 4). **Fatia 4:** cartões de ação na vez da criatura (as mesmas 2 ações), rolagem de perícias, ataques com as armas da ficha (alcance, dano contra a ARM, "×2"). **A confirmar (p. 328) antes da fatia 4:** se o ataque é 2d6 + ACO/ADI + perícia ou só a perícia do bloco (que já inclui o atributo). **Fatia 5:** magias e habilidades ativas.
- **As 26 habilidades das criaturas, por fatia:**

| Fatia | Habilidades |
|---|---|
| 4, efeito estruturado | Gangue, Movido a Dor, Arrematador, Precisão Anatômica, Durão (o servidor rola o 1d6 ao incapacitar), Preparar Defesa (só a parte da investida), Morto-vivo (marca de "não vivo"; "nunca foge" fica como texto) |
| 5 | Interferência Arcana, Granadeiro (ação rápida reservada), Pontos de Façanha da criatura |
| 6 | Golpe de Retaliação, Esquivo e Escapar (reações), Bandoleira de Granada e Fogo no Buraco (sacar granada), Destemido (quando houver medo), Armadura de Couro do Alquimista (+3 ARM depende do tipo de dano) |
| Só texto | Saqueador e Mestre do Saque (arma sorteada), Sensível à Luz e Visão Noturna (luz), Entrincheirar-se (pá e trincheira), Soar o Alarme (o Mestre adiciona o guarda à mão), Consumo Arcano, Pulso de Blecaute e Plano de Batalha: Suíno Selvagem (alcance de comando) |

- **Chat da criatura (fatia 4):**
  - criatura revelada: cartão para todos, como o de personagem, **sem o id da instância**;
  - criatura oculta: **cartão privado**, só o Mestre vê. Migration da fatia 4: coluna `mensagens.so_mestre` e a policy de leitura passa a exigir `not so_mestre or é o Mestre` (o Realtime de `postgres_changes` respeita a RLS);
  - **alvo atingido por criatura oculta: nenhum cartão**; só o dano na própria ficha, sem atacante (decisão do usuário).
- **Testes de vazamento (fatia 4):** o jogador não lê o cartão privado (REST e `authenticated` no banco); o cartão público de criatura revelada não traz o id da instância; o dano de criatura oculta não deixa nada visível ao jogador além da própria ficha.
- **Iniciativa (feito, 1b parte 4):** uma por criatura, bônus = INIC do bloco; não vai ao chat; o jogador recebe a ordem sem as ocultas (nem id, nem nome, nem total) e, na vez de uma oculta, ninguém aparece como o da vez. Só o Mestre encerra o turno de criatura e corrige um total (clicando nele; a ordem é refeita e a vez continua com quem a tinha).

### 2.9 Bônus passivos e condicionais (personagens e criaturas; aprovado em 2026-12-06)
- **Efeito estruturado:** habilidades e benefícios ganham um campo opcional `effects` no JSON do catálogo (união discriminada no zod); o texto continua. Sem migration (é catálogo). Exemplos:

```json
{ "type": "modifier", "rolls": ["attack","damage"], "attack": "melee", "value": 1,
  "when": [{ "targetInMeleeOfAlly": {} }], "upgrade": { "allyHas": "gangue", "value": 2 } }
{ "type": "modifier", "rolls": ["damage"], "dice": 1, "when": [{ "targetDamaged": true }] }
{ "type": "ignorePenalty", "penalty": "engaged", "weapons": ["pistola","carabina"] }
{ "type": "damageFloor", "dice": "1d3", "attack": "melee", "when": [{ "targetLiving": true }] }
```

- Na hora do ataque o servidor monta o contexto (posições de todos os tokens, ocultos incluídos, só no servidor; estado; vez). A função pura `passiveModifiers(ctx)` em `engine/effects.ts` devolve a lista {nome, fonte, valor}.
- Vocabulário de condições só com o que alguma regra real usa: aliado no alcance do alvo, BAB com aliado, aliado a até X″, já sofreu dano, alvo sofreu dano, alvo vivo, alvo conjurador, alvo em cobertura, 1ª rodada com alvo não ativado, marca da arma, lista da magia. Distância pela geometria da fatia 2 (borda a borda; corpo-a-corpo 0,5″, ou 2″ com Alcance).
- **Aliado oculto (ex.: Gangue):** o livro conta o aliado. O **cartão público mostra só o total, sem o motivo**; o cartão privado do Mestre mostra o detalhe ("Gangue +1"). Teste de vazamento: o cartão de uma criatura revelada com aliado oculto não leva nome, id nem o motivo do bônus.
- **Lista e fatia:**

| Efeito | Condição | Fatia |
|---|---|---|
| Gangue (personagem e criatura) | alvo no alcance corpo-a-corpo de aliado; +2 se o aliado tem Gangue | 4 |
| Movido a Dor | a criatura tem dano marcado | 4 |
| Arrematador | alvo já sofreu dano: +1 dado no dano | 4 |
| Precisão Anatômica | corpo-a-corpo em alvo vivo, dano não passa a ARM: 1d3 | 4 |
| Sanguinário | alvo vivo: +2 no dano | 4 |
| Assassino de Magos | alvo conjura magias: +1 dado no dano | 4 |
| Linha Defensiva | BAB com aliado: +1 ARM; +2 se o aliado tem Linha Defensiva | 4 |
| Atirador / Tiro Próximo | sem o −4 por estar engajado, com aquelas armas | 4 |
| Virtuoso | arma da perícia escolhida, sem ADE: +1 dado no ataque e no dano | 4 |
| Atenção Sobrenatural | inimigos não ganham o bônus pelas costas | 4 |
| Camuflagem / Exímio Atirador | alvo em cobertura ou ocultação | 4, com "Encontrar cobertura" |
| Preparar Defesa / Preparação Rápida | inimigo no arco frontal: −2 na investida | 4 (lançar e impacto na 6) |
| Detonador | ataque elétrico à distância: +2 (marca "elétrico" na arma) | 4 |
| Saque Rápido | +2 na iniciativa | 4 (decisão do usuário: não entrou na 1b) |
| Coro | aliado da mesma fé com Coro a até 1″: +1 cumulativo no ataque mágico | 5 |
| Defesas Arcanas / Maestria Elemental / Conjurador de Combate | ataque mágico | 5 |
| Emboscada (habilidade) | 1ª rodada, alvo ainda não ativado: ataque e dano ampliados | 5 |
| Ágil, Gênio, Superpercepção, Acrobático (+3 Saltar) | sem condição | já existem; conferir |
| Sólido como Rocha, Protegido, Cauteloso | dependem de derrubado e explosão | 6 |
| Fúria Justa | reação | 6 |
| Conselheiro, Superconsciência, Coordenação em Campo de Batalha, Sentinela de Ferro, Lutador Noturno, Caçador de Feras | alcance de comando, gigantes-a-vapor, furtividade ou "fera nativa" não existem no sistema | só texto |
| Armadura de Couro do Alquimista | tipo de dano | 6 |

- **Testes (unidade, na função pura):** Gangue com aliado exatamente na borda (conta), 0,1″ além (não conta), aliado com Alcance a 2″, +2 só se o aliado também tem Gangue; BAB na borda; aliado incapacitado; aliado oculto e revelado dão o mesmo bônus; alvo morto-vivo sem Sanguinário nem Precisão Anatômica; Movido a Dor com 0 e 1 de dano.
- **Mostrar os efeitos (fatia 4):**
  - cada habilidade/benefício com efeito estruturado mostra um selo: **"automática"**, **"condicional (depende do mapa)"** ou **"só texto"**;
  - os cartões de rolagem listam os bônus aplicados pelo nome ("Gangue +1"), respeitando a regra do aliado oculto acima;
  - a aba Combate mostra os bônus ativos durante a vez do personagem.

### 2.10 Interface do combate e pedidos registrados (2026-12-14)
1. **Cartões de ação na tela do grid, embaixo do mapa**, no estilo do Rubrum20 (`docs/rubrum20-combate.md`, referência só de interface). Em combate, eles são o principal. As regras são só do Reinos de Ferro: alcance medido no tabuleiro, contador de ações extensível (habilidades que dão ação extra de um tipo específico, `CLAUDE.md` §15), amplificação de dado, buffs em aliado ou em si mesmo. Fatia 4 (magias e habilidades: fatia 5).
   - As ações da **ficha** servem fora de combate. Gastar ação pela ficha em combate é **provisório até a fatia 4**, quando os cartões passam a gastar pelo servidor.
2. **ECC em todo pedido** e o relatório diz quais agentes e skills foram usados (`CLAUDE.md` §24).
3. **Lado** (aliado, inimigo, neutro) guardado na ficha (personagem e instância de criatura); **só o Mestre altera**. Bônus como Gangue e Linha Defensiva contam só aliados (do mesmo lado), e o "+2 se o aliado também tem" só conta aliados com a habilidade (§2.9). Fatia 4.
4. **Equipar itens na ficha** (aba Equipamentos): item possuído x equipado (`CLAUDE.md` §14); armas e armadura equipadas aparecem na aba Combate (ataque, dano, ARM). **Passou para a fatia 1c** (antes da 2, porque o movimento usa a VEL com a armadura): ver §2.11.
5. **Perícias sociais e de dois atributos**: o atributo é escolhido ao rolar. Pelo livro: nas sociais (Comandar, Enganar, Etiqueta, Intimidar, Negociação, Oratória, Seduzir, Subornar, Lidar com Animais) o Mestre escolhe o atributo conforme a abordagem (pp. 165, 169), então a tela oferece a escolha e o Mestre pode corrigir; nas de dois atributos (Falsificar: AGI ou INT, p. 176; Marinhagem: INT ou FOR) o livro manda usar **o menor**, e a tela já sugere esse (`docs/regras/03-pericias-conexoes.md`). Fatia 4 (rolagem de perícias).
6. **Medir x áreas de regra**: a régua do Medir é livre e privada; magias e habilidades usam a área fixa da ficha (fatia 5, abaixo).
7. **Commits** no nome do usuário, sem `Co-Authored-By` nem atribuição ao Claude (`CLAUDE.md` §24).
8. **Fatia 2**, além do que já está nela:
   - segurando o token com o botão esquerdo, o clique do direito mostra a régua reta junto do movimento (como a dobra do Medir);
   - soltar o token na mesma casa não conta como mover;
   - a aba Mestre ganha o botão **"Resetar ações"**, que escolhe um jogador ou uma criatura e devolve as ações gastas do turno.

### 2.11 Equipamento (fatia 1c, aprovado em 2026-12-15)
Livro: ações rápidas e recarga (p. 201), armaduras (pp. 245-246), armas (pp. 247-263), acessórios (pp. 264-265), ficha (p. 343), ACO/ADI (p. 104).
- **Catálogo:** `equipment.json` ganha `stats` só com números e marcas (sem texto do livro): `armor {vel, def, arm}`; `weapon[]` por modo (perícia, modificador e POD por empunhadura, mãos, FOR mínima, Alcance, alcance em polegadas, ADE, rajada, munição com capacidade, recarga e disco/pente); `shield`, `grenade`, `drawFree`, `gear` (aljava, bandoleiras, cinto para arma, coldre de pulso com `fits`), `noArmor` e pacotes de munição (`types`, `rounds`). Teste falha se faltar número.
- **Estado:** coluna nova `personagens.equipamento` (jsonb, só o servidor grava): `{ armor, items: [{ key, hand?, loaded? }], loose }`, um registro por cópia física (duas pistolas = dois registros). A engine corta na leitura o que saiu do inventário (venda, quantidade); a Loja não muda. Item de texto não é equipável.
- **Regras da engine:** uma armadura só (regra da casa); mãos ≤ 2 (duas mãos ocupam as duas, escudo uma); FOR mínima recusa; avental de alquimista sem armadura. `ARM = FIS + armadura`; escudo na mão aparece à parte ("ARM de frente", +1 por nível de Escudo, p. 248), aplicado automaticamente só com os ataques (fatia 4). ACO = MAE + perícia + mod.; ADI = DES + perícia + mod. (arremesso: MAE).
- **VEL da armadura (leitura literal, a confirmar):** a armadura muda o atributo VEL, então DEF e Iniciativa acompanham. Fica numa função só, fácil de trocar. Suportar Carga reduz as penalidades de VEL e DEF de **qualquer** armadura em 1 (texto literal, p. 164).
- **Custos (só em combate; fora de combate tudo é livre, mas valida mãos e FOR):** sacar/guardar = ação rápida (p. 201); recarregar = pegar munição (rápida) + recarregar (rápida), ou uma rápida com aljava/bandoleira de munição; besta = completa; disco/pente: trocar = rápida, cada cilindro = rápida. Sem ação: granada com bandoleira de granadeiro, lâmina retrátil, coldre de pulso (adaga, pistola de negociação, faca de arremesso), trocar de pistola com cinto para arma (sacar 2 pistolas numa rápida). Saque Rápido e Recarga Rápida usam a reserva que já existe. O cartão mostra o motivo ("Sacar granada · 0 ações (bandoleira)").
- **Decisões do usuário:** vestir/tirar armadura em combate só o Mestre (jogador só fora de combate); armadura sob medida/personalizada "de outro personagem" fica como texto; limite de 6 granadas da bandoleira como texto (rever na fatia 4); arma inicial começa carregada (regra da casa); duas munições compatíveis: o jogador escolhe, automático quando só houver uma; soltar no chão fica para a fatia 6.
- **Permissões:** dono ou Mestre (`canManage`); em combate, sacar/guardar/recarregar só na vez do personagem; equipar ou tirar item do corpo, como vestir armadura, só o Mestre (achado do revisor de segurança: senão coldre de pulso posto no meio da luta dava saque grátis, e arma tirada e posta de volta voltava carregada). O Mestre ajusta a qualquer hora; fora da vez do personagem, sem gastar ação de ninguém. Gasto de ação e equipamento (e inventário, ao abrir pacote) numa gravação condicional só, com o equipamento visto na tela (dois cliques não valem duas vezes).
- **Pendente para a fatia 4 (quando o ataque gastar munição):** a carga mora no registro da cópia; tirar a arma do corpo apaga o registro, e um registro novo sem carga conta como "começa carregada" (regra da casa). Fora de combate isso recarrega de graça. Resolver junto com o ataque (por exemplo, arma nova equipada começa vazia, só a do kit inicial começa carregada).
- **Em combate, o jogador só saca e guarda** (decisão de 2026-12-15, depois da revisão de segurança): equipar ou tirar item do corpo e vestir ou tirar armadura ficam com o Mestre. A alternativa, liberar ao jogador equipar ou tirar uma arma gastando uma ação rápida (pegar arma ou item, p. 201), fica para decidir depois do teste à mão do usuário.
- **Criaturas:** o bloco do Bestiário já traz a armadura; a engine não soma equipamento a criaturas. Personagens do Mestre usam o mesmo fluxo dos jogadores.
- **Revisores:** banco (migration da coluna) e segurança (`equipItem`: dono ou Mestre, fora da vez, concorrência). Para ao fim da interface para o teste à mão do usuário; push só com autorização.

## 3. Arquitetura: visão e tempo real

- **Aviso + busca filtrada**: `cenas.versao` sobe a cada escrita da cena, no mesmo comando SQL (CTE) da mudança. O aviso chega pela assinatura de `cenas` que o mapa já tem: só o servidor gera, não chega antes da gravação e traz o número.
- O cliente, ao ver `versao` maior, chama `sceneView`: **um único SELECT** que devolve grid, fundo, tokens visíveis, iniciativa sem criaturas ocultas, paredes (só para o Mestre) e a `versao` lida. Uma busca por vez (aviso no meio marca "sujo" e busca de novo); resposta com `versao` menor que a aplicada é descartada; busca de novo ao reconectar e ao voltar à aba.
- **Fecha as brechas**: `tokens` sai da publicação do Realtime e perde o SELECT do `authenticated`; `cenas.combate` vira a tabela `combates`, só do servidor. O aviso das fichas (`SHEETS_CHANGED_EVENT`) passa a sair só quando a rodada ou a vez mudam.
- **Corridas** (sem transação): movimento/giro com compare-and-set na posição e no ângulo lidos; mover, atacar e conjurar gravam só se `versao` ainda for a lida (quem perde relê, revalida e tenta até 3 vezes); paredes, revelar criatura e movimentos do Mestre também sobem a `versao`. Lista velha pode mostrar por 100–400 ms uma criatura que já era visível, nunca uma nova.
- **Vazamento**: filtro só no servidor; criatura oculta sem id, nome, contagem nem índice da vez na resposta; nada secreto em broadcast nem presence; "não é possível ir para lá" igual para oculta e inexistente.
- **Custo** (1 Mestre + 5 jogadores, 4 sessões de 4 h/mês): ~12–14 mil mensagens Realtime/mês (~1% do teto de 75%); ~13 mil invocações Vercel/mês (~2%); visão < 0,3 ms por cálculo (6 × 10 criaturas × 50 paredes). Alternativas descartadas: broadcast privado por usuário (mais código, segredo no payload) e tabela de visibilidade com RLS (corrida no WAL, sem evento ao perder acesso).

### Modelo de dados (migrations a partir de 0034)
- `criaturas` (catálogo, seed de `data/catalog/creatures.json`, sem GRANT).
- `criaturas_instancias`: `mesa_id`, `criatura_id`, `rotulo` ("Thrullg #2"), `estado` (dano/marcas, condições, ações do turno), `oculta` default true; teto por mesa (`TE001`).
- `tokens`: `personagem_id` **ou** `instancia_id` (CHECK de exatamente um), unique (cena, instância), `angulo` 0–359.
- `paredes`: segmentos em pixels do mapa (não mudam com o grid), `bloqueia_visao`, `cobertura` (nenhuma/ocultação/sólida); teto ~200 por cena.
- `combates`: estado, `surpresa`, iniciativa com chave `{tipo, id}`; o zeramento do turno vale para personagem ou criatura.
- `cenas.versao`; sai `cenas.combate`.

## 4. Catálogo em dados (sem JavaScript no banco)

### Economia do turno
- Base fixa no engine (p. 201): 2 vagas; rápida ocupa 1; ataque ocupa 1 (só um); completa ocupa as 2.
- Movimento: nenhum, avanço, corrida, investida ou abrir mão. Flags: moveu, correu, mirou, desistiu das ações, 1º turno, surpresa.
- Reservas concedidas por habilidade, magia, condição ou PdF:
```json
{ "type": "reserve", "id": "recarga-rapida", "kind": "quick", "count": 1, "per": "turn", "onlyFor": { "tags": ["reload-ranged"] } }
{ "type": "reserve", "id": "celeridade", "kind": "quick", "count": 1, "per": "turn", "onlyFor": null }
{ "type": "reserve", "id": "membro-quebrado", "kind": "quick", "count": -1, "per": "turn" }
{ "type": "costOverride", "action": "recarregar-besta", "cost": "quick" }
{ "type": "extraAttack", "id": "habilidoso", "count": 1, "when": { "tookAttackAction": true } }
```
- Ordem de consumo: reserva restrita mais específica → reserva sem restrição → vaga base. "Um ataque só concede um adicional" (p. 201).
- Migração do estado: `{v:2, spent:[{action, reserve}], movement, flags}`, lendo o formato antigo (`quick`, `extra:slug`); sem reserva compatível, o turno volta para `[]`.

### Ação
`cost` (rápida, ataque, completa, livre, movimento, abrir mão do movimento, abrir mão da ação, reação), `tags`, `movement`, `turnLocks`, `requires[]` (cada um com mensagem e página = motivo de "indisponível"), `target`, `roll`, `effects`, `feat`, `limit`. Requisitos: alvo visível e no arco frontal; não ter se movido; não ter corrido; não ter desistido das ações; arma carregada; não engajado ou engajado só com o alvo; início do turno; estado; em contato (BAB); mãos; nível de perícia; 1º turno.

### Arma por modo de uso
Tipo, perícia, mãos, modificador, POD, soma FOR, Alcance, alcance `{effective, extreme}` em polegadas (metros ÷ 2), ADE, rajada, munição e recarga, críticos, façanhas. Armas das criaturas usam o mesmo modelo.

### Magia
Campos atuais + alcance e área interpretados (polegadas, CJR/PROP, CTR = ARC × 2″, RJ, BAB, círculo, muro, especial) + `target` (inimigo, aliado, si mesmo, aliado ou si mesmo, qualquer, ponto) + efeitos e duração.

### Rolagem e ampliação
- Corpo-a-corpo = 2d6 + MAE + perícia + mod. arma; à distância = 2d6 + DES (MAE se arremesso) + perícia + mod.; mágico = 2d6 + ARC (p. 203, 228). Dano = `max(0, total − ARM)` (p. 211).
- Modificadores de ataque nomeados com fonte: costas +2, alvo engajado –4, além do efetivo –5, mirar +2, montado –2, ataque livre +2, angústia –1 / pânico –2, Agilidade enfraquecida –2.
- Ampliação (máx. 1 por jogada, +1 dado) separada de dados adicionais (acumulam de fontes diferentes). Fontes: investida, ataque livre, tecelão (fadiga), focalizador (foco), façanhas de arma. PdF não amplia ataque (p. 216).

### Ações que faltam
| Grupo | Ações |
|---|---|
| Movimento (p. 199-207) | avanço, girar, corrida, investida, mirar, levantar, deitar no início do turno |
| Rápidas (p. 201, 209, 254-260) | guardar item, pegar munição, sacar granada, trocar disco/pente, recarregar cilindro, montar/desmontar, Entrincheirar-se, sintonizar, planos de batalha |
| Corpo-a-corpo (p. 205-206) | desarmado, nocaute, agarrar, soltar, escapar, prender braços, ataque livre (reação), arremessar granada |
| Completas (p. 164, 213, 254) | estabilizar, ajudar abalado, vincular, recarregar pelo cano |
| Ordem do turno (p. 197-198) | adiar ativação |
| PdF (p. 216-217) | ação rápida extra, Com as Duas Mãos, Corrida, Atirar e Correr, Investida Implacável, Aparar, Esquiva Heroica, Recuperar o Fôlego, Refazer, Resistir |

### Condições (`conditions.json`)
Derrubado, deitado, imóvel, nocauteado, abalado, ferido gravemente, incapacitado, membro quebrado/perdido, cuspindo sangue (–1 rápida por turno), aspecto enfraquecido, agarrado, braços presos, angústia, pânico, fogo, corrosão, furtividade, incorpóreo, em cobertura/ocultação, exausto, preso por boleadeira, destemido, morto-vivo/construto, **cego (só registro)**.

## 5. Bestiário (ficha completa)

- As 17 criaturas do livro (pp. 329-335) com tudo do bloco: PE, VEL, FOR, ACO, ADI, DEF, ARM, VON, Iniciativa, Detectar, Esgueirar-se, ARC, vitalidade (valor ou espiral), base, armas por modo, habilidades, magias (CST, ALC, ADE, POD, MAN, OFE) e página.
- A instância guarda só o estado variável. Na aba Mestre, o Mestre abre a ficha completa e age no mesmo fluxo de ação dos personagens.
- Texto do livro (habilidades, espólios, conhecimento) entra pelo `scripts/textos-livro.py`, fora do git (Etapa 28).
- **Fica como texto, com rolagem manual do Mestre na 1ª versão**: Golpe de Retaliação, Esquivo, Escapar (reações); Durão; Consumo Arcano e Pulso de Blecaute (área de comando); Sensível à Luz e Visão Noturna (luz não implementada); arma sorteada do Mestre do Saque; Alcance de Comando, Plano de Batalha, PdF da criatura; espólios e conhecimento.

## 6. Espiral vital das 4 criaturas

Totais por aspecto lidos das figuras (pp. 330, 331, 332, 335). A divisão entre os ramos é **hipótese a confirmar no livro** (metade para cada ramo, sobra no ramo de número menor).

| Criatura | Físico (ramos 1/2) | Agilidade (3/4) | Intelecto (5/6) | Total |
|---|---|---|---|---|
| Dregg Mestre do Saque | 8 (4/4) | 6 (3/3) | 3 (2/1) | 17 |
| Filho do Porco Xamã | 6 (3/3) | 5 (3/2) | 4 (2/2) | 15 |
| Filho do Porco Senhor da Guerra | 7 (4/3) | 5 (3/2) | 3 (2/1) | 15 |
| Thrullg | 10 (5/5) | 8 (4/4) | 8 (4/4) | 26 |

## 7. Fatias

Ordem: **1a → 1b → 1c → 2 → 3 → 4 → 5 → 6 → 7**. As correções do Mestre entram em cada fatia; toda correção gera registro no chat e só o servidor confere que é o Mestre.

**1a — Segurança e infraestrutura** (nada novo visível).
`cenas.versao`, `sceneView`, cliente com descarte de resposta velha e busca ao reconectar; tabela `combates` (migração de `cenas.combate`, campo `surpresa`); `tokens` fora do Realtime e sem SELECT direto; aviso das fichas só quando rodada/vez mudam.
Testes: jogador não lê `tokens` nem `combates` pela REST; `tokens` fora da publicação; movimento e encerrar turno sobem a `versao`; resposta velha descartada (puro); dois movimentos juntos, só um passa; combate migrado igual ao anterior; ex-membro recebe lista vazia.

**1b — Bestiário, instâncias, aba Mestre e emboscada.**
Catálogo das 17 criaturas; instâncias; adicionar ao mapa, ocultar/revelar, ficha completa, ajustar PV/marcas, ajustar ordem de iniciativa; iniciativa por criatura; modo emboscada (§2.5).
Testes: instâncias independentes; oculta não aparece ao jogador; vez de criatura oculta não aparece; só o Mestre cria/revela/ajusta; teto por mesa; rodada surpresa (só o emboscador joga, +2, "Detectados" rola todos); iniciativa de criatura fora do chat.

**1c — Equipamento** (§2.11).
Números no catálogo (feito em 2026-12-15, commit 3e976bb); engine (validação, derivados, linha da arma, custos); coluna `equipamento`; ação `equipItem`; abas Equipamentos e Combate.
Testes: armaduras pelo livro; Suportar Carga; uma armadura; mãos; FOR mínima; cópias além da quantidade cortadas na leitura; escudo só de frente e na mão; ACO/ADI/P+F; custos com e sem acessório; munição (soltas antes de abrir pacote); criatura sem equipamento; banco: dono/Mestre, fora da vez, gasto de ação junto, cliques simultâneos, sem escrita direta pela REST.

**2 — Direção e VEL.**
Giro livre gravado ao soltar, aviso de Mirar; em combate, avanço até VEL e corrida até 2 × VEL (distância euclidiana); não passar sobre a base de outro, atravessar aliado só terminando além (p. 199); casa ocupada por oculta recusada com a mensagem genérica; alcance em 2 camadas (avanço / corrida). Mestre: mover ou girar qualquer token, devolver movimento.
Também (§2.10, item 8): régua reta junto do movimento (esquerdo segurando o token + clique do direito); soltar na mesma casa não conta como mover; "Resetar ações" na aba Mestre (jogador ou criatura). O movimento é medido pelo deslocamento da frente da base (= do centro numa reta, p. 199).
Testes: geometria pura; fora da vez recusado; "conta como ter se movido"; mensagem igual para oculta e inexistente.

**3 — Visão e paredes.**
`src/lib/engine/vision.ts` (arco de 180° + cruzamento de segmentos; personagens não bloqueiam); Mestre desenha paredes (bloqueio e cobertura); filtro no `sceneView`.
Testes: arco nos quatro lados e na borda; parede bloqueia, personagem não; visão não compartilhada; jogador nunca recebe paredes; parede nova invalida validação em curso.

**4 — Ataque.**
Ações e ataques de criatura e chat privado do Mestre (§2.8, `mensagens.so_mestre`); efeitos passivos da fatia 4 e selos/bônus na tela (§2.9); Saque Rápido. Armas no catálogo; cartões de ação embaixo do mapa (desabilitados com motivo); alvos destacados e dica de distância/alcance; "Encontrar cobertura"; investida (VEL + 3″, termina virada para o alvo, alvo à vista), corrida, Mirar; alvo engajado (–4 e novo alvo ao errar, §2.3); servidor rola, aplica dano na instância, gasta a ação e manda o cartão ao chat. Mestre: devolver ação, desfazer a última, aplicar/remover condição.
Testes: fórmulas, crítico, 1 e 6 automáticos; –5 entre efetivo e extremo e erro além; não ataca quem não vê; –4 contra engajado e novo alvo ao errar; cobertura/ocultação/deitar sem acumular, elevação soma, DEF base 5 (regra da casa); investida < 3″ e ≥ 3″.

**5 — Magias e habilidades.**
Efeitos passivos da fatia 5 (§2.9). Alvo aliado ou si mesmo nas magias de benefício; ADE (círculo, §2.4) e **rajada pelo modelo do livro** (trapézio, §2.4); área de controle; amplificação com foco ou fadiga; reservas restritas e migração do `actionsUsed`; correção do `castSpell`; habilidade Emboscada.

**Medir x áreas de regra (fatia 5):** a régua do Medir (barra do mapa) é livre e privada: planejamento do jogador, sem banco nem Realtime. Magias e habilidades com área usam o tamanho fixo da ficha (ex.: ADE 4″, RJ 8), reaproveitando as formas de `src/lib/engine/areas.ts` (`baseInCircle`, `sprayShape`/`sprayTip`, `baseInShape`, `tokensHit`); o jogador só escolhe posição e direção. Possível extra futuro, só se o usuário pedir: mostrar a medição para a mesa.
Testes: casas atingidas pela rajada 6/8/10″ (trapézio) e pela ADE 3/4/5″; Recarga Rápida antes da rápida normal; Celeridade; Conjurador Rápido; não conjura depois de correr nem de Mirar; buff não aceita inimigo.

**6 — Catálogo completo**: ações que faltam, condições, reações das habilidades (pergunta ao dono; Mestre pode decidir).

**7 — Névoa.**

## 8. Riscos
- Vazamento enquanto a 1a não estiver pronta: nenhuma criatura entra antes.
- Invocações a mais se o aviso das fichas não for ajustado (resolvido na 1a).
- Canvas em PC fraco: uma forma por camada para alcance, arco e rajada; sem redesenhar durante o arrasto.
- Esquema genérico demais: só os blocos que alguma regra real do livro usa.
- Regras de criatura que ficam como texto dependem do Mestre lembrar.
- Hipóteses e leituras literais marcadas podem exigir ajuste de dados depois.

## 9. Respostas do usuário (registro desta conversa)

1. 1 casa = 1″.
2. Cego: só registrado no catálogo de condições.
3. –5 além do efetivo até o extremo vale (é do livro); a do T20 não entra.
4. Girar conta como ter se movido e cancela o Mirar (p. 199); aviso antes de confirmar o giro.
5. Todas as bases ocupam 1 casa; distância de borda a borda.
6. Espiral das 4 criaturas lida das imagens; ilegível fica listado, sem inventar. Depois: dividir igualmente, sobra no ramo de número menor, marcado como hipótese.
7. Investida: VEL + 3″, alvo à vista, termina virada para o alvo.
8. Bestiário com ficha mecânica completa; instância só com estado variável; o que não couber no esquema é listado.
9. Fatia 1 dividida em 1a (segurança/infra) e 1b (bestiário, instâncias, aba Mestre).
10. Criatura começa oculta.
11. Vez de criatura não vista: não aparece na lista do jogador.
12. Casa ocupada por oculta: só recusar, mensagem genérica.
13. Paredes só o Mestre vê.
14. Personagens/criaturas não bloqueiam a visão; só paredes. Personagem no caminho não dá cobertura de DEF (livro); o que o usuário chamava assim é o –4 contra alvo engajado (p. 206).
15. Uma iniciativa por criatura.
16. Distância euclidiana de borda a borda.
17. Áreas e rajada pelo livro; rajada = trapézio (p. 207-208, 342).
18. Reação fora do turno pergunta ao dono; o Mestre pode decidir.
19. DEF base 5 recebe os bônus por cima (regra da casa); cobertura, ocultação e deitar não acumulam (livro); elevação soma.
20. POD do texto quando a tabela diz "—".
21. Demais dúvidas: leitura literal com página, marcada "a confirmar".
22. Emboscada pelo livro (rodada surpresa, p. 197), na fatia 1b.
23. Regra geral: o livro prevalece sobre o que o usuário disse; sem texto no livro, regra da casa proposta e marcada.
24. Aliado oculto com bônus (ex.: Gangue): cartão público só com o total; o privado do Mestre com o detalhe; teste de vazamento.
25. Saque Rápido espera a fatia 4.
26. Alvo atingido por criatura oculta: nenhum cartão, só o dano na ficha, sem atacante.
27. Espiral das criaturas pelo livro: 4 com espiral, 13 com valor simples.
28. Selos de efeito, bônus por nome no cartão e bônus ativos na aba Combate: fatia 4.
29. Rodada surpresa sem detecção: outra rodada surpresa (p. 197); a batalha só começa no "Detectados".
30. Bases ficam em 1″ (regra da casa); o livro usa 30 mm e 40 mm (§2.7).
31. Muro e Cilindro: anel amarelo para atingido (parte da base dentro) e anel azul tracejado para quem só encosta (Muralha de Fogo e de Pedra não podem encostar, p. 236; Sais Espirituais precisam, p. 285). Feito.
32. Em combate, só o Mestre põe ou tira token e devolve ação gasta; o jogador move o próprio token (livre até a fatia 2) e só acrescenta gasto. Feito.
33. Movimento pela frente da base (p. 199): a Reta centro a centro serve para o movimento.
34. Cartões de ação embaixo do mapa (fatia 4), ações da ficha fora de combate, lado na ficha (só o Mestre), equipar itens, perícias com escolha de atributo (o livro manda o menor nas de dois atributos), régua livre x área fixa, e os três pedidos da fatia 2 (§2.10).
35. Equipamento antes da fatia 2 (fatia 1c, §2.11): VEL da armadura pela leitura literal (DEF e INIC acompanham, a confirmar); Suportar Carga em qualquer armadura; armadura em combate só o Mestre; sob medida de outro e limite de 6 granadas como texto; arma inicial carregada; jogador escolhe a munição quando houver mais de uma; cinto para arma, coldre de pulso e lâmina retrátil entram; soltar no chão na fatia 6.
