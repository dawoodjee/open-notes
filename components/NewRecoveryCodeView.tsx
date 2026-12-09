import React, { useMemo, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { RecoveryCodeView } from '@/components/RecoveryCodeView';
import { replaceRecoveryWrap } from '@/lib/crypto/keyBackup';
import { commitNewRecoveryCode, prepareNewRecoveryCode } from '@/lib/crypto/vault';
import { clearIssue, logIssue } from '@/lib/errors/issueLog';

/**
 * Replace a lost (or exposed) recovery code from a device that can still read
 * the account.
 *
 * The key doesn't change, only the code that unlocks it on a new device, so
 * nothing is re-encrypted and other signed-in devices carry on untouched. The
 * server half is a fingerprint-guarded RPC (replace_recovery_wrap): it updates
 * the wrapping only if the key under it is the one already stored.
 *
 * Nothing is written until the new code has been typed back. Until then the
 * old code keeps working; once the server accepts the new one, the old one
 * opens nothing.
 */
export function NewRecoveryCodeView({ userId, onDone }: { userId: string; onDone: () => void }) {
  const prepared = useMemo(() => prepareNewRecoveryCode(), []);
  const [result, setResult] = useState<'saved' | 'failed' | null>(null);

  async function onConfirmed() {
    try {
      // Server first. If it refuses, this device's copy stays as it was and
      // the old code still works -- the two never disagree.
      await replaceRecoveryWrap(prepared);
      await commitNewRecoveryCode(userId, prepared);
      clearIssue('app:new-recovery-code');
      setResult('saved');
    } catch (err) {
      logIssue('app:new-recovery-code', "Couldn't save the new recovery code", err);
      setResult('failed');
    }
  }

  if (result) {
    return (
      <View className="px-5 pt-6">
        <Text className="text-xl font-semibold text-foreground mb-3">
          {result === 'saved' ? 'New recovery code saved' : "Couldn't save the new code"}
        </Text>
        <Text className="text-sm text-muted-foreground mb-6">
          {result === 'saved'
            ? 'Your old code no longer works. Your other devices are unaffected.'
            : 'Nothing changed: your old code still works. Check your connection and try again.'}
        </Text>
        <Pressable onPress={onDone} className="rounded-2xl h-12 items-center justify-center bg-primary active:opacity-70">
          <Text className="font-semibold text-primary-foreground">Done</Text>
        </Pressable>
      </View>
    );
  }

  return (
    <RecoveryCodeView
      code={prepared.code}
      onConfirmed={onConfirmed}
      onCancel={onDone}
      headline="Your new recovery code"
      blurb="It replaces your old code as soon as you confirm it. It unlocks your notes on a new device — write it down somewhere safe. We can’t show it again."
    />
  );
}
