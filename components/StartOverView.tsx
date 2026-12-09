import React, { useState } from 'react';
import { Pressable, Text, TextInput, View } from 'react-native';
import { PendingAdoption } from '@/lib/crypto/adoption';
import { logIssue } from '@/lib/errors/issueLog';

const CONFIRM_WORD = 'ERASE';

/**
 * The last resort on the unlock screen: no recovery code, and no device that
 * can still read the account.
 *
 * The wording states every consequence before the button can be pressed,
 * because one of them reaches past this device: other devices still signed in
 * lose their copies at their next sync (Adam's call, 2026-12-08 -- those notes
 * can't be decrypted without the code anyway). Typing a word rather than a
 * second "Are you sure?" tap, since a tap is exactly what a hurried user gives
 * without reading.
 */
export function StartOverView({
  pending,
  onBack,
}: {
  pending: PendingAdoption;
  onBack: () => void;
}) {
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const ready = typed.trim().toUpperCase() === CONFIRM_WORD && !busy;

  async function startOver() {
    setBusy(true);
    setError(null);
    try {
      await pending.startOver();
    } catch (err) {
      logIssue('app:account', "Couldn't start over", err);
      setError("Couldn't erase the account's notes. Nothing was changed. Check your connection and try again.");
      setBusy(false);
    }
  }

  return (
    <View>
      <Text className="text-xl font-semibold text-foreground mb-3">Start over</Text>
      <Text className="text-sm text-muted-foreground mb-3">
        Without the recovery code or a signed-in device, this account&apos;s notes can&apos;t be
        unlocked by anyone. Starting over:
      </Text>
      <View className="mb-6 gap-1.5">
        <Text className="text-sm text-foreground">• Erases this account&apos;s notes and folders from the server.</Text>
        <Text className="text-sm text-foreground">
          • Removes them from every other device still signed in, the next time it syncs.
        </Text>
        <Text className="text-sm text-foreground">• Keeps the notes on this device. They become the account&apos;s.</Text>
        <Text className="text-sm text-foreground">• Gives the account a new recovery code.</Text>
      </View>

      <Text className="text-sm text-muted-foreground mb-2">Type {CONFIRM_WORD} to confirm.</Text>
      <TextInput
        value={typed}
        onChangeText={setTyped}
        autoCapitalize="characters"
        autoCorrect={false}
        editable={!busy}
        placeholder={CONFIRM_WORD}
        accessibilityLabel={`Type ${CONFIRM_WORD} to confirm`}
        className="h-12 rounded-2xl border border-border px-4 text-base text-foreground mb-4"
      />

      {error ? <Text className="text-sm text-destructive mb-4">{error}</Text> : null}

      <Pressable
        onPress={() => void startOver()}
        disabled={!ready}
        className={`rounded-2xl h-12 items-center justify-center ${ready ? 'bg-red-500 active:bg-red-700' : 'bg-muted'}`}
      >
        <Text className={`font-semibold ${ready ? 'text-on-accent' : 'text-muted-foreground'}`}>
          {busy ? 'Erasing…' : 'Erase and start over'}
        </Text>
      </Pressable>

      <Pressable onPress={onBack} disabled={busy} className="h-12 items-center justify-center active:opacity-60 mt-2">
        <Text className="text-muted-foreground">Back</Text>
      </Pressable>
    </View>
  );
}
