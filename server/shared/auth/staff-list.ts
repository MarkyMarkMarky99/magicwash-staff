import { SheetsApiClient, type SheetsApiValues } from '../repositories/sheets-api.client.js'
import type { z } from 'zod'
import { staffReadRoleSchema, type employeeRoles } from '../../../contracts/staff/staff-api.schema.js'
import type { jobTicketDepartmentSchema } from '../../../contracts/job-tickets/job-ticket-api.schema.js'
import { parseStaffDepartments } from './staff-departments.js'

type JobTicketDepartment = z.infer<typeof jobTicketDepartmentSchema>

export interface SecretaryOwner {
  staffId: string
  role: 'admin' | (typeof employeeRoles)[number]
  departments: readonly JobTicketDepartment[]
}

export interface StaffMember {
  staffId: string
  email: string
  name: string
  role: z.infer<typeof staffReadRoleSchema>
  departments: readonly JobTicketDepartment[]
  onBehalfOf?: SecretaryOwner
}

const CACHE_TTL_MS = 60_000
type StaffIndex = { byEmail: Map<string, StaffMember>; byId: Map<string, StaffMember> }
let cached: { members: StaffIndex; expiresAt: number } | undefined
let inFlight: Promise<StaffIndex> | undefined
let emailRequest: Promise<Map<string, StaffMember>> | undefined

export function invalidateStaffListCache(): void {
  cached = undefined
  inFlight = undefined
  emailRequest = undefined
}

function parseStaffRows(rows: SheetsApiValues): StaffMember[] {
  const [header, ...data] = rows
  if (!header) throw new Error('Staff sheet is missing its header row')
  const columns = ['Email', 'Name', 'Role', 'Active', 'StaffId'].map((name) => header.indexOf(name))
  if (columns.some((index) => index < 0)) throw new Error('Staff sheet is missing required columns')
  const [emailColumn, nameColumn, roleColumn, activeColumn, staffIdColumn] = columns as [number, number, number, number, number]
  const departmentsColumn = header.indexOf('Departments')
  const members: StaffMember[] = []
  for (const row of data) {
    const staffId = String(row[staffIdColumn] ?? '').trim()
    const email = String(row[emailColumn] ?? '').trim()
    const name = String(row[nameColumn] ?? '').trim()
    const role = staffReadRoleSchema.safeParse(String(row[roleColumn] ?? '').trim().toLowerCase())
    const active = row[activeColumn]
    if ((!email && !staffId) || !role.success) continue
    if (active !== true && !(typeof active === 'string' && active.trim().toLowerCase() === 'true')) continue
    const departments = parseStaffDepartments(row[departmentsColumn])
    members.push({ staffId, email, name, role: role.data, departments })
  }
  return members
}

export function parseStaffList(rows: SheetsApiValues): Map<string, StaffMember> {
  return new Map(parseStaffRows(rows).filter((member) => member.email)
    .map((member) => [member.email.toLowerCase(), member]))
}

async function loadStaffList(): Promise<StaffIndex> {
  const spreadsheetId = process.env.STAFF_SPREADSHEET_ID
  if (!spreadsheetId?.trim()) throw new Error('STAFF_SPREADSHEET_ID is not set')
  const client = new SheetsApiClient({ spreadsheetId, sheetName: 'Staff' })
  const members = parseStaffRows(await client.readRange('A:J', { valueRenderOption: 'UNFORMATTED_VALUE' }))
    .filter((member) => member.role !== 'assistant')
  return {
    byEmail: new Map(members.filter((member) => member.email).map((member) => [member.email.toLowerCase(), member])),
    byId: new Map(members.filter((member) => member.staffId).map((member) => [member.staffId.toLowerCase(), member])),
  }
}

function getStaffIndex(): Promise<StaffIndex> {
  if (cached && Date.now() < cached.expiresAt) return Promise.resolve(cached.members)
  if (!inFlight) {
    const pending = loadStaffList().then((members) => {
      if (inFlight === pending) cached = { members, expiresAt: Date.now() + CACHE_TTL_MS }
      return members
    }).finally(() => {
      if (inFlight === pending) {
        inFlight = undefined
        emailRequest = undefined
      }
    })
    inFlight = pending
  }
  return inFlight
}

export function getStaffList(): Promise<Map<string, StaffMember>> {
  if (cached && Date.now() < cached.expiresAt) return Promise.resolve(cached.members.byEmail)
  return emailRequest ??= getStaffIndex().then((members) => members.byEmail)
}

export async function findStaffById(staffId: string, options: { includeBlankEmail?: boolean } = {}): Promise<StaffMember | undefined> {
  const staff = (await getStaffIndex()).byId.get(staffId.trim().toLowerCase())
  return staff?.email || options.includeBlankEmail ? staff : undefined
}

export async function findStaffByCardCode(code: string): Promise<StaffMember | undefined> {
  const cardCode = code.trim()
  if (!/^MWS-/i.test(cardCode)) return undefined
  const staffId = cardCode.slice(4).trim()
  if (!staffId) return undefined
  return findStaffById(staffId)
}
