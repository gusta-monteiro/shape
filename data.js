/* Dados do plano — separados da interface. Este repositório é PÚBLICO: nada de peso,
   idade, altura ou check-ins aqui. Esses dados ficam só no aparelho (localStorage). */
const DATA = {
  config: {
    // Novo ciclo: começa pelo Treino A nesta data. A rotação A→B→C→D segue o ÚLTIMO
    // treino concluído (não a data); dias anteriores são histórico do plano antigo.
    cycleStartDate: '2026-12-21',
    // Treinos considerados feitos no início do ciclo (pedido: A na segunda, B na terça).
    // Um registro real no aparelho para o mesmo dia tem prioridade sobre isto.
    seedCompletions: { '2026-12-21': 'A', '2026-12-22': 'B' },
    trainingWeekdays: [1, 2, 3, 5, 6], // seg ter qua sex sáb
    activeRestDays: { 4: 'abs1', 0: 'abs2' }, // qui = Abdômen 1, dom = Abdômen 2
    workoutTime: '19:00',
    workHours: '8h30–18h',
    checkinWeekday: 0, // domingo
  },

  goals: {
    targetKg: 80,
    milestones: [100, 90, 80],
    estimate: '8 a 11 meses',
    maintenanceKcal: 2850, // estimativa inicial; recalculada no app a cada 5 kg
    kcal: 1800,
    macros: { p: 155, c: 190, g: 42 },
    activityFactor: 1.375,
  },

  // Padrão de séries de musculação (salvo indicação no exercício).
  setScheme: {
    warmup: ['Aquecimento', '1–2 × 15–20'],
    prep: ['Preparação', '2–3 × 3–6'],
    work: ['Trabalho', '2 × 8–10'],
    pair: ['Cada exercício', '2 × 3–6 (prep.) + 2 × 8–10 (trab.)'],
  },

  // Os nomes precisam ficar IGUAIS aos antigos: o histórico de cargas é salvo por "LETRA::Nome".
  workouts: {
    A: {
      name: 'Upper 1', group: 'upper', rest: '90–180s',
      exercises: [
        { name: 'Puxada MapFit Grande', warmup: true },
        { name: 'Remada Articulada Pronada' },
        { name: 'Supino Vertical Inclinado' },
        { name: 'Crucifixo Máquina' },
        { name: 'Elevação Lateral Máquina' },
        { name: 'Tríceps Francês Polia + Rosca Corda Polia', pair: true },
      ],
    },
    B: {
      name: 'Lower 1', group: 'lower', rest: '90–180s', cardioHint: 'bike leve ou caminhada plana',
      exercises: [
        { name: 'Mesa Flexora', warmup: true },
        { name: 'Cadeira Adutora' },
        { name: 'LegPress 45º' },
        { name: 'Afundo Smith' },
        { name: 'Stiff Halter' },
        { name: 'Panturrilha em Pé Máquina', sets: [['Trabalho', '4 × 8–12']], note: '2" de pausa embaixo · descanso 30–45s' },
      ],
    },
    C: {
      name: 'Upper 2', group: 'upper', rest: '90–180s',
      exercises: [
        { name: 'Desenvolvimento Articulado', warmup: true },
        { name: 'Supino Inclinado Halter' },
        { name: 'Elevação Lateral Halter' },
        { name: 'Remada Baixa Triângulo' },
        { name: 'Puxada Supinada' },
        { name: 'Rosca Scott Máquina + Tríceps Máquina', pair: true },
      ],
    },
    D: {
      name: 'Lower 2', group: 'lower', rest: '90–180s', cardioHint: 'bike leve ou caminhada plana',
      exercises: [
        { name: 'Cadeira Extensora', warmup: true },
        { name: 'Cadeira Flexora' },
        { name: 'Agachamento Hack' },
        { name: 'Elevação Pélvica' },
        { name: 'Cadeira Abdutora' },
        { name: 'Gêmeos Sentado', sets: [['Trabalho', '4 × 8–12']], note: '2" de pico · descanso 30–45s' },
      ],
    },
  },

  // Cargas de referência (últimos registros conhecidos). Usadas só quando o aparelho não
  // tem registro mais recente do exercício. Nunca são gravadas no localStorage.
  referenceLoads: {
    '2026-09-23': {
      'A::Puxada MapFit Grande': { weight: 55, reps: '7' },
      'A::Remada Articulada Pronada': { weight: 45, reps: '8' },
      'A::Supino Vertical Inclinado': { weight: 20, reps: '10' },
      'A::Crucifixo Máquina': { weight: 44, reps: '7' },
      'A::Elevação Lateral Máquina': { weight: 35, reps: '6' },
    },
  },

  progression: {
    returnAfterDays: 28,   // registro com mais de 4 semanas → retomada
    returnWeeks: 2,        // retomada dura 2 semanas
    returnPct: [0.6, 0.7], // 60–70% da última carga
    targetReps: 10,        // 2 × 10 com boa execução → aumentar
    targetSets: 2,
  },

  activeRest: {
    rest: '30–45s',
    abs1: {
      name: 'Abdômen 1',
      exercises: [
        { name: 'Abdominal com Corda Polia Alta', sets: '3 × 10–15', link: 'https://www.youtube.com/shorts/jXu-yJq9m3s' },
        { name: 'Abdominal Oblíquo Manopla Polia Alta', sets: '3 × 8–12 por lado', link: 'https://www.youtube.com/shorts/1ayrOmqrnK0' },
      ],
    },
    abs2: {
      name: 'Abdômen 2',
      exercises: [
        { name: 'Abdominal Máquina', sets: '3 × 10–15', note: '2" de pico' },
        { name: 'Abdominal Infra Paralela', sets: '3 × 10–15' },
      ],
    },
    // Opcional: não conta na conclusão do dia.
    forearm: [
      { name: 'Rosca de Punho com Halter', sets: '3 × 12–15' },
      { name: 'Rosca de Punho Inversa', sets: '3 × 12–15' },
    ],
  },

  cardio: {
    // semanas contadas a partir de cycleStartDate (semana 1 = semana do início)
    phases: [
      { id: 1, fromWeek: 1, train: 15, rest: 30, label: 'Semanas 1 e 2' },
      { id: 2, fromWeek: 3, train: 25, rest: 40, label: 'Semana 3 em diante' },
    ],
    plateau: { id: 3, train: 30, rest: 50, label: 'Se o peso travar (só com confirmação)' },
    types: ['Esteira inclinada', 'Bike', 'Elíptico'],
    intensity: 'Dá para conversar, mas com esforço. Sem corrida por enquanto. Sempre depois da musculação.',
  },

  diet: {
    note: 'Pesos já cozidos, valores aproximados.',
    meals: [
      { time: '07:30', name: 'Café da manhã', items: ['3 ovos', '200 g de mamão', '30 g de aveia'], kcal: 410, p: 24, c: 41, g: 17.5 },
      { time: '12:30', name: 'Almoço', items: ['150 g de frango', '200 g de batata', '100 g de feijão', 'salada', '5 g de manteiga'], kcal: 550, p: 55, c: 56, g: 9.5 },
      { time: '16:00', name: 'Lanche', items: ['30 g de whey', '100 ml de leite', '200 g de mamão'], kcal: 260, p: 26, c: 30, g: 5 },
      { time: '18:15', name: 'Pré-treino', items: ['1 laranja pequena'], kcal: 60, p: 1, c: 14, g: 0, restDayAnyTime: true },
      { time: '20:45', name: 'Jantar', items: ['150 g de frango', '200 g de batata-doce ou mandioquinha', 'legumes', '5 g de manteiga'], kcal: 489, p: 50, c: 46, g: 9 },
    ],
    restDayNote: 'Descanso ativo: mesma dieta, fruta do pré-treino em qualquer horário.',
    swaps: [
      'Frango ↔ patinho, tilápia ou atum (peixe 2x por semana)',
      'Batata, batata-doce e mandioquinha: grama por grama',
      '200 g de mamão (lanche) ↔ 1 maçã ou 25 g de aveia',
      'Laranja ↔ outra fruta de ~60 kcal',
    ],
    coffee: {
      note: '1 cápsula Dolce Gusto por dia, até as 15h.',
      options: [
        { id: 'none', label: 'Sem café', kcal: 0, p: 0, c: 0, g: 0 },
        { id: 'espresso', label: 'Expresso/lungo s/ açúcar', kcal: 0, p: 0, c: 0, g: 0 },
        { id: 'aulait', label: 'Café au lait', kcal: 45, p: 2.4, c: 4, g: 2 },
      ],
    },
    seasoning: 'Pimenta-do-reino e páprica livres · sal até 5 g/dia no total · sem azeite.',
    excluded: ['banana'], // nunca sugerir
    guidance: {
      water: 'Água: 4,5 a 5 L/dia',
      supplements: ['7–10g Creatina', '1 × 500mg Ômega 3', '15g Glutamina', '1 cp Multivitamínico'],
    },
  },

  disclaimer: 'Valores são estimativas e não substituem médico ou nutricionista. Dor no peito, tontura ou falta de ar fora do normal: pare e procure atendimento.',

  setNotes: [
    ['Aquecimento', 'séries longas com carga baixa — só no primeiro exercício do dia.'],
    ['Preparação', 'séries curtas com progressão de carga até as cargas de trabalho, sem fadiga excessiva.'],
    ['Trabalho', 'séries válidas — falha ou perto dela dentro da faixa de repetições, mantendo execução e cadência.'],
  ],

  mobility: {
    inferiores: [
      'https://youtube.com/shorts/1VEZyVIfp3M',
      'https://youtube.com/shorts/kd-gw6jUs1U',
      'https://youtube.com/shorts/jtCHPjiFLhE',
    ],
    superiores: [
      'https://youtube.com/shorts/4HEMgHDX9kM',
      'https://youtube.com/shorts/UxOBaWXFVY0',
    ],
  },

  /* ---------------- ARQUIVO (plano anterior) — não usado no plano atual ---------------- */
  archive: {
    // rotação antiga por data, usada só para rotular dias anteriores a cycleStartDate
    legacyRotation: { anchorDate: '2026-08-12', anchorWorkoutIndex: 2, anchorRestDate: '2026-08-13' },
    phases: [
      { start: '2026-08-12', end: '2026-10-11', diet: 'cutting', label: 'Cutting — Bloco 1' },
      { start: '2026-10-12', end: '2026-10-18', diet: 'estabilizacao', label: 'Diet Break' },
      { start: '2026-10-19', end: '2026-12-13', diet: 'cutting', label: 'Cutting — Bloco 2' },
      { start: '2026-12-14', end: '2026-12-20', diet: 'estabilizacao', label: 'Estabilização' },
    ],
    abs: {
      A: [
        { name: 'Abdominal com Corda Polia Alta', sets: '5 × 10–15 (prog.)', note: 'focar na cadência', link: 'https://www.youtube.com/shorts/jXu-yJq9m3s' },
        { name: 'Abdominal Oblíquo Manopla Polia Alta', sets: '4 × 8–12 (prog.)', link: 'https://www.youtube.com/shorts/1ayrOmqrnK0' },
        { name: 'Abdominal Infra Colchonete + Escalador', pair: true, sets: 'Infra: 4 × 15–20', link: 'https://www.youtube.com/shorts/FDbbLABj5tc' },
      ],
      B: [
        { name: 'Abdominal Máquina', sets: '5 × 10–15 (prog.)', note: '2" de pico' },
        { name: 'Abdominal Infra Paralela', sets: '4 × 10–15' },
        { name: 'Abdominal Boxeador + Canivete Colchonete Box', pair: true, sets: 'Boxeador: 3 × 15–20 · Canivete: 3 × falha', link: 'https://www.youtube.com/shorts/h313Yleb-ek', link2: 'https://www.youtube.com/shorts/51Ryd2Ds2CI' },
        { name: 'Abdominal SuperMan + Prancha 4 Apoios', pair: true, sets: 'SuperMan: 3 × 10–15 · Prancha: 3 × falha', link: 'https://www.youtube.com/shorts/hC8zW8GgpYg' },
      ],
    },
    calves: {
      A: [
        { name: 'Panturrilha em Pé Máquina', sets: '6 × 8–12 (prog.)', note: '2" de pico embaixo' },
        { name: 'Panturrilha + Tibial Anterior Leg Horizontal', pair: true, sets: 'Pantu: 4 × 10–15 (prog.) (2" pico) · Tibial: 4 × 10–15 (prog.)' },
      ],
      B: [
        { name: 'Gêmeos Sentado', sets: '6 × 8–12 (prog.)', note: '2" de pico' },
        { name: 'Panturrilha em Pé Smith c/ Step', sets: '4 × 10–15 (CGA)', note: '3" de descida' },
      ],
    },
    diets: {
      cutting: {
        treino: [
          { name: 'Refeição 1', items: ['100g Mamão OU Abacaxi', '30g Aveia', '20g Whey', '1 Ovo + 1 Clara', '1 ft Pão de Forma OU 30g Tapioca', '20g Mussarela'] },
          { name: 'Refeição 2', items: ['100g Arroz OU Macarrão', '150g Frango/Tilápia/Patinho (feito)', '60–80g Legumes', 'Salada à vontade'] },
          { name: 'Refeição 3', items: ['150g Frango/Tilápia/Patinho (feito)', '100g Legumes', '100g Morango', 'Salada à vontade'] },
          { name: 'Refeição 4 ou 5', items: ['200g Batata Inglesa (pesada crua)', '150g Frango/Tilápia/Patinho (feito)', '60–80g Legumes', 'Salada à vontade'] },
          { name: 'Refeição 5 ou 4', items: ['100g Mamão OU Abacaxi', '30g Aveia', '30g Whey', '80g Maçã', '10g Pasta de Amendoim', '100ml Leite/Iogurte desnatado'] },
        ],
        descanso: [
          { name: 'Refeição 1', items: ['100g Mamão OU Abacaxi', '30g Aveia', '20g Whey', '2 Ovos', '20g Mussarela'] },
          { name: 'Refeição 2', items: ['200g Batata Inglesa (pesada crua)', '170g Frango/Tilápia/Patinho (feito)', '60–80g Legumes', 'Salada à vontade'] },
          { name: 'Refeição 3', items: ['170g Frango/Tilápia/Patinho (feito)', '100g Legumes', '100g Morango', 'Salada à vontade'] },
          { name: 'Refeição 4 ou 5', items: ['150g Batata Inglesa (pesada crua)', '170g Frango/Tilápia/Patinho (feito)', '60–80g Legumes', 'Salada à vontade'] },
          { name: 'Refeição 5 ou 4', items: ['100g Mamão OU Abacaxi', '30g Aveia', '30g Whey', '80g Maçã', '20g Pasta de Amendoim', '100ml Leite/Iogurte desnatado'] },
        ],
        cardio: ['120 min/semana Bicicleta ou Esteira', '120 min/semana Escada'],
      },
      estabilizacao: {
        all: [
          { name: 'Refeição 1', items: ['100g Mamão OU Abacaxi', '30g Aveia', '20g Whey', '1 Ovo + 1 Clara', '1 ft Pão de Forma OU 30g Tapioca', '20g Mussarela'] },
          { name: 'Refeição 2', items: ['100g Arroz OU Macarrão', '170g Frango/Tilápia/Patinho (feito)', '60–80g Legumes', 'Salada à vontade'] },
          { name: 'Refeição 3', items: ['170g Frango/Tilápia/Patinho (feito)', '100g Legumes', '100g Morango', 'Salada à vontade'] },
          { name: 'Refeição 4 ou 5', items: ['200g Batata Inglesa (pesada crua)', '170g Frango/Tilápia/Patinho (feito)', '60–80g Legumes', 'Salada à vontade'] },
          { name: 'Refeição 5 ou 4', items: ['100g Mamão OU Abacaxi', '30g Aveia', '30g Whey', '80g Maçã', '20g Pasta de Amendoim', '100ml Leite/Iogurte desnatado'] },
        ],
        cardio: ['120 min/semana Bicicleta ou Esteira', '60 min/semana Escada'],
        freeMeal: 'Refeição livre: até 1900 kcal — 40g gordura · 150g carboidrato · 230g proteína',
      },
    },
    forearmOld: [
      { name: 'Rosca de Punho com Halter (flexão)', sets: '3 × 12–15' },
      { name: 'Rosca de Punho Inversa (extensão)', sets: '3 × 12–15' },
    ],
  },
};

if (typeof module !== 'undefined') module.exports = DATA;
