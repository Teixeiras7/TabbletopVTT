# Migração do banco para um projeto Supabase novo em São Paulo (sa-east-1)

Relatório de leitura (2026-12-03). Nada foi alterado, nenhuma migration rodou e nenhum banco foi consultado para escrever isto. As afirmações sobre o banco atual vêm do código, das migrations, dos docs e das verificações já registradas nas Etapas 2A e 2B (2026-12-02). O que só dá para confirmar olhando o painel ou o banco está marcado **[conferir]**.

Termos usados:
- **Antigo**: o projeto Supabase atual, hoje em `us-east-2` (é o host do pooler da `DATABASE_URL`).
- **Novo**: o projeto em `sa-east-1`, na outra conta.

---

## 1. Variáveis de ambiente que apontam para o projeto atual

Nenhum valor é mostrado aqui, só o nome de cada variável.

| Variável | Onde é lida | Para que serve | Trocar? |
|---|---|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | `src/lib/env.client.ts`, usada por `src/lib/supabase/client.ts`, `server.ts` e `middleware.ts` (via `src/proxy.ts`) | Auth, Storage e Realtime. Também forma a URL pública das imagens gravada no banco (ver §5) | **Sim** |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Os mesmos arquivos | Chave pública dos clientes do navegador e do servidor | **Sim** |
| `DATABASE_URL` | `src/lib/env.server.ts`, usada por `src/lib/db/index.ts` (runtime) e `src/test/db-guard.ts` (trava). `drizzle.config.ts` só lê se faltar a `DIRECT_URL` | Pooler em modo *transaction* (porta 6543), usado pelas funções da Vercel | **Sim** |
| `DIRECT_URL` | `drizzle.config.ts` (migrations) e `scripts/seed-catalog.ts` (seed) | Pooler em modo *session* (porta 5432). As migrations **precisam** dele: o modo *transaction* engolia DDL em silêncio (`docs/progresso.md`, Etapa 2) | **Sim** |
| `SUPABASE_SERVICE_ROLE_KEY` | Nenhum arquivo de `src/` ou `scripts/` lê. Está só no `.env.example`, no `.env.local` e nos docs | Era para scripts locais (criar usuário de teste pela Admin API). Não vai para a Vercel | **Sim**, no `.env.local`. Será útil nos scripts da migração (§8) |
| `TEST_DB_REF` | `src/test/db-guard.ts` | Libera o `npm run test:db` só contra o projeto marcado | **Decisão sua** (ver abaixo) |
| `NODE_ENV`, `VERCEL_ENV` | `src/lib/catalog/db.ts` e `src/test/db-guard.ts` | Definidas pela plataforma, não apontam para o projeto | Não |

**Onde estão os valores hoje**
- `.env.local` na sua máquina (fora do git).
- Variáveis do projeto na Vercel (Production, Preview e Development) **[conferir quais estão preenchidas]**.
- O `.env.example` só tem os nomes. Não muda.

**`TEST_DB_REF`: os testes de banco criam e apagam dados `TESTE-AUTO`**
- **Se o projeto novo for produção** e não houver banco de desenvolvimento, **não** marque o novo. Deixe a variável vazia ou apontando para outro banco: o `test:db` vai recusar rodar, que é o comportamento seguro.
- **Se você quiser um banco de dev**, ele precisa ser um projeto separado.
- **Hoje a marca aponta para o projeto antigo.** Depois da troca, a `DATABASE_URL` vai apontar para o novo, a trava passa a recusar sozinha, e a marca antiga fica sem efeito.

**Nada mais aponta para o projeto.** `next.config.ts` não tem host do Supabase, não existe `vercel.json` e nenhum arquivo do código tem `supabase.co` fixo. A origem dos links de confirmação de e-mail vem do próprio request (`src/lib/site-url.ts`), não de uma variável.

---

## 2. Como o schema é criado hoje

### Migrations Drizzle
- São 27 arquivos, de `drizzle/0000_dry_moondragon.sql` a `0026_chat_registro.sql`, em ordem pelo `drizzle/meta/_journal.json`.
- Rodam com `npm run db:migrate` (`drizzle-kit migrate`, pela `DIRECT_URL`). O controle fica na tabela `drizzle.__drizzle_migrations`.

**Rodam do zero num banco vazio? Pela leitura, sim:**
- 0000–0013 criam as tabelas com os nomes antigos em inglês. A 0015 renomeia tudo para português e recria o catálogo. A 0017 apaga `tokens`, e a 0021 recria a tabela e a põe de novo na publicação do Realtime. A 0020 cria `epico`, e a 0022 apaga. Num banco novo isso tudo roda em sequência sem conflito.
- A 0016 faz um `UPDATE` em `personagens` usando `carreiras`. Num banco vazio não afeta nenhuma linha, e não dá erro.
- A 0014 faz `ALTER TYPE … ADD VALUE`. Dentro de uma transação isso é permitido, desde que o valor novo não seja usado antes do commit, e nenhuma migration seguinte o usa (a 0015 apaga a tabela e o tipo do catálogo antigo).
- As migrations 0004, 0009 e 0013 **criam os buckets** (`INSERT INTO storage.buckets … ON CONFLICT DO NOTHING`) e policies no `storage.objects`. A 0025 apaga essas policies, recria as atuais e põe os limites nos buckets.
- **Risco [conferir na primeira execução]:** nunca rodou do zero desde a 0015. Projetos Supabase novos podem ter permissões diferentes no schema `storage`, onde as migrations inserem buckets e criam policies, e talvez o papel `postgres` não possa mais fazer isso. É o primeiro ponto de falha possível, e a verificação do passo 4 (§7) pega isso.
- **Não há extensões.** `gen_random_uuid()` já vem no Postgres.
- **Não há funções nem triggers.** O perfil é criado pelo app (`ensureProfile` em `src/lib/db/profiles.ts`), não por trigger em `auth.users`.
- **Não há `GRANT` em nenhuma migration** (ver o risco R3).

### O que está nas migrations (e vem junto)
- **RLS ligado com policies de leitura** em: `perfis`, `mesas`, `membros`, `mensagens`, `personagens`, `infos`, `cenas` (mais `cenas_editar_mestre`) e `tokens`.
- **RLS ligado sem policy** (só o servidor acessa) nas tabelas do catálogo: `racas`, `arquetipos`, `carreiras`, `pericias`, `habilidades`, `magias`, `listas_de_magias`, `conexoes`, `acoes`, `progressao` e `equipamentos`.
- **Publicação do Realtime** com `REPLICA IDENTITY FULL`: `cenas` (0004), `mensagens` (0006, como `chat_messages`, renomeada na 0015) e `tokens` (0021).
- **Os 3 buckets e as 12 policies de Storage da Etapa 2A** (0025).

### O que pode ter sido feito só no painel (não está em migration)
- **Storage:** em 2026-12-02, depois da 0025, o banco antigo tinha **exatamente as 12 policies das migrations** e os 3 buckets com os limites da 0025. Nada extra no Storage.
- **Tabelas, RLS, funções e triggers:** pelo histórico, tudo saiu de migrations. Uma comparação de schema entre os dois bancos fecha a dúvida **[conferir: passo 4 do §7]**.
- **Fica no painel, fora do Postgres** (ver §4 e §6):
  - configurações do Auth;
  - configurações do Realtime;
  - **[conferir]** se o projeto antigo tem a opção "expor e dar permissão automaticamente a tabelas novas" (Data API). Projetos novos podem vir com outro padrão (risco R3).

---

## 3. Dados além do seed

| Dados | Onde estão | Como levar para o novo |
|---|---|---|
| Catálogo do livro (raças, arquétipos, carreiras, perícias, habilidades, magias, listas, conexões, ações, progressão, equipamentos) | `data/catalog/*.json` (no git) | `npm run db:seed` |
| **Texto do livro** (`magias.texto`, `habilidades.texto`, `equipamentos.detalhes`) | **Só no banco antigo** e em `manual/textos-livro.json`. A pasta `manual/` está fora do git e existe só na sua máquina, junto com o PDF | Ver abaixo |
| Perfis, mesas, membros, personagens (com notas, inventário, dinheiro, XP, estado), cenas (com combate), tokens, infos, mensagens | Só no banco antigo | Cópia só de dados (§7, passo 7) |
| Usuários (e-mail e senha) | `auth.users` e `auth.identities` do projeto antigo | §4 |
| Imagens | Storage do projeto antigo | §5 |

**O seed é seguro num banco novo?** Sim, com uma ressalva:
- Ele só mexe nas 11 tabelas do catálogo. Dentro de uma transação, apaga e recarrega cada uma. Não toca em mesas nem em personagens.
- **A ressalva é o texto do livro.** O seed pega os textos do `manual/textos-livro.json` se o arquivo existir. Se não existir, lê os textos **do próprio banco**, e num banco novo isso é vazio: ficariam só os resumos dos JSON.
- **Rode o seed na sua máquina**, onde o `manual/textos-livro.json` existe. O arquivo existe hoje.
- Alternativa: copiar as 11 tabelas do catálogo do banco antigo para o novo, só dados. O resultado é idêntico e não depende do arquivo local.
- Para conferir: compare a contagem de linhas de cada tabela do catálogo nos dois bancos, e confira se uma magia com texto longo veio inteira.
- **Os personagens guardam escolhas por *slug*** (nomes como `raio-arcano`). Se o catálogo novo vier do mesmo `data/catalog`, as fichas continuam válidas.

---

## 4. Auth

### O que o app usa
- Só **e-mail e senha** (`signUp`, `signInWithPassword`). Nenhum login social.
- **Confirmação de e-mail ligada** (`mailer_autoconfirm: false`, registrado na Etapa 2).
- Cadastro envia `emailRedirectTo = <origem>/auth/confirm` (`src/app/cadastro/actions.ts:40`).
- **A rota `/auth/confirm` espera `token_hash` e `type` na URL** (`src/app/auth/confirm/route.ts`). O modelo de e-mail padrão do Supabase não manda `token_hash`, então provavelmente o modelo "Confirm signup" foi personalizado no painel antigo. **[conferir no antigo e copiar igual]**
- O proxy (`src/proxy.ts` → `middleware.ts`) chama `auth.getUser()` em todo request.

### Configurar à mão no projeto novo
1. **Authentication → Providers:** Email ligado e "Confirm email" ligado.
2. **Authentication → URL Configuration:**
   - **Site URL:** o domínio de produção na Vercel.
   - **Redirect URLs:** `http://localhost:3000/**`, o domínio de produção e o padrão das previews da Vercel **[conferir quais existem no antigo]**.
3. **Authentication → Email Templates:** copiar do antigo, principalmente "Confirm signup" (com o link para `/auth/confirm?token_hash=…&type=…`).
4. **SMTP:** **[conferir]** se o antigo usa SMTP próprio. O SMTP padrão do Supabase tem limite baixo de envios por hora.
5. **Política de senha:** o relatório da Fase 1 (item 8) sugere mínimo de 8 caracteres no painel, igual ao zod do cadastro. Hoje o padrão aceita 6.
6. **Rate limits e proteção contra bots:** copiar do antigo se algo foi mudado **[conferir]**.

### Usuários não migram sozinhos
O `perfis.id` **é** o id do usuário no Auth. `mesas.dono_id`, `membros.usuario_id`, `personagens.dono_id`, `mensagens.autor_id` e `infos.criado_por` apontam para ele. Há dois caminhos:

| Caminho | Como | Prós | Contras |
|---|---|---|---|
| **A. Copiar os usuários mantendo os ids** (recomendado) | Copiar só os dados de `auth.users` e `auth.identities` do antigo para o novo, antes dos dados do app | Ninguém refaz cadastro. As senhas continuam valendo, porque o hash vai junto. Todos os dados do app ficam ligados aos mesmos ids | O schema `auth` do projeto novo pode ter colunas diferentes do antigo (versões diferentes do Auth), então a cópia precisa listar as colunas **[conferir na execução]**. Todos precisam entrar de novo, porque as sessões e o segredo dos tokens mudam |
| **B. Recriar as contas** | Cada pessoa se cadastra de novo; um script troca o id antigo pelo novo em todas as colunas acima | Não mexe no schema `auth` | Cada jogador refaz o cadastro, e é preciso uma tabela de "id antigo → id novo" sem erro. Mais risco de deixar dado órfão |

Nos dois casos, **todos precisam fazer login de novo** depois da troca.

O usuário de teste `admin123@gmail.com` (Etapa 2) vem junto no caminho A. No B, recrie pela Admin API (service role do projeto novo).

---

## 5. Storage

### O que recriar
**Os buckets e as policies vêm prontos com as migrations** (0004, 0009 e 0013 criam; 0025 aplica os limites e as policies da Etapa 2A):

| Bucket | Público | Limite | Tipos | Caminho |
|---|---|---|---|---|
| `scene-backgrounds` | sim | 3 MB | png, jpeg, webp | `<mesa>/background` |
| `info-images` | sim | 2 MB | png, jpeg, webp | `<mesa>/<info>` |
| `character-images` | sim | 1 MB | png, jpeg, webp | `<mesa>/<personagem>/image` |

As 12 policies: leitura só para o Mestre (fundo e infos) ou para dono-membro e Mestre (personagem), e escrita só no caminho exato. **Nada disso precisa ser feito no painel**, se as migrations rodarem sem erro (risco R2).

### Os arquivos já enviados importam? Sim
- **As URLs estão gravadas no banco**, com o endereço do projeto antigo:
  - `personagens.imagem_url`;
  - `infos.imagem_url`;
  - `cenas.fundo_url`.
- Copiar só os dados faz essas linhas continuarem apontando para o projeto antigo. Funcionaria enquanto o antigo existir, mas as imagens ficariam fora do novo, e as policies do novo não valeriam para elas.
- **É preciso:**
  1. copiar os arquivos dos 3 buckets para o novo, **mantendo o mesmo caminho**;
  2. trocar o começo das URLs nessas 3 colunas para o endereço do projeto novo, mantendo o `?v=`.
- **Volume:** pequeno (poucas mesas, imagens de até 4 MB as antigas e reduzidas as novas).
- **Arquivos órfãos de mesas já apagadas** (`0a4f…`, `1f43…`, `eed98953…`, citados na Etapa 2A) **não precisam ir**. Copie só as pastas de mesas que existem.

---

## 6. Realtime

**Tabelas na publicação `supabase_realtime`** (todas com `REPLICA IDENTITY FULL`, vindas das migrations):
- `cenas`: grid, fundo e combate (`table-canvas.tsx:108`);
- `tokens`: posição no mapa (`table-canvas.tsx:120`);
- `mensagens`: chat, novas e apagadas (`use-chat.ts:51` e `:76`).

**Canais usados pelo cliente** (todos públicos, sem `private: true`):

| Canal | Tipo | Arquivo |
|---|---|---|
| `scene:<cena>` | postgres_changes (`cenas`, `tokens`) | `table-canvas.tsx` |
| `chat:<mesa>` | postgres_changes (`mensagens`) | `use-chat.ts` |
| `characters:<mesa>` | broadcast ("ficha mudou") | `use-character-channel.ts` |
| `infos:<mesa>` | broadcast | `use-infos.ts` |
| `presence:mesa:<mesa>` | presence (quem está online) | `online-panel.tsx` |

**No painel:**
- O postgres_changes respeita o RLS e precisa que o papel `authenticated` tenha `SELECT` nessas tabelas (risco R3).
- Os canais de broadcast e presence são públicos. Se o projeto novo vier com "só canais privados" ligado em Realtime → Settings, eles param **[conferir no novo; deixe igual ao antigo]**.

---

## 7. Riscos e ordem dos passos

### Riscos
- **R1. Escrita durante a troca.** O que for gravado no antigo depois da cópia se perde. Mitigação: combinar uma janela sem sessão de jogo, e copiar e trocar dentro dela.
- **R2. Migrations no projeto novo.** Inserir buckets e policies no schema `storage` pode exigir permissão que o `postgres` não tenha no projeto novo. Mitigação: o passo 4 roda primeiro num banco vazio e confere. Se falhar, os buckets e as policies passam a ser criados por outro caminho (decidir na hora, sem tocar no antigo).
- **R3. Permissões padrão de tabelas novas.** Nenhuma migration dá `GRANT`; hoje o app depende do padrão do Supabase dar `SELECT` ao `authenticated` em tabelas novas do `public`. Se o projeto novo vier sem isso, o servidor continua funcionando (conexão com privilégio), mas **o Realtime para em silêncio**: chat, mapa e combate não atualizam ao vivo. Verificação: o teste de dois navegadores no passo 9.
- **R4. Usuários (§4).** Diferenças no schema `auth` entre versões. Mitigação: a cópia lista as colunas, e o teste é fazer login com uma conta existente.
- **R5. Texto do livro.** Seed rodado fora da sua máquina deixa só os resumos. Mitigação: seed local ou cópia das tabelas do catálogo, e contagem e amostra no passo 5.
- **R6. URLs das imagens.** Se esquecer de reescrever, as fichas mostram imagem do antigo e quebram quando o antigo for desligado. Mitigação: verificar que nenhuma linha contém o ref antigo.
- **R7. `TEST_DB_REF`.** Rodar `test:db` contra o novo se ele for produção. Mitigação: não marcar o novo (§1).
- **R8. Região da Vercel.** O ganho de latência só vem se as funções da Vercel também estiverem em São Paulo (`gru1`). Com as funções em Washington (`iad1`, o padrão) e o banco em `sa-east-1`, a latência **piora** **[conferir a região atual no painel da Vercel]**.
- **R9. Projeto novo parado.** O plano gratuito pausa o projeto depois de 7 dias sem uso. Isso já valia antes; o ping por cron (relatório da Fase 1, item 3) continua pendente.

### Ordem dos passos
Durante os passos 1 a 8 **o antigo não muda**: a Vercel continua apontando para ele. Só o passo 9 troca.

| # | Passo | Verificação ao fim | Como voltar |
|---|---|---|---|
| 0 | **Backup do antigo**: dump completo (schema e dados, incluindo `auth` e `storage.objects`) e cópia dos arquivos dos 3 buckets para uma pasta fora do git. Avisar o grupo da janela sem jogo | O dump abre e tem as tabelas e as contagens esperadas. A pasta tem os arquivos de cada mesa existente | Nada a desfazer (só leitura) |
| 1 | **Criar o projeto** em `sa-east-1` na outra conta. Guardar a senha do banco num gerenciador de senhas | O painel mostra a região South America (São Paulo) | Apagar o projeto novo |
| 2 | **Auth no painel** (§4): provider, confirmação, Site URL, Redirect URLs, modelos de e-mail, SMTP, política de senha | Comparar tela a tela com o antigo | Ajustar no painel |
| 3 | **Realtime e Data API no painel** (§6, R3): deixar iguais ao antigo | Comparar com o antigo | Ajustar no painel |
| 4 | **Schema**: com um arquivo de ambiente separado apontando o `DIRECT_URL` para o novo, rodar `npm run db:migrate` | 27 linhas em `drizzle.__drizzle_migrations`; as tabelas do `schema.ts`; RLS ligado nas mesmas tabelas que no antigo; 12 policies em `storage.objects`; 3 buckets com os limites; publicação com `cenas`, `tokens` e `mensagens`; comparação de schema `public` com o antigo sem diferenças | Apagar e recriar o projeto novo (ou dropar o schema e rodar de novo) |
| 5 | **Catálogo**: `npm run db:seed` na sua máquina (com `manual/textos-livro.json`), ou cópia das 11 tabelas do antigo | Mesmas contagens nas 11 tabelas; amostra de magia e habilidade com o texto completo | Rodar o seed de novo (ele apaga e recarrega) |
| 6 | **Usuários** (§4, caminho A ou B) | Mesmo número de usuários; login com uma conta real no app rodando localmente contra o novo | Apagar os usuários copiados no novo |
| 7 | **Dados do app**, só dados, nesta ordem por causa das chaves estrangeiras: `perfis` → `mesas` → `membros` → `personagens` → `cenas` → `tokens` → `infos` → `mensagens` | Contagem igual por tabela; uma ficha abre sem erro; inventário, notas e combate presentes | Apagar os dados dessas tabelas no novo e repetir |
| 8 | **Imagens**: copiar os arquivos dos 3 buckets (mesmo caminho) e reescrever as URLs nas 3 colunas (§5) | Mesmo número de arquivos por bucket (sem os órfãos); nenhuma linha com o ref antigo; as imagens abrem pela URL nova; a listagem anônima volta vazia | Reescrever as URLs de volta; apagar os arquivos no novo |
| 9 | **Troca**: novos valores no `.env.local` e nas variáveis da Vercel (Production, Preview e Development); região das funções em `gru1`; redeploy | Em produção: cadastro novo (o e-mail chega e o link confirma); login; abrir a mesa; **dois navegadores** (chat, mover token, iniciar combate, ver o outro online); enviar e apagar imagem; `npm run typecheck`, `test` e `build` | Voltar as variáveis da Vercel e do `.env.local` para os valores antigos e fazer redeploy. O antigo está intacto, mas o que foi escrito no novo depois da troca não volta |
| 10 | **Observação** (ex.: 1–2 semanas de jogo) com o antigo parado no ar | Uso no painel do novo; sem erro nos logs da Vercel | Mesmo do passo 9 |
| 11 | **Desligar o antigo**: primeiro pausar, e só depois de um tempo, apagar. Remover a `TEST_DB_REF` antiga do `.env.local` | O app não faz nenhuma chamada ao host antigo | Despausar o antigo |

---

## 8. O que dá para automatizar e o que é à mão

**Dá para automatizar por script** (ficam para a etapa de execução, com sua aprovação):
- Passo 0: o dump do antigo (`pg_dump` pelo pooler em modo *session*) e o download dos arquivos dos 3 buckets (com a service role do antigo).
- Passo 4: `npm run db:migrate` contra o novo, mais um script de conferência (contagens, policies, buckets, publicação e comparação de schema).
- Passo 5: `npm run db:seed`, ou a cópia das 11 tabelas.
- Passo 6, caminho A: cópia de `auth.users` e `auth.identities` com as colunas listadas.
- Passo 7: cópia só de dados, na ordem das chaves estrangeiras, e conferência das contagens.
- Passo 8: envio dos arquivos para o novo (service role do novo), reescrita das URLs e conferência.
- Passo 9: os testes de dois navegadores podem ser roteiros no Chrome. O e-mail de confirmação de verdade precisa de você.

**Precisa ser à mão no painel:**
- Criar o projeto na outra conta e escolher `sa-east-1` (passo 1).
- Auth inteiro (passo 2): providers, URL Configuration, modelos de e-mail, SMTP, política de senha, rate limits.
- Realtime Settings e Data API (passo 3).
- Pegar as connection strings e as chaves do projeto novo e colar no `.env.local` e na Vercel (passo 9). **Isso fica com você**: são segredos.
- Região das funções na Vercel (Settings → Functions) e o redeploy (passo 9).
- Pausar e, depois, apagar o projeto antigo (passo 11).
- Avisar o grupo: janela sem jogo e novo login.

### Decisões que preciso de você antes de executar
1. **Usuários:** caminho A (copiar mantendo os ids) ou B (recadastro)?
2. **O projeto novo é só produção?** Se sim, o `test:db` fica sem banco liberado, a menos que exista um projeto de dev separado.
3. **SMTP próprio** ou o padrão do Supabase?
4. **Janela de migração:** quando não haverá sessão de jogo?
5. **Domínio de produção e previews** que vão nas Redirect URLs.
