export class SignupError extends Error {
  constructor(
    public code: "already-active" | "email-other-institution" | "tier-unavailable" | "busy" | "not-payable",
    message: string,
  ) {
    super(message);
  }
}
