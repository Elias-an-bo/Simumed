import { z } from "zod";
import { normalizeCep } from "@/lib/cep";
import { isValidCNPJ, onlyDigits } from "@/lib/documents";

const UF = ["AC","AL","AP","AM","BA","CE","DF","ES","GO","MA","MT","MS","MG","PA","PB","PR","PE","PI","RJ","RN","RS","RO","RR","SC","SP","SE","TO"] as const;
const text = (min: number, max: number, msg: string) => z.string().trim().min(min, msg).max(max, msg);

export const signupSchema = z.object({
  tierSlug: z.string().trim().min(1, "Escolha uma faixa.").max(60),
  billing: z.enum(["MONTHLY_CARD", "ANNUAL"], "Escolha a forma de pagamento."),
  institution: z.object({
    name: text(2, 120, "Informe o nome da instituição."),
    legalName: text(2, 160, "Informe a razão social."),
    cnpj: z.string().transform(onlyDigits).refine(isValidCNPJ, "CNPJ inválido."),
    cep: z.string().transform((v) => normalizeCep(v) ?? "").refine((v) => v.length === 8, "CEP inválido."),
    street: text(2, 160, "Informe a rua."),
    streetNumber: text(1, 20, "Informe o número."),
    complement: z.string().trim().max(80).optional().transform((v) => v || undefined),
    district: text(2, 80, "Informe o bairro."),
    city: text(2, 80, "Informe a cidade."),
    state: z.string().trim().toUpperCase().refine((v) => (UF as readonly string[]).includes(v), "UF inválida."),
  }),
  owner: z.object({
    name: text(5, 120, "Informe nome e sobrenome do responsável."),
    email: z.string().trim().toLowerCase().pipe(z.email("Informe um e-mail válido.")),
    phone: z.string().transform(onlyDigits).refine((d) => d.length >= 10 && d.length <= 11, "Informe um telefone com DDD."),
  }),
  acceptTerms: z.literal(true, "É preciso aceitar os termos do plano."),
  /** Campo-isca: pessoas não veem; robôs preenchem. */
  website: z.literal("").optional(),
});

export type SignupInput = z.output<typeof signupSchema>;
