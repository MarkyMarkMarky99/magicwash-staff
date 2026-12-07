import { z } from 'zod'
import {
  isEmployeeRole,
  registerStaffBodySchema,
  secretaryOwnerIdSchema,
  secretaryStaffIdSchema,
  staffDirectoryEntrySchema,
  staffReadRoleSchema,
  staffSchema,
  staffSecretarySchema,
  staffSecretaryStatusSchema,
  updateStaffBodySchema,
  updateStaffSecretaryBodySchema,
} from '../../../contracts/staff/staff-api.schema.js'
import { parseStaffDepartments } from '../../shared/auth/staff-departments.js'
import { invalidateStaffListCache, type SecretaryOwner, type StaffMember } from '../../shared/auth/staff-list.js'
import { ApiError } from '../../shared/http/api-error.js'
import { parseOrThrow } from '../../shared/http/validate.js'
import { buildSheetHeaderMap, columnLetterForIndex } from '../../shared/repositories/sheet-header-map.js'
import { SheetsApiClient, type SheetsApiValue } from '../../shared/repositories/sheets-api.client.js'
import { generateShortId } from '../../shared/utils/id.js'

type Staff = z.infer<typeof staffSchema>
type StaffDirectoryEntry = z.infer<typeof staffDirectoryEntrySchema>
type StaffRow = { staff: Staff; rowNumber: number }
type StaffSecretaryStatus = z.infer<typeof staffSecretaryStatusSchema>
type SecretaryRows =
  | { reason: 'owner-missing' | 'owner-inactive' | 'duplicate-rows' | 'wrong-role'; message: string }
  | { reason: 'assistant-missing'; owner: StaffRow; ownerRole: SecretaryOwner['role']; assistant?: undefined }
  | { reason: 'assistant-inactive' | undefined; owner: StaffRow; ownerRole: SecretaryOwner['role']; assistant: StaffRow }

type SecretaryEnablementPlan = { staffId: string } & (
  | { action: 'create' | 'reactivate' | 'already-enabled' }
  | { action: 'skip'; reason: string }
)

const departmentsColumn = 'Departments'
const staffColumns = {
  email: 'Email', name: 'Name', role: 'Role', active: 'Active', staffId: 'StaffId',
  phone: 'Phone', address: 'Address', position: 'Position', startDate: 'StartDate',
} satisfies Record<Exclude<keyof Staff, 'departments'>, string>

function normalizeStartDate(value: SheetsApiValue | undefined): string {
  let date: Date
  if (typeof value === 'number' && Number.isFinite(value)) {
    date = new Date(Date.UTC(1899, 11, 30) + Math.floor(value) * 86_400_000)
  } else if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)) {
    date = new Date(`${value}T00:00:00.000Z`)
  } else {
    return ''
  }
  if (!Number.isFinite(date.getTime()) || date.getUTCFullYear() < 0 || date.getUTCFullYear() > 9999) return ''
  const normalized = date.toISOString().slice(0, 10)
  return typeof value === 'string' && normalized !== value ? '' : normalized
}

export class StaffService {
  constructor(private readonly client: Pick<SheetsApiClient, 'readRange' | 'appendRows' | 'updateCells'>) {}

  async list(): Promise<Staff[]> {
    return (await this.load()).rows.flatMap(({ staff }) => staff.role === 'assistant' ? [] : [staff])
  }

  async listDirectory(): Promise<StaffDirectoryEntry[]> {
    return (await this.load()).rows.map(({ staff }) => staffDirectoryEntrySchema.parse(staff))
  }

  async listAssistantIds(): Promise<Set<string>> {
    return new Set((await this.load()).rows.flatMap(({ staff }) => staff.role === 'assistant' ? [staff.staffId] : []))
  }

  async resolveSecretary(ownerId: string): Promise<(StaffMember & { onBehalfOf: SecretaryOwner }) | undefined> {
    const id = parseOrThrow(secretaryOwnerIdSchema, ownerId)
    const { rows } = await this.load(true)
    const result = this.inspectSecretary(rows, id)
    if (result.reason !== undefined) return undefined
    const { assistant: { staff: assistant }, owner: { staff: owner }, ownerRole } = result
    return {
      staffId: assistant.staffId, email: assistant.email, name: assistant.name, role: 'assistant',
      departments: assistant.departments,
      onBehalfOf: { staffId: owner.staffId, role: ownerRole, departments: owner.departments },
    }
  }

  async getSecretaryStatus(staffId: string): Promise<StaffSecretaryStatus> {
    const id = parseOrThrow(secretaryOwnerIdSchema, staffId)
    const { rows } = await this.load(true)
    const result = this.inspectSecretary(rows, id)
    return result.reason === undefined
      ? { enabled: true, role: result.ownerRole }
      : { enabled: false, reason: result.reason }
  }

  async planSecretaryEnablement(): Promise<SecretaryEnablementPlan[]> {
    const { rows } = await this.load(true)
    const staffIds = new Set(rows.flatMap(({ staff }) =>
      staff.active && (staff.role === 'admin' || isEmployeeRole(staff.role)) && staff.staffId.toUpperCase() !== 'AI'
        ? [staff.staffId] : [],
    ))
    return Array.from(staffIds, (staffId): SecretaryEnablementPlan => {
      if (!secretaryOwnerIdSchema.safeParse(staffId).success) return { staffId, action: 'skip', reason: 'invalid-staff-id' }
      const { reason } = this.inspectSecretary(rows, staffId)
      if (reason === undefined) return { staffId, action: 'already-enabled' }
      if (reason === 'assistant-inactive') return { staffId, action: 'reactivate' }
      if (reason === 'assistant-missing') return this.availableSecretaryEmail(rows, staffId)
        ? { staffId, action: 'create' } : { staffId, action: 'skip', reason: 'email-conflict' }
      return { staffId, action: 'skip', reason }
    })
  }

  async me(email: string): Promise<Staff> {
    const row = (await this.load()).rows.find(({ staff }) => staff.role !== 'assistant' && staff.email.trim().toLowerCase() === email)
    if (!row) throw ApiError.notFound('Staff not found')
    return row.staff
  }

  async getById(staffId: string, includeBlankEmail = false): Promise<Staff> {
    const id = parseOrThrow(z.string().min(1), staffId)
    const row = (await this.load(includeBlankEmail)).rows.find(({ staff }) =>
      staff.role !== 'assistant' && (includeBlankEmail ? staff.staffId.trim() : staff.staffId) === id)
    if (!row) throw ApiError.notFound('Staff not found')
    return row.staff
  }

  async getStaffIdForKey(staffId: string): Promise<string> {
    const id = staffId.toLowerCase()
    const row = (await this.load(true)).rows.find(({ staff }) => staff.staffId.trim().toLowerCase() === id)
    if (!row) throw ApiError.notFound('Staff not found')
    return row.staff.staffId.trim()
  }

  async register(email: string, payload: unknown): Promise<Staff> {
    const body = parseOrThrow(registerStaffBodySchema, payload)
    const { header, rows } = await this.load()
    if (rows.some(({ staff }) => staff.email.trim().toLowerCase() === email)) {
      throw ApiError.conflict('This email is already registered')
    }
    const staff: Staff = {
      ...body, email, staffId: generateShortId(), role: null, active: false, position: '', startDate: '', departments: [],
    }
    const values: SheetsApiValue[] = Array(header.width).fill('')
    for (const [field, column] of Object.entries(staffColumns)) {
      values[header.indexByName[column]] = staff[field as keyof typeof staffColumns] ?? ''
    }
    await this.client.appendRows([values], 'RAW', header.width)
    invalidateStaffListCache()
    return staff
  }

  async update(staffId: string, email: string, payload: unknown, actorId?: string): Promise<Staff> {
    const id = parseOrThrow(z.string().min(1), staffId)
    const { departments, ...body } = parseOrThrow(updateStaffBodySchema, payload)
    const { header, rows } = await this.load(actorId !== undefined)
    const row = rows.find(({ staff }) => staff.role !== 'assistant' && staff.staffId === id)
    if (!row) throw ApiError.notFound('Staff not found')
    const isSelf = actorId ? row.staff.staffId.trim() === actorId : row.staff.email.trim().toLowerCase() === email
    if (isSelf && (body.role !== undefined || body.active !== undefined)) {
      throw ApiError.conflict('You cannot change your own role or active status')
    }
    const updates = Object.entries(body).filter(([, value]) => value !== undefined).map(([field, value]) => {
      const column = header.letterByName[staffColumns[field as keyof typeof body]]
      return { range: `Staff!${column}${row.rowNumber}`, values: [[value!]] }
    })
    if (departments !== undefined) {
      const column = header.letterByName[departmentsColumn]
      if (!column) throw ApiError.conflict('The Staff sheet is missing the Departments column')
      updates.push({ range: `Staff!${column}${row.rowNumber}`, values: [[departments.join(', ')]] })
    }
    await this.client.updateCells(updates, 'RAW')
    invalidateStaffListCache()
    return { ...row.staff, ...body, departments: departments ?? row.staff.departments }
  }

  async getSecretary(staffId: string): Promise<z.infer<typeof staffSecretarySchema>> {
    const id = parseOrThrow(secretaryStaffIdSchema, staffId)
    const { owner, assistant } = await this.secretaryRows(id)
    return { staffId: owner.staff.staffId, assistantId: `AI-${id}`, exists: !!assistant, active: assistant?.staff.active ?? false }
  }

  async updateSecretary(staffId: string, payload: unknown): Promise<z.infer<typeof staffSecretarySchema>> {
    const id = parseOrThrow(secretaryStaffIdSchema, staffId)
    const { active } = parseOrThrow(updateStaffSecretaryBodySchema, payload)
    const { header, rows, owner, assistant } = await this.secretaryRows(id)
    const assistantId = `AI-${id}`
    if (assistant) {
      if (assistant.staff.active !== active) {
        await this.client.updateCells([{ range: `Staff!${header.letterByName.Active}${assistant.rowNumber}`, values: [[active]] }], 'RAW')
      }
    } else if (active) {
      const email = this.availableSecretaryEmail(rows, id)
      if (!email) throw ApiError.conflict('Secretary email already belongs to another row')
      const values: SheetsApiValue[] = Array(header.width).fill('')
      const fields = { Email: email, Name: `เลขาของ ${owner.staff.name}`, Role: 'assistant', Active: true, StaffId: assistantId }
      for (const [column, value] of Object.entries(fields)) values[header.indexByName[column]] = value
      await this.client.appendRows([values], 'RAW', header.width)
    }
    invalidateStaffListCache()
    return { staffId: id, assistantId, exists: !!assistant || active, active }
  }

  private async secretaryRows(id: string) {
    const loaded = await this.load(true)
    const result = this.inspectSecretary(loaded.rows, id)
    if ('owner' in result) return { ...loaded, owner: result.owner, assistant: result.assistant }
    if (result.reason === 'owner-missing') throw ApiError.notFound(result.message)
    throw ApiError.conflict(result.message)
  }

  private inspectSecretary(rows: StaffRow[], id: string): SecretaryRows {
    const owners = rows.filter(({ staff }) => staff.staffId === id)
    if (!owners.length) return { reason: 'owner-missing', message: 'Secretary owner not found' }
    if (owners.length !== 1) return { reason: 'duplicate-rows', message: 'Secretary owner StaffId is not unique' }
    const owner = owners[0]!
    const ownerRole = owner.staff.role
    const ownerError = 'Secretary owner must be an active human admin or staff member'
    if (id.toUpperCase() === 'AI' || (ownerRole !== 'admin' && !isEmployeeRole(ownerRole))) {
      return { reason: 'wrong-role', message: ownerError }
    }
    if (!owner.staff.active) return { reason: 'owner-inactive', message: ownerError }
    const assistants = rows.filter(({ staff }) => staff.staffId === `AI-${id}`)
    if (assistants.length > 1) return { reason: 'duplicate-rows', message: 'Secretary StaffId is not unique' }
    const assistant = assistants[0]
    if (!assistant) return { reason: 'assistant-missing', owner, ownerRole }
    if (assistant.staff.role !== 'assistant') {
      return { reason: 'wrong-role', message: 'Secretary StaffId belongs to a non-assistant row' }
    }
    return { reason: assistant.staff.active ? undefined : 'assistant-inactive', owner, ownerRole, assistant }
  }

  private availableSecretaryEmail(rows: StaffRow[], id: string): string | undefined {
    const email = `secretary+${id}@example.invalid`
    if (!rows.some(({ staff }) => staff.email.trim().toLowerCase() === email.toLowerCase())) return email
  }

  private async load(includeBlankEmail = false) {
    const headers = await this.client.readRange('1:1', { valueRenderOption: 'UNFORMATTED_VALUE' })
    const header = buildSheetHeaderMap(headers[0] ?? [], Object.values(staffColumns), 'Email')
    const data = await this.client.readRange(`A2:${columnLetterForIndex(header.width - 1)}`, {
      valueRenderOption: 'UNFORMATTED_VALUE',
    })
    const rows: StaffRow[] = []
    const departmentsIndex = header.indexByName[departmentsColumn]
    for (const [index, cells] of data.entries()) {
      const values = Object.fromEntries(Object.entries(staffColumns).map(([field, column]) => [
        field, String(cells[header.indexByName[column]] ?? ''),
      ]))
      if (!includeBlankEmail && !values.email!.trim()) continue
      const role = staffReadRoleSchema.safeParse(values.role!.trim().toLowerCase())
      const active = cells[header.indexByName.Active]
      const staff: Staff = {
        staffId: values.staffId!,
        email: values.email!,
        name: values.name!,
        phone: values.phone!,
        address: values.address!,
        position: values.position!,
        startDate: normalizeStartDate(cells[header.indexByName.StartDate]),
        departments: parseStaffDepartments(cells[departmentsIndex]),
        role: role.success ? role.data : null,
        active: active === true || (typeof active === 'string' && active.trim().toLowerCase() === 'true'),
      }
      rows.push({ staff, rowNumber: index + 2 })
    }
    return { header, rows }
  }
}

export function createStaffService(): StaffService {
  const spreadsheetId = process.env.STAFF_SPREADSHEET_ID
  if (!spreadsheetId?.trim()) throw new Error('STAFF_SPREADSHEET_ID is not set')
  return new StaffService(new SheetsApiClient({ spreadsheetId, sheetName: 'Staff' }))
}
