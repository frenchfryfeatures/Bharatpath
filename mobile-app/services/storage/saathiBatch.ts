import AsyncStorage from '@react-native-async-storage/async-storage';

/** Where Saathi keeps an interrupted "apply to selected jobs" batch (BP-02). */
export const STORAGE_KEY = 'bp.saathi.applyBatch.v2';
/** v1 carried no owner, so it is never read, only deleted. */
export const LEGACY_STORAGE_KEY = 'bp.saathi.applyBatch.v1';

/** Sign-out: forget any interrupted batch, whoever it belonged to. */
export async function forgetSaathiBatch(): Promise<void> {
  await AsyncStorage.multiRemove([STORAGE_KEY, LEGACY_STORAGE_KEY]).catch(() => undefined);
}
