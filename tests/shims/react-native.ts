/** Test-only stand-in for react-native (src/db/native.ts and modules/sms read Platform.OS). */
export const Platform = { OS: 'web', select: <T,>(o: { web?: T; default?: T }) => o.web ?? o.default };
