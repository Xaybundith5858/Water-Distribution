// Where the phone is now, for pinning a customer's house while standing at the door.
// Watches the GPS for a few seconds and keeps the best fix: the first fix is often a rough
// cell-tower guess, the GPS one comes a moment later. Stops early once the fix is good.
// Rejects with an Error whose .code is INSECURE, NO_GPS, DENIED, UNAVAILABLE or TIMEOUT
// (text in i18n gps.err.<code>).
const GOOD_M = 25; // a fix this close is good enough to stop waiting
const SETTLE_MS = 8000; // after the first fix, wait at most this long for a better one
const GIVE_UP_MS = 25000; // no fix at all by then

function fail(code) {
  const e = new Error(code);
  e.code = code;
  return e;
}

export function hereNow() {
  return new Promise((resolve, reject) => {
    if (!window.isSecureContext) return reject(fail('INSECURE'));
    if (!navigator.geolocation) return reject(fail('NO_GPS'));
    let best = null;
    let settle = null;
    let watchId = null;
    const done = (fn) => {
      clearTimeout(settle);
      clearTimeout(giveUp);
      if (watchId !== null) navigator.geolocation.clearWatch(watchId);
      fn();
    };
    const finish = () => done(() => resolve({
      lat: best.coords.latitude.toFixed(7),
      lng: best.coords.longitude.toFixed(7),
      accuracy: Math.round(best.coords.accuracy),
    }));
    const giveUp = setTimeout(() => (best ? finish() : done(() => reject(fail('TIMEOUT')))), GIVE_UP_MS);
    watchId = navigator.geolocation.watchPosition(
      (pos) => {
        if (!best || pos.coords.accuracy < best.coords.accuracy) best = pos;
        if (best.coords.accuracy <= GOOD_M) return finish();
        if (!settle) settle = setTimeout(finish, SETTLE_MS);
      },
      (err) => {
        if (best) return finish();
        done(() => reject(fail(err.code === 1 ? 'DENIED' : err.code === 3 ? 'TIMEOUT' : 'UNAVAILABLE')));
      },
      { enableHighAccuracy: true, maximumAge: 0, timeout: GIVE_UP_MS },
    );
  });
}

// A fix looser than this is saved but flagged, so the person can step outside and try again
export const WEAK_M = 100;

// Directions from where the phone is now to the pin
export function routeLink(lat, lng) {
  return `https://www.google.com/maps/dir/?api=1&destination=${lat},${lng}`;
}

export function mapLink(lat, lng) {
  return `https://www.google.com/maps/search/?api=1&query=${lat},${lng}`;
}
