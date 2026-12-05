import { getSettings, whatsappLink } from "@/lib/settings";
import { AssistantWidget } from "./AssistantWidget";

export async function Assistant() {
  const s = await getSettings();
  return (
    <AssistantWidget
      facts={{ pixDiscountPercent: s.pixDiscountPercent, maxInstallments: s.maxInstallments, email: s.email }}
      whatsappUrl={whatsappLink(s.whatsapp)}
    />
  );
}
