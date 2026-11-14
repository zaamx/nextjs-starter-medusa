import { HttpTypes } from "@medusajs/types"

/**
 * Configuración de bloqueos de compra por producto.
 *
 * Los valores salen de `product.metadata`, que comercial edita desde el admin de
 * Medusa sin necesidad de deploy: el webhook `product.updated` revalida la caché
 * del storefront. Si la metadata no trae una llave, se usa el default de código.
 *
 * Guía para el operador de Medusa Admin:
 * https://claude.ai/artifact/SVPS6Hvj2ia2tBRZai8dXX#707c0345-2437
 */

// SKUs con el gate de socios activos encendido por defecto.
const DEFAULT_ACTIVE_MEMBERS_ONLY_SKUS = ["WNBONUS", "WNWAREHOUSE"]

// Handles con el gate de reactivación encendido por defecto.
// Activación 100 lo trae encendido pero sin ventana de inactividad: eso exige
// sesión iniciada y deja comprar a cualquier socio inscrito.
const DEFAULT_REACTIVATION_ONLY_HANDLES = ["paquete-activacion-100"]

// Producto al que mandamos a los socios inactivos para reactivarse.
export const RENEWAL_PRODUCT_HREF = "/products/paquete-de-recompra"

export const GATE_METADATA_KEYS = [
  "gate_active_members_only",
  "gate_reactivation_only",
  "gate_min_days_inactive",
  "gate_require_ever_qualified",
  "gate_min_rank",
  "gate_max_rank",
  "gate_rank_source",
] as const

type GateMetadataKey = (typeof GATE_METADATA_KEYS)[number]

const GATE_KEY_SET: Set<string> = new Set(GATE_METADATA_KEYS)

/** De cuál de los tres rangos del perfil se lee el nivel. */
export type RankSource = "current" | "lifetime" | "monthly"

const RANK_SOURCES: RankSource[] = ["current", "lifetime", "monthly"]

export type ProductGateConfig = {
  /** Exige socio activo: netme_next_renewal con days_left > 0. */
  activeMembersOnly: boolean
  /** Exige inactividad (oferta de reactivación). Implica sesión iniciada. */
  reactivationOnly: boolean
  /** Días mínimos sin calificar para pasar el gate de reactivación. */
  minDaysInactive: number
  /** Exige haber calificado alguna vez (≥75 QV en algún periodo). */
  requireEverQualified: boolean
  /**
   * Rango mínimo, tal cual lo escribió comercial: un nombre ("Esmeralda") o un
   * nivel ("3"). Se resuelve contra el catálogo netme_ranks en el componente,
   * porque aquí no podemos consultar Supabase. null = gate apagado.
   */
  minRank: string | null
  /**
   * Rango máximo, mismo formato que minRank. Bloquea a quien lo supere, para
   * paquetes que solo le tocan a los rangos bajos. null = gate apagado.
   */
  maxRank: string | null
  /** Cuál rango se evalúa. Por defecto el del periodo vigente. */
  rankSource: RankSource
}

function toBoolean(raw: unknown, fallback: boolean): boolean {
  if (raw === undefined || raw === null || raw === "") {
    return fallback
  }
  if (typeof raw === "boolean") {
    return raw
  }
  const normalized = String(raw).trim().toLowerCase()
  if (["true", "1", "si", "sí", "yes", "on"].includes(normalized)) {
    return true
  }
  if (["false", "0", "no", "off"].includes(normalized)) {
    return false
  }
  return fallback
}

function toNumber(raw: unknown, fallback: number): number {
  if (raw === undefined || raw === null || raw === "") {
    return fallback
  }
  const parsed = Number(raw)
  return Number.isFinite(parsed) ? parsed : fallback
}

/**
 * Lleva una llave de metadata a su forma canónica: minúsculas, espacios y
 * guiones convertidos en `_`, y los `_` repetidos colapsados.
 *
 * Existe porque el admin de Medusa deja escribir la llave a mano y un dedazo
 * como `gate _ min _ days _ inactive` apagaba el bloqueo en silencio.
 */
export function canonicalizeGateKey(key: string): string {
  return key
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, "_")
    .replace(/_+/g, "_")
    .replace(/^_+|_+$/g, "")
}

/**
 * Devuelve la metadata con las llaves `gate_*` canonizadas y avisa en consola de
 * todo lo que no cuadre. Una llave escrita exactamente bien siempre le gana a
 * una variante con dedazos.
 */
export function normalizeGateMetadata(
  metadata: Record<string, unknown>,
  productLabel: string
): Record<string, unknown> {
  const normalized: Record<string, unknown> = {}
  const exact = new Set<string>()
  const repaired: string[] = []
  const shadowed: string[] = []
  const unknown: string[] = []

  // Primera pasada: las llaves correctas mandan.
  for (const [rawKey, value] of Object.entries(metadata)) {
    if (GATE_KEY_SET.has(rawKey)) {
      normalized[rawKey] = value
      exact.add(rawKey)
    }
  }

  // Segunda pasada: el resto, canonizando lo que se parezca a un gate.
  for (const [rawKey, value] of Object.entries(metadata)) {
    if (exact.has(rawKey)) {
      continue
    }

    const key = canonicalizeGateKey(rawKey)

    if (GATE_KEY_SET.has(key)) {
      if (exact.has(key)) {
        shadowed.push(`"${rawKey}" (ya existe "${key}")`)
      } else if (key in normalized) {
        shadowed.push(`"${rawKey}" (duplicada de "${key}")`)
      } else {
        normalized[key] = value
        repaired.push(`"${rawKey}" → "${key}"`)
      }
      continue
    }

    if (key.startsWith("gate_") || key === "gate") {
      unknown.push(`"${rawKey}"`)
      continue
    }

    normalized[rawKey] = value
  }

  if (repaired.length > 0) {
    console.warn(
      `[product-gates] Llaves gate_* mal escritas en "${productLabel}", se interpretaron de todos modos: ${repaired.join(
        ", "
      )}. Corrígelas en el admin para evitar sorpresas.`
    )
  }

  if (shadowed.length > 0) {
    console.warn(
      `[product-gates] Llaves gate_* repetidas en "${productLabel}", se ignoraron: ${shadowed.join(
        ", "
      )}.`
    )
  }

  if (unknown.length > 0) {
    console.warn(
      `[product-gates] Llaves gate_* no reconocidas en "${productLabel}": ${unknown.join(
        ", "
      )}. Llaves válidas: ${GATE_METADATA_KEYS.join(", ")}`
    )
  }

  return normalized
}

function toRankLabel(raw: unknown): string | null {
  if (raw === undefined || raw === null) {
    return null
  }
  const label = String(raw).trim()
  return label === "" ? null : label
}

function toRankSource(raw: unknown, productLabel: string): RankSource {
  if (raw === undefined || raw === null || String(raw).trim() === "") {
    return "current"
  }

  const normalized = String(raw).trim().toLowerCase()

  if (RANK_SOURCES.includes(normalized as RankSource)) {
    return normalized as RankSource
  }

  console.warn(
    `[product-gates] gate_rank_source inválido en "${productLabel}": "${raw}". ` +
      `gate_rank_source NO es un nivel de rango: solo elige cuál rango se lee (${RANK_SOURCES.join(
        ", "
      )}). Para limitar por rango usa gate_min_rank o gate_max_rank. Se usa "current".`
  )

  return "current"
}

export function getProductGateConfig(
  product: HttpTypes.StoreProduct
): ProductGateConfig {
  const productLabel = product.handle ?? product.id ?? "producto"
  const metadata = normalizeGateMetadata(
    (product.metadata ?? {}) as Record<string, unknown>,
    productLabel
  )

  const matchesDefaultActiveSku = !!product.variants?.some((variant) =>
    DEFAULT_ACTIVE_MEMBERS_ONLY_SKUS.includes((variant.sku ?? "").toUpperCase())
  )
  const matchesDefaultReactivationHandle = DEFAULT_REACTIVATION_ONLY_HANDLES.includes(
    product.handle ?? ""
  )

  const minRank = toRankLabel(metadata.gate_min_rank)
  const maxRank = toRankLabel(metadata.gate_max_rank)

  // gate_rank_source sin un mínimo o un máximo no enciende nada: el gate de
  // rango solo existe cuando hay un límite configurado.
  if (!minRank && !maxRank && metadata.gate_rank_source !== undefined) {
    console.warn(
      `[product-gates] "${productLabel}" trae gate_rank_source pero ni gate_min_rank ni gate_max_rank: el bloqueo por rango está apagado. gate_rank_source solo elige cuál rango se lee, no limita nada por sí sola.`
    )
  }

  return {
    activeMembersOnly: toBoolean(
      metadata.gate_active_members_only,
      matchesDefaultActiveSku
    ),
    reactivationOnly: toBoolean(
      metadata.gate_reactivation_only,
      matchesDefaultReactivationHandle
    ),
    minDaysInactive: Math.max(0, toNumber(metadata.gate_min_days_inactive, 0)),
    requireEverQualified: toBoolean(metadata.gate_require_ever_qualified, false),
    minRank,
    maxRank,
    rankSource: toRankSource(metadata.gate_rank_source, productLabel),
  }
}
