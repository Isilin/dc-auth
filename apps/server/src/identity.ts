/** A player signs in with the id of their Dreadcast character: 5 digits. */
export const DREADCAST_ID = /^\d{5}$/;

export const isDreadcastId = (value: string): boolean =>
  DREADCAST_ID.test(value);

/**
 * Better Auth requires an email on every user. Players have none: the account
 * gets a placeholder in a reserved top-level domain (RFC 2606), never shown,
 * never mailed.
 */
export const placeholderEmail = (dreadcastId: string): string =>
  `${dreadcastId}@joueurs.invalid`;
