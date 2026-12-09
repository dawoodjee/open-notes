/**
 * Recovery options against the DEV stack: linking a device, replacing the
 * recovery code, and starting over -- plus the RLS that keeps each of them to
 * its own account.
 *
 * Runs the real pure crypto (lib/crypto/deviceLink.ts, keys.ts) under Node.
 * The supabase calls mirror lib/crypto/deviceLinkServer.ts and keyBackup.ts,
 * which import the React Native client and so can't load here; the UI halves
 * are exercised on the simulator.
 *
 * Touches only the accounts it creates, and deletes them at the end.
 *
 * Usage: npx tsx scripts/verify-device-link.ts
 */
import { createClient, Session } from '@supabase/supabase-js';
import ws from 'ws';
import { execSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { bytesToBase64 } from '../lib/crypto/base64';
import { decodeLinkQr, encodeLinkQr, newLinkKeyPair, openLinkedKey, sealKeyForLink } from '../lib/crypto/deviceLink';
import {
  CURRENT_RECOVERY_FORMAT,
  RECOVERY_KDF_PARAMS,
  generateDataKey,
  generateRecoveryCode,
  generateSalt,
  keyFingerprint,
  unwrapDataKeyWithRecoveryCode,
  wrapDataKeyWithRecoveryCode,
} from '../lib/crypto/keys';

// The local stack's published demo keys (supabase start prints them); dev only.
const SUPABASE_URL = 'http://127.0.0.1:54321';
const SERVICE_KEY =
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZS1kZW1vIiwicm9sZSI6InNlcnZpY2Vfcm9sZSIsImV4cCI6MTk4MzgxMjk5Nn0.EGIM96RAZx35lJzdJsyH-qQwv8Hdp7fsn3W0YpN81IU';
const ANON_KEY =
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZS1kZW1vIiwicm9sZSI6ImFub24iLCJleHAiOjE5ODM4MTI5OTZ9.CRXP1A7WOeoJeXxjNni43kdQwgnWNReilDMblYTn_I0';
const wsOptions = { realtime: { transport: ws as any } };

let failed = 0;
function check(name: string, condition: boolean, detail = '') {
  if (!condition) failed++;
  console.log(`${condition ? 'PASS' : 'FAIL'}  ${name}${detail ? `\n      ${detail}` : ''}`);
}

function psql(sql: string): string {
  return execSync(
    `docker exec -i supabase_db_notes psql -U postgres -d postgres -t -A -c "${sql.replace(/"/g, '\\"')}"`,
    { encoding: 'utf-8' }
  ).trim();
}

const admin = createClient(SUPABASE_URL, SERVICE_KEY, wsOptions);

// A throwaway password per run, for accounts this script creates and deletes.
// Two password sign-ins give two independent sessions on one account -- the
// signed-in device and the new one. (Magic links can't: GoTrue refuses a
// second link for the same address straight after the first.)
const PASSWORD = randomUUID();

async function createAccount(email: string): Promise<void> {
  const { error } = await admin.auth.admin.createUser({ email, password: PASSWORD, email_confirm: true });
  if (error) throw error;
}

async function mintSession(email: string): Promise<Session> {
  const anon = createClient(SUPABASE_URL, ANON_KEY, wsOptions);
  const { data, error } = await anon.auth.signInWithPassword({ email, password: PASSWORD });
  if (error) throw error;
  return data.session!;
}

function clientFor(session: Session) {
  return createClient(SUPABASE_URL, ANON_KEY, {
    ...wsOptions,
    global: { headers: { Authorization: `Bearer ${session.access_token}` } },
  });
}

function sameBytes(a: Uint8Array, b: Uint8Array) {
  return a.length === b.length && a.every((v, i) => v === b[i]);
}

async function main() {
  const stamp = Date.now();
  const emailA = `link-a-${stamp}@example.test`;
  const emailC = `link-c-${stamp}@example.test`;

  // Two sessions on one account (the signed-in device and the new one), and a
  // stranger on another account.
  await createAccount(emailA);
  await createAccount(emailC);
  const oldDevice = await mintSession(emailA);
  const newDevice = await mintSession(emailA);
  const stranger = await mintSession(emailC);
  const userA = oldDevice.user.id;
  const userC = stranger.user.id;
  const A1 = clientFor(oldDevice);
  const A2 = clientFor(newDevice);
  const C = clientFor(stranger);

  // The account's key, set up as first sign-in would.
  const dataKey = generateDataKey();
  const fingerprint = keyFingerprint(dataKey);
  const oldCode = generateRecoveryCode();
  const oldSalt = generateSalt();
  {
    const { error } = await A1.from('user_keys').insert({
      user_id: userA,
      recovery_wrapped_key: wrapDataKeyWithRecoveryCode(dataKey, oldCode, oldSalt, CURRENT_RECOVERY_FORMAT),
      recovery_salt: oldSalt,
      kdf_params: RECOVERY_KDF_PARAMS,
      key_fingerprint: fingerprint,
    });
    check('setup: account key stored', !error, error?.message);
  }
  {
    const strangerKey = generateDataKey();
    const s = generateSalt();
    const { error } = await C.from('user_keys').insert({
      user_id: userC,
      recovery_wrapped_key: wrapDataKeyWithRecoveryCode(strangerKey, generateRecoveryCode(), s, CURRENT_RECOVERY_FORMAT),
      recovery_salt: s,
      kdf_params: RECOVERY_KDF_PARAMS,
      key_fingerprint: keyFingerprint(strangerKey),
    });
    check("setup: stranger's key stored", !error, error?.message);
  }

  // ------------------------------------------------------------ link a device
  const pair = newLinkKeyPair();
  const { data: req, error: reqErr } = await A2.from('device_links')
    .insert({ user_id: userA, request_public_key: bytesToBase64(pair.publicKey) })
    .select('id, expires_at')
    .single();
  check('1a. new device files a link request', !reqErr && !!req?.id, reqErr?.message);
  const minutes = (Date.parse(req!.expires_at) - Date.now()) / 60000;
  check('1b. it expires in about ten minutes', minutes > 9 && minutes <= 10.1, `${minutes.toFixed(2)} min`);

  const qrText = encodeLinkQr({ id: req!.id, publicKey: pair.publicKey });
  const scanned = decodeLinkQr(qrText)!;

  {
    const { data } = await C.from('device_links').select('id').eq('id', req!.id);
    check("1c. another account can't see the request", (data ?? []).length === 0);
    await C.from('device_links').update({ sealed_key: 'x', sender_public_key: 'x' }).eq('id', req!.id);
    const row = psql(`select coalesce(sealed_key,'') from public.device_links where id='${req!.id}'`);
    check("1d. another account can't answer it", row === '', `sealed_key=${row}`);
    const { error } = await C.from('device_links').insert({ user_id: userA, request_public_key: 'x' });
    check("1e. another account can't file a request for it", !!error, error?.message);
  }

  // The signed-in device seals to the key it scanned, then answers.
  const { senderPublicKey, sealedKey } = sealKeyForLink(dataKey, scanned.publicKey);
  {
    const { error } = await A1.from('device_links')
      .update({ sender_public_key: senderPublicKey, sealed_key: sealedKey })
      .eq('id', scanned.id);
    check('1f. signed-in device answers the request', !error, error?.message);
  }
  const stored = psql(`select sealed_key from public.device_links where id='${req!.id}'`);
  check('1g. the server holds only an encrypted envelope', stored.startsWith('enc:v1:') && !stored.includes(bytesToBase64(dataKey)));

  {
    const { data } = await A2.from('device_links').select('sender_public_key, sealed_key').eq('id', req!.id).single();
    const opened = openLinkedKey(data!.sealed_key!, data!.sender_public_key!, pair.privateKey, fingerprint);
    check('1h. new device opens exactly the account key', sameBytes(opened, dataKey));
    const { error } = await A2.from('device_links').delete().eq('id', req!.id);
    const left = psql(`select count(*) from public.device_links where id='${req!.id}'`);
    check('1i. and removes the request afterwards', !error && left === '0', `left=${left}`);
  }

  // ------------------------------------------------------- new recovery code
  const newCode = generateRecoveryCode();
  const newSalt = generateSalt();
  const newWrapped = wrapDataKeyWithRecoveryCode(dataKey, newCode, newSalt, CURRENT_RECOVERY_FORMAT);
  {
    const { error } = await A1.rpc('replace_recovery_wrap', {
      wrapped: newWrapped,
      salt: newSalt,
      kdf: RECOVERY_KDF_PARAMS,
      fingerprint,
    });
    check('2a. a new code for the same key is accepted', !error, error?.message);
    const { data } = await A2.from('user_keys').select('recovery_wrapped_key, recovery_salt').eq('user_id', userA).single();
    const viaNew = unwrapDataKeyWithRecoveryCode(data!.recovery_wrapped_key, newCode, data!.recovery_salt, CURRENT_RECOVERY_FORMAT);
    check('2b. the new code unlocks the account key', sameBytes(viaNew, dataKey));
    let oldWorks = true;
    try {
      unwrapDataKeyWithRecoveryCode(data!.recovery_wrapped_key, oldCode, data!.recovery_salt, CURRENT_RECOVERY_FORMAT);
    } catch {
      oldWorks = false;
    }
    check('2c. the old code no longer does', !oldWorks);
  }
  {
    const otherKey = generateDataKey();
    const s = generateSalt();
    const { error } = await A1.rpc('replace_recovery_wrap', {
      wrapped: wrapDataKeyWithRecoveryCode(otherKey, generateRecoveryCode(), s, CURRENT_RECOVERY_FORMAT),
      salt: s,
      kdf: RECOVERY_KDF_PARAMS,
      fingerprint: keyFingerprint(otherKey),
    });
    const fp = psql(`select key_fingerprint from public.user_keys where user_id='${userA}'`);
    check('2d. swapping the key itself is refused', !!error && fp === fingerprint, error?.message);
  }
  {
    const anon = createClient(SUPABASE_URL, ANON_KEY, wsOptions);
    const { error } = await anon.rpc('replace_recovery_wrap', { wrapped: 'x', salt: 'x', kdf: {}, fingerprint });
    check('2e. signed-out callers are refused', !!error, error?.message);
  }

  // ------------------------------------------------------------- start over
  psql(
    `insert into public.notes (id, user_id, title, body) values ('${randomUUID()}', '${userA}', 'enc:v1:a:b', 'enc:v1:a:b'), ('${randomUUID()}', '${userC}', 'enc:v1:a:b', 'enc:v1:a:b');` +
      `insert into public.folders (id, user_id, name) values ('${randomUUID()}', '${userA}', 'enc:v1:a:b');` +
      `insert into public.device_links (user_id, request_public_key) values ('${userA}', 'x');`
  );
  {
    const { error } = await A2.rpc('reset_account_encryption');
    check('3a. start over runs', !error, error?.message);
    const counts = psql(
      `select (select count(*) from public.notes where user_id='${userA}') || ',' ||` +
        ` (select count(*) from public.folders where user_id='${userA}') || ',' ||` +
        ` (select count(*) from public.user_keys where user_id='${userA}') || ',' ||` +
        ` (select count(*) from public.device_links where user_id='${userA}')`
    );
    check('3b. notes, folders, key and link requests are gone', counts === '0,0,0,0', `notes,folders,keys,links=${counts}`);
    const profile = psql(`select count(*) from public.profiles where id='${userA}'`);
    const account = psql(`select count(*) from auth.users where id='${userA}'`);
    check('3c. the account and profile remain', account === '1' && profile === '1', `account=${account} profile=${profile}`);
    const strangers = psql(
      `select (select count(*) from public.notes where user_id='${userC}') || ',' || (select count(*) from public.user_keys where user_id='${userC}')`
    );
    check("3d. another account's notes and key are untouched", strangers === '1,1', `notes,keys=${strangers}`);
  }
  {
    const anon = createClient(SUPABASE_URL, ANON_KEY, wsOptions);
    const { error } = await anon.rpc('reset_account_encryption');
    check('3e. signed-out callers are refused', !!error, error?.message);
  }

  // Clean up the two accounts (cascades to everything they own).
  await admin.auth.admin.deleteUser(userA);
  await admin.auth.admin.deleteUser(userC);

  console.log(failed ? `\n${failed} FAILED` : '\nAll passed.');
  process.exit(failed ? 1 : 0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
