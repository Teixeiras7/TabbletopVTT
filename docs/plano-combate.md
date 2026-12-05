# Plano — extensão do combate

Aprovado pelo usuário em 2026-12-05. Nenhuma fatia começou. Regra geral: **o que o livro diz prevalece**; quando o livro não escreve, a decisão é do Mestre (usuário) e fica marcada como **regra da casa**; leitura duvidosa fica como **leitura literal, a confirmar**, sem travar o trabalho.

O Rubrum20 (`docs/rubrum20-combate.md`) é só referência de interface e de fluxo. Nenhuma regra, número ou nome do Tormenta20 entra.

---

## 1. Como funciona hoje

- **Combate**: estado em `cenas.combate` (`{round, turn, order}`); regras puras em `src/lib/engine/combat.ts` (iniciativa, próxima vez); servidor em `src/lib/mesas/combat.ts` (passar a vez e zerar as ações da ficha num comando SQL só, gravado só se o combate ainda for o lido).
- **Tokens** (`src/lib/mesas/tokens.ts`): só personagem (`personagem_id` obrigatório); `placeToken` confere dono/Mestre e casa dentro do tabuleiro; não confere VEL, vez nem casa ocupada.
- **Brechas de segredo**: qualquer membro lê `tokens` e `cenas` (com o combate) pela REST e pelo Realtime; o DELETE de `tokens` chega a todos os conectados de todas as mesas; a iniciativa vai para o chat, que todos leem. Nenhuma criatura secreta pode existir antes da fatia 1a.
- **Catálogo**: `actions.json` com 15 ações (`cost` quick/attack/full, `freeWith`, `altCost`); armas sem estatística (só em `docs/regras/06`); habilidades só texto; sem catálogo de condições nem de criaturas.
- **Bug**: `castSpell` (`src/lib/mesas/characters.ts:639-644`) gasta sempre rápida normal (não usa a extra do Conjurador Rápido) e não confere se o personagem correu.
- **Aba Mestre** (`mestre-panel.tsx`): XP; Bestiário "em breve". O Mestre já edita ficha e token de qualquer jogador (`canManage`); isso não é duplicado.

## 2. Decisões

### 2.1 Mapa, medida e visão
- 1 casa = 1″ (1″ = 2 m, p. 196). Toda base ocupa 1 casa.
- Distância **euclidiana de borda a borda** = distância entre centros − 1 (o livro mede com régua, p. 196). Corpo-a-corpo 0,5″ alcança as 8 vizinhas (diagonal ≈ 0,41″); arma de Alcance (2″) alcança casas com centro a até 3.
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
- **ADE** (p. 207): círculo de diâmetro ADE centrado no centro da base do alvo; atinge quem tem parte da base sob o modelo. No grid: atinge a casa cujo centro esteja a até ADE/2 + 0,5 do centro do impacto. Dano direto `2d6+POD`, explosão `2d6+½POD`. Desvio (p. 208): 1d6 direção, 1d6″ distância, máximo metade da distância até o alvo.
- **Rajada** (p. 207-208, modelo na p. 342): trapézio estreito, com a ponta tocando a borda da base do ponto de origem e centrado sobre um alvo possível; comprimentos 6/8/10″. Medidas usadas: **ponta de 0,4″ e largura de 0,4″ + 0,14″ por polegada de distância da ponta** (conferidas pelo usuário no PDF). Atinge quem tem parte da base sob o modelo; ataque e dano separados por personagem, cada um ampliável; ignora ocultação, cobertura, furtividade e interpostos; sem o –4 contra engajado, e erro contra engajado é erro; terreno que bloqueia LdV bloqueia a rajada; cada atingido sofre acerto direto. Na p. 342 a escala da figura não permite medir centésimos: as medidas ficam como constantes do engine, fáceis de ajustar.

### 2.5 Emboscada (livro, p. 197)
- "Iniciar combate" ganha a opção **Emboscada**; o Mestre escolhe o lado emboscador (jogadores ou criaturas).
- Rodada surpresa: só o lado emboscador rola iniciativa e age, em ordem; seus ataques ganham **+2 de ataque pelas costas** (p. 204). A cada movimento ou ação o Mestre decide se foram detectados (botão **"Detectados"**): a surpresa termina depois da ação em curso (investida/atropelar/lançar em curso pode terminar), a **iniciativa é rolada de novo para todos** e começa a batalha; ações adiadas na surpresa se perdem.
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
- DEF base 5 (derrubado/imóvel) recebe cobertura/ocultação/deitar (o melhor) e elevação por cima.
- Espiral das 4 criaturas dividida entre os ramos (ver §6): hipótese até conferir no livro.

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

Ordem: **1a → 1b → 2 → 3 → 4 → 5 → 6 → 7**. As correções do Mestre entram em cada fatia; toda correção gera registro no chat e só o servidor confere que é o Mestre.

**1a — Segurança e infraestrutura** (nada novo visível).
`cenas.versao`, `sceneView`, cliente com descarte de resposta velha e busca ao reconectar; tabela `combates` (migração de `cenas.combate`, campo `surpresa`); `tokens` fora do Realtime e sem SELECT direto; aviso das fichas só quando rodada/vez mudam.
Testes: jogador não lê `tokens` nem `combates` pela REST; `tokens` fora da publicação; movimento e encerrar turno sobem a `versao`; resposta velha descartada (puro); dois movimentos juntos, só um passa; combate migrado igual ao anterior; ex-membro recebe lista vazia.

**1b — Bestiário, instâncias, aba Mestre e emboscada.**
Catálogo das 17 criaturas; instâncias; adicionar ao mapa, ocultar/revelar, ficha completa, ajustar PV/marcas, ajustar ordem de iniciativa; iniciativa por criatura; modo emboscada (§2.5).
Testes: instâncias independentes; oculta não aparece ao jogador; vez de criatura oculta não aparece; só o Mestre cria/revela/ajusta; teto por mesa; rodada surpresa (só o emboscador joga, +2, "Detectados" rola todos); iniciativa de criatura fora do chat.

**2 — Direção e VEL.**
Giro livre gravado ao soltar, aviso de Mirar; em combate, avanço até VEL e corrida até 2 × VEL (distância euclidiana); não passar sobre a base de outro, atravessar aliado só terminando além (p. 199); casa ocupada por oculta recusada com a mensagem genérica; alcance em 2 camadas (avanço / corrida). Mestre: mover ou girar qualquer token, devolver movimento.
Testes: geometria pura; fora da vez recusado; "conta como ter se movido"; mensagem igual para oculta e inexistente.

**3 — Visão e paredes.**
`src/lib/engine/vision.ts` (arco de 180° + cruzamento de segmentos; personagens não bloqueiam); Mestre desenha paredes (bloqueio e cobertura); filtro no `sceneView`.
Testes: arco nos quatro lados e na borda; parede bloqueia, personagem não; visão não compartilhada; jogador nunca recebe paredes; parede nova invalida validação em curso.

**4 — Ataque.**
Armas no catálogo; cartões de ação embaixo do mapa (desabilitados com motivo); alvos destacados e dica de distância/alcance; "Encontrar cobertura"; investida (VEL + 3″, termina virada para o alvo, alvo à vista), corrida, Mirar; alvo engajado (–4 e novo alvo ao errar, §2.3); servidor rola, aplica dano na instância, gasta a ação e manda o cartão ao chat. Mestre: devolver ação, desfazer a última, aplicar/remover condição.
Testes: fórmulas, crítico, 1 e 6 automáticos; –5 entre efetivo e extremo e erro além; não ataca quem não vê; –4 contra engajado e novo alvo ao errar; cobertura/ocultação/deitar sem acumular, elevação soma, DEF base 5 (regra da casa); investida < 3″ e ≥ 3″.

**5 — Magias e habilidades.**
Alvo aliado ou si mesmo nas magias de benefício; ADE (círculo, §2.4) e **rajada pelo modelo do livro** (trapézio, §2.4); área de controle; amplificação com foco ou fadiga; reservas restritas e migração do `actionsUsed`; correção do `castSpell`; habilidade Emboscada.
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
