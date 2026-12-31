// Public reCAPTCHA key for Firebase App Check. This key is safe to share.
// Leave it empty to keep App Check off.
// Use the Fraud Defense (reCAPTCHA Enterprise) key ID from the Google Cloud console.
window.CHATTERX_APPCHECK_KEY = '6LdB8VQuAAAAAJXlb4SSIsSb40H7tbmc_nez0BJg';

// Gives a fresh App Check token for the API calls. Returns '' when App Check is off or fails.
// The API functions need this token, so a copied sign-in token alone is not enough.
window.chatterxAppCheckToken = async function () {
  try {
    if (typeof window.firebase?.appCheck !== 'function') return '';
    const result = await window.firebase.appCheck().getToken();
    return result?.token || '';
  } catch (error) {
    console.warn('App Check token:', error?.code || error);
    return '';
  }
};
