/** The release build (`pnpm release`, ADR-0010, #365): Next's static export without Cache Components (next.config.ts). */
export const releaseBuild = process.env.NEXT_PUBLIC_RELEASE === '1';
