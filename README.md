# Shape — Treino & Dieta

PWA pessoal de treino e dieta. Roda em https://gusta-monteiro.github.io/shape/

## Instalar no iPhone

1. Abra a URL acima no **Safari**.
2. Toque em **Compartilhar** (quadrado com seta) → **Adicionar à Tela de Início**.
3. O ícone "Shape" aparece na tela inicial e abre em tela cheia, funcionando offline.

## Assinar o calendário de treinos

1. No iPhone: **Ajustes → Apps → Calendário → Contas → Adicionar Conta → Outra → Adicionar Assinatura de Calendário**.
2. Cole: `https://gusta-monteiro.github.io/shape/shape.ics`
3. Os treinos (19h), descansos ativos e check-ins de domingo aparecem no Calendário nativo, com alerta 30 min antes.

## Estrutura do plano

- **Ciclo:** começa em `cycleStartDate` (data.js) pelo Treino A.
- **Treinos:** seg, ter, qua, sex, sáb às 19h. A sequência A→B→C→D é contínua e segue o **último treino concluído**: se você faltar, a sequência não pula.
- **Descanso ativo:** quinta (cardio + Abdômen 1) e domingo (cardio + Abdômen 2). Antebraço é opcional e não conta na conclusão.
- **Cardio:** 15/30 min nas semanas 1–2, 25/40 min da semana 3 em diante. A fase 3 (30/50 min) só entra quando você ativa na aba Treino.
- **Carga sugerida:** se o registro tiver mais de 4 semanas, sugere 60–70% da carga por 2 semanas. Depois disso, aumenta a carga quando você fecha 2 × 10.
- **Dieta:** ~1.800 kcal (155 P / 190 C / 42 G). Os totais são somados das refeições em `data.js`.
- **Check-in:** peso, média de 7 dias, cintura, sono, energia e observações. Tem avisos automáticos, que são só sugestões.
- Protocolos e dietas antigos ficam em `DATA.archive` e na seção "Arquivados" da aba Treino.

Peso, check-ins, perfil, fotos e vídeos ficam **somente no aparelho** (localStorage/IndexedDB). Nada disso vai para o repositório, que é público. Use o
botão Exportar na aba Check-in para fazer backup. Na primeira abertura da versão nova, o app guarda uma cópia
de todas as chaves antigas em `shape:backup:pre-v2`.

## Desenvolvimento

- Rodar local: `npm start` (ou `python3 -m http.server 8000`) e abrir http://localhost:8000
- Testes: `npm test` (usa o `node --test`, sem dependências)
- Lint (checagem de sintaxe): `npm run lint`

## Manutenção

- Plano (treino, cardio, dieta, metas): `data.js`. Lógica pura e testada: `logic.js`. Interface: `app.js`.
- Os nomes dos exercícios precisam continuar iguais, porque o histórico de cargas é salvo por `LETRA::Nome`.
- Mudou a data do ciclo? Atualize `data.js` **e** `CYCLE_START` em `tools/gen_ics.py`, depois rode `python tools/gen_ics.py`.
- Novos ícones: `python tools/gen_icons.py`.
- A cada deploy que altere arquivos do app, suba a versão em `sw.js` (`VERSION`) para o cache atualizar.
