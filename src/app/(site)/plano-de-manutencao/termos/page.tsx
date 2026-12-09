import type { Metadata } from "next";
import { TextPage } from "@/components/site/LegalPage";
import { getSettings } from "@/lib/settings";

export const metadata: Metadata = { title: "Termos do Plano de Manutenção", alternates: { canonical: "/plano-de-manutencao/termos" } };
export const revalidate = 300;

export default async function PlanTermsPage() {
  const s = await getSettings();
  return (
    <TextPage crumb="Termos do Plano de Manutenção" title="Termos do Plano de Manutenção">
      <p>
        Estas são as regras do Plano de Manutenção da {s.legalName ?? s.companyName}. Ao assinar, o responsável da instituição declara que leu e aceita o que está abaixo.
      </p>
      <p>
        <strong>Versão dos termos: {s.planTermsVersion}.</strong> O texto está sujeito a revisão; a versão aceita no momento da assinatura fica registrada junto com a assinatura.
      </p>
      <h2>O que o plano cobre</h2>
      <p>
        Revisões preventivas por ano e reparos corretivos dos equipamentos cadastrados na área da escola, até o limite de equipamentos da faixa contratada. Os chamados são abertos pela área da escola e respondidos em até 1 dia útil.
      </p>
      <h2>Região de atendimento</h2>
      <p>O plano atende a região {s.serviceRegionLabel}. Instituições fora dela podem pedir uma proposta específica.</p>
      <h2>Carência</h2>
      <p>
        Os reparos corretivos passam a ser cobertos {s.planGraceDays} dias depois da ativação do plano. Nesse período já é possível cadastrar equipamentos e abrir chamados.
      </p>
      <h2>Peças e frete</h2>
      <p>
        Peças e frete não estão incluídos no plano. A faixa contratada dá um desconto na compra das peças necessárias, informado na página do plano; fora esse desconto, peças e frete são cobrados à parte, com orçamento prévio.
      </p>
      <h2>Plano mensal</h2>
      <p>
        Cobrado todo mês no cartão de crédito, de forma automática. Há permanência mínima de {s.planMinMonths} meses: o cancelamento fica disponível depois desse prazo, pelo responsável da instituição, na área da escola.
      </p>
      <h2>Plano anual</h2>
      <p>
        Pago de uma vez, com Pix, boleto ou cartão. Enviamos a fatura da renovação 30 dias antes do fim do período e um lembrete 7 dias antes. Se a fatura não for paga, o plano vence 15 dias depois do fim do período. O plano anual vale pelo ano pago e não é cancelado pela área da escola.
      </p>
      <h2>Cancelamento e falta de pagamento</h2>
      <p>
        O cancelamento do plano mensal é feito pelo responsável da instituição, na área da escola, depois da permanência mínima. Se uma cobrança mensal não for aprovada, o plano fica em atraso até a regularização.
      </p>
    </TextPage>
  );
}
