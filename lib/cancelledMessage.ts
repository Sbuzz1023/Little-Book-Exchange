// What a member reads when an exchange ended because the other side deleted
// their account. Shown in History and in the message thread.
export function cancelledMessage(role: 'buyer' | 'seller'): string {
  return role === 'buyer'
    ? "Plot twist! This exchange was cancelled because the seller deleted their account. We're sorry for the inconvenience. We've returned your credits, so you're free to pick your next read."
    : "Plot twist! This exchange was cancelled because the buyer deleted their account. We're sorry for the inconvenience. We've put your book back on the shelf for its next reader."
}
