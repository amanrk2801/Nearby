import { useColorScheme } from 'react-native';

/**
 * Deep indigo and marigold. Marigold marks the one main action or "live" state on a screen, always
 * with ink text on it (contrast above 4.5:1).
 */
const light = {
  background: '#F6F4FB',
  surface: '#FFFFFF',
  border: '#D9D3E8',
  text: '#1D1633',
  textMuted: '#625A7C',
  accent: '#FFB31A',
  onAccent: '#1D1633',
  positive: '#1B6E4A',
  negative: '#B3261E',
  cell: '#E6E0F4',
};
export type Theme = typeof light;

const dark: Theme = {
  background: '#1D1633',
  surface: '#2A2147',
  border: '#4A3F70',
  text: '#F6F4FB',
  textMuted: '#BDB3D9',
  accent: '#FFB31A',
  onAccent: '#1D1633',
  positive: '#7FD8AC',
  negative: '#FFB4AB',
  cell: '#33295A',
};

export const spacing = { xs: 4, sm: 8, md: 16, lg: 24, xl: 40 } as const;
export const radius = { md: 14, lg: 22 } as const;

// Both families include Devanagari, so Marathi and Hindi can be added without new fonts.
export const fonts = {
  display: 'Baloo2_700Bold',
  body: 'Mukta_400Regular',
  strong: 'Mukta_600SemiBold',
} as const;

export function useTheme(): Theme {
  return useColorScheme() === 'dark' ? dark : light;
}
