/** An error the user can fix. Shown as the message on the page or under the field. */
export class UserError extends Error {
  constructor(
    message: string,
    public status = 400,
    public field?: string,
  ) {
    super(message);
  }
}
