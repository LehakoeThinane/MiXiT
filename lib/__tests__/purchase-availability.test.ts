import { arePurchasesEnabled } from '@/lib/purchase-availability';

// iOS 1.0 launches free (Path B): with EXPO_PUBLIC_IOS_PURCHASES_ENABLED unset or
// "false", no purchase UI may render on iOS. App Review rejects a store screen
// whose in-app purchases aren't live (Guideline 2.1).

describe('arePurchasesEnabled', () => {
  it('is off on iOS unless the build flag is exactly "true"', () => {
    expect(arePurchasesEnabled('ios', undefined)).toBe(false);
    expect(arePurchasesEnabled('ios', '')).toBe(false);
    expect(arePurchasesEnabled('ios', 'false')).toBe(false);
    expect(arePurchasesEnabled('ios', '0')).toBe(false);
    expect(arePurchasesEnabled('ios', 'yes')).toBe(false);
    expect(arePurchasesEnabled('ios', 'true')).toBe(true);
    expect(arePurchasesEnabled('ios', ' TRUE ')).toBe(true);
  });

  it('is always on for Android and web', () => {
    expect(arePurchasesEnabled('android', undefined)).toBe(true);
    expect(arePurchasesEnabled('android', 'false')).toBe(true);
    expect(arePurchasesEnabled('web', 'false')).toBe(true);
  });
});

describe('the Premium screen with purchases off', () => {
  it('redirects instead of rendering the store (covers deep links to /premium)', () => {
    jest.isolateModules(() => {
      jest.doMock('@/lib/purchase-availability', () => ({ purchasesEnabled: false, arePurchasesEnabled }));
      const Redirect = () => null;
      jest.doMock('expo-router', () => ({ Redirect, Stack: { Screen: () => null }, useRouter: jest.fn() }));
      jest.doMock('@/lib/payments-api', () => ({
        getProducts: jest.fn(() => {
          throw new Error('products must not load when purchases are off');
        }),
        getMyPurchases: jest.fn(),
        startCheckout: jest.fn(),
      }));
      jest.doMock('@/lib/purchases', () => ({}));
      jest.doMock('@/lib/legal', () => ({ openLegalPage: jest.fn() }));
      jest.doMock('@/components/liquid-backdrop', () => ({ LiquidBackdrop: () => null }));
      jest.doMock('@/stores/auth-store', () => ({ useAuthStore: jest.fn() }));
      jest.doMock('@tanstack/react-query', () => ({ useQuery: jest.fn(), useQueryClient: jest.fn() }));

      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const PremiumScreen = require('@/app/premium').default as () => { type: unknown; props: { href?: string } };
      const element = PremiumScreen();
      expect(element.type).toBe(Redirect);
      expect(element.props.href).toBe('/');
    });
  });
});

// Source guard: any new purchase entry point must be gated by `purchasesEnabled`.
// The app's tsconfig has no Node types, so describe the little of `fs` we use.
type Dirent = { name: string; isDirectory(): boolean };
type Fs = {
  readdirSync(dir: string, options: { withFileTypes: true }): Dirent[];
  readFileSync(file: string, encoding: 'utf8'): string;
};
const fs = jest.requireActual('fs') as Fs;
// Jest runs with the repo root (package.json "jest" config) as the working directory.
const root = (process as unknown as { cwd(): string }).cwd();

describe('purchase entry points are gated', () => {
  const sourceFiles = (dir: string): string[] =>
    fs.readdirSync(`${root}/${dir}`, { withFileTypes: true }).flatMap((entry) => {
      const rel = `${dir}/${entry.name}`;
      if (entry.isDirectory()) return entry.name === '__tests__' ? [] : sourceFiles(rel);
      return /\.(ts|tsx)$/.test(entry.name) ? [rel] : [];
    });
  const files = ['app', 'components', 'lib'].flatMap(sourceFiles).map((rel) => ({
    rel,
    text: fs.readFileSync(`${root}/${rel}`, 'utf8'),
  }));

  it('every link to /premium sits right after a purchasesEnabled check', () => {
    const links = files.flatMap((f) =>
      [...f.text.matchAll(/['"`]\/premium['"`]/g)].map((m) => ({
        at: `${f.rel}:${f.text.slice(0, m.index).split('\n').length}`,
        // The guard must be in the few lines just before the link, not merely imported.
        gated: f.text.slice(Math.max(0, (m.index ?? 0) - 300), m.index).includes('purchasesEnabled'),
      }))
    );
    expect(links.length).toBeGreaterThan(0);
    for (const link of links) expect(link).toEqual({ at: link.at, gated: true });
  });

  it('only the gated Premium screen starts a purchase or a PayFast checkout', () => {
    const buyers = files
      .filter((f) => !['lib/purchases.ts', 'lib/payments-api.ts'].includes(f.rel))
      .filter((f) => /\b(purchaseStoreProduct|startCheckout|restoreStorePurchases)\s*\(/.test(f.text))
      .map((f) => f.rel);
    expect(buyers).toEqual(['app/premium.tsx']);
  });

  it('the iOS production build ships with purchases off', () => {
    const eas = JSON.parse(fs.readFileSync(`${root}/eas.json`, 'utf8'));
    expect(eas.build.production.env.EXPO_PUBLIC_IOS_PURCHASES_ENABLED).toBe('false');
  });
});
