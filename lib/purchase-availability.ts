import { Platform } from 'react-native';

/**
 * Whether this build may show anything that sells (Premium screen, Premium card,
 * prices, Boost purchase). Android and web always may. iOS only when the build was
 * made with EXPO_PUBLIC_IOS_PURCHASES_ENABLED=true — iOS 1.0 launches free (Path B),
 * and App Review rejects a purchase screen whose products aren't live (2.1).
 *
 * Opt-in on purpose: a missing or mistyped value hides purchases instead of shipping
 * a broken store screen.
 */
export function arePurchasesEnabled(os: string, iosFlag: string | undefined): boolean {
  if (os !== 'ios') return true;
  return iosFlag?.trim().toLowerCase() === 'true';
}

// Must stay a literal `process.env.EXPO_PUBLIC_…` reference so Expo inlines it at build time.
export const purchasesEnabled = arePurchasesEnabled(Platform.OS, process.env.EXPO_PUBLIC_IOS_PURCHASES_ENABLED);
