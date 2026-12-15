# Ataques de rajada (livro básico, p. 207-208; modelo na p. 342)

Conferido direto no PDF. Substitui a "regra da casa" do cone de 30°, que estava ERRADA: o modelo é bem mais estreito.

## Forma do modelo (p. 342)
- Um trapézio comprido e estreito: ponta fina e extremidade mais larga. Existem três comprimentos (RJ 6, RJ 8 e RJ 10), e o de 6″ e o de 8″ são o mesmo desenho, cortado na marca.
- Medido na imagem (1″ = 1 casa): ponta com cerca de 0,4″ de largura; extremidade do RJ 10 com cerca de 1,8″. A largura cresce de forma linear: ≈ 0,4″ + 0,14″ por polegada de comprimento (RJ 6 termina com ≈ 1,2″; RJ 8, ≈ 1,5″; RJ 10, ≈ 1,8″).
- Em ângulo, isso é um cone de cerca de 8° no total (4° para cada lado). NÃO é 30°.
- Medidas aproximadas (feitas na imagem); se precisar de exatidão, conferir com o modelo impresso do site da Jambô.

## Como se usa (texto do livro)
- O alcance é "RJ 6", "RJ 8" ou "RJ 10". Efeitos que modificam o ALC não afetam rajada.
- Centralize o modelo sobre um alvo possível, com a PONTA tocando a borda da base mais próxima da base do ponto de origem. As regras de mirar valem ao escolher o alvo primário.
- Todo personagem com parte da base coberta pelo modelo pode ser atingido. Faz-se uma jogada de ataque separada contra cada um, e cada uma é ampliada individualmente.
- Rajada ignora ocultação, cobertura, furtividade e personagens interpostos.
- Rajada à distância ou mágica contra alvo em combate corpo-a-corpo NÃO sofre o –4. Se errar, não é jogada de novo contra outro personagem: erra completamente.
- Terreno que bloqueia a linha de visão bloqueia a rajada: quem está sob o modelo, mas fora da linha de visão do atacante, não é atingido.
- Cada personagem atingido sofre um acerto direto, com uma jogada de dano contra cada um.

## Para o VTT
- Geometria: o trapézio parte da borda da base do atacante, na direção do alvo primário, com comprimento 6/8/10″ e largura de 0,4″ + 0,14″ por polegada. Um alvo conta se alguma parte da base dele (círculo de 1 casa de diâmetro) estiver DENTRO do trapézio, e não só o centro; só encostar na borda não conta (regra de atingido, abaixo).
- A ponta toca a borda da base do atacante, então o comprimento é medido a partir da borda.
- Teste puro: círculo × trapézio, incluindo base só tocando a borda (não atingida) e alvo atrás de parede (fatia 5).

## Cilindro (modelo de muro da p. 342) — medido, a confirmar
- **Referência:** 4″ × 0,75″. O texto do livro não dá a medida; foi medido no desenho da p. 342. Na mesma página, os círculos de explosão medem exatamente 3″, 4″ e 5″ (216, 288 e 360 pt: a página está em tamanho real, 1″ = 72 pt). O modelo mede 3,97″ × 0,77″ com a borda, arredondado para 4″ × 0,75″.
- **Quem usa:** Muralha de Fogo e Muralha de Pedra (ALC "CTR MURO", p. 236): o modelo vai na área de controle do conjurador, sem tocar a base de um personagem nem uma obstrução ou obstáculo. Sais Espirituais (item alquímico, p. 285): o modelo vai em qualquer lugar em contato com a base de quem usa.
- **No VTT (Medir → Cilindro):** largura fixa de 0,75″ (`CYLINDER_WIDTH`); começa no ponto de pressão e estica até o cursor, com comprimento livre (os 4″ ficam só como referência). Destaca as bases que toca, o que mostra onde as muralhas não podem ser colocadas.

## Gabaritos no VTT (Medir, na barra do mapa)
- Só visuais e privados: não gravam nada, não vão ao Realtime e somem ao soltar, ao trocar de ferramenta ou com Esc. Os tamanhos saem do arrasto; as medidas aparecem em ″ (1 casa = 1″).
- Geometria pura e testada em `src/lib/engine/areas.ts` (a fatia 5 usa as mesmas funções com o tamanho fixo da ficha):
  - **reta** entre os centros das casas, com dobras (botão direito, ou "Fixar ponto" no celular); total e trechos;
  - **cone** (rajada) com a ponta na borda da base de quem dispara, ou no ponto do toque se começar numa casa vazia; comprimento até o cursor, com encaixe suave de 0,25″ em 6/8/10″;
  - **raio** (ADE) com o centro no meio da casa; tamanho = 2 × (distância do cursor à borda da base, em degraus de 0,5 casa) + 1, sempre inteiro;
  - **cilindro** (acima);
  - **muro** livre: retângulo alinhado ao grid, canto a canto, medidas inteiras (não é o modelo do livro);
  - **regra de atingido** (decisão do usuário em 2026-12-10, substitui a anterior "encostar conta"): a base é atingida só se alguma parte dela estiver DENTRO do gabarito, com sobreposição de verdade. Só encostar na borda (tangência) NÃO conta: na mesa, quem só roça a borda se livrou. Vale para as 4 formas (raio, cone, muro e cilindro). Para o erro de ponto flutuante, a sobreposição precisa passar de 1e-6″ (`OVERLAP_TOLERANCE`), então a tangência exata nunca vira acerto por arredondamento;
  - **encostando** (muro e cilindro, decisão do usuário em 2026-12-14): além do anel amarelo de atingido, um anel azul tracejado marca quem só encosta (a base toca a borda, dentro da mesma folga de 1e-6″, sem nenhuma parte dentro; `tokensTouching`). Encostar não é ser atingido, mas importa para algumas magias: Muralha de Fogo e Muralha de Pedra não podem ser postas encostando em base (p. 236), e Sais Espirituais precisam encostar (p. 285). O rótulo mostra as duas contagens, por exemplo "Muro 3″ × 2″ · 1 atingido · 2 encostando". No muro, a vizinha de lado encosta e a da diagonal não (o canto fica a 0,71″ do centro dela);
  - por isso um raio de 3″ centrado numa base pega as 8 vizinhas, inclusive as da diagonal (a borda delas fica a 0,91″ do centro, dentro do raio de 1,5″), mas não a base a 2 casas em linha reta, que só encosta (a borda dela fica a exatos 1,5″). O raio de 5″ pega essa base.
