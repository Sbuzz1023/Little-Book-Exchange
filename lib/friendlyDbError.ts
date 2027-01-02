// Messages the database raises that are written for members to read.
const FOR_MEMBERS = ['Please remove offensive language and try again.', 'Your account is suspended.']

export function friendlyDbError(message: string | undefined, fallback: string): string {
  return FOR_MEMBERS.find(m => message?.includes(m)) ?? fallback
}
