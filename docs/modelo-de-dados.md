# Modelo de dados — Reinos de Ferro TabletopVTT

Status: atualizado em 2026-12-14. As tabelas abaixo são as que existem no banco (`src/lib/db/schema.ts` é a referência; migrations em `drizzle/`). A seção 7 lista o que ainda **não** existe.

Base: `docs/regras-rpg.md` e `docs/regras/`. CLAUDE.md §9 a §14: regras como dados, catálogo x instância, derivados calculados pelo engine, backend como autoridade.

## 1. Princípios

1. **Catálogo x instância.** Definições vêm do manual e são iguais para todas as mesas (só leitura pelo servidor). O que muda na partida (dano, posição, ações gastas, munição) pertence a uma linha de instância, dentro de uma mesa.
2. **Nada derivado é gravado.** DEF, ARM, iniciativa, VON, ACO, ADI, totais de perícia, espiral, estágio (Herói/Veterano/Épico) e o que cada valor soma são calculados pelo engine (`src/lib/engine/character.ts`), a partir das escolhas e do estado gravados.
3. **Regras como dados.** Efeitos, pré-requisitos e tipos de item ficam em jsonb validado por zod. Nunca código.
4. **Identificador estável.** Toda linha do catálogo tem `id` (slug, ex.: `armadura-completa`). A ficha guarda esse `id`.
5. **Tudo da partida pertence a uma mesa** (`mesa_id`). Quem não participa não vê nada.

## 2. Contas e mesas

| Tabela | Colunas | Observação |
|---|---|---|
| `perfis` | `id` (= id do Supabase Auth, FK `auth.users` com CASCADE), `nome` (apelido), `criado_em` | apelido de 2 a 60 caracteres, sem espaço nas pontas e sem `@`; único sem diferenciar maiúsculas, acentos e espaços (índice `perfis_apelido_unico`). Criado pela trigger `criar_perfil` junto com a conta |
| `mesas` | `id`, `nome` (até 60), `descricao` (até 300), `dono_id` (= Mestre), `codigo_convite` (único), `criado_em` | até 10 mesas por usuário (trigger). Papel não é gravado: dono = Mestre, demais = Jogador |
| `membros` | `mesa_id` + `usuario_id` (PK), `entrou_em`, `chat_limpo_em` | `chat_limpo_em` = "limpar chat" pessoal |
| `mensagens` | `id`, `mesa_id`, `autor_id` (null se a conta foi apagada), `autor_nome`, `texto` (até 2000), `rolagem` (jsonb: título, total, nome, detalhe e dados; cartão do chat), `registro` (jsonb: personagem, campo e valor de antes, para edição manual), `criado_em` | só as últimas 100 por mesa (`CHAT_LIMIT`, apagadas no envio). Única tabela de chat no Realtime |

## 3. Personagens

| Tabela | Colunas | Observação |
|---|---|---|
| `personagens` | `id`, `mesa_id`, `dono_id`, `nome` (até 80), `escolhas` (jsonb), `detalhes` (jsonb, até 12 KiB), `imagem_url`, `estado` (jsonb), `notas` (jsonb), `xp` (0 a 1000), `dinheiro` (numeric 10,1; 0 a 1.000.000), `inventario` (jsonb), `equipamento` (jsonb, até 16 KiB), `negociacao` (jsonb), `atualizado_em`, `criado_em` | até 30 por mesa. Índices por mesa e por dono |

- **`escolhas`**: ids do catálogo escolhidos na criação (raça, arquétipo, carreiras, variantes, perícias, magias e as demais escolhas do passo a passo) e as progressões já escolhidas (`advances`, só acréscimo, revalidadas pelo engine a cada montagem).
- **`detalhes`**: nome, idade, nacionalidade, filiação, organização, altura, peso, aparência e crimes. Dono e Mestre editam.
- **`estado`** (até o schema `characterStateSchema`):
  - `marks`: 6 números, marcas de dano por ramo da espiral vital (1-2 Físico, 3-4 Agilidade, 5-6 Intelecto);
  - `actionsUsed`: ações gastas no turno (`quick`, `attack`, `full` e `extra:<habilidade>`);
  - `magic`: `focus`, `fatigue`, `exhausted` (foco, fadiga e rodadas de exaustão; só o servidor muda).
- **`notas`**: lista de `{ id, title, content }`, até 30 por personagem e 512 KiB.
- **`inventario`**: lista de `{ id, qty }` (item da Lista de Preços) ou `{ custom, name, description, qty, price? }` (item de texto, até 50 por personagem). Possuído = no inventário; equipado, vestido e na mão ficam em `equipamento`.
- **`equipamento`** (fatia 1c, migration 0045; schema `equipmentStateSchema` em `engine/equipment.ts`): `{ armor, items, loose }`. `armor`: a armadura vestida (uma só). `items`: até 60 registros `{ key, hand?, loaded? }`, um por cópia física (duas pistolas = dois registros, cada uma com mão e carga); `hand`: `main`, `off` ou `both`; sem `loaded` = carregada (regra da casa). `loose`: tiros soltos do pacote de munição aberto, por item. Lido com `readEquipment`, que corta o que saiu do inventário (venda, quantidade) e corrige registro por registro. Só o servidor grava (`equipItem`), junto com `inventario` (munição) e `estado` (ações), numa gravação condicional.
- **`equipamentos.numeros`** (catálogo, 0045): números do livro por item (armadura, modos da arma, escudo, granada, acessório, munição), gravados pelo seed a partir de `data/catalog/equipment.json`.
- **`negociacao`**: última rolagem de Negociação (% de compra e de venda), válida enquanto a Loja está aberta.
- **`xp`**: dado pelo Mestre (livro, p. 151). Estágio: Herói até 49, Veterano de 50 a 99, Épico a partir de 100 (decisão do usuário; o livro não diz, ver §8).

## 4. Mapa e combate

| Tabela | Colunas | Observação |
|---|---|---|
| `cenas` | `id`, `mesa_id` (UNIQUE: uma por mesa), `nome` (até 60), `tamanho_grid` (só 16 a 160 px em valores que dividem 1440), `fundo_url`, `fundo_largura`, `fundo_altura` (ou os dois nulos, ou os dois > 0), `versao`, `criado_em` | `versao` sobe por trigger a cada mudança no mapa (tokens, combate, grid, fundo, revelar criatura). Renomear o personagem ou trocar a foto dele sobe a versão das cenas onde ele tem token, no mesmo comando (`saveShown`). É o aviso do Realtime. Só leitura pelo cliente |
| `tokens` | `id`, `cena_id`, `personagem_id` **ou** `instancia_id` (exatamente um), `x`, `y` (casa, 0 a 1000) | um por personagem e um por instância de criatura, por cena. Casa válida é conferida pelo tabuleiro (`boardCells`), no servidor. Só o servidor lê: sem policy, sem GRANT, fora do Realtime |
| `combates` | `cena_id` (PK), `estado` (jsonb, até 64 KiB) | uma linha por cena com combate. Sem linha = sem combate. Só o servidor lê e grava |

**`combates.estado`**: `{ round, turn, order, surprise? }`.
- `order`: itens `{ tipo: "personagem" | "criatura", id, rolls, bonus, total }` (iniciativa, na mesma ordem para os dois tipos). Não guarda nome: o `sceneView` lê o nome atual pelo id. Combate gravado antes pode ter `name`; a visão ignora.
- `surprise`: `{ side: "personagens" | "criaturas" }`, durante a rodada surpresa (emboscada, p. 197).
- `hiddenTurn`: só existe na visão do jogador (`combatFor`), quando a vez é de uma criatura oculta. **Nunca é gravado.**

**Decisão: estado do turno.** As ações gastas ficam em `personagens.estado.actionsUsed` e em `criaturas_instancias.estado.actionsUsed`. O servidor zera as ações de quem começa a vez no mesmo comando SQL que passa a vez (`saveTurn`). Em combate, o jogador só acrescenta ação gasta; só o Mestre devolve uma ação gasta (commit f34179f). Fora do combate, a economia de ações não é aplicada.

## 5. Bestiário e criaturas na mesa

| Tabela | Colunas | Observação |
|---|---|---|
| `criaturas` (catálogo) | `id` (slug), `nome`, `pagina`, `pe`, `ficha` (jsonb: bloco completo, com espólios e conhecimento) | 17 criaturas (pp. 329-335). Só o servidor lê |
| `criaturas_instancias` | `id`, `mesa_id`, `criatura_id` (slug, sem FK: o seed recarrega o catálogo), `numero` (> 0; único por mesa e tipo), `oculta` (nasce `true`), `estado` (jsonb, até 4 KiB), `criado_em` | "Thrullg #2". Até 50 por mesa. Cada instância tem estado próprio |
| `imagens_criaturas` | `mesa_id` + `criatura_id` (PK), `caminho`, `imagem_url`, `atualizado_em` | imagem por **tipo** na mesa: todas as instâncias usam a mesma. Fica mesmo sem nenhuma instância |
| `imagens_criaturas_reservas` | `caminho` (PK; só `<mesa>/criaturas/<uuid>` da própria mesa), `mesa_id`, `criado_em` | reserva do nome antes do envio ao Storage (0043). Até 30 por mesa (trigger). Sai quando o arquivo é apagado |

- `criaturas_instancias.estado` (`CreatureState`): `damage` (vitalidade simples em PV), `marks` (espiral, 6 ramos, nas criaturas que têm), `actionsUsed`.
- `oculta`: a criatura oculta não chega ao jogador (nem id, nome, casa, ordem na iniciativa nem imagem). Revelar e ocultar são lote com um aviso só (0040).

## 6. Infos e catálogo

| Tabela | Colunas | Observação |
|---|---|---|
| `infos` | `id`, `mesa_id`, `tipo` (`image` ou `note`), `nome` (até 60), `descricao` (até 5000), `imagem_url`, `criado_por` (null = do Mestre), `oculta`, `criado_em` | até 100 por mesa. Info criada pelo Mestre nasce oculta. Só o Mestre cria imagem; jogador cria nota. Leitura pela policy (oculta só para o Mestre) |

**Catálogo** (`data/catalog/*.json` → uma tabela por tipo; seed por `npm run db:seed`, que apaga e recarrega numa transação). Sem RLS de leitura: só o servidor lê. Cada linha tem `id`, `nome`, `pagina` e colunas reais; regras aninhadas ficam em jsonb.

| Tabela | Conteúdo |
|---|---|
| `racas` | atributos por estágio, arquétipos, idiomas, concede, restrições |
| `arquetipos` | regras, benefícios |
| `carreiras` | pré-requisitos, iniciais (com escolhas), progressão, variantes (Feiticeiro, Sacerdote) |
| `pericias` | categoria, atributo, várias vezes, sem treino |
| `habilidades` | pré-requisitos (texto), repetível, texto |
| `magias` | custo, alcance, área, POD, manutenção, ofensiva |
| `listas_de_magias` | magias por carreira, elemento ou divindade |
| `conexoes` | tipos de conexão (texto) |
| `acoes` | custo (rápida, ataque, completa), sem custo com, custo alternativo |
| `progressao` | tabela de progressão por XP e limite de perícia por estágio |
| `equipamentos` | Lista de Preços (294 itens): categoria, preço em CO, preço mínimo, acréscimo, tipo de armadura, `detalhes` |

- Texto do livro não vai ao repositório: o seed usa `manual/textos-livro.json` (fora do git) se existir, senão mantém o texto que já está no banco.

## 7. Ainda não existe no banco

Desenho original (`docs/modelo-de-dados.md` antes desta revisão): supertipo `actors`, `combat_participants`, `active_effects`, `game_events`, `conditions`, `chassis`, `cortexes` e `giant_instances` (gigantes-a-vapor). Nenhum foi criado. Quando uma dessas funcionalidades entrar, a tabela entra na mesma migration que a usa (CLAUDE.md §3).

Também não existe: efeitos reais de buffs e debuffs (hoje só aparecem na ficha), equipar item (DEF e ARM por equipamento), munição, usado e refinado, estatísticas de arma e armadura, custo de manutenção de magia por rodada.

## 8. Decisões e pendências

**Decididas**
- Estágio por XP: Herói até 49, Veterano de 50 a 99, Épico a partir de 100 (decisão do usuário, etapa 25). A tabela de Épico repete a do Veterano de 5 em 5 (100 a 145). O livro imprime a tabela igual, mas não diz quando passa de Veterano para Épico.
- Papel Mestre/Jogador derivado do dono da mesa; sem coluna.
- Uma cena por mesa; uma linha por cena no combate.
- Tetos por conta e por mesa em triggers (ver `docs/arquitetura.md` §4 e §12).

**Pendentes**
- Ramo da espiral que recebe o círculo extra quando o atributo é ímpar. O livro diz "o mais igualmente possível"; o código usa o ramo de número menor. Fica numa constante do engine.
- Arredondamento de ",5" e ARM contra fogo e corrosão: decisões de engine (`docs/regras-rpg.md` §5).
- Tokens empilhados: ao recolocar tokens com grid ou fundo, dois podem cair na mesma casa (nada impede hoje).
- Catálogo próprio de uma mesa (regras da casa) não modelado.
- Companhia de aventureiros (regras/02) entra só se for pedida.
