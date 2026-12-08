import assert from 'node:assert/strict'

interface CapturedResponse {
  statusCode: number
  headers: Record<string, string>
  body: unknown
  status(code: number): CapturedResponse
  setHeader(name: string, value: string): CapturedResponse
  json(body: unknown): CapturedResponse
  end(body?: unknown): CapturedResponse
  send(body: unknown): CapturedResponse
}

function createResponse(): CapturedResponse {
  const captured: CapturedResponse = {
    statusCode: 200,
    headers: {},
    body: undefined,
    status(code) {
      captured.statusCode = code
      return captured
    },
    setHeader(name, value) {
      captured.headers[name] = value
      return captured
    },
    json(body) {
      captured.body = body
      return captured
    },
    end(body) {
      captured.body = body
      return captured
    },
    send(body) {
      captured.body = body
      return captured
    },
  }
  return captured
}

function request(method: string, path: string): Record<string, unknown> {
  const pathSegments = path.replace(/^\/api\/?/, '').split('/').filter(Boolean)
  return {
    method,
    url: path,
    originalUrl: path,
    query: { path: pathSegments },
    body: undefined,
    headers: {},
  }
}

function emptyGvizResponse(): Response {
  return {
    ok: true,
    status: 200,
    statusText: 'OK',
    text: async () =>
      `google.visualization.Query.setResponse(${JSON.stringify({
        status: 'ok',
        table: {
          cols: Array.from({ length: 14 }, (_, index) => ({
            id: String.fromCharCode(65 + index),
          })),
          rows: [],
        },
      })});`,
    json: async () => ({}),
  } as Response
}

async function gateway() {
  const { ApiGateway } = await import('../../../../server/shared/http/api-gateway.js')
  const { routeRegistry } = await import('../../../../server/api/route-registry.js')
  return new ApiGateway(routeRegistry, async () => ({ staffId: 'test-id', email: 'test@example.com', name: 'Test', role: 'intake', departments: [] })).handle as unknown as (
    req: unknown,
    res: unknown,
  ) => Promise<unknown> | unknown
}

async function invoke(method: string, path: string): Promise<CapturedResponse> {
  const response = createResponse()
  await (await gateway())(request(method, path), response)
  return response
}

const previousPriceListSpreadsheetId = process.env.PRICE_LIST_SPREADSHEET_ID
delete process.env.PRICE_LIST_SPREADSHEET_ID

try {
  await assert.doesNotReject(async () => import('../../../../api/[...path].js'))
} finally {
  if (previousPriceListSpreadsheetId === undefined) {
    delete process.env.PRICE_LIST_SPREADSHEET_ID
  } else {
    process.env.PRICE_LIST_SPREADSHEET_ID = previousPriceListSpreadsheetId
  }
}

process.env.PRICE_LIST_SPREADSHEET_ID = 'price-list-test-spreadsheet'

const originalFetch = globalThis.fetch
globalThis.fetch = (async () => {
  return emptyGvizResponse()
}) as typeof fetch

try {
  const listResponse = await invoke('GET', '/api/price-list')
  assert.equal(listResponse.statusCode, 200)
  const listBody = listResponse.body as {
    success: boolean
    data: unknown[]
    meta: {
      timestamp?: unknown
      pagination: Record<string, unknown>
    }
  }
  const timestamp = listBody.meta.timestamp
  if (typeof timestamp !== 'string') {
    throw new TypeError('meta.timestamp must be a string')
  }
  assert.match(timestamp, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/)
  assert.deepEqual(listBody, {
    success: true,
    data: [],
    meta: {
      timestamp,
      pagination: {
        page: 1,
        perPage: 20,
      },
    },
  })
  assert.equal('total' in listBody.meta.pagination, false)
  assert.equal('totalPages' in listBody.meta.pagination, false)

  delete process.env.PRICE_LIST_SPREADSHEET_ID
  process.env.CUSTOMERS_SPREADSHEET_ID = 'customers-test-spreadsheet'
  const unrelatedRouteResponse = await invoke('GET', '/api/customers')
  assert.equal(unrelatedRouteResponse.statusCode, 200)
} finally {
  globalThis.fetch = originalFetch
  if (previousPriceListSpreadsheetId === undefined) {
    delete process.env.PRICE_LIST_SPREADSHEET_ID
  } else {
    process.env.PRICE_LIST_SPREADSHEET_ID = previousPriceListSpreadsheetId
  }
  delete process.env.CUSTOMERS_SPREADSHEET_ID
}

console.log('price-list gateway dry test passed')
