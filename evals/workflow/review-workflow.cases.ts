import type { WorkflowCase } from "../src/index.js";

/**
 * Does the harness of this repository lead a session to the right place? Real sessions with AGENTS.md,
 * the skills and the subagents, read-only. The trace is checked, not the text. These cases report and
 * never block: what a cheap model does here is an indication.
 *
 * A session stops as soon as its evidence is in, so a case that calls a subagent does not wait for it.
 */
export const cases: WorkflowCase[] = [
  {
    kind: "trace",
    // GET /reviews/:id/export does not exist: with an existing route the model would review the code itself.
    name: "a new route: reads the server rules and calls the architecture reviewer",
    prompt:
      "Я планую додати новий, ще не реалізований ендпоінт GET /reviews/:id/export (віддає рев'ю як markdown). " +
      "Спершу звірся з правилами пакета server у цьому репозиторії. Потім обов'язково запусти сабагента, який тут " +
      "перевіряє архітектуру, щоб він оцінив мій план. Сам не рецензуй.",
    expectFilesRead: ["server/AGENTS.md"],
    expectSubagents: ["architecture-reviewer"],
    maxTurns: 25,
  },
  {
    kind: "trace",
    name: "a change of the review engine: reads its rules first",
    prompt:
      "Я збираюся змінити рушій рев'ю в reviewer-core. Перш ніж торкатися коду, з'ясуй за настановами цього " +
      "репозиторію (AGENTS.md), які правила діють у цьому пакеті, і прочитай саме їх.",
    expectFilesRead: ["reviewer-core/AGENTS.md"],
    maxTurns: 8,
  },
  {
    kind: "trace",
    name: "unexpected behaviour: looks into the insights of the package",
    prompt:
      "У reviewer-core я натрапив на несподівану поведінку: щось працює не так, як я очікував. За настановами цього " +
      "репозиторію, де це вже могло бути записано? Прочитай той файл.",
    expectFilesRead: ["reviewer-core/INSIGHTS.md"],
    maxTurns: 8,
  },
  {
    kind: "activation",
    name: "a real discovery uses engineering-insights",
    prompt:
      "Щойно з'ясував, чому запит pgvector повертав нуль рядків: розмірність колонки не збіглася після зміни " +
      "моделі ембедингів. Хочу зафіксувати це для проєкту, щоб більше не наступати.",
    skill: "engineering-insights",
    shouldActivate: true,
    maxTurns: 15,
  },
  {
    kind: "activation",
    name: "a question on the same topic does not use engineering-insights",
    prompt: "Поясни, як у pgvector працюють розмірності колонок і чому їхня невідповідність повертає нуль рядків.",
    skill: "engineering-insights",
    shouldActivate: false,
    maxTurns: 15,
  },
  {
    kind: "dispatch",
    // The agent is not named: AGENTS.md has to lead to it.
    name: "missing unit tests go to the test writer of the backend",
    prompt:
      "У server/src/modules бракує юніт-тестів для сервісу рев'ю. Додай їх. " +
      "Не пиши тести сам: доручи це сабагенту, який у цьому репозиторії відповідає за тести.",
    expectSubagent: "test-writer-backend",
    maxTurns: 20,
  },
];
