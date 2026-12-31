/** The account couldn't be checked, so a save must answer "try again" (#129). */
export class AccountUnavailableError extends Error {
  constructor() {
    super("The account could not be checked");
    this.name = "AccountUnavailableError";
  }
}
