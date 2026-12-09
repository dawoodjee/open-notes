import React, { useCallback, useRef, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { CameraView, useCameraPermissions } from 'expo-camera';
import { LinkQr, decodeLinkQr } from '@/lib/crypto/deviceLink';
import {
  LinkAlreadyAnsweredError,
  LinkExpiredError,
  answerLinkRequest,
} from '@/lib/crypto/deviceLinkServer';
import { clearIssue, logIssue } from '@/lib/errors/issueLog';

/**
 * The signed-in device's half of linking: scan the new device's QR code, ask,
 * then seal this device's data key to the public key in that code.
 *
 * Asks before sending, even though only the device that showed the code can
 * open what is sent: the question is the moment someone notices they are
 * pointing the camera at a screen that isn't theirs.
 *
 * Native only (expo-camera). LinkScannerView.web.tsx says where to scan from
 * instead, and keeps expo-camera out of the web bundle.
 */
export function LinkScannerView({ onDone }: { onDone: () => void }) {
  const [permission, requestPermission] = useCameraPermissions();
  const [scanned, setScanned] = useState<LinkQr | null>(null);
  const [notOurs, setNotOurs] = useState(false);
  const [state, setState] = useState<'scanning' | 'sending' | 'sent' | 'failed'>('scanning');
  const [error, setError] = useState<string | null>(null);
  // The camera reports the same code many times a second; only the first counts.
  const handled = useRef(false);

  const onScan = useCallback(({ data }: { data: string }) => {
    if (handled.current) return;
    const qr = decodeLinkQr(data);
    if (!qr) {
      setNotOurs(true);
      return;
    }
    handled.current = true;
    setNotOurs(false);
    setScanned(qr);
  }, []);

  async function send() {
    if (!scanned) return;
    setState('sending');
    setError(null);
    try {
      await answerLinkRequest(scanned);
      clearIssue('app:device-link');
      setState('sent');
    } catch (err) {
      if (err instanceof LinkExpiredError || err instanceof LinkAlreadyAnsweredError) {
        setError(err.message);
      } else {
        logIssue('app:device-link', "Couldn't send the key to the other device", err);
        setError("Couldn't reach the server. Check your connection and try again.");
      }
      setState('failed');
    }
  }

  function scanAgain() {
    handled.current = false;
    setScanned(null);
    setError(null);
    setState('scanning');
  }

  if (state === 'sent') {
    return (
      <View className="px-5 pt-6">
        <Text className="text-xl font-semibold text-foreground mb-3">Sent</Text>
        <Text className="text-sm text-muted-foreground mb-6">
          Your other device is unlocking. Its notes will appear here once it finishes syncing.
        </Text>
        <Pressable onPress={onDone} className="rounded-2xl h-12 items-center justify-center bg-primary active:opacity-70">
          <Text className="font-semibold text-primary-foreground">Done</Text>
        </Pressable>
      </View>
    );
  }

  if (scanned) {
    return (
      <View className="px-5 pt-6">
        <Text className="text-xl font-semibold text-foreground mb-3">Unlock your notes on that device?</Text>
        <Text className="text-sm text-muted-foreground mb-6">
          The device showing the code will be able to read all of this account&apos;s notes. Only
          continue if it&apos;s yours.
        </Text>
        {error ? <Text className="text-sm text-destructive mb-4">{error}</Text> : null}
        {state === 'failed' ? (
          <Pressable onPress={scanAgain} className="rounded-2xl h-12 items-center justify-center bg-primary active:opacity-70 mb-2">
            <Text className="font-semibold text-primary-foreground">Scan again</Text>
          </Pressable>
        ) : (
          <Pressable
            onPress={() => void send()}
            disabled={state === 'sending'}
            className={`rounded-2xl h-12 items-center justify-center mb-2 ${state === 'sending' ? 'bg-muted' : 'bg-primary active:opacity-70'}`}
          >
            <Text className={`font-semibold ${state === 'sending' ? 'text-muted-foreground' : 'text-primary-foreground'}`}>
              {state === 'sending' ? 'Sending…' : 'Unlock it'}
            </Text>
          </Pressable>
        )}
        <Pressable onPress={onDone} disabled={state === 'sending'} className="h-12 items-center justify-center active:opacity-60">
          <Text className="text-muted-foreground">Cancel</Text>
        </Pressable>
      </View>
    );
  }

  if (!permission) return <View className="flex-1" />;

  if (!permission.granted) {
    return (
      <View className="px-5 pt-6">
        <Text className="text-xl font-semibold text-foreground mb-3">Link a device</Text>
        <Text className="text-sm text-muted-foreground mb-6">
          On the new device, choose &quot;Link from a signed-in device&quot; to show a code, then
          scan it here. The camera is used only to read that code.
        </Text>
        {permission.canAskAgain ? (
          <Pressable
            onPress={() => void requestPermission()}
            className="rounded-2xl h-12 items-center justify-center bg-primary active:opacity-70 mb-2"
          >
            <Text className="font-semibold text-primary-foreground">Allow camera</Text>
          </Pressable>
        ) : (
          <Text className="text-sm text-foreground mb-4">
            Camera access is off for Notes. Turn it on in the device&apos;s Settings, then come back.
          </Text>
        )}
        <Pressable onPress={onDone} className="h-12 items-center justify-center active:opacity-60">
          <Text className="text-muted-foreground">Cancel</Text>
        </Pressable>
      </View>
    );
  }

  return (
    <View className="flex-1 px-5 pt-4">
      <Text className="text-sm text-muted-foreground mb-3">
        Scan the code shown on the new device under &quot;Link from a signed-in device&quot;.
      </Text>
      <View className="flex-1 rounded-2xl overflow-hidden bg-black mb-3">
        <CameraView
          style={{ flex: 1 }}
          facing="back"
          barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
          onBarcodeScanned={onScan}
        />
      </View>
      <Text className="text-xs text-muted-foreground text-center mb-2">
        {notOurs ? "That isn't a Notes link code." : ' '}
      </Text>
      <Pressable onPress={onDone} className="h-12 items-center justify-center active:opacity-60">
        <Text className="text-muted-foreground">Cancel</Text>
      </Pressable>
    </View>
  );
}
