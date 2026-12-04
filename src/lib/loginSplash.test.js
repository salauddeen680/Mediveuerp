import test from 'node:test';
import assert from 'node:assert/strict';
import { CINEMATIC_LOGIN_KEY, FRESH_LOGIN_KEY, consumeFreshLogin, isCinematicLoginEnabled, loginSplashDuration, markFreshLogin, shouldShowLoginSplash } from './loginSplash.js';

function memoryStorage() {
  const values = new Map();
  return { getItem: (key) => values.get(key) ?? null, setItem: (key, value) => values.set(key, String(value)), removeItem: (key) => values.delete(key) };
}

test('fresh login marker is consumed once and never replays on refresh', () => {
  const storage = memoryStorage();
  markFreshLogin(storage);
  assert.equal(storage.getItem(FRESH_LOGIN_KEY), '1');
  assert.equal(consumeFreshLogin(storage), true);
  assert.equal(consumeFreshLogin(storage), false);
});

test('cinematic login defaults on and can be disabled locally', () => {
  const storage = memoryStorage();
  assert.equal(isCinematicLoginEnabled(storage), true);
  storage.setItem(CINEMATIC_LOGIN_KEY, 'off');
  assert.equal(isCinematicLoginEnabled(storage), false);
  assert.equal(shouldShowLoginSplash({ freshLogin: true, enabled: false }), false);
  assert.equal(shouldShowLoginSplash({ freshLogin: true, enabled: true }), true);
});

test('reduced motion uses a brief 400ms reveal instead of the full choreography', () => {
  assert.equal(loginSplashDuration(true), 400);
  assert.equal(loginSplashDuration(false), 2500);
});
