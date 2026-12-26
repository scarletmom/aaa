/** Turns Set-Cookie strings into a single Cookie request header value, dropping attributes like Path or Expires. */
export const toCookieHeader = (setCookies) =>
  setCookies
    .map((cookie) => cookie.split(";")[0].trim())
    .filter(Boolean)
    .join("; ");
