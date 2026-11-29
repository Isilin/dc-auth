// Front-end side of the sign-in: the app's server holds the session (cookie
// sent to /api only), the page only navigates.

/** Opens dc-auth's sign-in page, then comes back to `returnTo`. */
export const signIn = (
  returnTo: string = window.location.pathname + window.location.search,
  basePath = '/api/auth',
): void => {
  window.location.assign(
    `${basePath}/login?return=${encodeURIComponent(returnTo)}`,
  );
};

/**
 * Ends the app's session, then dc-auth's: the other Dreadcast tools are
 * signed out too. Lands on the app's home page.
 */
export const signOut = async (basePath = '/api/auth'): Promise<void> => {
  let target = '/';
  try {
    const response = await fetch(`${basePath}/logout`, {
      method: 'POST',
      credentials: 'same-origin',
    });
    const body = (await response.json()) as { endSessionUrl?: unknown };
    if (typeof body.endSessionUrl === 'string') {
      target = body.endSessionUrl;
    }
  } catch {
    // The app's session is gone anyway once the request reached it.
  }
  window.location.assign(target);
};
