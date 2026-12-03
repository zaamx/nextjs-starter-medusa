"use server"

import { sdk } from "@lib/config"
import { sortProducts } from "@lib/util/sort-products"
import { HttpTypes } from "@medusajs/types"
import { SortOptions } from "@modules/store/components/refinement-list/sort-products"
import { isProductHiddenFromFront, withMetadataField } from "@lib/util/product-visibility"
import { getAuthHeaders, getCacheOptions } from "./cookies"
import { getRegion, retrieveRegion } from "./regions"

export const listProducts = async ({
  pageParam = 1,
  queryParams,
  countryCode,
  regionId,
}: {
  pageParam?: number
  queryParams?: HttpTypes.FindParams & HttpTypes.StoreProductParams
  countryCode?: string
  regionId?: string
}): Promise<{
  response: { products: HttpTypes.StoreProduct[]; count: number }
  nextPage: number | null
  queryParams?: HttpTypes.FindParams & HttpTypes.StoreProductParams
}> => {
  if (!countryCode && !regionId) {
    throw new Error("Country code or region ID is required")
  }

  const limit = queryParams?.limit || 18
  const _pageParam = Math.max(pageParam, 1)
  const offset = (_pageParam === 1) ? 0 : (_pageParam - 1) * limit;

  let region: HttpTypes.StoreRegion | undefined | null

  if (countryCode) {
    region = await getRegion(countryCode)
  } else {
    region = await retrieveRegion(regionId!)
  }

  if (!region) {
    return {
      response: { products: [], count: 0 },
      nextPage: null,
    }
  }

  const headers = {
    ...(await getAuthHeaders()),
  }

  const next = {
    ...(await getCacheOptions("products")),
  }

  return sdk.client
    .fetch<{ products: HttpTypes.StoreProduct[]; count: number }>(
      `/store/products`,
      {
        method: "GET",
        query: {
          limit,
          offset,
          region_id: region?.id,
          fields:
            "*variants.calculated_price,+variants.inventory_quantity,+metadata,+tags",
          ...queryParams,
          // Siempre pedimos la metadata para poder respetar show_in_front.
          ...(queryParams?.fields
            ? { fields: withMetadataField(queryParams.fields) }
            : {}),
        },
        headers,
        next,
        cache: "force-cache",
      }
    )
    .then(({ products, count }) => {
      const filteredProducts = products.filter(
        (product) =>
          !isProductHiddenFromFront(product) &&
          product.variants?.some((variant) => variant.calculated_price)
      )

      const nextPage = count > offset + limit ? pageParam + 1 : null

      return {
        response: {
          products: filteredProducts,
          count,
        },
        nextPage: nextPage,
        queryParams,
      }
    })
}

/**
 * This will fetch 100 products to the Next.js cache and sort them based on the sortBy parameter.
 * It will then return the paginated products based on the page and limit parameters.
 */
export const listProductsWithSort = async ({
  page = 0,
  queryParams,
  sortBy = "created_at",
  countryCode,
}: {
  page?: number
  queryParams?: HttpTypes.FindParams & HttpTypes.StoreProductParams
  sortBy?: SortOptions
  countryCode: string
}): Promise<{
  response: { products: HttpTypes.StoreProduct[]; count: number }
  nextPage: number | null
  queryParams?: HttpTypes.FindParams & HttpTypes.StoreProductParams
}> => {
  const limit = queryParams?.limit || 12

  const {
    response: { products },
  } = await listProducts({
    pageParam: 0,
    queryParams: {
      ...queryParams,
      limit: 100,
    },
    countryCode,
  })

  // Since we filtered products in listProducts, we update the count to reflect the available products to sort/display
  const count = products.length

  const sortedProducts = sortProducts(products, sortBy)

  const pageParam = (page - 1) * limit

  const nextPage = count > pageParam + limit ? pageParam + limit : null

  const paginatedProducts = sortedProducts.slice(pageParam, pageParam + limit)

  return {
    response: {
      products: paginatedProducts,
      count,
    },
    nextPage,
    queryParams,
  }
}

/**
 * true si la variante pertenece a un producto que se puede vender en el
 * storefront (no trae show_in_front = false). Lo usan las acciones del carrito
 * para que un producto oculto no se pueda comprar ni llamando la acción directo.
 */
export const isVariantPurchasable = async (variantId: string): Promise<boolean> => {
  const headers = {
    ...(await getAuthHeaders()),
  }

  const { products } = await sdk.client.fetch<{
    products: HttpTypes.StoreProduct[]
  }>(`/store/products`, {
    method: "GET",
    query: {
      variants: { id: variantId },
      fields: "id,handle,metadata",
      limit: 1,
    },
    headers,
    cache: "no-store",
  })

  const product = products?.[0]

  // Si la Store API no la devuelve, el producto no está publicado en este canal:
  // dejamos que el backend responda su propio error al crear la línea.
  return !product || !isProductHiddenFromFront(product)
}

/**
 * Fetch bundle product data by making a request to the bundle endpoint
 * query: {
          fields: "*variants.calculated_price,+variants.inventory_quantity,+metadata,+tags,+categories",
        },
 */
export const fetchProduct = async (productId: string, countryCode: string, regionId: string) => {
  try {
    let region: HttpTypes.StoreRegion | undefined | null
    if (countryCode) {
      region = await getRegion(countryCode)
    } else {
      region = await retrieveRegion(regionId!)
    }

    const response = await sdk.client.fetch<{ product: HttpTypes.StoreProduct }>(
      `/store/products/${productId}`,
      {
        method: "GET",
        query: {
          region_id: region?.id,
          fields: '*categories'
        }
      }
    )
    return response.product
  } catch (error) {
    console.error('Failed to fetch  product:', error)
    throw error
  }
}

/**
 * Fetch bundle product data by making a request to the bundle endpoint
 */
export const fetchBundleProduct = async (productId: string) => {
  try {
    const response = await sdk.client.fetch(
      `/store/products/${productId}/bundle`,
      {
        method: "GET",
      }
    )
    return response
  } catch (error) {
    console.error('Failed to fetch bundle product:', error)
    throw error
  }
}
