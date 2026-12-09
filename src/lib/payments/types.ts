export type PaymentMethodValue = "PIX" | "CARD" | "BOLETO";

export interface PaymentOrder {
  id: string;
  number: number;
  totalCents: number;
  customerName: string;
  customerEmail: string;
  customerDocument: string;
  cep: string;
  street: string;
  streetNumber: string;
  district: string;
  city: string;
  state: string;
  /** Descrição da cobrança no provedor; padrão "Pedido N — Simumed". */
  description?: string;
  /** Referência externa no provedor; padrão: id do pedido. */
  externalReference?: string;
}

export interface CardData {
  token: string;
  installments: number;
  paymentMethodId: string;
  issuerId?: string | null;
}

export interface PaymentResult {
  providerId: string;
  status: string;
  statusDetail?: string;
  pix?: { qrCode: string; qrCodeBase64: string; expiresAt: Date | null };
  boletoUrl?: string;
}

export interface SubscriptionRequest {
  subscriptionId: string;
  reason: string;
  amountCents: number;
  payerEmail: string;
  cardToken: string;
  backUrl: string;
}

export interface ProviderSubscription {
  id: string;
  status: string;
  externalReference: string | null;
  nextPaymentDate: Date | null;
}

export interface AuthorizedPayment {
  id: string;
  preapprovalId: string;
  status: string;
  paymentId: string | null;
  paymentStatus: string | null;
  amountCents: number;
  debitDate: Date | null;
}

export interface PaymentProvider {
  name: string;
  createPayment(order: PaymentOrder, method: PaymentMethodValue, card?: CardData, attempt?: number): Promise<PaymentResult>;
  getPayment(id: string): Promise<{ id: string; status: string; statusDetail?: string; externalReference?: string | null }>;
  createSubscription(req: SubscriptionRequest, attempt: number): Promise<ProviderSubscription>;
  getSubscription(id: string): Promise<ProviderSubscription>;
  cancelSubscription(id: string): Promise<void>;
  updateSubscriptionCard(id: string, cardToken: string): Promise<void>;
  /** Muda o valor das próximas cobranças da assinatura (troca de faixa). */
  updateSubscriptionAmount(id: string, amountCents: number): Promise<void>;
  getAuthorizedPayment(id: string): Promise<AuthorizedPayment>;
}
