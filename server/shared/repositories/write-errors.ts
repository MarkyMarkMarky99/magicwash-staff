export type WriteCertainty = 'rejected' | 'unknown'

export class WriteFailure extends Error {
  readonly operation: string
  readonly certainty: WriteCertainty

  protected constructor(
    operation: string,
    certainty: WriteCertainty,
    message: string,
  ) {
    super(message)
    this.name = new.target.name
    this.operation = operation
    this.certainty = certainty
  }
}

export class WriteRejectedError extends WriteFailure {
  constructor(operation: string, message: string) {
    super(operation, 'rejected', message)
  }
}

export class WriteTransportError extends WriteFailure {
  constructor(operation: string, message: string) {
    super(operation, 'unknown', message)
  }
}

export class WriteCommittedUnreadableError extends WriteFailure {
  constructor(operation: string, message = 'The write committed, but its response could not be read; do not retry because retrying may create duplicate rows.') {
    super(operation, 'unknown', message)
  }
}

export class WriteMisalignedAppendError extends WriteFailure {
  constructor(operation: string, message: string) {
    super(operation, 'unknown', message)
  }
}

export class DuplicatePrimaryKeyError extends WriteRejectedError {
  constructor(operation: string, keyColumn: string, keyValue?: string) {
    super(
      operation,
      keyValue === undefined
        ? `${operation} rejected: a row with the same primary key already exists.`
        : `${operation} rejected: a row with ${keyColumn} '${keyValue}' already exists.`,
    )
  }
}
