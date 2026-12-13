// Parental lock: an optional PIN per profile.
//
// With a PIN set, the profile's settings need the PIN, the locked site groups are hidden,
// and (optionally) opening the profile needs the PIN. Entering the PIN unlocks everything
// until the app restarts or the user presses "Lock now".
// The PIN is stored only as a salted scrypt hash in profiles.json.
const crypto = require('crypto');
const store = require('./store');

const PIN_RE = /^\d{4,8}$/;
const hash = (pin, salt) => crypto.scryptSync(String(pin), salt, 32).toString('hex');
const entry = (id = store.getProfiles().active) => store.getProfiles().list.find((p) => p.id === id) || {};

let unlocked = false;

const hasPin = (id) => !!entry(id).pin;

function verify(pin, id) {
  const e = entry(id);
  if (!e.pin) return true;
  if (!PIN_RE.test(String(pin))) return false;
  const a = Buffer.from(hash(pin, e.pin.salt), 'hex');
  const b = Buffer.from(e.pin.hash, 'hex');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

function setPin(pin) {
  if (!PIN_RE.test(String(pin))) return false;
  const salt = crypto.randomBytes(16).toString('hex');
  entry().pin = { salt, hash: hash(pin, salt) };
  store.saveProfiles();
  unlocked = true;
  return true;
}

function clearPin() {
  const e = entry();
  delete e.pin;
  e.lockedGroups = [];
  e.pinOnOpen = false;
  e.idleLockMin = 0;
  store.saveProfiles();
}

const isUnlocked = () => unlocked || !hasPin();
const unlock = () => { unlocked = true; };
const lockNow = () => { unlocked = false; };

const lockedGroups = () => entry().lockedGroups || [];
function setLockedGroups(groups) { entry().lockedGroups = groups; store.saveProfiles(); }
const pinOnOpen = (id) => hasPin(id) && !!entry(id).pinOnOpen;
function setPinOnOpen(on) { entry().pinOnOpen = !!on; store.saveProfiles(); }

// App lock: lock the window after this many idle minutes (0 = never)
const IDLE_CHOICES = [0, 5, 15, 30];
const idleLockMin = (id) => (hasPin(id) && entry(id).idleLockMin) || 0;
function setIdleLockMin(min) { entry().idleLockMin = IDLE_CHOICES.includes(Number(min)) ? Number(min) : 0; store.saveProfiles(); }
const shouldIdleLock = (idleSec, min) => min > 0 && idleSec >= min * 60;

// Is this site group hidden right now?
const groupHidden = (group) => !isUnlocked() && lockedGroups().includes(group);

module.exports = {
  PIN_RE, hasPin, verify, setPin, clearPin, isUnlocked, unlock, lockNow,
  lockedGroups, setLockedGroups, pinOnOpen, setPinOnOpen, groupHidden,
  IDLE_CHOICES, idleLockMin, setIdleLockMin, shouldIdleLock,
};
