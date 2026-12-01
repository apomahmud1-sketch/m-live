// ─────────────────────────────────────────────────────────────────
// M Live — app-wide constants.
// AGORA_APP_ID comes from app.json > extra.AGORA_APP_ID (the Livo
// Agora project, shared with M Live). Live video tokens come from the
// token server — the app never ships a certificate.
// GIFTS below is the FALLBACK catalogue: the app loads the real
// catalogue from the mlive_gifts table and only uses this list if
// the backend cannot be reached.
// ─────────────────────────────────────────────────────────────────
import Constants from 'expo-constants';

export const AGORA_APP_ID =
  (Constants.expoConfig && Constants.expoConfig.extra && Constants.expoConfig.extra.AGORA_APP_ID) ||
  process.env.EXPO_PUBLIC_AGORA_APP_ID ||
  'YOUR_AGORA_APP_ID_HERE';

export const AGORA_APP_ID_IS_PLACEHOLDER =
  !AGORA_APP_ID || AGORA_APP_ID === 'YOUR_AGORA_APP_ID_HERE';

// Token server (shared with Livo — same Agora project).
export const TOKEN_SERVER_URL =
  process.env.EXPO_PUBLIC_TOKEN_SERVER_URL ||
  'https://livo-token-server.onrender.com';

// 1 gift coin = 1 diamond for the host.
export const COIN_TO_DIAMOND_RATE = 1;

// 1-to-1 Match price cap by host level (mirrors the server-side
// mlive_match_price_cap): Lv 1-2: 300/min, Lv 3-5: 600/min,
// Lv 6-8: 1200/min, Lv 9+: 2400/min.
export function matchPriceCapForLevel(level) {
  const lv = Number(level) || 1;
  if (lv >= 9) return 2400;
  if (lv >= 6) return 1200;
  if (lv >= 3) return 600;
  return 300;
}

// Daily free 1-to-1 matches per user.
export const FREE_MATCHES_PER_DAY = 3;

export const COLORS = {
  goldTop: '#fff8e1',
  goldMid: '#fdf0c0',
  goldBottom: '#fbe9b4',
  purple: '#7c3aed',
  purpleDark: '#5b21b6',
  pink: '#ec4899',
  pinkLight: '#f472b6',
  teal: '#0b3d3a',
  gold: '#d4af37',
  white: '#ffffff',
  dark: '#111827',
  grey: '#6b7280',
  lightGrey: '#e5e7eb',
  lavender: '#f5f3ff',
  green: '#16a34a',
  red: '#ef4444',
  amber: '#d97706',
};

export const AVATAR_COLORS = [
  '#f472b6',
  '#a78bfa',
  '#60a5fa',
  '#fbbf24',
  '#34d399',
  '#fb7185',
  '#7c3aed',
  '#ec4899',
];

export const GIFTS = [
  { id: 'rose', name: 'Rose', emoji: '🌹', price: 10 },
  { id: 'heart', name: 'Heart', emoji: '❤️', price: 20 },
  { id: 'teddy', name: 'Teddy', emoji: '🧸', price: 99 },
  { id: 'crown', name: 'Crown', emoji: '👑', price: 499 },
  { id: 'ring', name: 'Diamond Ring', emoji: '💍', price: 999 },
  { id: 'car', name: 'Sports Car', emoji: '🏎️', price: 2999 },
  { id: 'rocket', name: 'Rocket', emoji: '🚀', price: 4999 },
  { id: 'castle', name: 'Castle', emoji: '🏰', price: 9999 },
];

export const RECHARGE_PACKS = [
  { coins: 100, price: '$0.99' },
  { coins: 500, price: '$4.99' },
  { coins: 1000, price: '$9.99' },
  { coins: 5000, price: '$49.99' },
];

export const WITHDRAW_METHODS = ['bKash', 'Nagad', 'Bank', 'USDT'];

export const LANGUAGES = ['English', 'Bengali'];
