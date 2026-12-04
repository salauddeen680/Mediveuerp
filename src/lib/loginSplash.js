export const FRESH_LOGIN_KEY = 'mediveu-fresh-login-pending';
export const CINEMATIC_LOGIN_KEY = 'mediveu-cinematic-login';

export function markFreshLogin(storage) {
  storage?.setItem(FRESH_LOGIN_KEY, '1');
}

export function consumeFreshLogin(storage) {
  const isFresh = storage?.getItem(FRESH_LOGIN_KEY) === '1';
  storage?.removeItem(FRESH_LOGIN_KEY);
  return isFresh;
}

export function isCinematicLoginEnabled(storage) {
  return storage?.getItem(CINEMATIC_LOGIN_KEY) !== 'off';
}

export function shouldShowLoginSplash({ freshLogin, enabled }) {
  return freshLogin === true && enabled === true;
}

export function loginSplashDuration(reducedMotion) {
  return reducedMotion ? 400 : 2500;
}
