/**
 * Setup and recovery mail is not sent in this stage.
 * Replace this function when an email provider is chosen.
 */
export type SetupEmail = {
  to: string;
  userId: string;
  setupUrl: string;
  expiresAt: Date;
};

export async function sendSetupEmail(_message: SetupEmail): Promise<void> {
  // Intentionally empty: the admin receives the one-time link in the API response.
}
