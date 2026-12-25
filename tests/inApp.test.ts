import { describe, expect, it } from 'vitest';
import { inAppMenu } from '../src/ui/inApp';

const ANDROID = 'Mozilla/5.0 (Linux; Android 13; SM-A536B Build/TP1A; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/143.0.0.0 Mobile Safari/537.36';
const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148';

describe('przeglądarka wbudowana w aplikację', () => {
  it('poznaje Facebooka, Messengera i Instagrama po znacznikach', () => {
    expect(inAppMenu(`${ANDROID} [FB_IAB/FB4A;FBAV/445.0.0.34.118;]`)).toBe('top');
    expect(inAppMenu(`${IPHONE} [FBAN/FBIOS;FBAV/445.0.0.34.118;FBDV/iPhone15,2]`)).toBe('top');
    expect(inAppMenu(`${ANDROID} [FB_IAB/Orca-Android;FBAV/445.0.0.34.118;]`)).toBe('top');
    expect(inAppMenu(`${ANDROID} Instagram 312.0.0.34.111 Android`)).toBe('top');
    expect(inAppMenu(`${IPHONE} Instagram 312.0.0.34.111 (iPhone15,2)`)).toBe('top');
  });

  it('w Messengerze na iPhonie menu jest na dole', () => {
    expect(inAppMenu(`${IPHONE} [FBAN/MessengerForiOS;FBAV/445.0.0.34.118]`)).toBe('bottom');
    expect(inAppMenu(`${IPHONE} [FBAN/MessengerLiteForiOS;FBAV/445.0.0.34.118]`)).toBe('bottom');
  });

  it('zwykły Chrome i Safari to nie aplikacja', () => {
    expect(inAppMenu(ANDROID.replace('; wv', ''))).toBeNull();
    expect(inAppMenu(`${IPHONE.replace('Mobile', 'Version/18.0 Mobile')} Safari/604.1`)).toBeNull();
  });
});
