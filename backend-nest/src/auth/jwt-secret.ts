export function requireJwtSecret(): string {
  const secret = process.env.JWT_SECRET?.trim();
  if (!secret) {
    throw new Error(
      'FATAL: JWT_SECRET environment variable is required and cannot be empty.',
    );
  }
  return secret;
}
