import { boolean, check, index, integer, jsonb, numeric, pgEnum, pgPolicy, pgTable, primaryKey, text, timestamp, unique, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { sql, type SQL } from "drizzle-orm";
import type { Archetype, Career, Equipment, EquipmentStats, Progression, Race, Skill, Action, CreatureEntry } from "../catalog/schemas";
import type { CombatState } from "../engine/combat";
import type { CreatureState } from "../engine/creature";
import { GRID_SIZES } from "../mesas/map.ts"; // com .ts: o seed (Node, sem bundler) importa este arquivo

// Banco em português; as chaves em TypeScript ficam como o código já usa.
// O backend acessa tudo pela conexão privilegiada (ignora RLS). As policies são defesa em profundidade
// para quem consultar o Supabase direto, e para o Realtime, que respeita RLS.

/** Tamanho máximo de um texto (em caracteres), igual ao zod de quem grava. */
const maxChars = (name: string, column: unknown, max: number) => check(name, sql`char_length(${column}) <= ${sql.raw(String(max))}`);
/** Teto em bytes de um jsonb: o maior caso real (todos os tetos cheios, texto de 3 bytes por caractere) com folga. */
const maxBytes = (name: string, column: unknown, bytes: number) => check(name, sql`octet_length(${column}::text) <= ${sql.raw(String(bytes))}`);

const createdAt = () => timestamp("criado_em", { withTimezone: true }).notNull().defaultNow();
const isMember = (tableId: unknown) =>
  sql`exists (select 1 from membros m where m.mesa_id = ${tableId} and m.usuario_id = (select auth.uid()))`;
const isMaster = (tableId: unknown) => sql`exists (select 1 from mesas g where g.id = ${tableId} and g.dono_id = (select auth.uid()))`;

/**
 * Chave do apelido: sem espaços nas pontas, minúsculas e sem acento ("João" = "joao" = " JOAO "). Usada no índice
 * único e na busca do login, então o que o banco considera repetido é exatamente o que o login encontra.
 * translate() em vez da extensão unaccent: é imutável (vale em índice) e não exige extensão.
 */
export const nicknameKey = (value: SQL) =>
  sql`lower(translate(btrim(${value}), 'ÁÀÂÃÄÅáàâãäåÉÈÊËéèêëÍÌÎÏíìîïÓÒÔÕÖóòôõöÚÙÛÜúùûüÇçÑñÝýÿ', 'AAAAAAaaaaaaEEEEeeeeIIIIiiiiOOOOOoooooUUUUuuuuCcNnYyy'))`;

/**
 * Dados do usuário (espelha `auth.users`, com FK e ON DELETE CASCADE na migration 0032; criado pela trigger
 * `criar_perfil` no cadastro). `nome` é o apelido: único (ver nicknameKey) e usado para entrar.
 */
export const profiles = pgTable(
  "perfis",
  {
    id: uuid("id").primaryKey(),
    displayName: text("nome").notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex("perfis_apelido_unico").on(nicknameKey(sql`${t.displayName}`)),
    // 2 a 60, sem espaço nas pontas, sem "@" (o login trata "@" como e-mail).
    check("perfis_nome_valido", sql`char_length(${t.displayName}) between 2 and 60 and ${t.displayName} = btrim(${t.displayName}) and position('@' in ${t.displayName}) = 0`),
    pgPolicy("perfis_ler_proprio", { for: "select", to: "authenticated", using: sql`(select auth.uid()) = ${t.id}` }),
    // Sem policy de UPDATE: o apelido muda só pelo servidor (perfis_editar_proprio saiu na 0044; não havia GRANT).
  ],
).enableRLS();

/** Mesa. Quem criou (`ownerId`) é o Mestre; os demais membros são Jogadores (papel não é gravado). */
export const gameTables = pgTable(
  "mesas",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    name: text("nome").notNull(),
    description: text("descricao"),
    ownerId: uuid("dono_id").notNull().references(() => profiles.id, { onDelete: "cascade" }),
    inviteCode: text("codigo_convite").notNull().unique(),
    createdAt: createdAt(),
  },
  (t) => [
    maxChars("mesas_nome_tamanho", t.name, 60),
    maxChars("mesas_descricao_tamanho", t.description, 300),
    index("mesas_dono_idx").on(t.ownerId),
    pgPolicy("mesas_ler_membro", { for: "select", to: "authenticated", using: isMember(t.id) }),
  ],
).enableRLS();

/** Participantes da mesa (o criador também). `chatClearedAt`: "limpar chat" só para esta pessoa. */
export const gameTableMembers = pgTable(
  "membros",
  {
    tableId: uuid("mesa_id").notNull().references(() => gameTables.id, { onDelete: "cascade" }),
    userId: uuid("usuario_id").notNull().references(() => profiles.id, { onDelete: "cascade" }),
    joinedAt: timestamp("entrou_em", { withTimezone: true }).notNull().defaultNow(),
    chatClearedAt: timestamp("chat_limpo_em", { withTimezone: true }),
  },
  (t) => [
    primaryKey({ columns: [t.tableId, t.userId] }),
    index("membros_usuario_idx").on(t.userId),
    pgPolicy("membros_ler_proprio", { for: "select", to: "authenticated", using: sql`(select auth.uid()) = ${t.userId}` }),
  ],
).enableRLS();

/** `dice`: os dados rolados, para marcar falha/sucesso automático e crítico (p. 194). */
/** Edição manual registrada no chat: personagem, campo e o valor de ANTES da primeira mudança da sequência. */
export type ManualLog = { character: string; field: string; from: string };

export type ChatRoll = { title: string; total: number; label: string; detail: string; dice?: number[] };

/** Chat da mesa. Só as últimas mensagens ficam (src/lib/mesas/chat.ts apaga as antigas). */
export const chatMessages = pgTable(
  "mensagens",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tableId: uuid("mesa_id").notNull().references(() => gameTables.id, { onDelete: "cascade" }),
    /** Null quando a conta foi apagada: a mensagem fica, com o nome guardado em `autor_nome`. */
    authorId: uuid("autor_id").references(() => profiles.id, { onDelete: "set null" }),
    authorName: text("autor_nome").notNull(),
    content: text("texto").notNull(),
    /** Rolagem (cartão no chat: título, total, nome, detalhe dos dados). `texto` guarda a versão em texto. */
    roll: jsonb("rolagem").$type<ChatRoll>(),
    /** Registro de edição manual do jogador: junta mudanças seguidas do mesmo campo numa linha (src/lib/mesas/chat.ts). */
    log: jsonb("registro").$type<ManualLog>(),
    createdAt: createdAt(),
  },
  (t) => [
    index("mensagens_mesa_criado_idx").on(t.tableId, t.createdAt),
    maxChars("mensagens_texto_tamanho", t.content, 2000), // o chat aceita 1000; cartões de rolagem são do servidor
    pgPolicy("mensagens_ler_membro", { for: "select", to: "authenticated", using: isMember(t.tableId) }),
  ],
).enableRLS();

/**
 * Bestiário (pp. 328-335; seed de data/catalog/creatures.json). Só o servidor lê, para o Mestre (aba Mestre): sem
 * policy e sem GRANT, como o resto do catálogo. `ficha` = a ficha inteira, já com Espólios e Conhecimento.
 */
export const creatures = pgTable("criaturas", {
  slug: text("id").primaryKey(),
  name: text("nome").notNull(),
  sourcePage: integer("pagina").notNull(),
  pe: integer("pe").notNull(),
  sheet: jsonb("ficha").$type<CreatureEntry>().notNull(),
}).enableRLS();

// ---------------------------------------------------------------------------------------------
// Catálogo do manual: igual para todas as mesas, só leitura para o app. Fonte: data/catalog/*.json,
// carregado por `npm run db:seed`. `id` é o identificador que a ficha guarda. Sem policy: só o backend lê.

export const races = pgTable("racas", {
  slug: text("id").primaryKey(),
  name: text("nome").notNull(),
  sourcePage: integer("pagina").notNull(),
  attributes: jsonb("atributos").$type<Race["attributes"]>().notNull(),
  archetypes: text("arquetipos").array().notNull(),
  languages: text("idiomas").notNull(),
  features: text("caracteristicas").notNull(),
  grants: jsonb("concede").$type<Race["grants"]>().notNull(),
  restrictions: jsonb("restricoes").$type<Race["restrictions"]>().notNull(),
  heightWeightNote: text("altura_peso"),
}).enableRLS();

export const archetypes = pgTable("arquetipos", {
  slug: text("id").primaryKey(),
  name: text("nome").notNull(),
  sourcePage: integer("pagina").notNull(),
  rules: text("regras").array().notNull(),
  benefits: jsonb("beneficios").$type<Archetype["benefits"]>().notNull(),
}).enableRLS();

export const careers = pgTable("carreiras", {
  slug: text("id").primaryKey(),
  name: text("nome").notNull(),
  sourcePage: integer("pagina").notNull(),
  prerequisites: jsonb("pre_requisitos").$type<Career["prerequisites"]>().notNull(),
  initialOnly: boolean("apenas_inicial").notNull(),
  focalizer: boolean("focalizador").notNull(),
  special: text("especial"),
  initial: jsonb("inicial").$type<Career["initial"]>().notNull(),
  progression: jsonb("progressao").$type<Career["progression"]>().notNull(),
  notes: text("notas").array().notNull(),
  grantsBenefits: text("concede_beneficios").array(),
  secondCareerOneOf: text("segunda_carreira_uma_de").array(),
  variantLabel: text("rotulo_variante"),
  variants: jsonb("variantes").$type<NonNullable<Career["variants"]>>(),
}).enableRLS();

export const skills = pgTable("pericias", {
  slug: text("id").primaryKey(),
  name: text("nome").notNull(),
  category: text("categoria").$type<Skill["category"]>().notNull(),
  attribute: text("atributo").notNull(),
  attributeText: text("atributo_texto").notNull(),
  multiChoice: boolean("varias_vezes").notNull(),
  untrained: boolean("sem_treino").notNull(),
  sourcePage: integer("pagina"),
  text: text("texto").notNull(),
}).enableRLS();

export const abilities = pgTable("habilidades", {
  slug: text("id").primaryKey(),
  name: text("nome").notNull(),
  prerequisites: text("pre_requisitos"),
  text: text("texto").notNull(),
  repeatable: boolean("repetivel").notNull(),
  sourcePage: integer("pagina"),
}).enableRLS();

export const spells = pgTable("magias", {
  slug: text("id").primaryKey(),
  name: text("nome").notNull(),
  sourcePage: integer("pagina"),
  cost: integer("custo").notNull(),
  costVariable: boolean("custo_variavel").notNull(),
  range: text("alcance").notNull(),
  area: text("area").notNull(),
  pod: jsonb("pod").$type<number | string | null>(),
  sustainable: boolean("manutencao").notNull(),
  offensive: boolean("ofensiva"),
  offensiveText: text("ofensiva_texto").notNull(),
  text: text("texto").notNull(),
}).enableRLS();

export const spellLists = pgTable("listas_de_magias", {
  slug: text("id").primaryKey(),
  name: text("nome").notNull(),
  entries: text("magias").array().notNull(),
}).enableRLS();

export const connections = pgTable("conexoes", {
  slug: text("id").primaryKey(),
  name: text("nome").notNull(),
}).enableRLS();

export const actions = pgTable("acoes", {
  slug: text("id").primaryKey(),
  name: text("nome").notNull(),
  cost: text("custo").$type<Action["cost"]>().notNull(),
  note: text("nota"),
  freeWith: jsonb("sem_custo_com").$type<Action["freeWith"]>().notNull(),
  altCost: jsonb("custo_alternativo").$type<NonNullable<Action["altCost"]>>(),
  sourcePage: integer("pagina").notNull(),
}).enableRLS();

/** Tabela de progressão por XP (uma linha, id "padrao"). */
export const progression = pgTable("progressao", {
  id: text("id").primaryKey(),
  source: text("fonte").notNull(),
  skillMaxLevelByStage: jsonb("nivel_max_pericia").$type<Progression["skillMaxLevelByStage"]>().notNull(),
  creationAttributePoints: integer("pontos_atributo_criacao").notNull(),
  creationFacadePoints: integer("pontos_facanha_criacao").notNull(),
  table: jsonb("tabela").$type<Progression["table"]>().notNull(),
  grants: jsonb("concessoes").$type<Progression["grants"]>().notNull(),
}).enableRLS();

/** Lista de Preços do livro (pp. 241-245). Preço em coroas de ouro (CO). */
export const equipment = pgTable("equipamentos", {
  slug: text("id").primaryKey(),
  name: text("nome").notNull(),
  category: text("categoria").$type<Equipment["category"]>().notNull(),
  price: integer("preco").notNull(),
  minimum: boolean("preco_minimo").notNull().default(false), // "5+ CO"
  addOn: boolean("acrescimo").notNull().default(false), // "+10 CO" sobre outro item
  armorType: text("tipo_armadura").$type<NonNullable<Equipment["armorType"]>>(),
  details: jsonb("detalhes").$type<NonNullable<Equipment["details"]>>(),
  sourcePage: integer("pagina"),
  /** Números da arma, armadura, escudo, acessório ou munição (sem texto do livro): `equipment.json` → `stats`. */
  stats: jsonb("numeros").$type<EquipmentStats>(),
}).enableRLS();

// ---------------------------------------------------------------------------------------------

/**
 * Personagem. Guarda só as ESCOLHAS (ids do catálogo), os detalhes narrativos, o estado da sessão
 * (dano, ações gastas), as notas do jogador, o dinheiro e o inventário (ids do catálogo). Tudo que é calculado (DEF, ARM, perícias…) o engine
 * monta na hora (src/lib/engine/character.ts).
 */
export const characters = pgTable(
  "personagens",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tableId: uuid("mesa_id").notNull().references(() => gameTables.id, { onDelete: "cascade" }),
    ownerId: uuid("dono_id").notNull().references(() => profiles.id, { onDelete: "cascade" }),
    name: text("nome").notNull(),
    choices: jsonb("escolhas").notNull(),
    details: jsonb("detalhes").notNull(),
    imageUrl: text("imagem_url"), // Storage `character-images/<mesa>/<personagem>/image`
    state: jsonb("estado").notNull().default({}),
    notes: jsonb("notas").$type<CharacterNote[]>().notNull().default([]),
    /** XP total, dado pelo Mestre (livro, p. 151). As progressões que ele libera são escolhas da ficha. */
    xp: integer("xp").notNull().default(0),
    /** Coroas de ouro, com uma casa decimal. Começa com as CO das carreiras (livro). */
    money: numeric("dinheiro", { precision: 10, scale: 1, mode: "number" }).notNull().default(0),
    /** Equipamentos possuídos: id do catálogo e quantidade. */
    inventory: jsonb("inventario").$type<InventoryItem[]>().notNull().default([]),
    /** O que está vestido, equipado e na mão, com a carga das armas (src/lib/engine/equipment.ts). Só o servidor grava. */
    equipment: jsonb("equipamento").notNull().default({}),
    /** Última rolagem de Negociação (% de compra e de venda), válida enquanto a Loja está aberta. */
    negotiation: jsonb("negociacao").$type<Negotiation>(),
    createdAt: createdAt(),
    updatedAt: timestamp("atualizado_em", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("personagens_mesa_idx").on(t.tableId),
    index("personagens_dono_idx").on(t.ownerId),
    maxChars("personagens_nome_tamanho", t.name, 80),
    check("personagens_xp_faixa", sql`${t.xp} between 0 and 1000`),
    check("personagens_dinheiro_faixa", sql`${t.money} between 0 and 1000000`),
    // Tetos de src/lib/mesas/limits.ts: 30 notas, 50 itens de texto (os da Lista de Preços não contam).
    check("personagens_notas_quantidade", sql`jsonb_array_length(${t.notes}) <= 30`),
    check("personagens_itens_texto_quantidade", sql`jsonb_array_length(jsonb_path_query_array(${t.inventory}, '$[*] ? (exists(@.custom))')) <= 50`),
    // Maior caso real: notas 459 KB, inventário 330 KB (294 itens da lista + 50 de texto), detalhes 8,5 KB.
    maxBytes("personagens_notas_bytes", t.notes, 512 * 1024),
    maxBytes("personagens_inventario_bytes", t.inventory, 384 * 1024),
    // Até 60 registros de ~115 bytes (chave de 80), a armadura e as balas soltas: ~9 KB; o teto de 16 KB sobra.
    maxBytes("personagens_equipamento_bytes", t.equipment, 16 * 1024),
    maxBytes("personagens_detalhes_bytes", t.details, 12 * 1024),
    // Ficha completa: dono e Mestre. Os demais veem só o dossiê, entregue pelo backend.
    pgPolicy("personagens_ler_dono_ou_mestre", {
      for: "select",
      to: "authenticated",
      using: sql`${t.ownerId} = (select auth.uid()) or ${isMaster(t.tableId)}`,
    }),
  ],
).enableRLS();

export type CharacterNote = { id: string; title: string; content: string };
/** Item possuído: da Lista de Preços (`id`) ou de texto (`custom`: bens fora da lista, nome e descrição editáveis). */
/** Item de texto: `price` (CO) quando o Mestre disse quanto vale, para poder vender na Loja. */
export type InventoryItem = { id: string; qty: number } | { custom: string; name: string; description: string; qty: number; price?: number | null };
export type Negotiation = { buy?: number; sell?: number };

export const infoKind = pgEnum("tipo_info", ["image", "note"]);

/**
 * Aba Infos: imagens (só o Mestre cria) e notas (qualquer participante). O que o Mestre cria nasce
 * oculto até ele mostrar (src/lib/mesas/info-rules.ts).
 */
export const infos = pgTable(
  "infos",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tableId: uuid("mesa_id").notNull().references(() => gameTables.id, { onDelete: "cascade" }),
    kind: infoKind("tipo").notNull(),
    name: text("nome").notNull(),
    description: text("descricao"),
    imageUrl: text("imagem_url"),
    /** Null quando a conta foi apagada: a info fica e passa a ser tratada como do Mestre (src/lib/mesas/info-rules.ts). */
    createdBy: uuid("criado_por").references(() => profiles.id, { onDelete: "set null" }),
    hidden: boolean("oculta").notNull().default(false),
    createdAt: createdAt(),
  },
  (t) => [
    index("infos_mesa_idx").on(t.tableId),
    maxChars("infos_nome_tamanho", t.name, 60),
    maxChars("infos_descricao_tamanho", t.description, 5000),
    pgPolicy("infos_ler_visiveis", {
      for: "select",
      to: "authenticated",
      using: sql`${isMember(t.tableId)} and (not ${t.hidden} or ${isMaster(t.tableId)})`,
    }),
  ],
).enableRLS();

/** Mapa da mesa (uma cena por mesa por enquanto). */
export const scenes = pgTable(
  "cenas",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tableId: uuid("mesa_id").notNull().references(() => gameTables.id, { onDelete: "cascade" }),
    name: text("nome").notNull().default("Mesa"),
    gridSize: integer("tamanho_grid").notNull().default(40),
    backgroundUrl: text("fundo_url"),
    /** Tamanho da imagem de fundo em pixels, lido do arquivo no servidor (define o tabuleiro: casas válidas dos tokens). */
    backgroundWidth: integer("fundo_largura"),
    backgroundHeight: integer("fundo_altura"),
    /** Sobe a cada mudança no mapa (tokens, grid, fundo, combate), por trigger no banco: é o aviso do Realtime. */
    version: integer("versao").notNull().default(0),
    createdAt: createdAt(),
  },
  (t) => [
    maxChars("cenas_nome_tamanho", t.name, 60),
    unique("cenas_mesa_unique").on(t.tableId), // uma cena por mesa (criada junto com a mesa)
    check("cenas_grid_valido", sql`${t.gridSize} in (${sql.raw(GRID_SIZES.join(", "))})`),
    check("cenas_fundo_tamanho", sql`(${t.backgroundWidth} is null and ${t.backgroundHeight} is null) or (${t.backgroundWidth} > 0 and ${t.backgroundHeight} > 0)`),
    // Só leitura: o servidor grava pela conexão privilegiada (a policy de UPDATE do Mestre saiu na 0031).
    pgPolicy("cenas_ler_membro", { for: "select", to: "authenticated", using: isMember(t.tableId) }),
  ],
).enableRLS();

/**
 * Combate em andamento da cena (rodada, vez e ordem de iniciativa). Só o servidor lê e grava: sem policy e sem
 * GRANT, fora do Realtime (a ordem pode ter criaturas ocultas). Gravar aqui sobe `cenas.versao` (trigger).
 */
export const combats = pgTable(
  "combates",
  {
    sceneId: uuid("cena_id").primaryKey().references(() => scenes.id, { onDelete: "cascade" }),
    state: jsonb("estado").$type<CombatState>().notNull(),
  },
  (t) => [maxBytes("combates_estado_tamanho", t.state, 65536)],
).enableRLS();

/**
 * Criatura do Bestiário colocada numa mesa pelo Mestre ("Thrullg #2" = nome do catálogo + `numero`). Guarda só o que
 * muda na sessão (`estado`: dano ou marcas da espiral, ações do turno); a ficha vem de `criaturas`. Começa oculta.
 * `criatura_id` sem FK: o seed apaga e recarrega o catálogo. Só o servidor lê e grava (sem policy, sem GRANT, fora do
 * Realtime): nada de uma criatura oculta chega ao jogador. Teto por mesa na trigger `teto_de_quantidade` (0037).
 */
export const creatureInstances = pgTable(
  "criaturas_instancias",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tableId: uuid("mesa_id").notNull().references(() => gameTables.id, { onDelete: "cascade" }),
    creatureId: text("criatura_id").notNull(),
    number: integer("numero").notNull(),
    hidden: boolean("oculta").notNull().default(true),
    state: jsonb("estado").$type<CreatureState>().notNull().default({}),
    createdAt: createdAt(),
  },
  (t) => [
    unique("criaturas_instancias_numero").on(t.tableId, t.creatureId, t.number),
    check("criaturas_instancias_numero_positivo", sql`${t.number} > 0`),
    maxBytes("criaturas_instancias_estado_tamanho", t.state, 4096),
  ],
).enableRLS();

/**
 * Imagem de um tipo de criatura NA MESA ("Thrullg"): todas as instâncias usam a mesma, e ela fica mesmo sem nenhuma
 * instância. Não é do catálogo (sem FK para `criaturas`: o seed recarrega o catálogo). Arquivo em
 * `character-images/<mesa>/criaturas/<uuid novo a cada envio>`: nome imprevisível, porque o bucket é público e a
 * criatura pode estar oculta. `caminho` serve para apagar o arquivo velho ao trocar. Só o servidor lê e grava.
 */
export const creatureImages = pgTable(
  "imagens_criaturas",
  {
    tableId: uuid("mesa_id").notNull().references(() => gameTables.id, { onDelete: "cascade" }),
    creatureId: text("criatura_id").notNull(),
    path: text("caminho").notNull(),
    imageUrl: text("imagem_url").notNull(),
    updatedAt: timestamp("atualizado_em", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.tableId, t.creatureId] })],
).enableRLS();

/**
 * Arquivos de imagem de criatura que o Mestre pode enviar ao Storage (migration 0043): o servidor reserva o caminho
 * antes do envio, com teto por mesa (LIMITS.creatureImagesPerTable), e a policy do Storage só aceita um nome
 * reservado. A reserva sai quando o arquivo é apagado. Sem ela, o Mestre enchia o bucket chamando o Storage direto.
 * O Mestre lê as da própria mesa (a policy do Storage roda como ele); só o servidor grava.
 */
export const creatureImageReservations = pgTable(
  "imagens_criaturas_reservas",
  {
    path: text("caminho").primaryKey(),
    tableId: uuid("mesa_id").notNull().references(() => gameTables.id, { onDelete: "cascade" }),
    createdAt: timestamp("criado_em", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("imagens_criaturas_reservas_mesa_idx").on(t.tableId),
    // só dentro de <mesa>/criaturas/<uuid> da própria mesa: uma reserva nunca libera outra pasta do bucket
    check("imagens_criaturas_reservas_caminho", sql`${t.path} ~ ('^' || ${t.tableId}::text || '/criaturas/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$')`),
    pgPolicy("imagens_criaturas_reservas_ler_mestre", {
      for: "select",
      to: "authenticated",
      using: sql`exists (select 1 from public.mesas g where g.id = ${t.tableId} and g.dono_id = (select auth.uid()))`,
    }),
  ],
).enableRLS();

/**
 * Personagem ou criatura no mapa: a casa (`x`,`y`) onde está na cena. Um por personagem (ou instância de criatura)
 * por cena; exatamente um dos dois (CHECK). Nome e imagem vêm do personagem ou do Bestiário. Só o servidor lê
 * (sceneView, que confere quem é da mesa e esconde criatura oculta de quem não é o Mestre): sem policy, sem GRANT e
 * fora do Realtime (0036). Mudar aqui sobe `cenas.versao` (trigger).
 */
export const tokens = pgTable(
  "tokens",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    sceneId: uuid("cena_id").notNull().references(() => scenes.id, { onDelete: "cascade" }),
    characterId: uuid("personagem_id").references(() => characters.id, { onDelete: "cascade" }),
    instanceId: uuid("instancia_id").references(() => creatureInstances.id, { onDelete: "cascade" }),
    x: integer("x").notNull(),
    y: integer("y").notNull(),
  },
  (t) => [
    unique("tokens_cena_personagem").on(t.sceneId, t.characterId),
    unique("tokens_cena_instancia").on(t.sceneId, t.instanceId),
    index("tokens_instancia_idx").on(t.instanceId),
    index("tokens_personagem_idx").on(t.characterId), // combatStatus e inCombat buscam por personagem, sem a cena
    check("tokens_personagem_ou_criatura", sql`num_nonnulls(${t.characterId}, ${t.instanceId}) = 1`),
    // Teto largo: o limite real depende do grid e da imagem de fundo (boardCells) e é conferido no servidor.
    check("tokens_casa_faixa", sql`${t.x} between 0 and 1000 and ${t.y} between 0 and 1000`),
  ],
).enableRLS();
