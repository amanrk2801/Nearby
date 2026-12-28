import { useColorScheme } from 'react-native';

// Provisional tokens. Colour and type are settled with the app shell in milestone 1.5.
const light = {
  background: '#FBF8F4',
  text: '#221D1A',
  textMuted: '#655C55',
  positive: '#1F6B45',
  negative: '#A3341F',
};

const dark: typeof light = {
  background: '#191614',
  text: '#F5F0EA',
  textMuted: '#B5AAA0',
  positive: '#7CCFA0',
  negative: '#F09A86',
};

export const spacing = { sm: 8, md: 16, lg: 24 } as const;

export function useTheme() {
  const scheme = useColorScheme();
  return scheme === 'dark' ? dark : light;
}
