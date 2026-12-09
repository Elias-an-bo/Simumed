import type {
  Billing,
  EquipmentStatus,
  EquipmentType,
  InvoiceStatus,
  MessageAuthor,
  ServiceType,
  SubscriptionStatus,
  TicketStatus,
  TicketType,
} from "@/generated/prisma/client";

export const BILLING_LABEL: Record<Billing, string> = {
  MONTHLY_CARD: "Mensal no cartão",
  ANNUAL: "Anual",
  INVOICED: "Anual faturado",
};

export const SUBSCRIPTION_STATUS_LABEL: Record<SubscriptionStatus, string> = {
  PENDING: "Aguardando pagamento",
  ACTIVE: "Ativo",
  PAST_DUE: "Em atraso",
  CANCELED: "Cancelado",
  EXPIRED: "Vencido",
};

export const INVOICE_STATUS_LABEL: Record<InvoiceStatus, string> = {
  OPEN: "Em aberto",
  PAID: "Paga",
  CANCELED: "Cancelada",
};

export const EQUIPMENT_TYPE_LABEL: Record<EquipmentType, string> = {
  SIMULATOR: "Simulador",
  ANATOMICAL_MODEL: "Modelo anatômico",
  MICROSCOPE: "Microscópio",
  SOFTWARE: "Software",
  OTHER: "Outro",
};

export const EQUIPMENT_STATUS_LABEL: Record<EquipmentStatus, string> = {
  WORKING: "Funcionando",
  IN_MAINTENANCE: "Em manutenção",
  OUT_OF_SERVICE: "Fora de uso",
};

export const TICKET_TYPE_LABEL: Record<TicketType, string> = {
  CORRECTIVE: "Corretiva",
  PREVENTIVE: "Preventiva",
  QUESTION: "Dúvida",
};

export const TICKET_STATUS_LABEL: Record<TicketStatus, string> = {
  OPEN: "Aberto",
  ANALYZING: "Em análise",
  WAITING_SCHOOL: "Aguardando a escola",
  SCHEDULED: "Agendado",
  IN_REPAIR: "Em reparo",
  DONE: "Concluído",
  CANCELED: "Cancelado",
};

export const SERVICE_TYPE_LABEL: Record<ServiceType, string> = {
  PREVENTIVE: "Revisão preventiva",
  CORRECTIVE: "Reparo corretivo",
};

export const MESSAGE_AUTHOR_LABEL: Record<MessageAuthor, string> = {
  SCHOOL: "Escola",
  STAFF: "Simumed",
};
