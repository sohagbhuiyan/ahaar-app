/**
 * A random UUID v4. Not cryptographic (Hermes has no `crypto.randomUUID`, and
 * no native module is worth it here): good for idempotency keys and session
 * tokens that only have to be unique per device, never for secrets.
 */
export function uuidV4(): string {
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (ch) => {
    const random = (Math.random() * 16) | 0;
    return (ch === 'x' ? random : (random & 0x3) | 0x8).toString(16);
  });
}
