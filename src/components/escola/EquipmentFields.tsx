import type { Equipment } from "@/generated/prisma/client";
import { EQUIPMENT_STATUS_LABEL, EQUIPMENT_TYPE_LABEL } from "@/lib/plano/labels";

export function EquipmentFields({ equipment, idPrefix = "eq" }: { equipment?: Equipment; idPrefix?: string }) {
  const f = (k: string) => `${idPrefix}-${k}`;
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <div>
        <label htmlFor={f("type")} className="label">Tipo</label>
        <select id={f("type")} name="type" required defaultValue={equipment?.type ?? "SIMULATOR"} className="field">
          {Object.entries(EQUIPMENT_TYPE_LABEL).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
        </select>
      </div>
      <div>
        <label htmlFor={f("name")} className="label">Nome</label>
        <input id={f("name")} name="name" required minLength={2} maxLength={120} defaultValue={equipment?.name} className="field" />
      </div>
      <div>
        <label htmlFor={f("brand")} className="label">Marca</label>
        <input id={f("brand")} name="brand" maxLength={80} defaultValue={equipment?.brand ?? ""} className="field" />
      </div>
      <div>
        <label htmlFor={f("model")} className="label">Modelo</label>
        <input id={f("model")} name="model" maxLength={80} defaultValue={equipment?.model ?? ""} className="field" />
      </div>
      <div>
        <label htmlFor={f("serial")} className="label">Número de série</label>
        <input id={f("serial")} name="serialNumber" maxLength={80} defaultValue={equipment?.serialNumber ?? ""} className="field" />
      </div>
      <div>
        <label htmlFor={f("location")} className="label">Local</label>
        <input id={f("location")} name="location" maxLength={120} defaultValue={equipment?.location ?? ""} className="field" />
      </div>
      <div>
        <label htmlFor={f("status")} className="label">Situação</label>
        <select id={f("status")} name="status" defaultValue={equipment?.status ?? "WORKING"} className="field">
          {Object.entries(EQUIPMENT_STATUS_LABEL).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
        </select>
      </div>
    </div>
  );
}
