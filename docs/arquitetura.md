# Arquitetura — Reinos de Ferro TabletopVTT

Status: descreve o que existe hoje (2026-12-14). Histórico das etapas em `docs/progresso.md`; tabelas e colunas em `docs/modelo-de-dados.md`; plano do combate em `docs/plano-combate.md`.

## 1. Visão geral

```text
Next.js (Vercel)
  ├─ Frontend (App Router, React, Konva no mapa)
  └─ Backend (Server Actions e Route Handlers)
          │
          ├─ RPGSystemEngine (TypeScript puro, sem I/O)
          ├─ Drizzle ──────────────► Postgres (Supabase)
          └─ Supabase Realtime ─────► avisos (cenas, mensagens, broadcast) e Presence
          └─ Supabase Storage ──────► imagens (buckets públicos, nomes exatos)
```

Duas peças gerenciadas: **Vercel** (app) e **Supabase** (Postgres, Auth, Realtime, Storage). Sem servidor próprio.

Restrições que guiam as escolhas: mesa pequena (poucos usuários), tempo real sem polling, deploy na Vercel, equipe pequena, backend como autoridade sobre regras e estado.

## 2. Autoridade e fluxo de uma ação

O cliente envia intenção; o servidor decide e grava. O cliente nunca escreve no banco.

```text
Tela (cliente)
  ↓ Server Action (usuário vem da sessão, nunca do formulário)
Checagem de papel (dono, Mestre ou membro) em src/lib/mesas/*
  ↓
RPGSystemEngine valida e calcula (src/lib/engine, sem banco)
  ↓
Grava com guarda (ver §4)
  ↓
Trigger, ou o próprio comando, sobe cenas.versao (quando é mapa ou combate)
  ↓
Realtime avisa; o cliente busca o estado no servidor
```

- Regras ficam no engine. Nada derivado é gravado (DEF, ARM, iniciativa, totais de perícia etc. são calculados na hora).
- A conexão do servidor ignora RLS, então toda checagem de permissão está no código (`src/lib/mesas/queries.ts`, `tokens.ts`, `combat.ts`). A RLS é defesa em profundidade.
- Quem não participa de uma mesa recebe "não encontrada".

## 3. Módulos principais

| Área | Onde fica | Notas |
|---|---|---|
| Engine (regras) | `src/lib/engine/` | `character.ts` (ficha calculada), `combat.ts` (iniciativa, vez), `creature.ts` (Bestiário, espiral), `magic.ts`, `injury.ts` (lesões), `inventory.ts`, `shop.ts`, `areas.ts` (gabaritos de área), `dice.ts`, `types.ts` |
| Mesas (servidor) | `src/lib/mesas/` | `tokens.ts` (`sceneView`, pôr/mover/tirar token), `combat.ts` (começar, encerrar turno e combate), `characters.ts`, `shop.ts`, `chat.ts`, `infos.ts`, `creatures.ts`, `storage.ts`, `images.ts` |
| Mapa | `src/app/mesas/[id]/` | `table-canvas.tsx` (Stage do Konva), `use-measure.tsx` (ferramenta Medir), `token-node.tsx` (token), `table-canvas-loader.tsx` (carregado só no cliente com `next/dynamic`) |
| Sincronia do mapa | `src/lib/mesas/scene-sync.ts` | puro e testado: uma busca por vez, resposta velha descartada |
| Sincronia das fichas | `src/app/mesas/[id]/sheet-sync.ts` | fora do componente; clique pendente não é sobrescrito |
| Banco | `src/lib/db/` | `index.ts` (cliente), `schema.ts`, `guarded.ts` (`updateIfUnchanged`) |
| Catálogo | `data/catalog/*.json`, `scripts/seed-catalog.ts` | seed por `npm run db:seed` |

## 4. Escritas no banco

- **Driver sem pipelining** (`src/lib/db/index.ts`: `max_pipeline: 0`, `max: 3`). No pooler em modo transação, consultas paralelas empilhadas travavam o pool (etapa 21). Consequência: `db.transaction` não funciona. O que precisa ser atômico vai num **comando só** (CTE), como `createTable`, `saveTurn` e a troca de token.
- **Compare-and-set**: `updateIfUnchanged` grava só se as colunas lidas ainda são as atuais (comparação dentro do próprio UPDATE). Perdeu a corrida: "Mudou ao mesmo tempo… Tente de novo." Usado em estado do personagem, inventário, notas, dinheiro, loja, combate e negociação.
- **Ações que dependem do estado visto** (conjurar, ampliar, nova rodada, encerrar turno, encerrar combate, corrigir total) mandam o estado que o usuário via (`seen-state.ts`, vez vista em `combat.ts`). Se ele mudou, o servidor recusa (`CHANGED_MEANWHILE`). Isso evita clique duplo gastando duas vezes ou pulando turnos.
- **Tetos** por conta e por mesa: triggers que travam a linha da mesa antes de contar (erro `TE001`), então pedidos juntos não passam do limite.

## 5. Tempo real

Três responsabilidades separadas (CLAUDE.md §18).

| Canal | Mecanismo | O que trafega | Cliente faz |
|---|---|---|---|
| `scene:<cena>` | postgres_changes UPDATE em `cenas`, filtro `id`, `wait: true` | só a versão | versão nova → busca `sceneView` |
| `chat:<mesa>` | postgres_changes INSERT e DELETE em `mensagens` | a linha (INSERT); id (DELETE) | acrescenta/tira da lista; confere a mesa no navegador |
| `characters:<mesa>`, `infos:<mesa>` | broadcast `changed`, enviado pelo cliente | **nenhum dado** | busca a própria lista no servidor |
| `presence:mesa:<mesa>` | Presence | quem está online | bolinha verde no painel Jogadores |

- A publicação `supabase_realtime` tem só `cenas` e `mensagens` (ambas com `REPLICA IDENTITY FULL`). `tokens`, `combates`, `personagens`, `infos` e `criaturas_instancias` ficam fora.
- **Por que o aviso sem dados**: o conteúdo de algumas linhas depende de quem vê (criatura oculta, info oculta, ficha só do dono). Broadcast do cliente é forjável, então nunca leva dado; no pior caso causa uma busca a mais.
- **Mapa**: `cenas.versao` sobe por trigger a cada mudança no mapa (tokens, combate, grid, fundo, revelar criatura). Um aviso por comando, inclusive em lote. `tocar_cena` é `SECURITY DEFINER` para a cascata de apagar conta funcionar. Renomear o personagem ou trocar a foto sobe a versão das cenas onde ele tem token, no mesmo comando (`saveShown`, em `characters.ts`): a linha do personagem é travada antes da cena, como nas triggers. Personagem fora do mapa não sobe nada.
- **Busca do mapa** (`sceneView`, `src/lib/mesas/tokens.ts`): versão, grid, fundo, tokens e combate num SELECT só, para quem é da mesa (ex-membro recebe null). Criatura oculta sai no próprio SELECT para quem não é o Mestre. O combate sai filtrado (`combatFor`).
- O mapa busca de novo: ao conectar (`SUBSCRIBED`), ao voltar para a aba, depois de cada ação própria e quando chega um aviso no meio de outra busca. `wait: true` evita perder mudança que chega logo após entrar.
- Fichas abertas buscam de novo quando o combate começa ou termina, ou quando muda a rodada ou quem tem a vez.

## 6. Mapa e combate

- **Konva / react-konva** sobre `<canvas>`. Casas válidas = `boardCells(imagem, grid)` em `src/lib/mesas/map.ts`, a mesma conta no navegador e no servidor. Tamanho do fundo lido no servidor do arquivo baixado do Storage (`imageSize`), nunca do navegador.
- Tokens: um por personagem ou instância de criatura por cena (`tokens`, com CHECK de exatamente um dos dois). `placeToken` recusa casa fora do tabuleiro.
- **Combate** fica em `combates` (uma linha por cena, `estado` jsonb até 64 KiB), só o servidor lê e grava. Iniciativa por entrada (`{ tipo, id }`): personagem e criatura na mesma ordem. O nome não é gravado: o `sceneView` lê o nome atual pelo id.
- **Encerrar turno** grava vez, rodada, ordem e zera as ações de quem começa, tudo num comando SQL só (`saveTurn`). O aviso da cena nunca chega antes das ações zeradas.
- **Em combate**: só o Mestre põe ou tira token; o jogador move só o que já está no mapa. O jogador gasta ações; só o Mestre devolve uma ação gasta.
- Emboscada (p. 197): só o lado emboscador rola e age; "Detectados" começa a batalha.

## 7. Storage (imagens)

Buckets públicos: `character-images` (personagem e criatura), `info-images`, `scene-backgrounds`. Como são públicos, a proteção é o **nome**, que o servidor define.

| Imagem | Caminho | Limite de arquivo | Lado máximo depois de reduzir | Reserva |
|---|---|---|---|---|
| Personagem | `<mesa>/<personagem>/image` | 1 MB | 512 px | — |
| Criatura (por tipo na mesa) | `<mesa>/criaturas/<uuid novo a cada envio>` | 1 MB | 512 px | reserva em `imagens_criaturas_reservas` antes do envio, teto 30 por mesa (0043) |
| Info | `<mesa>/<info>` | 2 MB | 1600 px | a linha da info existe antes do arquivo (0032) |
| Fundo do mapa | `<mesa>/background` | 3 MB | 2880 px | — |

- Formatos: PNG, JPEG, WebP. A redução no navegador (`prepare-image.ts`) gera WebP 0,85 antes do envio.
- **No servidor** (`readImage`, `src/lib/mesas/storage.ts`): tamanho do arquivo, tipo pelo conteúdo (`sniffImageType`), dimensão lida do cabeçalho (`imageSize`) e `imageProblem`, que recusa lado acima do máximo do tipo (evita imagem de poucos KB dizendo 30000 px).
- **Policies do Storage**: escrita só do dono (ou do Mestre) e só em nome exato reservado. A consulta é na tabela de reservas ou na linha da info, nunca contando `storage.objects` dentro da própria policy (0042 deu recursão infinita, 42P17, e foi substituída pela 0043).
- Leitura da listagem: só o Mestre (fundo, infos) ou o dono-membro e o Mestre (personagem). Exclusões apagam o arquivo antes da linha; se o Storage falhar, a exclusão para.
- URL com `?v=` (o CDN guarda o caminho por 1 h).

## 8. Permissões no banco

- `anon`: nada.
- `authenticated`: só SELECT, e só nas 8 tabelas com policy de leitura: `perfis`, `mesas`, `membros`, `mensagens`, `personagens`, `infos`, `cenas`, `imagens_criaturas_reservas` (0044). Sem INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER ou MAINTAIN.
- Sem GRANT e sem policy de leitura, portanto fora do alcance do cliente: `tokens`, `combates`, `criaturas_instancias`, `imagens_criaturas`, o catálogo.
- Privilégios padrão do `postgres` não dão nada a `anon` nem a `authenticated` em tabela, sequência ou função nova; EXECUTE de função não vai para `PUBLIC`.
- Policies usam `(select auth.uid())`, avaliado uma vez por consulta.

## 9. Autenticação e sessão

- Supabase Auth com e-mail e senha. Login aceita **e-mail ou apelido**: com `@` é e-mail; sem `@`, o servidor acha o e-mail pelo apelido (`emailForNickname`). O e-mail nunca vai ao navegador.
- Apelido único sem diferenciar maiúsculas, acentos e espaços (índice `perfis_apelido_unico`). Perfil criado pela trigger `criar_perfil` junto com a conta; apelido inválido desfaz a conta.
- Proxy (`src/proxy.ts`) renova a sessão e redireciona rotas protegidas; `requireUser()` confere de novo na página. Redirecionamentos só para caminho interno (`src/lib/auth/redirect.ts`).
- `SITE_URL` fixa para links de e-mail (obrigatória na Vercel); o cabeçalho Host não é usado.

## 10. Testes

- `npm test` (vitest): regras e funções puras (engine, catálogo, sincronia, imagens, mapa).
- `npm run test:db` (`vitest.db.config.ts`): banco real. Recusa rodar em produção e se a URL do banco não for o projeto marcado em `TEST_DB_REF`. Cria dados com prefixo `TESTE-AUTO` e apaga no fim.
- Verificação de tela é feita à mão no navegador (sem Playwright no projeto).

## 11. Ambiente e deploy

| Variável | Uso |
|---|---|
| `DATABASE_URL` | pooler (porta 6543, modo transação); runtime do app |
| `DIRECT_URL` | sessão (porta 5432, sem `pgbouncer=true`); só migrations (`drizzle.config.ts`) |
| `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY` | cliente e Realtime |
| `SITE_URL` | links de confirmação e convite; obrigatória na Vercel |

- Migrations com `DIRECT_URL`: pelo pooler em modo transação, o `drizzle-kit migrate` gravava a migração como aplicada sem criar a tabela (etapa 2).
- A chave de serviço do Supabase não é lida pelo app. Só os testes de banco a usam, e ela não vai para o deploy.
- Reversões de migration ficam em `drizzle/reversao/`.
- Next.js 16: `middleware.ts` virou `proxy.ts`.
- Pasta do projeto no OneDrive: `.next` sincronizada pode dar EPERM no build. Apagar `.next` resolve (o projeto vai para o GitHub e a Vercel).

## 12. Segurança (resumo)

- Cabeçalhos em `next.config.ts`: nosniff, Referrer-Policy, Permissions-Policy, HSTS e CSP parcial (`frame-ancestors`, `base-uri`, `form-action`, `object-src`). `script-src` com nonce fica para depois.
- Sessão via `@supabase/ssr`; cookies não são `httpOnly` (limitação da biblioteca).
- Tetos de conta: 10 mesas por usuário, 30 personagens e 50 criaturas por mesa, 100 infos, 30 imagens de criatura, 30 notas e 50 itens de texto por personagem.
- Antes de abrir ao público: limitar tentativas de login e de convite (um limitador compartilhado, se preciso); cadastrar só os domínios reais em Site URL e Redirect URLs; SMTP próprio; senha mínima de 8 no painel.

## 13. Pontos de escalada

- Volume de eventos: o aviso de versão + busca basta para uma mesa pequena. Se o mapa precisar de atualização quadro a quadro, reavaliar.
- Pool: `max: 3` por instância da Vercel. Com mais usuários, reavaliar o pooler.
- Lock por mesa: hoje é a guarda compare-and-set. Se houver colisão real, reavaliar.
