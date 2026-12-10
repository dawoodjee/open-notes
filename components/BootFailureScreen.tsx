import React, { useState } from 'react';
import {
  ActivityIndicator,
  Platform,
  Pressable,
  ScrollView,
  Text as RNText,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { AlertTriangle, ChevronDown, ChevronRight } from 'lucide-react-native';
import { Icon } from '@/components/ui/icon';
import { BACKGROUND, ON_ACCENT, ON_LIME, useTheme } from '@/contexts/ThemeContext';

/**
 * What the app shows when the vault or the database refuses to open.
 *
 * This screen exists because its absence was itself the bug. A rejection in
 * VaultContext's boot left `status` at 'loading' forever, and 'loading'
 * rendered an empty white View -- so a recoverable database problem was
 * indistinguishable from a crashed app, a hung Metro connection, or a dead
 * simulator. Nothing on screen, nothing to report, nothing to try.
 *
 * Two deliberate choices:
 *
 *   The raw error is shown, behind a disclosure. Not a friendly paraphrase --
 *   the paraphrase is the part that loses the information you actually need,
 *   and this is a notes app being debugged by the person who wrote it.
 *
 *   Reset is destructive and says so plainly, without softening. Notes that
 *   belong to an account come back on the next sync; notes written before
 *   signing in exist nowhere else and will not.
 *
 * ── AND WHY IT IS NO LONGER A DEAD END (2026-08-22) ───────────────────────
 *
 * It used to offer exactly one action, and that action deleted notes. Adam's
 * call: this screen "should never be seen by the user, there has to be a way
 * through it". Two changes follow from that.
 *
 * The first is that the non-destructive option now comes FIRST and is the
 * prominent one. Most of what fails here is transient, and an error page whose
 * only exit is destructive gets taken by people who did not need to lose
 * anything.
 *
 * The second is not in this file at all: web no longer arrives here in the
 * normal case. It used to be structurally guaranteed to -- no keychain, no
 * native SQLite -- so the error screen WAS the web app. See
 * lib/crypto/secureStorage.web.ts and lib/powersync/openDatabase.web.ts.
 */
export function BootFailureScreen({
  error,
  onRetry,
  onReset,
}: {
  error: string | null;
  onRetry: () => Promise<void>;
  onReset: () => Promise<void>;
}) {
  const { scheme } = useTheme();
  const [showDetail, setShowDetail] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [retrying, setRetrying] = useState(false);

  const handleRetry = async () => {
    setRetrying(true);
    try {
      await onRetry();
    } finally {
      setRetrying(false);
    }
  };

  /**
   * Web only, and genuinely different from Try again rather than a duplicate
   * of it: a retry re-runs app code inside a JavaScript context that is
   * already in whatever state broke it, while a reload re-fetches the bundle
   * and the wasm with it. When the failure is a half-loaded asset -- the most
   * likely web failure now that the database is wa-sqlite -- only the second
   * one can help.
   */
  const canReload = Platform.OS === 'web' && typeof window !== 'undefined';

  const handleReset = async () => {
    setResetting(true);
    try {
      await onReset();
    } finally {
      setResetting(false);
    }
  };

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: BACKGROUND[scheme] }}>
      <ScrollView className="flex-1 px-6 pt-10">
        <View className="flex-row items-center mb-4">
          <Icon as={AlertTriangle} className="text-amber-500 w-6 h-6 mr-2" />
          <RNText className="text-xl font-bold text-foreground">Notes couldn’t start</RNText>
        </View>

        <RNText className="text-sm text-muted-foreground leading-5 mb-6">
          The local database didn’t open. Your notes are still encrypted and the server still
          can’t read them — this is a problem with the copy on this device.
        </RNText>

        <Pressable
          onPress={() => setShowDetail((v) => !v)}
          className="flex-row items-center py-2 active:opacity-60"
        >
          <Icon
            as={showDetail ? ChevronDown : ChevronRight}
            className="text-muted-foreground w-4 h-4 mr-1"
          />
          <RNText className="text-sm text-muted-foreground">Technical details</RNText>
        </Pressable>

        {showDetail ? (
          <View className="bg-secondary rounded-xl p-3 mb-6">
            <RNText className="text-xs text-muted-foreground font-mono leading-4">
              {error ?? 'No error message was captured.'}
            </RNText>
          </View>
        ) : (
          <View className="h-4" />
        )}

        <Pressable
          onPress={handleRetry}
          disabled={retrying}
          className="py-3.5 rounded-2xl bg-lime-500 items-center active:opacity-80 disabled:opacity-50 mb-3"
        >
          {retrying ? (
            <ActivityIndicator color={ON_LIME} />
          ) : (
            <RNText className="text-sm font-semibold text-on-lime">Try again</RNText>
          )}
        </Pressable>

        {canReload ? (
          <Pressable
            onPress={() => window.location.reload()}
            className="py-3.5 rounded-2xl bg-muted items-center active:bg-accent mb-3"
          >
            <RNText className="text-sm font-medium text-foreground">Reload the page</RNText>
          </Pressable>
        ) : null}

        {confirming ? (
          <View className="bg-red-50 dark:bg-red-950/40 rounded-2xl p-4 mb-4">
            <RNText className="text-sm text-red-700 dark:text-red-300 leading-5 mb-4">
              This deletes every note stored on this device. Notes synced to your account will
              come back when you sign in. Notes written before you signed in will not.
            </RNText>
            <Pressable
              onPress={handleReset}
              disabled={resetting}
              className="py-3 rounded-xl bg-red-500 items-center active:bg-red-600 disabled:opacity-50"
            >
              {resetting ? (
                <ActivityIndicator color={ON_ACCENT} />
              ) : (
                <RNText className="text-sm font-semibold text-on-accent">
                  Delete local data and restart
                </RNText>
              )}
            </Pressable>
            <Pressable onPress={() => setConfirming(false)} className="items-center py-3">
              <RNText className="text-sm text-muted-foreground">Cancel</RNText>
            </Pressable>
          </View>
        ) : (
          <Pressable
            onPress={() => setConfirming(true)}
            className="py-3.5 rounded-2xl bg-muted items-center active:bg-accent"
          >
            <RNText className="text-sm font-medium text-foreground">Reset this device</RNText>
          </Pressable>
        )}

        <View className="h-10" />
      </ScrollView>
    </SafeAreaView>
  );
}
