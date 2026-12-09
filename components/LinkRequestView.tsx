import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { QrCode } from '@/components/QrCode';
import { encodeLinkQr, openLinkedKey } from '@/lib/crypto/deviceLink';
import {
  LinkRequest,
  createLinkRequest,
  pollLinkRequest,
  removeLinkRequest,
} from '@/lib/crypto/deviceLinkServer';
import { PendingAdoption } from '@/lib/crypto/adoption';
import { logIssue } from '@/lib/errors/issueLog';

const POLL_MS = 2000;

/**
 * The new device's half of linking: show a QR code, wait for a signed-in
 * device to scan it and answer, then unlock with the key it sent.
 *
 * The private half of the one-time key pair lives only in this component's
 * memory (the ref below) and is zeroed when it unmounts. Nothing persists it:
 * a request that outlives the screen is worthless by design.
 */
export function LinkRequestView({
  pending,
  onBack,
}: {
  pending: PendingAdoption;
  onBack: () => void;
}) {
  const [request, setRequest] = useState<LinkRequest | null>(null);
  const [state, setState] = useState<'starting' | 'waiting' | 'unlocking' | 'expired' | 'failed'>('starting');
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const requestRef = useRef<LinkRequest | null>(null);

  // One request per attempt; a new attempt (after expiry) makes a new pair.
  useEffect(() => {
    let cancelled = false;
    setState('starting');
    setError(null);
    createLinkRequest(pending.userId)
      .then((created) => {
        if (cancelled) {
          created.keyPair.privateKey.fill(0);
          void removeLinkRequest(created.id).catch(() => {});
          return;
        }
        requestRef.current = created;
        setRequest(created);
        setState('waiting');
      })
      .catch((err) => {
        if (cancelled) return;
        logIssue('app:device-link', "Couldn't start linking", err);
        setError("Couldn't reach the server to start linking. Check your connection and try again.");
        setState('failed');
      });
    return () => {
      cancelled = true;
      const current = requestRef.current;
      requestRef.current = null;
      if (current) {
        current.keyPair.privateKey.fill(0);
        void removeLinkRequest(current.id).catch(() => {});
      }
    };
  }, [pending.userId, attempt]);

  // Poll while waiting. Polling rather than a realtime channel: it is a few
  // requests a minute for one screen, and needs nothing else switched on.
  useEffect(() => {
    if (state !== 'waiting' || !request) return;
    let stopped = false;
    const tick = async () => {
      try {
        const poll = await pollLinkRequest(request);
        if (stopped) return;
        if (poll.kind === 'expired') {
          setState('expired');
          return;
        }
        if (poll.kind === 'answered') {
          setState('unlocking');
          const key = openLinkedKey(
            poll.sealedKey,
            poll.senderPublicKey,
            request.keyPair.privateKey,
            pending.record.fingerprint
          );
          await pending.completeWithKey(key);
          return;
        }
      } catch (err) {
        if (stopped) return;
        logIssue('app:device-link', "Couldn't unlock with the other device's key", err);
        setError(
          "The other device's answer didn't unlock this account. Show a new code and scan it again."
        );
        setState('failed');
        return;
      }
      if (!stopped) timer = setTimeout(() => void tick(), POLL_MS);
    };
    let timer = setTimeout(() => void tick(), POLL_MS);
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [state, request, pending]);

  const again = useCallback(() => setAttempt((n) => n + 1), []);

  return (
    <View>
      <Text className="text-xl font-semibold text-foreground mb-3">Link from a signed-in device</Text>
      <Text className="text-sm text-muted-foreground mb-6">
        On a device that can already read your notes, open Manage Account → Link a device, and scan
        this code. It only works for your account, and only for ten minutes.
      </Text>

      <View className="items-center mb-6">
        {state === 'waiting' && request ? (
          <QrCode value={encodeLinkQr({ id: request.id, publicKey: request.keyPair.publicKey })} size={240} />
        ) : (
          <View className="w-60 h-60 items-center justify-center rounded-2xl bg-muted">
            <Text className="text-sm text-muted-foreground text-center px-6">
              {state === 'unlocking'
                ? 'Unlocking…'
                : state === 'expired'
                  ? 'This code has expired.'
                  : state === 'failed'
                    ? 'Linking stopped.'
                    : 'Preparing a code…'}
            </Text>
          </View>
        )}
      </View>

      {error ? <Text className="text-sm text-destructive mb-4">{error}</Text> : null}

      {state === 'expired' || state === 'failed' ? (
        <Pressable
          onPress={again}
          className="rounded-2xl h-12 items-center justify-center bg-primary active:opacity-70 mb-2"
        >
          <Text className="font-semibold text-primary-foreground">Show a new code</Text>
        </Pressable>
      ) : null}

      <Pressable
        onPress={onBack}
        disabled={state === 'unlocking'}
        className="h-12 items-center justify-center active:opacity-60"
      >
        <Text className="text-muted-foreground">Enter the recovery code instead</Text>
      </Pressable>
    </View>
  );
}
