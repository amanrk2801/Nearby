import { fonts, useTheme } from '@/theme';

/** The plain header, with only a back arrow, shared by every stack of screens. */
export function useHeaderOptions() {
  const theme = useTheme();
  return {
    title: '',
    headerShadowVisible: false,
    headerBackButtonDisplayMode: 'minimal',
    headerStyle: { backgroundColor: theme.background },
    headerTintColor: theme.text,
    headerTitleStyle: { fontFamily: fonts.strong },
    contentStyle: { backgroundColor: theme.background },
  } as const;
}
