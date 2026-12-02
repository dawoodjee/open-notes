import type { NativeSyntheticEvent } from 'react-native';
export declare function adaptWebToNativeEvent<T>(webEvent: React.SyntheticEvent | Event | null, nativeEventPayload: T): NativeSyntheticEvent<T>;
