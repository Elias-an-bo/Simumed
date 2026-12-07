/**
 * Disponibilidade nos dois lugares que o Google compara: o feed do Merchant Center
 * e o dado estruturado (schema.org) da página do produto. Os valores têm de bater,
 * senão o produto é reprovado por "disponibilidade divergente".
 * "Sob encomenda" é produto existente que chega depois: backorder (não pré-venda).
 */
export type StoreAvailability = "IN_STOCK" | "ON_ORDER" | "ON_REQUEST";

export function googleAvailability(a: StoreAvailability): "in_stock" | "backorder" {
  return a === "IN_STOCK" ? "in_stock" : "backorder";
}

export function schemaAvailability(a: StoreAvailability): "https://schema.org/InStock" | "https://schema.org/BackOrder" {
  return a === "IN_STOCK" ? "https://schema.org/InStock" : "https://schema.org/BackOrder";
}
