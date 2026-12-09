import { Browser } from '@capacitor/browser';

// Opens a link outside the app. The native browser is used on Android; window.open is the
// fallback. A window opened with 'noopener' returns null even when it succeeds, so a null
// return is not treated as a failure.
export async function openExternalLink(url) {
  try {
    await Browser.open({ url });
    return true;
  } catch (error) {
    console.warn('[External link] Native browser could not open the link.', error);
  }
  try {
    window.open(url, '_blank', 'noopener,noreferrer');
    return true;
  } catch (error) {
    console.warn('[External link] Window fallback could not open the link.', error);
    return false;
  }
}
