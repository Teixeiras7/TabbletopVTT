# Referência: cartão de rolagem no chat

Vem de um protótipo visual do VTT (só de aparência, não é código para copiar). O que se quer é o **formato** do cartão: o nome da arma ou da ação aparece INTEIRO (quebrando linha se for longo, nunca cortado com "..."), o total grande ao lado, os dados e a fórmula abaixo, e o resultado contra a DEF do alvo.

## Estrutura (de cima para baixo, em duas colunas)

Coluna esquerda (ocupa o espaço que sobrar, com `minmax(0, 1fr)` para poder quebrar linha):
1. Nome da rolagem em negrito: arma ou ação e o tipo, por exemplo "ACO · Martelo de guerra" ou "Detectar". Quebra em mais de uma linha se precisar.
2. Os dados: uma caixinha por dado; os dados extras de turbinar com outra cor.
3. Fórmula pequena e discreta: "2d6 + 7" (e "· turbinado" quando for o caso).
4. Resultado em negrito, só quando há alvo: "Acerta Contrabandista #1 (DEF 12)" em verde, ou "Erra Contrabandista #1 (DEF 12)" em vermelho.

Coluna direita (largura automática, alinhada ao centro verticalmente):
- O TOTAL em fonte grande de título, na cor de destaque (latão).

Cabeçalho da mensagem acima do cartão: nome do personagem em negrito e, pequeno, o nome do jogador.

## Regras do cartão
- O texto do nome NUNCA usa `text-overflow: ellipsis`, nem `white-space: nowrap`, nem altura fixa. O cartão cresce em altura.
- Funciona igual no celular e no PC.
- Linhas de sistema (por exemplo "Contrabandista #1 sofre 2 de dano (ARM 11)", "Rodada 2", "Vez de Fulano") são pequenas, centralizadas e discretas.
- O chat só registra rolagens e mudanças de dinheiro (decisão do projeto); perda de vida não vira linha.

## CSS do protótipo (referência de proporção; use os tokens de cor do projeto)

```css
.rc{margin-top:4px;border:1px solid var(--line);border-radius:10px;background:var(--card2);
  padding:10px 12px;display:grid;grid-template-columns:minmax(0,1fr) auto;gap:4px 12px;align-items:center}
.rc .l{font-weight:700}                 /* nome da rolagem, quebra linha */
.rc .f{grid-column:1;font-size:13px;color:var(--mute)}   /* fórmula */
.rc .t{grid-row:1/4;grid-column:2;font-family:Cinzel,serif;font-size:32px;font-weight:700;color:var(--brass)} /* total */
.rc .dd{grid-column:1;display:flex;gap:5px}
.rc .die{width:26px;height:26px;font-size:14px;border-radius:7px;border:1px solid var(--line);display:grid;place-items:center;font-weight:800}
.rc .die.b{border-color:var(--brass);color:var(--brass)}  /* dado extra do turbinar */
.rc .v{grid-column:1/-1;font-size:13px;font-weight:700}
.v.hit{color:var(--ok)}.v.miss{color:var(--blood)}
```

## Fora do escopo (só para constar)
O protótipo também mostra régua, pincel de névoa, mover, zoom e "enquadrar cena". Nada disso é pedido agora. O único ajuste de mapa que importa por enquanto é o do tamanho do quadrado (já tratado na Etapa 2F).
