import { HttpTypes } from "@medusajs/types"

// Mantener en sincronía con los paquetes de inscripción publicados en Medusa:
// un SKU que falte aquí bloquea el registro aunque el carrito traiga el paquete.
const ENROLLMENT_SKUS = [
  "WNSTART",
  "WNSTARTSAPPHIRE",
  "WNSTARTEMERALD",
  "WNSTARTCAPS",
  "WNSTARTSPECIAL",
]

export function hasRequiredRegistrationProduct(cart: HttpTypes.StoreCart | null): boolean {
  if (!cart || !cart.items || cart.items.length === 0) {
    return false
  }

  return cart.items.some(item =>
    ENROLLMENT_SKUS.includes(item.variant?.sku ?? "") ||
    ENROLLMENT_SKUS.includes(item.variant_sku ?? "")
  )
}

export function getRequiredProductUrl(): string {
  return "/categories/enrollment"
} 