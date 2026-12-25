/**
 * SmartGateway Kit hand-off. The backend returns only the short-lived hosted
 * checkout URL; merchant API credentials never enter the browser.
 */
export function launchHdfcCheckout(checkout, paymentId) {
  const checkoutUrl = checkout?.checkoutUrl;
  if (!checkoutUrl || typeof checkoutUrl !== 'string') {
    throw new Error('HDFC did not return a hosted checkout URL. Verify the test-kit configuration.');
  }
  if (typeof window !== 'undefined' && paymentId) {
    try {
      localStorage.setItem('hdfc_last_payment_id', String(paymentId));
    } catch {
      // Ignore storage quota errors
    }
  }
  window.location.assign(checkoutUrl);
}
