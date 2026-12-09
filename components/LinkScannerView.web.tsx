import React from 'react';
import { Pressable, Text, View } from 'react-native';

/**
 * Web can't scan: linking a new device is done from the iPhone, iPad or
 * Android app. A separate .web file rather than a Platform check, so
 * expo-camera never enters the web bundle (a native module there throws at
 * import -- see the memory note on native components and the web bundle).
 * A browser can still be the NEW device: it shows its code like any other.
 */
export function LinkScannerView({ onDone }: { onDone: () => void }) {
  return (
    <View className="px-5 pt-6">
      <Text className="text-xl font-semibold text-foreground mb-3">Link a device</Text>
      <Text className="text-sm text-muted-foreground mb-6">
        Scanning needs a camera, so it isn&apos;t available in the browser. Scan the new
        device&apos;s code from the Notes app on your iPhone, iPad or Android phone instead.
      </Text>
      <Pressable onPress={onDone} className="rounded-2xl h-12 items-center justify-center bg-primary active:opacity-70">
        <Text className="font-semibold text-primary-foreground">OK</Text>
      </Pressable>
    </View>
  );
}
