import { HttpTypes } from "@medusajs/types"
import { canonicalizeGateKey } from "./product-gates"

/**
 * Visibilidad de productos en el storefront.
 *
 * Comercial oculta un producto desde el admin de Medusa poniendo en su metadata
 * `show_in_front = false`. Un producto oculto no aparece en ningún listado, su
 * ruta /products/[handle] responde 404 y no se puede agregar al carrito.
 *
 * La llave se compara canonizada, así que `show_in_front`, `show-in-front` y
 * `Show In Front` cuentan igual. Solo un "no" explícito oculta: si la llave no
 * existe o viene vacía, el producto se muestra.
 */
export const SHOW_IN_FRONT_KEY = "show_in_front"

const FALSE_VALUES = ["false", "0", "no", "off"]

function isExplicitFalse(raw: unknown): boolean {
  if (raw === false) {
    return true
  }
  if (raw === undefined || raw === null || typeof raw === "boolean") {
    return false
  }
  return FALSE_VALUES.includes(String(raw).trim().toLowerCase())
}

/**
 * true si el producto debe ocultarse del storefront. Si la llave viene repetida
 * con variantes de escritura y alguna dice "false", se oculta: ante la duda es
 * más seguro no vender un producto que comercial quiso retirar.
 */
export function isProductHiddenFromFront(
  product: Pick<HttpTypes.StoreProduct, "metadata"> | null | undefined
): boolean {
  const metadata = (product?.metadata ?? {}) as Record<string, unknown>

  return Object.entries(metadata).some(
    ([key, value]) =>
      canonicalizeGateKey(key) === SHOW_IN_FRONT_KEY && isExplicitFalse(value)
  )
}

/**
 * Asegura que un `fields` personalizado pida también la metadata, para poder
 * evaluar la visibilidad. Sin `fields` el backend ya la incluye por defecto.
 */
export function withMetadataField(fields: string | undefined): string | undefined {
  if (!fields) {
    return fields
  }
  const requested = fields.split(",").map((field) => field.trim())
  const hasMetadata = requested.some((field) =>
    ["metadata", "+metadata", "*metadata"].includes(field)
  )
  return hasMetadata ? fields : `${fields},+metadata`
}
