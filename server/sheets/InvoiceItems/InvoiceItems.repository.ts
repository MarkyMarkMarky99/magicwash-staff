import { z } from 'zod'
import { invoiceItemsDbContract, invoiceItemsRowSchema } from './InvoiceItems.db-contract.js'
import { SheetRepository } from '../../shared/repositories/sheet.repository.js'

type InvoiceItemsRow = z.infer<typeof invoiceItemsRowSchema>

class InvoiceItemsRepository extends SheetRepository<InvoiceItemsRow> {
  async deleteByInvoiceNumber(invoiceNumber: string): Promise<void> {
    await this.deleteMatchingRows('invoice_number', invoiceNumber)
  }
}

let repository: InvoiceItemsRepository | undefined

export function getInvoiceItemsRepository(): InvoiceItemsRepository {
  return repository ??= new InvoiceItemsRepository({ contract: invoiceItemsDbContract })
}
