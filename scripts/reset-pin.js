// Reset a player's PIN when they forget it.
//   TURSO_DATABASE_URL=... TURSO_AUTH_TOKEN=... node scripts/reset-pin.js kush07 1234
const store = require('../src/db');
(async () => {
  const [handle, pin] = process.argv.slice(2);
  if (!handle || !/^[0-9]{4}$/.test(pin || '')) {
    console.log('Usage: node scripts/reset-pin.js <player id> <new 4-digit pin>');
    process.exit(1);
  }
  await store.init();
  const ok = await store.resetPin(handle.toLowerCase(), pin);
  console.log(ok ? `PIN for ${handle.toLowerCase()} is now ${pin}.` : `No player ID "${handle}".`);
  await store.close();
})();
