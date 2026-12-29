/** The contact address, shown on the home screen and the End card. Read at build time (the site is static), so a new one needs a new Release. */
export function contactEmail(): string {
  const email = process.env.CONTACT_EMAIL;
  // never a site without it (#503): the live one had none for a day, and nothing failed
  if (!email) throw new Error('Set CONTACT_EMAIL, the contact address (apps/site/.env.example).');
  return email;
}
