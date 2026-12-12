import type { Metadata } from "next";
import { TextPage } from "@/components/site/LegalPage";
import { formatDocument } from "@/lib/documents";
import { getSettings } from "@/lib/settings";

export const metadata: Metadata = {
  title: "Política de privacidade",
  description: "Como a Simumed trata dados pessoais, de acordo com a LGPD (Lei 13.709/2018).",
  alternates: { canonical: "/privacidade" },
};

export default async function PrivacyPage() {
  const s = await getSettings();
  const controller = s.legalName ?? s.companyName;
  const contact = s.email ?? "o formulário da página de contato";
  return (
    <TextPage crumb="Privacidade" title="Política de privacidade" updated="dezembro de 2026">
      <p>
        Esta política explica como tratamos os dados pessoais de quem visita o site, compra ou pede orçamento, de acordo com a
        Lei Geral de Proteção de Dados Pessoais (LGPD, Lei 13.709/2018).
      </p>

      <h2>1. Quem é o controlador</h2>
      <p>
        {controller}
        {s.cnpj ? `, CNPJ ${formatDocument(s.cnpj)}` : ""}
        {s.address ? `, ${s.address}` : ""}, que usa a marca Simumed. Para qualquer assunto sobre dados pessoais, inclusive como
        encarregado (art. 41 da LGPD), o canal é {contact}.
      </p>

      <h2>2. Quais dados coletamos e por quê</h2>
      <div className="table-scroll">
      <table>
        <thead>
          <tr><th>Situação</th><th>Dados</th><th>Finalidade</th><th>Base legal (LGPD)</th></tr>
        </thead>
        <tbody>
          <tr>
            <td>Compra</td>
            <td>nome, CPF ou CNPJ, e-mail, telefone, endereço de entrega, itens e valores</td>
            <td>processar o pagamento, emitir nota fiscal, entregar, dar suporte e garantia</td>
            <td>execução de contrato (art. 7º, V) e obrigação legal ou fiscal (art. 7º, II)</td>
          </tr>
          <tr>
            <td>Orçamento, manutenção e contato</td>
            <td>nome, e-mail, telefone, instituição, CPF ou CNPJ (opcional), cidade e a sua mensagem</td>
            <td>responder e preparar a proposta</td>
            <td>procedimentos preliminares a contrato, a seu pedido (art. 7º, V)</td>
          </tr>
          <tr>
            <td>Pagamento</td>
            <td>os dados do cartão são digitados em campos seguros do Mercado Pago e vão direto para ele</td>
            <td>cobrar e prevenir fraude</td>
            <td>execução de contrato e prevenção à fraude (art. 11, II, g)</td>
          </tr>
          <tr>
            <td>Segurança do site</td>
            <td>endereço IP e data e hora de acesso</td>
            <td>evitar ataques e abuso, e guardar registros exigidos por lei</td>
            <td>legítimo interesse (art. 7º, IX) e Marco Civil da Internet (art. 15)</td>
          </tr>
        </tbody>
      </table>
      </div>
      <p>
        <strong>Não</strong> guardamos número de cartão nem código de segurança. <strong>Não</strong> vendemos nem alugamos dados
        pessoais. <strong>Não</strong> enviamos propaganda sem você pedir.
      </p>

      <h2>3. Área da escola (Plano de Manutenção)</h2>
      <p>Quando uma instituição contrata o Plano de Manutenção, ela passa a ter uma área restrita no site. Nela tratamos:</p>
      <ul>
        <li><strong>Usuários da instituição:</strong> nome e e-mail do responsável e das pessoas que ele convida, o telefone do responsável e a data do último acesso. O acesso é por link enviado ao e-mail, sem senha.</li>
        <li><strong>Dados cadastrais da instituição:</strong> razão social, nome fantasia, CNPJ e endereço, usados no contrato, na cobrança e na nota fiscal.</li>
        <li><strong>Aceite dos termos:</strong> versão aceita, data e hora e o endereço IP de quem aceitou, guardados como prova do aceite do contrato.</li>
        <li><strong>Equipamentos:</strong> tipo, nome, marca, modelo, número de série, local e o histórico de atendimentos, com peças e valores.</li>
        <li><strong>Chamados:</strong> título, descrição, mensagens trocadas com a equipe da Simumed e as fotos anexadas.</li>
      </ul>
      <p>
        <strong>Base legal:</strong> execução de contrato (art. 7º, V da LGPD), porque esses dados são necessários para prestar o
        plano contratado. As fotos dos chamados são <strong>privadas</strong>: só as pessoas da própria instituição e a equipe da
        Simumed conseguem vê-las, e elas não aparecem em nenhuma página pública.
      </p>
      <p>
        <strong>Prazo:</strong> guardamos esses dados enquanto durar o contrato e por 5 anos depois, para atender a obrigações
        fiscais e de defesa em caso de disputa. Depois disso são apagados ou anonimizados. O responsável pode pedir a correção dos
        dados de qualquer usuário, e remover um usuário da equipe encerra o acesso dele na hora.
      </p>

      <h2>4. Cookies e armazenamento no navegador</h2>
      <p>
        Não usamos cookies de publicidade, de rastreamento nem ferramentas de análise de terceiros. O carrinho e o último CEP
        consultado ficam no seu próprio navegador (armazenamento local), e os dados digitados no checkout ficam só até você fechar
        a aba. Na tela de pagamento, o Mercado Pago pode usar recursos próprios de prevenção a fraude.
      </p>

      <h2>5. Com quem compartilhamos</h2>
      <p>Só com quem é necessário para prestar o serviço (operadores), com contrato e obrigações de segurança:</p>
      <ul>
        <li><strong>Mercado Pago</strong>: processa Pix, cartão e boleto, e as cobranças recorrentes do plano.</li>
        <li><strong>Melhor Envio</strong>, <strong>Correios</strong> e transportadoras: calculam o frete e entregam o pedido.</li>
        <li><strong>Hostinger</strong>: envia os e-mails da loja.</li>
        <li><strong>Netlify</strong>: hospeda o site e guarda as fotos dos chamados. <strong>Neon</strong>: guarda o banco de dados.</li>
        <li>Autoridades públicas, quando a lei exigir.</li>
      </ul>

      <h2>6. Transferência internacional</h2>
      <p>
        A hospedagem (Netlify) e o banco de dados (Neon) ficam em servidores nos Estados Unidos. A transferência é necessária para
        executar o contrato com você (art. 33, V) e esses fornecedores seguem cláusulas contratuais de proteção de dados e padrões
        de segurança reconhecidos.
      </p>

      <h2>7. Por quanto tempo guardamos</h2>
      <ul>
        <li>Pedidos e notas fiscais: 5 anos depois da compra, por obrigação fiscal e de defesa do consumidor.</li>
        <li>Área da escola (usuários, equipamentos, chamados e fotos): enquanto durar o contrato do plano e 5 anos depois.</li>
        <li>Orçamentos, manutenção e contatos: até 2 anos depois do último contato, ou antes, se você pedir a exclusão.</li>
        <li>Registros técnicos de acesso: pelo prazo dos provedores de hospedagem, no máximo 6 meses (Marco Civil da Internet). Tentativas de login no painel: 1 dia.</li>
      </ul>
      <p>Depois desses prazos os dados são apagados ou anonimizados.</p>

      <h2>8. Como protegemos</h2>
      <ul>
        <li>Conexão criptografada (HTTPS com HSTS) em todo o site, inclusive no pagamento.</li>
        <li>Acesso ao painel com senha forte, sessão assinada e trava contra tentativas repetidas.</li>
        <li>Cada pedido só abre com um link secreto enviado ao comprador. A área da escola só abre com um link de acesso de uso único, que vale por 15 minutos.</li>
        <li>Banco de dados com acesso restrito e criptografia em trânsito. Cabeçalhos de segurança contra roubo de cliques e scripts de terceiros.</li>
      </ul>
      <p>
        Se acontecer um incidente de segurança que possa causar risco ou dano relevante, avisaremos você e a Autoridade Nacional de
        Proteção de Dados (ANPD), como exige o art. 48 da LGPD.
      </p>

      <h2>9. Seus direitos</h2>
      <p>Pelo art. 18 da LGPD, você pode pedir a qualquer momento:</p>
      <ul>
        <li>confirmação de que tratamos seus dados e acesso a eles;</li>
        <li>correção de dados incompletos ou desatualizados;</li>
        <li>anonimização, bloqueio ou exclusão de dados desnecessários;</li>
        <li>portabilidade e informação sobre com quem compartilhamos;</li>
        <li>exclusão, ressalvados os dados que a lei nos obriga a guardar (por exemplo, os de nota fiscal).</li>
      </ul>
      <p>
        Escreva para {contact}. Respondemos em até 15 dias. Se não ficar satisfeito, você pode reclamar à ANPD (gov.br/anpd).
      </p>

      <h2>10. Menores de idade</h2>
      <p>A loja é voltada a instituições, profissionais e estudantes adultos. Não coletamos dados de crianças de propósito.</p>

      <h2>11. Mudanças</h2>
      <p>Quando esta política mudar, a data abaixo é atualizada. Mudanças importantes também aparecem em destaque no site.</p>
    </TextPage>
  );
}
