# Varredura do VTT antes de estender o combate

## Contexto
Você pediu uma varredura completa, só de leitura, antes de mexer no combate: código sobrando, papéis Mestre x jogador, segurança, tempo real, limites gratuitos (com 75% de margem), banco, desempenho em PC fraco, imagens, preparo do combate, testes e docs. Nada foi alterado. Três exploradores leram o código em paralelo, e eu conferi os pontos-chave à mão (cliente Realtime, decisões anteriores desta conversa).

**Agentes e skills do ECC por item.** O modo de planejamento só permite exploração somente leitura, então eles entram na fase de correção:
- 1, código sobrando: `refactor-cleaner`, `code-simplifier`, skill `ponytail-audit`
- 2 e 3, papéis e segurança: `security-reviewer`, `database-reviewer`, skills `security-review` e `postgres-patterns`
- 4 e 6, tempo real e banco: `database-reviewer`, `performance-optimizer`, skill `postgres-patterns`
- 5, limites: `architect`
- 7 e 8, desempenho e imagens: `react-reviewer`, `performance-optimizer`, skill `frontend-patterns`
- 9, combate: `planner`, `architect`, `code-architect`
- 10, testes e docs: `e2e-runner`, `tdd-guide`, `doc-updater`, skill `e2e-testing`
- Em toda mudança: `typescript-reviewer` e `code-reviewer`.

O chrome-devtools do ECC não foi usado (o modo de planejamento não permite medir agora). A medição com CPU 6x fica no passo de verificação.

## Suas suspeitas
- **(a) CONFIRMADA.** Todo membro recebe todos os tokens e a linha inteira de `cenas`, com `combate`, pelo Realtime: policies em `schema.ts:294` e `:314-318`, e `listTokens` em `tokens.ts:29-33`. Hoje nada no mapa pode ficar escondido.
- **(b) CONFIRMADA em parte.**
  - `CLAUDE.md:582` tem "etapNEXT_PUBLIC_SUPABASE_URL=a final".
  - `docs/arquitetura.md` está bem desatualizado (lista abaixo).
  - O "pabase A" em `docs/modelo-de-dados.md:47` **não existe**.
- **(c) CONFIRMADA.** `placeToken` (`tokens.ts:37-46`) só confere dono ou Mestre e prende a posição em 0..89. Não confere VEL, vez do personagem nem casa ocupada.

## Problemas por gravidade

### CRÍTICO
Nenhum. Fichas, notas e inventário de outros jogadores não vazam: `getCharacter` devolve null para quem não é dono nem Mestre (`characters.ts:208-210`), o dossiê só leva nome, imagem e dados pessoais, e infos ocultas são filtradas no servidor.

### ALTO
1. **Imagens sem redução: pode estourar o tráfego do Supabase (teto 3,75 GB/mês).**
   - Limite de 4 MB por imagem (`schemas.ts:62`), sem redimensionar nem converter para WebP.
   - Cada jogador baixa o fundo (até 4 MB) mais a imagem de cada token e avatar, até cerca de 36 MB por carregamento.
   - Com 8 jogadores, uns 5 carregamentos por sessão e 4 sessões por mês, dá cerca de 5,8 GB, acima do teto.
   - Na RAM, uma imagem de 4000×4000 ocupa cerca de 64 MB decodificada, uma vez por token.
   - **Correção:** reduzir no navegador antes de enviar (`createImageBitmap` → canvas → `toBlob("image/webp", 0.85)`). Personagem até 512 px, fundo até 2880 px. Limites no bucket (próximo item).
2. **Buckets sem `file_size_limit` nem `allowed_mime_types`** (migrations `0004:14`, `0009:27`, `0013:7`). O limite só existe no servidor e pode ser contornado pela API do Storage.
   - A policy `*_public_read` não tem `TO` e vale para `anon`. Qualquer pessoa com a chave pública pode **listar** `info-images`, inclusive imagens de infos ocultas.
   - **Correção:** colocar limite e tipos nos buckets e restringir o SELECT ao Mestre ou dono. A URL pública continua funcionando sem essa policy.
3. **Sem backup e sem ping de atividade.** O Supabase pausa após 7 dias parado e não tem backup automático. Não existe `vercel.json` nem cron.
   - **Correção:** 1 cron da Vercel (o Hobby permite 2) que chama uma rota de saúde que lê o banco, a cada 3 dias. Mais 1 cron semanal que exporta `personagens`, `mesas` e `membros` em JSON para um bucket privado, guardando as 4 últimas cópias.
4. **Escritas que se perdem.** Com `max_pipeline:0` não há transação, e várias funções leem, alteram e gravam sem trava:
   - `updateCharacterState` (`characters.ts:297`), `saveState` (`:529`), notas, inventário, `chooseAdvance`, `setMoney` (`shop.ts:184`);
   - `endTurn` (`combat.ts:74-95`): se o dono e o Mestre clicam juntos, um turno é pulado.
   - **Correção:** a mesma guarda da Loja (`shop.ts:97`), em forma de função compartilhada que compara `atualizado_em`; e `where combate->>'turn' = antigo` no `endTurn`.
5. **Atraso do tempo real.** As causas, em ordem de peso:
   - **Ida e volta ao banco lenta.** O próprio código comenta cerca de 170 ms por query (`queries.ts:51`), o que indica regiões diferentes. Função da Vercel e Supabase precisam estar na mesma região, e é a primeira coisa a medir.
   - **Busca de novo depois de cada evento,** via server action. Cada busca faz 2 chamadas ao Auth (o `getUser` do proxy `supabase/middleware.ts:42` e o do `requireUser` em `session.ts:16`) mais 2 a 4 queries em sequência.
   - **Eventos sem filtro no servidor** (`table-canvas.tsx:108` e `:120`, `use-chat.ts:51` e `:76`): a RLS é avaliada para cada assinante, de todas as mesas.
   - **DELETE chega a todos.** Cada token tirado faz todos os clientes buscarem os tokens de novo (`table-canvas.tsx:122`), e o corte do chat acima de 100 mensagens também gera DELETEs.
   - **Encerrar turno** faz cerca de 10 queries em sequência; depois toda ficha aberta busca de novo e cada guia separada faz `router.refresh` inteiro.
   - **Correção:** mesma região; `getClaims()` no lugar de `getUser()`; filtros (`mesa_id=eq.`, `cena_id=eq.`, `id=eq.`; o filtro antigo parou de casar, então é preciso reassinar ou conferir o REPLICA IDENTITY); mandar a linha nova no evento (broadcast com payload) em vez de buscar de novo; tirar a busca repetida depois das próprias mudanças.
   - O movimento do token já grava só no fim do arrasto. A espiral e as ações gravam a cada clique: colocar debounce de cerca de 400 ms.

### MÉDIO
6. **Decisões suas que abrem brecha, a confirmar.**
   - `editInventory` (`characters.ts:373-382`): o dono muda o próprio dinheiro (até 1.000.000), adiciona itens do catálogo de graça e põe qualquer preço em item de texto, que depois vende. Você pediu isso ("se achei mais dinheiro"; preço por "dono ou Mestre"), mas `shop.ts:15-16` diz que só o Mestre mexe no dinheiro.
   - `updateCharacterState`: o dono pode zerar as marcas de dano ou as ações no meio do turno.
   - **Opção:** registrar no chat cada mudança manual feita pelo jogador (fica visível ao Mestre, sem bloquear), ou deixar só o Mestre fazer.
7. **Canais Broadcast e Presence públicos** (`use-character-channel.ts:22`, `use-infos.ts:32`, `online-panel.tsx:26`, sem `private: true`). Quem souber o id da mesa, como um ex-membro, pode mandar "changed" em massa e fazer os 8 clientes chamarem server actions, ou fingir presença.
   - **Correção:** canais privados com RLS em `realtime.messages` por `membros`.
8. **Senha forte só no zod** (`lib/auth/schemas.ts:14-18`). O padrão do Supabase aceita 6 caracteres, e o `signUp` direto pula o `ensureProfile`. **Correção:** regra no painel do Supabase e perfil criado por trigger. Link de confirmação usa `x-forwarded-host` (`lib/site-url.ts:10`): usar um `SITE_URL` fixo.
9. **Policies sobrando:**
   - `cenas_editar_mestre` (`schema.ts:295`) deixa gravar `combate` pelo REST, sem validação. Remover, já que o servidor grava pela conexão privilegiada.
   - `perfis_editar_proprio` (`:25`) aceita nome de qualquer tamanho. Pôr `check` de 2 a 60 caracteres.
10. **Mapa pesado em PC fraco** (`table-canvas.tsx`):
    - 182 nós `Line` no grid de 16 px (`:49`). Trocar por uma `Shape` que desenha tudo num traço só.
    - A roda do mouse muda estado do React e redesenha tudo (`:133-146`). Mexer direto no `stage.scale()`/`position()`, ou memoizar o grid e os tokens.
    - `shadowBlur` no nome de cada token (`:273`). Trocar por contorno.
    - Não define `Konva.pixelRatio` nem `perfectDrawEnabled`. Usar 1 e false no modo leve.
    - `backdrop-blur` sobre o canvas (`combat-tracker.tsx:50`, `loja-panel.tsx:364`). Remover.
11. **Banco:**
    - Cliente postgres sem `max` nem `idle_timeout` (`db/index.ts`). Usar `max: 3–5`, `idle_timeout: 20`.
    - Falta índice em `tokens.personagem_id`, usado por `inCombat` (`characters.ts:535`).
    - `getCatalogIndex` refaz os índices a cada chamada (`catalog/db.ts:42`). Guardar em cache.
    - `getShop` e `onMap` avaliam todas as fichas a cada chamada (`shop.ts:59`, `combat.ts:28`).
    - `deleteTable` não apaga as imagens do Storage, que ficam órfãs (`src/app/mesas/actions.ts:104`).
12. **zod chega ao navegador.** `catalog/schemas.ts` cria schemas no topo do módulo e é importado por componentes de cliente. Mover constantes e tipos para um `catalog/constants.ts` sem zod.
13. **O assistente de criação manda 150 a 200 KB** de carreiras e habilidades com texto a cada abertura (`getCatalogForWizard`) e recalcula a ficha a cada tecla em qualquer campo (`character-wizard.tsx:111`). Tirar os textos e depender só de nome e nacionalidade.
14. **A Loja baixa o catálogo inteiro de novo** a cada compra ou venda (`loja-panel.tsx:58,71`). Buscar os itens uma vez e recarregar só os personagens.

### BAIXO
- Sem rate limit nas actions; o Supabase Auth cobre login e cadastro. Fica para depois.
- No `info-actions.ts:69-79` e `:120-130`, a entrada não passa por `z.object`: um valor nulo dá erro 500.
- O array de prêmios de XP não tem máximo (`mestre-actions.ts:14`).
- O `dialog.tsx` não trata `pointercancel` no arrasto.
- As classes `animate-in`/`zoom-in` não fazem nada, porque falta o `tw-animate-css` (`dialog.tsx:25`, `:122`).
- O comentário em `catalog/data.ts:1-3` está velho.
- Na fila do combate, o explorador viu `TableCanvas` buscar os tokens ao montar; dá para passar `initialTokens` pela página.

## Limites com 75% de margem (estimativa de 8 jogadores, sessões de 4 h, 4 por mês)
| Teto | Estimativa atual | Situação |
|---|---|---|
| Realtime: conexões (150) | 8–16; 1 por aba, já que o `createBrowserClient` é único por aba | OK |
| Realtime: msgs/mês (1,5 mi) | cerca de 12 mil por sessão, ~50 mil por mês | OK |
| Realtime: msgs/s (75) e Presence (15/s) | picos baixos | OK |
| Banco (375 MB) | menos de 20 MB | OK |
| Arquivos (750 MB) | até 4 MB por imagem, imagens antigas órfãs | OK hoje, mas sem limite |
| Tráfego Supabase (3,75 GB) | ~5,8 GB por mês só de imagens, sem redução | **ALTO (item 1)** |
| Vercel: invocações (750 mil) | ~16 mil por sessão com o proxy, ~64 mil por mês | OK |
| Vercel: Fast Origin (7,5 GB) | menos de 1 GB por mês | OK |
| Vercel: CPU (3 h) e memória | baixo | OK |
| Pausa após 7 dias / backup | nenhum dos dois | **ALTO (item 3)** |

Os números saíram da leitura do código. Medir de verdade: o painel de uso do Supabase e da Vercel depois de uma sessão.

## O que pode ser REMOVIDO (seguro)
- `src/lib/engine/index.ts` (órfão).
- `CardFooter` (`components/ui/card.tsx:47`).
- Os tipos `CustomItem` (`engine/inventory.ts:7`) e `AdvanceInput` (`character-schemas.ts:37`).
- Cerca de 20 `export` usados só dentro do próprio arquivo. A lista está no relatório do explorador, a maioria em `engine/character.ts`.
- O texto `startingGear` enviado ao cliente (só se usa `.length`): trocar por um booleano.
- Duplicatas:
  - `STAGE_LABEL` (3×) e `dash`/`normalize` (2×): mover para `lib/utils.ts`.
  - "ler escolhas e detalhes, depois `evaluateCharacter`" (cerca de 12×): uma função `sheetOf` compartilhada.
  - "requireUser + safeParse" (cerca de 15×): um helper `run()`.
- **Economia:** cerca de 60–90 linhas, uns 3–4 KB de código, mais cerca de 100 KB de docs se o `progresso.md` for arquivado. O que mais pesa é o zod no navegador (item 12) e as imagens (item 1).
- Todas as 27 dependências estão em uso. Não há TODO, código comentado, `console.log` perdido nem pasta `public/` sobrando.

## Preparo do combate
**Ajuda:**
- O motor é puro e testado (`engine/combat.ts`, `magic.ts`, `injury.ts`, `dice.ts`).
- O estado do combate fica em `cenas.combate`.
- Ações e `TurnSpend` já validam no servidor.
- Os cartões de rolagem no chat já têm crítico.

**Atrapalha:**
1. Não dá para esconder nada (suspeita a). A visão filtrada por jogador exige tokens com `oculto` e policy `not oculto or isMaster`, além de tirar do `cenas.combate` o que for segredo. Tudo que é secreto precisa sair do Realtime e ir só pelo servidor.
2. Criaturas: `tokens.personagem_id` não pode ser nulo. Para `CreatureInstance`, falta uma tabela `criaturas_instancia` ligada ao Bestiário e o token apontar para personagem **ou** criatura.
3. Direção do token: não existe coluna. Falta `tokens.direcao` (0–7) e o movimento validar VEL (suspeita c).
4. Ação → alvo: falta guardar a "ação pendente" (quem, qual ação, qual alvo). As escritas que se perdem (item 4) precisam estar resolvidas antes.

**Arquivos envolvidos:** `src/lib/mesas/combat.ts`, `tokens.ts`, `characters.ts` (estado e magia), `src/app/mesas/[id]/table-canvas.tsx`, `combat-tracker.tsx`, `sheet-combat.tsx`, `src/lib/db/schema.ts` e as migrations.

## Testes e documentação
- **Testes:** 8 arquivos, cerca de 57 testes, só de engine e catálogo. Faltam:
  - papéis em `src/lib/mesas/*`;
  - guarda da Loja, tokens, fluxo do combate, chat e conjurar;
  - `engine/inventory.ts` e `info-rules.ts`.
- **Playwright:** não está instalado. E2E mínimo: usuário seed faz login → cria mesa → canvas aparece → muda o grid → manda mensagem no chat; um segundo navegador entra pelo código e vê em tempo real.
- **Docs:**

| Arquivo | Veredito | Motivo |
|---|---|---|
| `CLAUDE.md` | ATUALIZAR | Corrigir `:582`; acrescentar o que falta (lista abaixo) |
| `docs/arquitetura.md` | ATUALIZAR | Diz que Realtime e Canvas "não foram construídos"; descreve Broadcast feito pelo backend (o real é postgres_changes + broadcast do cliente); diz que os tokens foram "removidos"; não fala de `combate`; cita TanStack Query, arquivos de engine errados e testes de integração que não existem mais |
| `docs/modelo-de-dados.md` | ATUALIZAR | Tokens descritos como rótulo e cor; faltam `combate`, `rolagem`, xp, dinheiro, inventário com preço, `estado.magic` e `detalhes`; Épico ainda em aberto |
| `docs/regras-rpg.md` | ATUALIZAR | §5.2 item 8: Épico ainda tratado como hipótese |
| `docs/regras/02-progressao-habilidades.md` | ATUALIZAR | Linhas `:133` e `:322`: mesma questão do Épico |
| `docs/regras/05-magia.md` | MANTER | Opcional: marcar a "Nova rodada" como regra da mesa |
| `docs/regras/01, 03, 04, 06–09` | MANTER | Consistentes com o código |
| `docs/progresso.md` | DIVIDIR | 819 linhas, 104 KB: arquivar as etapas 0–22 em `docs/historico/` |
| `README.md` | CRIAR | Como rodar a partir de um clone limpo |

- **O que o `CLAUDE.md` deveria ganhar:**
  - comandos (`dev`, `test`, `typecheck`, `lint`, `db:migrate`, `db:seed`) e Node ≥ 22.18, fixado com `engines` ou `.nvmrc`;
  - mapa curto das pastas (`engine` puro, `lib/mesas` servidor, `app/mesas/[id]` tela);
  - a regra Mestre x jogador (servidor + RLS; segredo nunca vai pelo Realtime);
  - os tetos com 75% de margem acima;
  - imagens sempre reduzidas;
  - commits sem atribuição ao Claude;
  - "nada depende da máquina local".

## Ordem recomendada
**Antes do combate**
1. Medir a latência: em que região estão a função da Vercel e o Supabase; colocar as duas na mesma.
2. Storage: limites nos buckets, SELECT restrito, redução e WebP no upload, limpeza ao apagar mesa (itens 1 e 2).
3. Escritas seguras: guarda compartilhada e `endTurn` com condição (item 4).
4. Tempo real: filtros, `getClaims`, evento com payload, debounce na ficha, sem busca repetida (item 5).
5. Backup e ping por cron da Vercel (item 3).
6. Confirmar a decisão do item 6 (dinheiro e itens pelo jogador).
7. Testes de papéis e da Loja, e e2e mínimo com Playwright.
8. Docs e `CLAUDE.md`.

**Junto com o combate**
- Tokens ocultos e visão por jogador.
- Criaturas, direção, VEL no movimento.
- Ação → alvo.
- Canais privados (item 7).

**Pode esperar**
- Desempenho do mapa e modo leve (item 10). O modo leve pode usar `hardwareConcurrency` ≤ 4 ou `deviceMemory` ≤ 4 para ligar sozinho, com uma chave em Configurações.
- zod no navegador, assistente de criação e Loja (itens 12 a 14).
- Remoções e itens baixos.

## Verificação (quando corrigir)
- `npm run typecheck`, `npm run lint`, `npm test`, e2e com Playwright.
- Chrome DevTools na tela da mesa com CPU 6x: tempo de frame ao dar zoom e arrastar, antes e depois.
- Latência: marcar o tempo entre mandar uma mensagem e ela chegar no segundo navegador, antes e depois.
- Painéis de uso do Supabase e da Vercel depois de uma sessão real.
- Commits no seu nome, sem `Co-Authored-By`.

---

# Revisão dos agentes do ECC (security-reviewer, database-reviewer, code-reviewer)

Só leitura; lista apenas o que é **NOVO** ou **DISCORDA** do relatório acima. Linhas indicadas pelos revisores (algumas aproximadas, com ~).

## NOVO

### Médio
**Brechas de jogo**
- **N1. Gasto duplo de foco/fadiga.** `characters.ts:570-603` (`castSpell`, `spendBoost`; `saveState` em `:529`). 10 "Conjurar" em paralelo leem o mesmo foco, e as 10 magias saem pelo custo de uma, sem descontar a ação rápida. → Gravar só se o `estado` ainda for o que foi lido.
- **N2. Negociação repetível.** `endNegotiation` (`shop.ts:138`) só exige ser dono: dá para zerar e rolar em loop. `negotiate` (`shop.ts:110-134`) manda o chat antes de gravar e não tem trava, então 2 cliques rolam 2 vezes. Fechar a Loja como Mestre (`loja-panel.tsx:65-67`) zera a negociação de todos. → Só o Mestre zera (ou zerar ao comprar/vender); gravar com `where negociacao ... is null`.
- **N3. "Nova rodada" no meio do combate** recupera foco = ARC a cada clique (`characters.ts:606-611`). → Recusar em combate.
- **N4. Conjurar fora da vez sai de graça** (`characters.ts:578-584`): gasta uma ação rápida que vai ser zerada na vez do personagem. → Só aceitar na vez dele.
- **N5. Ampliar cobra antes de validar** (`characters.ts:491-497`): magia sem POD + dano ampliado perde o foco sem rolar. → Validar o POD antes de `spendBoost`.

**Combate**
- **N6. `nextTurn` pula alguém** quando o personagem da vez sai do mapa: usa o índice da ordem antiga (`engine/combat.ts:41-42`). Exemplo: [A,B,C,D], vez de C, saem C e A → D perde a vez.
- **N7. Quem entra no meio pode ficar fora uma rodada**: o `lastOfRound` usa o tamanho da ordem antiga (`mesas/combat.ts:84-86`).
- **N8. `startCombat`/`endCombat` sem trava** (`combat.ts:59-71`): 2 cliques geram 2 iniciativas; um `endTurn` junto com `endCombat` ressuscita o combate. → `where combate is null` ou `= ao lido`.

**Mapa**
- **N9. Mudar o grid deixa tokens fora do mapa.** O limite fixo de 89 casas (`tokens.ts:12,40`) não olha o grid; com quadrado de 160 px o mapa tem 9 casas, e um token em (89,89) some da tela. → Limitar a `MAP_SIZE/grid − 1` e reposicionar ao mudar o grid.
- **N10. DELETE do Realtime chega a todas as mesas** (`table-canvas.tsx:~120`): como `!row.cena_id` é verdadeiro, pôr e tirar token em loop faz todos os clientes de todas as mesas buscarem tokens. → Ignorar DELETE de id que não está na lista local.

**Ficha e telas**
- **N11. Rascunho apagado**: a ficha remonta por `key={id:load}` (`fichas-panel.tsx:147`, `character-window.tsx:24-29`). O jogador digita uma nota, o Mestre encerra o turno e o texto some; os cartões abertos fecham.
- **N12. Botões travados**: ações sem `try/finally` deixam `busy` ligado para sempre se a rede falhar (`combat-tracker.tsx:33-39`, `mestre-panel.tsx:42-49`, `sheet-spells.tsx:35-57`, `loja-panel.tsx:70-76`, `sheet-combat.tsx:64-69`). `.then` sem `.catch` deixa a ficha em "Carregando…" (`character-sheet.tsx:65`, `fichas-panel.tsx:33,44`).
- **N13. A tela não volta atrás quando o servidor recusa**: token (`table-canvas.tsx:155-158`), marcas e ações (`character-sheet.tsx:64-77`).

**Gestão da mesa e banco**
- **N14. Sem tetos de quantidade, com cadastro aberto**: notas (`characters.ts:330`), itens de texto (`:382`), infos (`info-actions.ts:69`), personagens por mesa (`:247`), mesas por usuário (`queries.ts:75`). Uma conta hostil enche os 500 MB.
- **N15. Mestre sem expulsar jogador nem trocar o código de convite** (`queries.ts:104-137`).
- **N16. Storage aceita qualquer nome de arquivo** dentro da pasta permitida (`drizzle/0013:19-24`), e excluir o personagem só apaga `/image`. → `WITH CHECK` exigindo exatamente `.../image`.
- **N17. RLS lenta**: `auth.uid()` sem `(select auth.uid())` (`schema.ts:11-13,24,25,55,240,317`); o Realtime reavalia por evento e por assinante. → `(select auth.uid())` e helpers `security definer stable`.
- **N18. Loja de jogador**: `getShop` carrega e avalia as fichas de todos e só depois filtra por dono (`shop.ts:45-60`). → `where dono_id` para quem não é Mestre.
- **N19. Catálogo frio**: 11 selects disputando o pool padrão de 10 conexões, e o pool do Supavisor free é pequeno (`catalog/db.ts:31-40`). → `max: 1` por instância.
- **N20. Constraints faltando**: sem CHECK em `xp`, `dinheiro`, `tamanho_grid`, `tokens.x/y` nem no tamanho dos textos.

### Baixo
- **N21.** Ex-membro ainda encerra turno (`combat.ts:79-80`) e sobrescreve a imagem do personagem (`0013`); ao sair, os personagens dele ficam na mesa e no combate (`leaveTable`, `queries.ts:123-137`).
- **N22.** FKs sem `ON DELETE` e sem FK `perfis.id` → `auth.users`: perfis órfãos.
- **N23.** Cartões de iniciativa com o mesmo `criado_em`: ordem instável no chat (`chat.ts:77-82`).
- **N24.** `loadAccess` carrega o jsonb inteiro mesmo quando só precisa do dono (`characters.ts:78`); `listTokens` faz 3 queries em série (`tokens.ts:20-34`).
- **N25.** Sem `idle_timeout`/`connect_timeout`: risco de `ECONNRESET` (`db/index.ts:21`).
- **N26.** As policies do Storage não aparecem nos snapshots do drizzle; a migration 0016 depende do seed já carregado.
- **N27.** O upload confere o tipo informado pelo navegador, não o conteúdo do arquivo.
- **N28.** `loadTokens` sem guarda de ordem: uma resposta antiga pode sobrescrever a nova (`table-canvas.tsx:85`).
- **N29.** `setPos` dentro do `setScale` no zoom: errado em modo de desenvolvimento (`table-canvas.tsx:137-145`).
- **N30. Para confirmar:** qualquer membro edita e apaga a nota de outro jogador nas Infos (`info-rules.ts:22-24`; o comentário diz que é intencional).

## DISCORDA DA FASE 1
- **D1. Item 2 (Storage):** deve ser a **correção de segurança nº 1**. A listagem anônima de `info-images/<mesa>/<infoId>` entrega o conteúdo das infos ocultas e enumera os ids de mesas e personagens.
- **D2. Item 4 (trava por `atualizado_em`):** não funciona como está. `updateCharacterState`, notas, inventário, `saveState` e `shop.ts:100` não gravam `atualizado_em`. Ou passam a gravar, ou a trava compara o campo lido (`estado`, `notas`). No `endTurn`, a condição deve incluir `round`.
- **D3. Item 5 ("broadcast com payload"):** broadcast vindo do cliente é forjável. Só `postgres_changes` (RLS) ou broadcast enviado pelo servidor podem levar dados; do cliente, só o aviso "mudou".
- **D4. Item 5 (`getClaims()`):** ok no proxy. No `requireUser`, uma sessão revogada vale até o JWT expirar (~1 h). Decisão do usuário.
- **D5. Item 8 (`signUp` sem perfil):** não é escalada, só dá erro 500. O risco real é o cadastro aberto (N14).
- **D6. Item 9 (`cenas_editar_mestre`):** sem `WITH CHECK`, o Mestre muda `mesa_id` e põe JSON arbitrário no `combate`, que a tela dos jogadores desenha sem validar. Integridade, não vazamento. Remover continua certo.
- **D7. Item 7 (canais públicos):** vale para qualquer usuário cadastrado que saiba o id da mesa, não só ex-membros. Severidade um pouco maior.
- **D8. Item 11 (índice em `tokens.personagem_id`):** rebaixar para baixo. Os índices que importam são os das FKs de dono (N22).
- **D9. Preparo do combate ("ações e TurnSpend já validam"):** vale só para marcar ações pela ficha. Foco e fadiga não estão protegidos (N3, N4).

Nota: as migrations só rodam num projeto Supabase (`storage.buckets`, publicação do Realtime). Registrar no README.
