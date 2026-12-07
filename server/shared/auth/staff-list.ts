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
let cached: { members: Map<string, StaffMember>; expiresAt: number } | undefined
let inFlight: Promise<Map<string, StaffMember>> | undefined
let cacheGeneration = 0

export function invalidateStaffListCache(): void {
  cacheGeneration += 1
  cached = undefined
  inFlight = undefined
}

export function parseStaffList(rows: SheetsApiValues): Map<string, StaffMember> {
  const [header, ...data] = rows
  if (!header) throw new Error('Staff sheet is missing its header row')
  const columns = ['Email', 'Name', 'Role', 'Active', 'StaffId'].map((name) => header.indexOf(name))
  if (columns.some((index) => index < 0)) throw new Error('Staff sheet is missing required columns')
  const [emailColumn, nameColumn, roleColumn, activeColumn, staffIdColumn] = columns as [number, number, number, number, number]
  const departmentsColumn = header.indexOf('Departments')
  const members = new Map<string, StaffMember>()
  for (const row of data) {
    const staffId = String(row[staffIdColumn] ?? '').trim()
    const email = String(row[emailColumn] ?? '').trim()
    const name = String(row[nameColumn] ?? '').trim()
    const role = staffReadRoleSchema.safeParse(String(row[roleColumn] ?? '').trim().toLowerCase())
    const active = row[activeColumn]
    if (!email || !role.success) continue
    if (active !== true && !(typeof active === 'string' && active.trim().toLowerCase() === 'true')) continue
    const departments = parseStaffDepartments(row[departmentsColumn])
    members.set(email.toLowerCase(), { staffId, email, name, role: role.data, departments })
  }
  return members
}

async function loadStaffList(): Promise<Map<string, StaffMember>> {
  const spreadsheetId = process.env.STAFF_SPREADSHEET_ID
  if (!spreadsheetId?.trim()) throw new Error('STAFF_SPREADSHEET_ID is not set')
  const client = new SheetsApiClient({ spreadsheetId, sheetName: 'Staff' })
  const members = parseStaffList(await client.readRange('A:J', { valueRenderOption: 'UNFORMATTED_VALUE' }))
  // Authentication, card resolution and work eligibility share this active map.
  for (const [email, member] of members) {
    if (member.role === 'assistant') members.delete(email)
  }
  return members
}

export function getStaffList(): Promise<Map<string, StaffMember>> {
  if (cached && Date.now() < cached.expiresAt) return Promise.resolve(cached.members)
  if (!inFlight) {
    const generation = cacheGeneration
    let pending: Promise<Map<string, StaffMember>>
    pending = loadStaffList().then((members) => {
      if (generation === cacheGeneration) cached = { members, expiresAt: Date.now() + CACHE_TTL_MS }
      return members
    }).finally(() => {
      if (inFlight === pending) inFlight = undefined
    })
    inFlight = pending
  }
  return inFlight
}

export async function findStaffById(staffId: string): Promise<StaffMember | undefined> {
  const id = staffId.trim().toLowerCase()
  return [...(await getStaffList()).values()].find(member => member.staffId.trim().toLowerCase() === id)
}

export async function findStaffByCardCode(code: string): Promise<StaffMember | undefined> {
  const cardCode = code.trim()
  if (!/^MWS-/i.test(cardCode)) return undefined
  const staffId = cardCode.slice(4).trim()
  if (!staffId) return undefined
  return findStaffById(staffId)
}
