import type { StudioLanguage } from "./agentStudioApi";
import { arrange, emptyWorkflow, locales, type FlowNode, type WorkflowDocument } from "./studioFlowModel";

export const templates = ["blank", "reservation", "appointment", "order"] as const;
export type Template = typeof templates[number];

export function template(name: Template, locale: StudioLanguage): WorkflowDocument {
  if (name === "blank") return emptyWorkflow();
  const t = (en: string, ru: string, hy: string) => [en, ru, hy][locales[locale]];
  const booking = name === "reservation";
  const order = name === "order";
  const field = booking ? "guests" : order ? "orderId" : "date";
  const question = booking ? t("How many guests?", "Сколько будет гостей?", "Քանի՞ հյուր է լինելու։")
    : order ? t("Enter a test order number.", "Введите тестовый номер заказа.", "Մուտքագրեք փորձնական պատվերի համարը։")
    : t("Which date? Use YYYY-MM-DD.", "На какую дату? Укажите ГГГГ-ММ-ДД.", "Ո՞ր օրը։ Նշեք ՏՏՏՏ-ԱԱ-ՕՕ։");
  const review = booking ? t("Send a request for {{guests}} guests?", "Отправить заявку на {{guests}} гостей?", "Ուղարկե՞լ հայտ {{guests}} հյուրի համար։")
    : t("Request an appointment on {{date}}?", "Запросить запись на {{date}}?", "Գրանցման հա՞յտ ուղարկել {{date}} օրվա համար։");
  const nodes: FlowNode[] = [
    { id: "start", kind: "start", label: "", config: {} },
    { id: "ask", kind: "collect_data", label: t("Details", "Детали", "Մանրամասներ"), config: { field, text: question } },
  ];
  const edges: WorkflowDocument["edges"] = [];
  const connect = (from: string, port: string, to: string) => edges.push({from, port, to});
  connect("start", "next", "ask");
  connect("ask", "invalid", "help");
  connect("ask", "complete", booking ? "minimum" : order ? "service" : "review");
  if (booking) {
    nodes.push({ id: "minimum", kind: "condition", label: t("Party size", "Число гостей", "Հյուրերի քանակ"),
      config: { field, op: "gt", value: "0" } });
    connect("minimum", "yes", "review");
    connect("minimum", "no", "help");
  }
  if (!order) {
    nodes.push({ id: "review", kind: "confirmation", label: "", config: { text: review } });
    connect("review", "accepted", "service");
    connect("review", "declined", "cancel");
    nodes.push({ id: "cancel", kind: "end", label: "", config: { text: t("Request cancelled.", "Заявка отменена.", "Հայտը չեղարկված է։") } });
  }
  nodes.push(
    { id: "service", kind: "api_request", label: "", config: { ref: order ? "orders.lookup" : name + ".request" } },
    { id: "ok", kind: "end", label: "", config: { text: t("Test passed. The service returned success.", "Тест пройден. Сервис вернул успешный ответ.", "Փորձարկումը հաջողվեց։ Ծառայությունը հաջող պատասխան վերադարձրեց։") } },
    { id: "help", kind: "end", label: "", config: { text: t("Please contact the support team.", "Пожалуйста, обратитесь в службу поддержки.", "Խնդրում ենք դիմել սպասարկման կենտրոն։") } },
  );
  connect("service", "success", "ok");
  connect("service", "error", "help");
  return arrange({
    schemaVersion: "1.0", start: "start", variables: [{ name: field, type: booking ? "integer" : order ? "string" : "date", sensitive: order }],
    nodes, edges, positions: {},
  });
}
