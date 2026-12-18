/** An error the user can fix. Shown as the message on the page or under the field. */
export class UserError extends Error {
  status: number;
  field?: string;

  constructor(message: string, status = 400, field?: string) {
    super(message);
    this.status = status;
    this.field = field;
  }
}
